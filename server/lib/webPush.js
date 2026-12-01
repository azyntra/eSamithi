// Web Push for the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §5.1).
// The website's service worker subscribes with the browser's push service
// (Apple's on an iPhone); the server encrypts each message for that
// subscription and signs it with the VAPID key pair from .env. Nothing here
// may fail an API call: errors are logged and swallowed, like lib/push.js.
const webpush = require('web-push');

// Only real push services. The endpoint comes from the member's browser, and
// the server POSTs to it — anything else would let a member make the server
// call an arbitrary URL.
const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/
];
const B64URL = /^[A-Za-z0-9_-]+=*$/;
const CONCURRENCY = 10;

function vapid() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT || 'https://m.esamithi.com' };
}

function publicKey() {
  const v = vapid();
  return v ? v.publicKey : null;
}

// { endpoint, keys: { p256dh, auth } } from PushSubscription.toJSON(), checked
function parseSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const { endpoint, keys } = sub;
  if (typeof endpoint !== 'string' || endpoint.length > 512) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  const p256dh = keys && keys.p256dh;
  const auth = keys && keys.auth;
  if (typeof p256dh !== 'string' || p256dh.length > 128 || !B64URL.test(p256dh)) return null;
  if (typeof auth !== 'string' || auth.length > 64 || !B64URL.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

// Send one message to many subscription rows; drop the ones the push service
// says are gone (404/410), as DeviceNotRegistered does for Expo tokens.
async function sendToSubscriptions(pool, rows, { title, body, data }, sender = webpush) {
  const v = vapid();
  if (!v || rows.length === 0) return { sent: 0, removed: 0 };
  const payload = JSON.stringify({ title, body: body || '', data: data || {} });
  const ok = [];
  const gone = [];
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const row = rows[next++];
      try {
        await sender.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          payload,
          { TTL: 24 * 3600, urgency: 'normal', vapidDetails: v }
        );
        ok.push(row.id);
      } catch (err) {
        if (err && (err.statusCode === 404 || err.statusCode === 410)) gone.push(row.id);
        else console.error('[web-push] send failed:', err && (err.statusCode || err.message));
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker));
  if (gone.length) await pool.query('DELETE FROM member_web_push_subscriptions WHERE id IN (?)', [gone]).catch(() => {});
  if (ok.length) await pool.query('UPDATE member_web_push_subscriptions SET last_success_at = NOW() WHERE id IN (?)', [ok]).catch(() => {});
  return { sent: ok.length, removed: gone.length };
}

module.exports = { publicKey, parseSubscription, sendToSubscriptions, PUSH_HOSTS };
