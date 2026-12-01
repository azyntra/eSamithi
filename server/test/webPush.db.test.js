// Notifications for the iPhone website (docs/MEMBER-PWA-REQUIREMENTS.md §5.1,
// WEB-PUSH-1..4). Integration suite against a real MySQL; skips itself when
// DB_HOST is not set. The push service is replaced by a stub: nothing leaves
// the machine.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('web push DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');

const express = require('express');
const jwt = require('jsonwebtoken');
const webpushLib = require('web-push');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const { tenantMiddleware } = require('../middleware/tenant');
const meRoutes = require('../routes/me.routes');
const { sendPushToAllMembers, sendPushToMembers } = require('../lib/push');

const T = 'ci1';
const APPLE = (n) => `https://web.push.apple.com/QW${n}xYz-test_${'a'.repeat(40)}`;
const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
let pool;
let server;
let base;
const M = {};
const TK = {};
const sent = [];
let replyWith = () => ({ statusCode: 201 });

const call = (method, p, token, body) =>
  fetch(base + p, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Samithi': T, Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
const rowsFor = async (memberId) =>
  (await pool.query('SELECT * FROM member_web_push_subscriptions WHERE member_id = ? ORDER BY id', [memberId]))[0];

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await pool.query("DELETE FROM members WHERE society_id LIKE 'WPS-%'");
  for (const key of ['a', 'b']) {
    const [r] = await pool.query(
      "INSERT INTO members (society_id, full_name, nic, is_active, app_enabled) VALUES (?, ?, ?, 1, 1)",
      [`WPS-${key}`, `Web push ${key}`, `WPS00000000${key === 'a' ? 1 : 2}V`]
    );
    M[key] = r.insertId;
    TK[key] = jwt.sign({ member_id: r.insertId, typ: 'member', sam: T }, process.env.JWT_SECRET, { expiresIn: '30m' });
  }
  // The push service: record what would be sent, answer as told
  webpushLib.sendNotification = async (sub, payload, opts) => {
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), opts });
    const r = replyWith(sub);
    if (r.statusCode >= 400) throw Object.assign(new Error('push service said no'), { statusCode: r.statusCode });
    return r;
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/me', meRoutes);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ error: err.message }));
  await new Promise((resolve) => {
    server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api/v1`; resolve(); });
  });
});

test.after(async () => {
  server.close();
  await pool.query("DELETE FROM members WHERE society_id LIKE 'WPS-%'");
  await pool.end();
});

test.beforeEach(async () => {
  sent.length = 0;
  replyWith = () => ({ statusCode: 201 });
  process.env.VAPID_PUBLIC_KEY = 'BPublicKeyForTests_' + 'x'.repeat(60);
  process.env.VAPID_PRIVATE_KEY = 'privateKeyForTests_' + 'y'.repeat(24);
  await pool.query('DELETE FROM member_web_push_subscriptions WHERE member_id IN (?)', [[M.a, M.b]]);
});

test('the key endpoint gives the public key, or says notifications are off', async () => {
  const on = await call('GET', '/me/web-push/key', TK.a);
  assert.strictEqual(on.status, 200);
  assert.strictEqual((await on.json()).key, process.env.VAPID_PUBLIC_KEY);
  delete process.env.VAPID_PUBLIC_KEY;
  const off = await call('GET', '/me/web-push/key', TK.a);
  assert.strictEqual(off.status, 503);
  assert.strictEqual((await off.json()).code, 'WEB_PUSH_OFF');
});

test('subscribing is idempotent on the endpoint and moves it to whoever signs in', async () => {
  const sub = { endpoint: APPLE(1), keys: KEYS };
  assert.strictEqual((await call('POST', '/me/web-push', TK.a, { subscription: sub })).status, 200);
  assert.strictEqual((await call('POST', '/me/web-push', TK.a, { subscription: sub })).status, 200);
  assert.strictEqual((await rowsFor(M.a)).length, 1);
  // Another member signs in on the same phone: the browser is theirs now
  assert.strictEqual((await call('POST', '/me/web-push', TK.b, { subscription: sub })).status, 200);
  assert.strictEqual((await rowsFor(M.a)).length, 0);
  assert.strictEqual((await rowsFor(M.b)).length, 1);
});

test('only real push services are accepted, and keys are checked', async () => {
  const bad = [
    { endpoint: 'http://web.push.apple.com/x', keys: KEYS },
    { endpoint: 'https://169.254.169.254/latest/meta-data', keys: KEYS },
    { endpoint: 'https://web.push.apple.com.evil.example/x', keys: KEYS },
    { endpoint: 'https://api.esamithi.com/api/v1/health', keys: KEYS },
    { endpoint: APPLE(2), keys: { p256dh: 'not base64!', auth: KEYS.auth } },
    { endpoint: APPLE(2) },
    null
  ];
  for (const subscription of bad) {
    assert.strictEqual((await call('POST', '/me/web-push', TK.a, { subscription })).status, 400, JSON.stringify(subscription));
  }
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc', 'https://wns2-db5p.notify.windows.com/w/?token=abc']) {
    assert.strictEqual((await call('POST', '/me/web-push', TK.a, { subscription: { endpoint, keys: KEYS } })).status, 200, endpoint);
  }
  assert.strictEqual((await rowsFor(M.a)).length, 3);
});

test('unsubscribing removes only your own row', async () => {
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(3), keys: KEYS } });
  assert.strictEqual((await call('DELETE', '/me/web-push', TK.b, { endpoint: APPLE(3) })).status, 200);
  assert.strictEqual((await rowsFor(M.a)).length, 1, "member b can't remove member a's browser");
  assert.strictEqual((await call('DELETE', '/me/web-push', TK.a, { endpoint: APPLE(3) })).status, 200);
  assert.strictEqual((await rowsFor(M.a)).length, 0);
});

test('every push reaches website subscriptions, targeted ones only their members', async () => {
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(4), keys: KEYS } });
  await call('POST', '/me/web-push', TK.b, { subscription: { endpoint: APPLE(5), keys: KEYS } });
  const message = { title: 'Meeting tomorrow', body: 'Read the agenda', data: { type: 'agenda_reminder', report_id: 7, sam: T } };

  await sendPushToAllMembers(pool, message);
  assert.deepStrictEqual(sent.map((s) => s.endpoint).sort(), [APPLE(4), APPLE(5)]);
  assert.deepStrictEqual(sent[0].payload, message, 'the same title, body and data as Android');
  assert.ok(sent[0].opts.vapidDetails && sent[0].opts.TTL > 0);
  assert.ok((await rowsFor(M.a))[0].last_success_at, 'a delivered message is noted');

  sent.length = 0;
  await sendPushToMembers(pool, [M.b], message);
  assert.deepStrictEqual(sent.map((s) => s.endpoint), [APPLE(5)]);
});

test('a subscription the push service says is gone (404/410) is deleted; other errors keep it', async () => {
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(6), keys: KEYS } });
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(7), keys: KEYS } });
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(8), keys: KEYS } });
  replyWith = (sub) => ({ statusCode: sub.endpoint === APPLE(6) ? 410 : sub.endpoint === APPLE(7) ? 404 : 500 });
  await sendPushToMembers(pool, [M.a], { title: 't', body: 'b', data: {} });
  assert.deepStrictEqual((await rowsFor(M.a)).map((r) => r.endpoint), [APPLE(8)]);
});

test("the Play Store update push never goes to iPhones; no keys means nothing is sent", async () => {
  await call('POST', '/me/web-push', TK.a, { subscription: { endpoint: APPLE(9), keys: KEYS } });
  await sendPushToAllMembers(pool, { title: 'Please update eSamithi', body: '…', data: { type: 'app_update' } });
  assert.strictEqual(sent.length, 0);
  delete process.env.VAPID_PRIVATE_KEY;
  await sendPushToAllMembers(pool, { title: 'Notice', body: '…', data: { type: 'announcement', id: 1 } });
  assert.strictEqual(sent.length, 0);
});

test('deleting a member removes their subscriptions', async () => {
  const [r] = await pool.query("INSERT INTO members (society_id, full_name, nic, is_active, app_enabled) VALUES ('WPS-c', 'Web push c', 'WPS000000003V', 1, 1)");
  await pool.query('INSERT INTO member_web_push_subscriptions (member_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)', [r.insertId, APPLE(10), KEYS.p256dh, KEYS.auth]);
  await pool.query('DELETE FROM members WHERE id = ?', [r.insertId]);
  assert.strictEqual((await rowsFor(r.insertId)).length, 0);
});
