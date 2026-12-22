const { getPool } = require('../db');
const { getSetting } = require('./settings');

// Officer roles and permissions (docs/OFFICER-ROLES-REQUIREMENTS.md §4, §8.3).
//
// The catalogue of permissions is fixed here; the database only says which
// role has which key, so an unknown key in role_permissions is ignored. Like
// the attendance-staff and Secretary checks before it, an officer's
// permissions are read from the database on every request and never put in a
// token: ending a role in the office refuses the very next request.

const CATALOGUE = {
  'members.view': { risk: 'low' },
  'members.contact': { risk: 'medium' },
  'members.money': { risk: 'medium' },
  'members.propose': { risk: 'medium' },
  'money.collect': { risk: 'high' },
  'loans.repay': { risk: 'high' },
  'expenses.record': { risk: 'high' },
  'expenses.approve': { risk: 'high' },
  'money.view': { risk: 'medium' },
  'cash.receive': { risk: 'high' },
  'loans.view': { risk: 'medium' },
  'loans.decide': { risk: 'high' },
  'requests.handle': { risk: 'medium' },
  'notices.publish': { risk: 'medium' },
  'deaths.report': { risk: 'medium' },
  'deaths.approve': { risk: 'high' },
  'attendance.mark': { risk: 'low' },
  'attendance.view': { risk: 'low' },
  'minutes.manage': { risk: 'medium' },
  'reports.view': { risk: 'medium' },
  'puruka.moderate': { risk: 'low' }
};
const PERMISSIONS = Object.keys(CATALOGUE);

// The nine built-in roles with their default permissions (§4.2). `position`
// links the three that an office system user can also hold (users.society_position).
const BUILTIN_ROLES = [
  { code: 'president', name_en: 'President', name_si: 'සභාපති', max: 1, position: 'president',
    perms: ['members.view', 'members.contact', 'members.money', 'expenses.approve', 'money.view', 'loans.view', 'loans.decide', 'notices.publish', 'deaths.report', 'deaths.approve', 'attendance.view', 'reports.view'] },
  { code: 'vice_president', name_en: 'Vice President', name_si: 'උප සභාපති', max: 2,
    perms: ['members.view', 'members.money', 'money.view', 'loans.view', 'deaths.report', 'attendance.view', 'reports.view'] },
  { code: 'secretary', name_en: 'Secretary', name_si: 'ලේකම්', max: 1, position: 'secretary',
    perms: ['members.view', 'members.contact', 'members.propose', 'loans.decide', 'requests.handle', 'notices.publish', 'deaths.report', 'attendance.mark', 'attendance.view', 'minutes.manage', 'reports.view', 'puruka.moderate'] },
  { code: 'assistant_secretary', name_en: 'Assistant Secretary', name_si: 'සහකාර ලේකම්', max: 2,
    perms: ['members.view', 'members.propose', 'requests.handle', 'deaths.report', 'attendance.mark', 'attendance.view'] },
  { code: 'treasurer', name_en: 'Treasurer', name_si: 'භාණ්ඩාගාරික', max: 1, position: 'treasurer',
    perms: ['members.view', 'members.contact', 'members.money', 'money.collect', 'loans.repay', 'expenses.record', 'expenses.approve', 'money.view', 'cash.receive', 'loans.view', 'loans.decide', 'deaths.approve', 'reports.view'] },
  { code: 'assistant_treasurer', name_en: 'Assistant Treasurer', name_si: 'සහකාර භාණ්ඩාගාරික', max: 2,
    perms: ['members.view', 'members.money', 'money.collect', 'loans.repay', 'expenses.record', 'money.view', 'loans.view'] },
  { code: 'committee', name_en: 'Committee member', name_si: 'කාරක සභික', max: null,
    perms: ['members.view', 'money.view', 'attendance.view', 'reports.view'] },
  { code: 'collector', name_en: 'Collector', name_si: 'මුදල් එකතු කරන්නා', max: null,
    perms: ['members.view', 'members.contact', 'members.money', 'money.collect', 'loans.repay'] },
  { code: 'attendance_helper', name_en: 'Attendance helper', name_si: 'පැමිණීම සටහන් කරන්නා', max: null,
    perms: ['attendance.mark'] }
];
const POSITION_ROLES = { secretary: 'secretary', president: 'president', treasurer: 'treasurer' };

function fail(statusCode, code, message, extra) {
  return Object.assign(new Error(message), { statusCode, code }, extra || {});
}

const ACTIVE = (alias) => `(${alias}.is_active IS NULL OR ${alias}.is_active = 1)`;

async function officerAppEnabled(runner) {
  const value = await getSetting('officer_app_enabled', runner).catch(() => null);
  return value === '1' || value === 'true';
}

