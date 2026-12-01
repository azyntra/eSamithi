// Member app sessions — a member stays signed in. Integration suite against a
// real MySQL; skips itself when DB_HOST is not set.
//   DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=citest node --test test/memberSessions.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('member session DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');

const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const MIGRATIONS = require('../migrations');
const { tenantMiddleware } = require('../middleware/tenant');
const memberAuthRoutes = require('../routes/memberAuth.routes');

const T = 'ci1';
const NIC = 'MSS000000001V';
const PIN = '4826';
let pool;
let server;
let base;
let memberId;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const post = (p, body) =>
  fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Samithi': T }, body: JSON.stringify(body || {}) });
const daysLeft = async (token) => {
  const [[row]] = await pool.query('SELECT TIMESTAMPDIFF(DAY, NOW(), expires_at) AS d FROM member_refresh_tokens WHERE token_hash = ?', [sha256(token)]);
  return row.d;
};
const login = async () => {
  const res = await post('/member-auth/login', { nic: NIC, pin: PIN });
  assert.strictEqual(res.status, 200);
  return (await res.json()).refresh_token;
};

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await pool.query("DELETE FROM members WHERE society_id LIKE 'MSS-%'");
  const [m] = await pool.query(
    "INSERT INTO members (society_id, full_name, nic, is_active, app_enabled, pin_hash) VALUES ('MSS-001', 'MSS member', ?, 1, 1, ?)",
    [NIC, bcrypt.hashSync(PIN, 10)]
  );
  memberId = m.insertId;
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/member-auth', memberAuthRoutes);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ error: err.message }));
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  server.close();
  await pool.query('DELETE FROM member_refresh_tokens WHERE member_id = ?', [memberId]);
  await pool.query("DELETE FROM members WHERE society_id LIKE 'MSS-%'");
  await pool.end();
});

test('a new session lasts a year', async () => {
  const token = await login();
  assert.ok((await daysLeft(token)) >= 364);
});

test('refresh keeps the same token and restarts the year', async () => {
  const token = await login();
  await pool.query('UPDATE member_refresh_tokens SET expires_at = DATE_ADD(NOW(), INTERVAL 5 DAY) WHERE token_hash = ?', [sha256(token)]);
  const res = await post('/member-auth/refresh', { refresh_token: token });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.ok(body.token);
  assert.strictEqual(body.refresh_token, token);
  assert.ok((await daysLeft(token)) >= 364);
});

test('a lost refresh reply does not sign the member out', async () => {
  const token = await login();
  // The phone never saw the first reply, so it presents the same token again
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: token })).status, 200);
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: token })).status, 200);
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: token })).status, 200);
});

test('sign out, disabled access and a year unused still end the session', async () => {
  const out = await login();
  await post('/member-auth/logout', { refresh_token: out });
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: out })).status, 401);

  const old = await login();
  await pool.query('UPDATE member_refresh_tokens SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE token_hash = ?', [sha256(old)]);
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: old })).status, 401);

  const live = await login();
  await pool.query('UPDATE members SET app_enabled = 0 WHERE id = ?', [memberId]);
  try {
    assert.strictEqual((await post('/member-auth/refresh', { refresh_token: live })).status, 401);
  } finally {
    await pool.query('UPDATE members SET app_enabled = 1 WHERE id = ?', [memberId]);
  }
});

test('migration 023 extends live and recently lapsed sessions only', async () => {
  const up = MIGRATIONS.find((m) => m.id === '023_member_sessions_year').up;
  const add = async (expiresSql, revoked) => {
    const token = crypto.randomBytes(32).toString('hex');
    await pool.query(
      `INSERT INTO member_refresh_tokens (member_id, token_hash, expires_at, revoked_at) VALUES (?, ?, ${expiresSql}, ${revoked ? 'NOW()' : 'NULL'})`,
      [memberId, sha256(token)]
    );
    return token;
  };
  const live = await add('DATE_ADD(NOW(), INTERVAL 20 DAY)', false);
  const lapsed = await add('DATE_SUB(NOW(), INTERVAL 10 DAY)', false);
  const longGone = await add('DATE_SUB(NOW(), INTERVAL 200 DAY)', false);
  const signedOut = await add('DATE_ADD(NOW(), INTERVAL 20 DAY)', true);

  await up(pool);

  assert.ok((await daysLeft(live)) >= 364);
  assert.ok((await daysLeft(lapsed)) >= 364);
  assert.ok((await daysLeft(longGone)) < 0);
  assert.ok((await daysLeft(signedOut)) <= 20, "a signed-out session is left alone");
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: lapsed })).status, 200);
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: signedOut })).status, 401);
});

