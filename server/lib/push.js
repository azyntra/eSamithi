// Push sender — fire-and-forget from the announcement routes, meeting records,
// the Puruka expiry sweep and the rest. A push failure must never fail the API
// call, so everything is wrapped and logged. Uses global fetch (Node 18+).
// Every message goes to the Android app (Expo tokens) and to the iPhone
// website's push subscriptions (lib/webPush.js, WEB-PUSH-3/4), so no caller
// needs to know which members use which.
const { sendToSubscriptions } = require('./webPush');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 100;

async function sendBatches(pool, messages) {
  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const batch = messages.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch)
      });
      const json = await res.json().catch(() => null);

      // Drop tokens Expo reports as dead so the table stays clean
      const tickets = json && Array.isArray(json.data) ? json.data : [];
      for (let j = 0; j < tickets.length; j++) {
        const ticket = tickets[j];
        if (ticket && ticket.status === 'error' && ticket.details && ticket.details.error === 'DeviceNotRegistered') {
          await pool.query('DELETE FROM member_push_tokens WHERE token = ?', [batch[j].to]).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[push] batch send failed:', err.message);
    }
  }
}

function toMessages(rows, { title, body, data }) {
  return rows.map((r) => ({
    to: r.token,
    sound: 'default',
    title,
    body: body || '',
    data: data || {}
  }));
}

// "Update eSamithi from Play Store" means nothing on an iPhone
const forWeb = (message) => !(message.data && message.data.type === 'app_update');

async function sendWeb(pool, memberIds, message) {
  try {
    if (!forWeb(message)) return;
    const [rows] = memberIds
      ? await pool.query('SELECT id, endpoint, p256dh, auth FROM member_web_push_subscriptions WHERE member_id IN (?)', [memberIds])
      : await pool.query('SELECT id, endpoint, p256dh, auth FROM member_web_push_subscriptions');
    await sendToSubscriptions(pool, rows, message);
  } catch (err) {
    // Before migration 025 the table doesn't exist: nothing to send
    if (err.code !== 'ER_NO_SUCH_TABLE') console.error('[push] web send skipped:', err.message);
  }
}

async function sendPushToAllMembers(pool, message) {
  try {
    const [rows] = await pool.query('SELECT token FROM member_push_tokens');
    if (rows.length > 0) await sendBatches(pool, toMessages(rows, message));
  } catch (err) {
    console.error('[push] send skipped:', err.message);
  }
  await sendWeb(pool, null, message);
}

// Targeted send (e.g. "your Puruka post expires soon")
async function sendPushToMembers(pool, memberIds, message) {
  try {
    if (!memberIds || memberIds.length === 0) return;
    const [rows] = await pool.query(
      'SELECT token FROM member_push_tokens WHERE member_id IN (?)',
      [memberIds]
    );
    if (rows.length > 0) await sendBatches(pool, toMessages(rows, message));
  } catch (err) {
    console.error('[push] targeted send skipped:', err.message);
  }
  if (memberIds && memberIds.length > 0) await sendWeb(pool, memberIds, message);
}

module.exports = { sendPushToAllMembers, sendPushToMembers };