// Everything the app and the server need to know about one member's officer
// standing. `permissions` holds what they may actually do now:
//  - with the society's Officer tools switch on: every permission of every
//    active role;
//  - always, whatever the switch: the two tools that existed before roles
//    (attendance staff via members.app_staff_attendance, and the Secretary
//    via the linked office user), each still under its own rules.
// An inactive member, or one without app access, has no permissions.
async function officerContext(memberId, runner = getPool()) {
  const empty = { memberId, roles: [], permissions: new Set(), enabled: false, legacy: { attendance: false, secretary: false } };
  const [[m]] = await runner.query(
    `SELECT id, is_active, app_enabled, app_staff_attendance FROM members WHERE id = ?`, [memberId]
  );
  if (!m) return empty;
  const usable = (m.is_active === null || Number(m.is_active) === 1) && (m.app_enabled === null || Number(m.app_enabled) === 1);
  const enabled = await officerAppEnabled(runner);

  let roleRows = [];
  try {
    [roleRows] = await runner.query(
      `SELECT r.id, r.code, r.name_en, r.name_si, mr.id AS term_id, mr.starts_on
         FROM member_roles mr JOIN roles r ON r.id = mr.role_id
        WHERE mr.member_id = ? AND mr.ended_at IS NULL AND r.active = 1
        ORDER BY r.sort, r.id`,
      [memberId]
    );
  } catch (err) {
    // A server one migration behind: no roles yet, only the legacy tools
    if (!err || (err.code !== 'ER_NO_SUCH_TABLE' && err.code !== 'ER_BAD_FIELD_ERROR')) throw err;
  }
  const roles = roleRows.map((r) => ({ code: r.code, name_en: r.name_en, name_si: r.name_si, since: r.starts_on }));
  const ctx = { memberId, roles, permissions: new Set(), enabled, legacy: { attendance: false, secretary: false } };
  if (!usable) return ctx;

  if (enabled && roleRows.length) {
    const [perms] = await runner.query(
      `SELECT DISTINCT permission FROM role_permissions WHERE role_id IN (?)`,
      [roleRows.map((r) => r.id)]
    );
    for (const p of perms) if (CATALOGUE[p.permission]) ctx.permissions.add(p.permission);
  }

  // The tools that predate roles keep working exactly as before
  if (Number(m.app_staff_attendance) === 1) {
    ctx.legacy.attendance = true;
    ctx.permissions.add('attendance.mark');
  }
  const [[sec]] = await runner.query(
    `SELECT u.id FROM users u WHERE u.member_id = ? AND u.secretary_slot = 1 AND ${ACTIVE('u')}`, [memberId]
  );
  if (sec) {
    ctx.legacy.secretary = true;
    ctx.permissions.add('minutes.manage');
  }
  return ctx;
}

// Express guard for the member app's officer routes (runs after
// memberAuthMiddleware). Leaves the context on req.officer.
function requireOfficer(perm) {
  if (perm && !CATALOGUE[perm]) throw new Error(`Unknown permission ${perm}`);
  return async (req, res, next) => {
    try {
      const ctx = req.officer || (await officerContext(req.member.id));
      req.officer = ctx;
      if (!ctx.roles.length && !ctx.permissions.size) {
        return res.status(403).json({ error: 'You do not hold an officer role in this society', code: 'NOT_OFFICER' });
      }
      if (perm && !ctx.permissions.has(perm)) {
        return res.status(403).json({ error: 'Your role does not allow this', code: 'NOT_PERMITTED', permission: perm });
      }
      next();
    } catch (err) { next(err); }
  };
}

// The member ids that may currently use a permission (for pushes such as
// "new comment for the Secretary"). Legacy holders are included.
async function membersWith(perm, runner = getPool()) {
  const ids = new Set();
  if (perm === 'minutes.manage') {
    const [rows] = await runner.query(
      `SELECT u.member_id FROM users u WHERE u.secretary_slot = 1 AND ${ACTIVE('u')} AND u.member_id IS NOT NULL`
    );
    rows.forEach((r) => ids.add(Number(r.member_id)));
  }
  if (perm === 'attendance.mark') {
    const [rows] = await runner.query('SELECT id FROM members WHERE app_staff_attendance = 1');
    rows.forEach((r) => ids.add(Number(r.id)));
  }
  if (await officerAppEnabled(runner)) {
    try {
      const [rows] = await runner.query(
        `SELECT DISTINCT mr.member_id FROM member_roles mr
           JOIN roles r ON r.id = mr.role_id AND r.active = 1
           JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission = ?
           JOIN members m ON m.id = mr.member_id
          WHERE mr.ended_at IS NULL AND ${ACTIVE('m')} AND (m.app_enabled IS NULL OR m.app_enabled = 1)`,
        [perm]
      );
      rows.forEach((r) => ids.add(Number(r.member_id)));
    } catch (err) {
      if (!err || err.code !== 'ER_NO_SUCH_TABLE') throw err;
    }
  }
  return [...ids];
}

module.exports = {
  CATALOGUE,
  PERMISSIONS,
  BUILTIN_ROLES,
  POSITION_ROLES,
  officerContext,
  officerAppEnabled,
  requireOfficer,
  membersWith,
  fail
};