// ── The iPhone website: the refresh token lives in an HttpOnly cookie ────────
// (docs/MEMBER-PWA-REQUIREMENTS.md §3.2, WEB-AUTH-1..5)
const webPost = (p, { cookie, body, headers } = {}) =>
  fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Samithi': T, 'X-Client': 'web', ...(cookie ? { Cookie: cookie } : {}), ...(headers || {}) },
    body: JSON.stringify(body || {})
  });
const setCookieOf = (res) => res.headers.getSetCookie().find((c) => c.startsWith(`esm_m_${T}=`))
const cookieValue = (header) => header.split(';')[0].split('=')[1];

test('website sign-in puts the token in a locked-down cookie, not the body', async () => {
  const res = await webPost('/member-auth/login', { body: { nic: NIC, pin: PIN } });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.ok(body.token, 'the short access token still comes in the body');
  assert.strictEqual(body.refresh_token, undefined, 'the refresh token never reaches page scripts');
  const header = setCookieOf(res);
  assert.ok(header, 'a per-society cookie is set');
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Strict/i);
  assert.match(header, /Path=\/api\/v1\/member-auth/);
  const maxAge = Number(/Max-Age=(\d+)/i.exec(header)[1]);
  assert.ok(maxAge >= 364 * 86400, 'the cookie lasts a year, like the app session');
  assert.ok((await daysLeft(cookieValue(header))) >= 364);
});

test('website refresh reads the cookie, keeps the session and renews the cookie', async () => {
  const login = await webPost('/member-auth/login', { body: { nic: NIC, pin: PIN } });
  const token = cookieValue(setCookieOf(login));
  await pool.query('UPDATE member_refresh_tokens SET expires_at = DATE_ADD(NOW(), INTERVAL 5 DAY) WHERE token_hash = ?', [sha256(token)]);

  const res = await webPost('/member-auth/refresh', { cookie: `esm_m_${T}=${token}` });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.ok(body.token);
  assert.strictEqual(body.refresh_token, undefined);
  assert.strictEqual(cookieValue(setCookieOf(res)), token, 'same token, fresh cookie');
  assert.ok((await daysLeft(token)) >= 364);

  // A token sent in the body is ignored in website mode: only the cookie counts
  assert.strictEqual((await webPost('/member-auth/refresh', { body: { refresh_token: token } })).status, 401);
});

test('website requests from another site are refused', async () => {
  const login = await webPost('/member-auth/login', { body: { nic: NIC, pin: PIN }, headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.strictEqual(login.status, 403);
  const ok = await webPost('/member-auth/login', { body: { nic: NIC, pin: PIN }, headers: { 'Sec-Fetch-Site': 'same-origin' } });
  const token = cookieValue(setCookieOf(ok));
  const res = await webPost('/member-auth/refresh', { cookie: `esm_m_${T}=${token}`, headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.strictEqual(res.status, 403);
});

test('website sign-out revokes the session and clears the cookie', async () => {
  const login = await webPost('/member-auth/login', { body: { nic: NIC, pin: PIN } });
  const token = cookieValue(setCookieOf(login));
  const out = await webPost('/member-auth/logout', { cookie: `esm_m_${T}=${token}` });
  assert.strictEqual(out.status, 200);
  const cleared = setCookieOf(out);
  assert.ok(cleared && (/Expires=Thu, 01 Jan 1970/i.test(cleared) || /Max-Age=0/i.test(cleared)), 'the cookie is cleared');
  const again = await webPost('/member-auth/refresh', { cookie: `esm_m_${T}=${token}` });
  assert.strictEqual(again.status, 401);
  assert.strictEqual((await post('/member-auth/refresh', { refresh_token: token })).status, 401, 'revoked for every client');
});

test('the Android app (no X-Client header) still gets its token in the body and no cookie', async () => {
  const res = await post('/member-auth/login', { nic: NIC, pin: PIN });
  assert.strictEqual(res.status, 200);
  assert.ok((await res.json()).refresh_token);
  assert.strictEqual(setCookieOf(res), undefined);
});
