// Officer roles (docs/OFFICER-ROLES-REQUIREMENTS.md, release O1): the office
// gives a member a role, the member app sees the role's permissions, ending
// the role takes effect on the next request, and the two older mechanisms
// (Society Position of a linked office user, attendance staff) stay in step
// with the roles both ways. Skips without DB_HOST.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/roles.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('roles DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');

const express = require('express');
const jwt = require('jsonwebtoken');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const migrations = require('../migrations');
const { tenantMiddleware } = require('../middleware/tenant');
const { generateToken } = require('../middleware/auth');
const usersRoutes = require('../routes/users.routes');
const meRoutes = require('../routes/me.routes');
const membersRoutes = require('../routes/members.routes');
const officersRoutes = require('../routes/officers.routes');
const meOfficerRoutes = require('../routes/meOfficer.routes');
const meAttendanceRoutes = require('../routes/meAttendance.routes');

const T = 'ci1';

const pushes = [];
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  if (String(url).includes('exp.host')) {
    pushes.push(...JSON.parse(init.body));
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }
  return realFetch(url, init);
};

let pool;
let server;
let base;
let adminToken;
let staffToken;
let viewerToken;
let adminId;
const m = {};
const mt = {};

async function call(method, pathname, token, body) {
  const res = await fetch(base + pathname, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function setSwitch(on) {
  await pool.query("UPDATE settings SET `value` = ? WHERE `key` = 'officer_app_enabled'", [on ? '1' : '0']);
}

async function cleanup() {
  await pool.query("DELETE FROM member_push_tokens WHERE token LIKE 'ExponentPushToken[rol-%'");
  await pool.query("DELETE FROM officer_events WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'rol\\_%')");
  await pool.query("DELETE FROM users WHERE username LIKE 'rol\\_%'");
  await pool.query("DELETE FROM member_staff_events WHERE member_id IN (SELECT id FROM members WHERE society_id LIKE 'ROL-%')");
  await pool.query("DELETE FROM members WHERE society_id LIKE 'ROL-%'");
  await pool.query("DELETE FROM officer_actions WHERE actor_name = 'Roles Admin'");
  await setSwitch(false);
}

const profileOf = async (who) => (await call('GET', '/me/profile', mt[who])).body;
const hub = (who) => call('GET', '/me/officer', mt[who]);
const assign = (body, token = adminToken) => call('POST', '/officers', token, body);
const activeTerm = async (who, code) => {
  const [[t]] = await pool.query(
    `SELECT mr.id FROM member_roles mr JOIN roles r ON r.id = mr.role_id
      WHERE mr.member_id = ? AND r.code = ? AND mr.ended_at IS NULL`, [m[who], code]
  );
  return t ? t.id : null;
};

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();
  const mk = async (username, role) => {
    const [u] = await pool.query('INSERT INTO users (username, password, full_name, role) VALUES (?, ?, ?, ?)', [username, 'x', username === 'rol_admin' ? 'Roles Admin' : username, role]);
    return { id: u.insertId, token: generateToken({ id: u.insertId, username, role }, T) };
  };
  const admin = await mk('rol_admin', 'admin');
  adminId = admin.id;
  adminToken = admin.token;
  staffToken = (await mk('rol_staff', 'user')).token;
  viewerToken = (await mk('rol_viewer', 'viewer')).token;
  for (const [key, num, name, active, app] of [
    ['anil', 'ROL-001', 'Anil Wickrama', 1, 1], ['sunil', 'ROL-002', 'Sunil Silva', 1, 1],
    ['nimal', 'ROL-003', 'Nimal Fernando', 1, 1], ['ravi', 'ROL-004', 'Ravi Kumara', 1, 1],
    ['gone', 'ROL-005', 'Gone Member', 0, 1], ['noapp', 'ROL-006', 'No App', 1, 0]
  ]) {
    const [r] = await pool.query("INSERT INTO members (society_id, full_name, is_active, app_enabled, pin_hash) VALUES (?, ?, ?, ?, 'x')", [num, name, active, app]);
    m[key] = r.insertId;
    mt[key] = jwt.sign({ member_id: r.insertId, typ: 'member', sam: T }, process.env.JWT_SECRET, { expiresIn: '10m' });
  }

  const app = express();
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/officers', officersRoutes);
  app.use('/api/v1/members', membersRoutes);
  app.use('/api/v1/me/attendance', meAttendanceRoutes);
  app.use('/api/v1/me/officer', meOfficerRoutes);
  app.use('/api/v1/me', meRoutes);
  app.use((err, _req, res, _next) => {
    const body = { error: err.message };
    if (err.statusCode && typeof err.code === 'string') body.code = err.code;
    res.status(err.statusCode || 500).json(body);
  });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}/api/v1`;
      resolve();
    });
  });
});

test.after(async () => {
  await cleanup();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('migration 033 seeds nine roles and can run again without changing them', async () => {
  const roles = (await call('GET', '/officers/roles', staffToken)).body;
  assert.deepStrictEqual(roles.roles.map((r) => r.code), ['president', 'vice_president', 'secretary', 'assistant_secretary', 'treasurer', 'assistant_treasurer', 'committee', 'collector', 'attendance_helper']);
  const treasurer = roles.roles.find((r) => r.code === 'treasurer');
  assert.strictEqual(treasurer.max_holders, 1);
  assert.ok(treasurer.permissions.includes('money.collect'));
  assert.ok(roles.permissions.some((p) => p.key === 'loans.decide' && p.risk === 'high'));

  const up = migrations.find((x) => x.id === '033_officer_roles').up;
  await pool.query("DELETE FROM role_permissions WHERE permission = 'reports.view' AND role_id = (SELECT id FROM roles WHERE code = 'committee')");
  await up(pool);
  const again = (await call('GET', '/officers/roles', staffToken)).body;
  assert.strictEqual(again.roles.length, 9);
  assert.ok(!again.roles.find((r) => r.code === 'committee').permissions.includes('reports.view'), "a society's own change survives a re-run");
  await call('POST', '/officers/roles/committee/reset', adminToken);
});

test('only administrators assign; staff read; view-only cannot write', async () => {
  assert.strictEqual((await assign({ member_id: m.anil, role: 'president' }, staffToken)).status, 403);
  assert.strictEqual((await assign({ member_id: m.anil, role: 'president' }, viewerToken)).status, 403);
  assert.strictEqual((await call('GET', '/officers', staffToken)).status, 200);
  assert.strictEqual((await call('PUT', '/officers/settings', staffToken, { enabled: true })).status, 403);
});

test('bad assignments are refused with a code', async () => {
  assert.strictEqual((await assign({ member_id: m.anil, role: 'king' })).body.code, 'UNKNOWN_ROLE');
  assert.strictEqual((await assign({ member_id: m.gone, role: 'committee' })).body.code, 'MEMBER_INACTIVE');
  assert.strictEqual((await assign({ member_id: m.noapp, role: 'committee' })).body.code, 'APP_DISABLED');
  assert.strictEqual((await assign({ member_id: m.anil, role: 'committee', starts_on: '2999-01-01' })).body.code, 'START_IN_FUTURE');
  assert.strictEqual((await assign({ member_id: 999999, role: 'committee' })).body.code, 'UNKNOWN_MEMBER');
});

test('a role shows in the app; its permissions apply only with the Officer tools switch on', async () => {
  pushes.length = 0;
  await pool.query("INSERT INTO member_push_tokens (member_id, token) VALUES (?, 'ExponentPushToken[rol-anil]')", [m.anil]);
  const r = await assign({ member_id: m.anil, role: 'president', note: 'Elected 2026' });
  assert.strictEqual(r.status, 200);
  for (let i = 0; i < 40 && !pushes.length; i++) await new Promise((x) => setTimeout(x, 25));
  assert.ok(pushes.some((p) => p.data && p.data.type === 'officer_role' && p.data.role === 'president'), 'the new officer is told');

  let p = await profileOf('anil');
  assert.deepStrictEqual(p.roles.map((x) => x.code), ['president']);
  assert.deepStrictEqual(p.officer_permissions, [], 'switch off: no new tools yet');
  assert.strictEqual((await hub('anil')).status, 200, 'the hub still answers for a role holder');

  await setSwitch(true);
  p = await profileOf('anil');
  assert.ok(p.officer_permissions.includes('loans.decide'));
  assert.ok(!p.permissions.includes('minutes') && !p.permissions.includes('attendance'), 'President has neither old tool');
  const h = (await hub('anil')).body;
  assert.ok(h.permissions.includes('money.view'));
  assert.strictEqual(h.enabled, true);

  // A member with no role is not an officer
  assert.strictEqual((await hub('ravi')).body.code, 'NOT_OFFICER');
});

test('ending a role refuses the very next request', async () => {
  const id = await activeTerm('anil', 'president');
  assert.strictEqual((await call('PATCH', `/officers/${id}/end`, adminToken, { ends_on: '2999-01-01' })).body.code, 'END_IN_FUTURE');
  assert.strictEqual((await call('PATCH', `/officers/${id}/end`, adminToken, { reason: 'Term over' })).status, 200);
  assert.strictEqual((await hub('anil')).body.code, 'NOT_OFFICER');
  assert.strictEqual((await call('PATCH', `/officers/${id}/end`, adminToken, {})).body.code, 'ALREADY_ENDED');
  const all = (await call('GET', '/officers?ended=1', staffToken)).body.terms;
  const ended = all.find((t) => t.id === id);
  assert.strictEqual(ended.active, false);
  assert.strictEqual(ended.end_reason, 'Term over');
  assert.ok(!(await call('GET', '/officers', staffToken)).body.terms.some((t) => t.id === id), 'ended terms leave the current list');
});

test('a full role is handed over only with consent', async () => {
  await assign({ member_id: m.sunil, role: 'treasurer' });
  const r = await assign({ member_id: m.nimal, role: 'treasurer' });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.body.code, 'ROLE_FULL');
  assert.strictEqual(r.body.current[0].member_id, m.sunil);
  assert.strictEqual((await assign({ member_id: m.sunil, role: 'treasurer' })).body.code, 'ALREADY_HOLDS');

  const ok = await assign({ member_id: m.nimal, role: 'treasurer', replace: true });
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(ok.body.replaced, [m.sunil]);
  assert.strictEqual(await activeTerm('sunil', 'treasurer'), null);
  assert.ok(await activeTerm('nimal', 'treasurer'));
  // Several roles at once: permissions are the union
  await assign({ member_id: m.nimal, role: 'collector' });
  const perms = (await profileOf('nimal')).officer_permissions;
  assert.ok(perms.includes('cash.receive') && perms.includes('money.collect'), JSON.stringify(perms));
});

test('Secretary role and the linked office user stay in step, both ways', async () => {
  // Sunil has an office login linked to his member account
  const u = await call('POST', '/users', adminToken, { username: 'rol_sunil', password: 'password1', full_name: 'Sunil Silva', role: 'user', member_id: m.sunil });
  assert.strictEqual(u.status, 200);
  // Officers page → Users: Sunil becomes Secretary
  await assign({ member_id: m.sunil, role: 'secretary' });
  let [[row]] = await pool.query('SELECT society_position FROM users WHERE id = ?', [u.body.id]);
  assert.strictEqual(row.society_position, 'secretary');
  await setSwitch(false);
  assert.ok((await profileOf('sunil')).permissions.includes('minutes'), 'the old Secretary path works with the switch off');
  await setSwitch(true);

  // Handing the Secretary role to Ravi (no office login) clears Sunil's position
  await assign({ member_id: m.ravi, role: 'secretary', replace: true });
  [[row]] = await pool.query('SELECT society_position FROM users WHERE id = ?', [u.body.id]);
  assert.strictEqual(row.society_position, null);
  const ravi = await profileOf('ravi');
  assert.ok(ravi.permissions.includes('minutes') && ravi.permissions.includes('attendance'),
    'older app builds see the Secretary role through the old permission names');
  await setSwitch(false);
  assert.ok(!(await profileOf('ravi')).permissions.includes('minutes'), 'a role-only Secretary needs the switch on');
  await setSwitch(true);

  // Users → Officers: the Users dialog makes Sunil Treasurer (Nimal holds it)
  const p = await call('PATCH', `/users/${u.body.id}`, adminToken, { society_position: 'treasurer' });
  assert.strictEqual(p.status, 200);
  assert.ok(await activeTerm('sunil', 'treasurer'));
  assert.strictEqual(await activeTerm('nimal', 'treasurer'), null, 'one Treasurer');
  // …and removing the position ends the role
  await call('PATCH', `/users/${u.body.id}`, adminToken, { society_position: 'none' });
  assert.strictEqual(await activeTerm('sunil', 'treasurer'), null);
});

test('Attendance helper role and the attendance-staff switch stay in step, both ways', async () => {
  await assign({ member_id: m.anil, role: 'attendance_helper' });
  let [[row]] = await pool.query('SELECT app_staff_attendance FROM members WHERE id = ?', [m.anil]);
  assert.strictEqual(Number(row.app_staff_attendance), 1);
  await setSwitch(false);
  assert.strictEqual((await call('GET', '/me/attendance/events', mt.anil)).status, 200, 'works whatever the switch');
  await setSwitch(true);

  // The member page switch ends the role
  await call('PUT', `/members/${m.anil}/app-staff`, staffToken, { attendance: 0 });
  assert.strictEqual(await activeTerm('anil', 'attendance_helper'), null);
  assert.strictEqual((await call('GET', '/me/attendance/events', mt.anil)).status, 403);
  // …and turning it back on gives the role again
  await call('PUT', `/members/${m.anil}/app-staff`, staffToken, { attendance: 1 });
  assert.ok(await activeTerm('anil', 'attendance_helper'));
  // Ending the role from the Officers page clears the switch
  await call('PATCH', `/officers/${await activeTerm('anil', 'attendance_helper')}/end`, adminToken, {});
  [[row]] = await pool.query('SELECT app_staff_attendance FROM members WHERE id = ?', [m.anil]);
  assert.strictEqual(Number(row.app_staff_attendance), 0);
});

test('role permissions can be changed, are checked and logged, and reset', async () => {
  const bad = await call('PUT', '/officers/roles/collector/permissions', adminToken, { permissions: ['members.view', 'launch.rockets'] });
  assert.strictEqual(bad.body.code, 'UNKNOWN_PERMISSION');
  const r = await call('PUT', '/officers/roles/collector/permissions', adminToken, { permissions: ['members.view', 'money.collect'] });
  assert.deepStrictEqual(r.body.removed.sort(), ['loans.repay', 'members.contact', 'members.money']);
  const perms = (await profileOf('nimal')).officer_permissions;
  assert.ok(perms.includes('money.collect') && !perms.includes('loans.repay'), 'a change applies on the next request');
  await call('POST', '/officers/roles/collector/reset', adminToken);
  const roles = (await call('GET', '/officers/roles', staffToken)).body.roles;
  assert.deepStrictEqual(roles.find((x) => x.code === 'collector').permissions.sort(),
    ['loans.repay', 'members.contact', 'members.money', 'members.view', 'money.collect'].sort());

  const log = (await call('GET', '/officers/activity', staffToken)).body;
  const actions = new Set(log.map((a) => a.action));
  for (const a of ['role_assign', 'role_end', 'role_permissions']) assert.ok(actions.has(a), `${a} is logged`);
});

test('the Officer tools switch is set by an administrator and logged', async () => {
  const r = await call('PUT', '/officers/settings', adminToken, { enabled: false });
  assert.strictEqual(r.status, 200);
  assert.strictEqual((await call('GET', '/officers', staffToken)).body.enabled, false);
  const [[a]] = await pool.query("SELECT action FROM officer_actions WHERE actor_name = 'Roles Admin' ORDER BY id DESC LIMIT 1");
  assert.strictEqual(a.action, 'officer_tools_off');
});
