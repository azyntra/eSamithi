const { getPool } = require('../db');
const { sendPushToMembers } = require('./push');
const { societyToday } = require('./attendance');
const { CATALOGUE, BUILTIN_ROLES, POSITION_ROLES, fail } = require('./permissions');

// Managing officer roles from the office (docs/OFFICER-ROLES-REQUIREMENTS.md
// §5). Every function that changes something takes an open connection inside
// the caller's transaction and returns the pushes to send after commit.
//
// Two older mechanisms stay in step with the terms here, both ways, so that
// nothing that worked before roles changes:
//  - users.society_position of the office user linked to the member
//    (Secretary / President / Treasurer; the office Secretary publishes minutes);
//  - members.app_staff_attendance (attendance staff), read by the desktop and
//    the attendance screens.

const POSITION_ORDER = ['secretary', 'president', 'treasurer'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function readDate(value, fallback, code) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) {
    throw fail(400, code, 'Dates must be YYYY-MM-DD');
  }
  return value;
}

async function logAction(conn, a) {
  await conn.query(
    `INSERT INTO officer_actions (member_id, user_id, actor_name, role_codes, permission, action, ref_table, ref_id, amount, detail, client_ref, device_id, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [a.memberId ?? null, a.userId ?? null, a.actorName ?? null, a.roleCodes ?? null, a.permission ?? null, a.action,
      a.refTable ?? null, a.refId ?? null, a.amount ?? null, a.detail ? String(a.detail).slice(0, 500) : null,
      a.clientRef ?? null, a.deviceId ?? null, a.ip ?? null]
  );
}

async function roleByCode(conn, code) {
  const [[role]] = await conn.query('SELECT * FROM roles WHERE code = ? AND active = 1', [String(code || '')]);
  if (!role) throw fail(400, 'UNKNOWN_ROLE', 'There is no such role');
  return role;
}

async function listRoles(runner = getPool()) {
  const [roles] = await runner.query('SELECT id, code, name_en, name_si, builtin, max_holders, sort FROM roles WHERE active = 1 ORDER BY sort, id');
  const [perms] = await runner.query('SELECT role_id, permission FROM role_permissions');
  const [counts] = await runner.query('SELECT role_id, COUNT(*) AS n FROM member_roles WHERE ended_at IS NULL GROUP BY role_id');
  const byRole = new Map();
  for (const p of perms) {
    if (!CATALOGUE[p.permission]) continue;
    if (!byRole.has(p.role_id)) byRole.set(p.role_id, []);
    byRole.get(p.role_id).push(p.permission);
  }
  const held = new Map(counts.map((c) => [c.role_id, Number(c.n)]));
  return roles.map((r) => ({
    id: r.id, code: r.code, name_en: r.name_en, name_si: r.name_si, builtin: Number(r.builtin) === 1,
    max_holders: r.max_holders === null ? null : Number(r.max_holders),
    holders: held.get(r.id) || 0,
    permissions: (byRole.get(r.id) || []).sort((a, b) => Object.keys(CATALOGUE).indexOf(a) - Object.keys(CATALOGUE).indexOf(b))
  }));
}

const TERM_FIELDS = `mr.id, mr.member_id, mr.starts_on, mr.ends_on, mr.area, mr.note, mr.assigned_by_name,
  mr.assigned_at, mr.ended_at, mr.ended_by_name, mr.end_reason,
  DATE_FORMAT(mr.starts_on, '%Y-%m-%d') AS starts_day, DATE_FORMAT(mr.ends_on, '%Y-%m-%d') AS ends_day,
  r.code AS role_code, r.name_en AS role_name_en, r.name_si AS role_name_si,
  m.full_name, m.society_id,
  (m.is_active IS NULL OR m.is_active = 1) AS member_active,
  (m.app_enabled IS NULL OR m.app_enabled = 1) AS app_enabled,
  (m.pin_hash IS NOT NULL) AS enrolled,
  UNIX_TIMESTAMP(a.last_seen_at) AS last_seen_ts,
  u.username AS linked_username`;

function termView(t) {
  const iso = (ts) => (ts === null || ts === undefined ? null : new Date(Number(ts) * 1000).toISOString());
  return {
    id: t.id, member_id: t.member_id, full_name: t.full_name, society_id: t.society_id,
    role: { code: t.role_code, name_en: t.role_name_en, name_si: t.role_name_si },
    starts_on: t.starts_day, ends_on: t.ends_day, area: t.area || null, note: t.note || null,
    assigned_by_name: t.assigned_by_name || null, assigned_at: t.assigned_at,
    ended_at: t.ended_at || null, ended_by_name: t.ended_by_name || null, end_reason: t.end_reason || null,
    active: t.ended_at === null,
    member_active: Number(t.member_active) === 1, app_enabled: Number(t.app_enabled) === 1,
    enrolled: Number(t.enrolled) === 1, last_seen_at: iso(t.last_seen_ts),
    linked_username: t.linked_username || null
  };
}

async function listTerms(runner = getPool(), { ended = false, memberId = null } = {}) {
  const where = [];
  const params = [];
  if (!ended) where.push('mr.ended_at IS NULL');
  if (memberId) { where.push('mr.member_id = ?'); params.push(memberId); }
  const [rows] = await runner.query(
    `SELECT ${TERM_FIELDS}
       FROM member_roles mr JOIN roles r ON r.id = mr.role_id JOIN members m ON m.id = mr.member_id
       LEFT JOIN member_app_activity a ON a.member_id = m.id
       LEFT JOIN users u ON u.member_id = m.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY (mr.ended_at IS NULL) DESC, r.sort, m.full_name, mr.id DESC
      LIMIT 1000`,
    params
  );
  return rows.map(termView);
}

async function getTerm(conn, id, lock = false) {
  const [[t]] = await conn.query(
    `SELECT mr.*, r.code AS role_code, r.name_en AS role_name_en FROM member_roles mr JOIN roles r ON r.id = mr.role_id WHERE mr.id = ?${lock ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return t || null;
}

// Bring the two older mechanisms in line with this member's active terms
async function syncLegacy(conn, memberId, actor) {
  const [active] = await conn.query(
    `SELECT r.code FROM member_roles mr JOIN roles r ON r.id = mr.role_id
      WHERE mr.member_id = ? AND mr.ended_at IS NULL`, [memberId]
  );
  const codes = new Set(active.map((a) => a.code));

  // Attendance staff ⇔ an active Attendance helper term
  const [[m]] = await conn.query('SELECT app_staff_attendance FROM members WHERE id = ?', [memberId]);
  if (m) {
    const want = codes.has('attendance_helper') ? 1 : 0;
    if (Number(m.app_staff_attendance) !== want) {
      if (want) {
        await conn.query('UPDATE members SET app_staff_attendance = 1, app_staff_granted_at = NOW(), app_staff_granted_by = ? WHERE id = ?', [actor?.userId ?? null, memberId]);
      } else {
        await conn.query('UPDATE members SET app_staff_attendance = 0, app_staff_granted_at = NULL, app_staff_granted_by = NULL WHERE id = ?', [memberId]);
      }
      await conn.query(
        'INSERT INTO member_staff_events (member_id, action, by_user_id, by_name, reason) VALUES (?, ?, ?, ?, ?)',
        [memberId, want ? 'grant' : 'revoke', actor?.userId ?? null, actor?.name ?? null, 'officer_role']
      );
    }
  }

  // Society Position of the linked office user ⇔ the position roles
  const [[u]] = await conn.query('SELECT id, society_position FROM users WHERE member_id = ? FOR UPDATE', [memberId]);
  if (u) {
    const want = POSITION_ORDER.find((p) => codes.has(POSITION_ROLES[p])) || null;
    if ((u.society_position || null) !== want) {
      if (want === 'secretary') {
        // One Secretary per society (users.secretary_slot is UNIQUE)
        const [others] = await conn.query("SELECT id FROM users WHERE secretary_slot = 1 AND id <> ? FOR UPDATE", [u.id]);
        for (const o of others) {
          await conn.query('UPDATE users SET society_position = NULL WHERE id = ?', [o.id]);
          await conn.query(
            'INSERT INTO officer_events (user_id, field, before_value, after_value, by_user_id, by_name) VALUES (?, ?, ?, ?, ?, ?)',
            [o.id, 'society_position', 'secretary', null, actor?.userId ?? null, actor?.name ?? null]
          );
        }
      }
      await conn.query('UPDATE users SET society_position = ? WHERE id = ?', [want, u.id]);
      await conn.query(
        'INSERT INTO officer_events (user_id, field, before_value, after_value, by_user_id, by_name) VALUES (?, ?, ?, ?, ?, ?)',
        [u.id, 'society_position', u.society_position || null, want, actor?.userId ?? null, actor?.name ?? null]
      );
    }
  }
}

async function endTermRow(conn, term, { endsOn, reason, actor }) {
  await conn.query(
    'UPDATE member_roles SET ended_at = NOW(), ends_on = ?, ended_by_name = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL',
    [endsOn, actor?.name ?? null, reason ? String(reason).slice(0, 255) : null, term.id]
  );
  await logAction(conn, {
    memberId: term.member_id, userId: actor?.userId, actorName: actor?.name, roleCodes: term.role_code,
    action: 'role_end', refTable: 'member_roles', refId: term.id, detail: reason || null
  });
}

// Give a member a role. body: { member_id, role, starts_on?, area?, note?, replace? }
async function assignRole(conn, body, actor) {
  const memberId = Number(body.member_id);
  if (!Number.isInteger(memberId) || memberId <= 0) throw fail(400, 'UNKNOWN_MEMBER', 'Choose a member');
  const role = await roleByCode(conn, body.role);
  const today = societyToday();
  const startsOn = readDate(body.starts_on, today, 'INVALID_DATE');
  if (startsOn > today) throw fail(400, 'START_IN_FUTURE', 'A role starts today or on an earlier date');

  const [[m]] = await conn.query(
    'SELECT id, full_name, is_active, app_enabled, pin_hash FROM members WHERE id = ? FOR UPDATE', [memberId]
  );
  if (!m) throw fail(400, 'UNKNOWN_MEMBER', 'That member does not exist');
  if (!(m.is_active === null || Number(m.is_active) === 1)) throw fail(400, 'MEMBER_INACTIVE', 'An inactive member cannot hold a role');
  if (!(m.app_enabled === null || Number(m.app_enabled) === 1)) throw fail(400, 'APP_DISABLED', 'Enable mobile app access for this member first');

  const [[dup]] = await conn.query(
    'SELECT id FROM member_roles WHERE member_id = ? AND role_id = ? AND ended_at IS NULL', [memberId, role.id]
  );
  if (dup) throw fail(409, 'ALREADY_HOLDS', `${m.full_name} is already ${role.name_en}`);

  // Max holders: a full role can be handed over, ending the earliest term
  const ended = [];
  if (role.max_holders !== null) {
    const [holders] = await conn.query(
      `SELECT mr.id, mr.member_id, m.full_name, m.society_id, DATE_FORMAT(mr.starts_on, '%Y-%m-%d') AS starts_on
         FROM member_roles mr JOIN members m ON m.id = mr.member_id
        WHERE mr.role_id = ? AND mr.ended_at IS NULL ORDER BY mr.starts_on, mr.id FOR UPDATE`,
      [role.id]
    );
    const over = holders.length - Number(role.max_holders) + 1;
    if (over > 0) {
      if (body.replace !== true) {
        throw fail(409, 'ROLE_FULL', `${role.name_en} is held by ${holders.map((h) => h.full_name).join(', ')}`, {
          current: holders.map((h) => ({ term_id: h.id, member_id: h.member_id, full_name: h.full_name, society_id: h.society_id, starts_on: h.starts_on }))
        });
      }
      for (const h of holders.slice(0, over)) {
        await endTermRow(conn, { id: h.id, member_id: h.member_id, role_code: role.code },
          { endsOn: startsOn, reason: `Handed over to ${m.full_name}`, actor });
        ended.push(h.member_id);
      }
    }
  }

  const [res] = await conn.query(
    `INSERT INTO member_roles (member_id, role_id, starts_on, area, note, assigned_by_user_id, assigned_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [memberId, role.id, startsOn, body.area ? String(body.area).trim().slice(0, 80) || null : null,
      body.note ? String(body.note).trim().slice(0, 255) || null : null, actor?.userId ?? null, actor?.name ?? null]
  );
  await logAction(conn, {
    memberId, userId: actor?.userId, actorName: actor?.name, roleCodes: role.code,
    action: 'role_assign', refTable: 'member_roles', refId: res.insertId, detail: body.note || null
  });
  for (const id of ended) await syncLegacy(conn, id, actor);
  await syncLegacy(conn, memberId, actor);

  return {
    termId: res.insertId,
    replaced: ended,
    neverSignedIn: !m.pin_hash,
    push: { memberId, role }
  };
}

// End a term. body: { ends_on?, reason? }
async function endRole(conn, termId, body, actor) {
  const term = await getTerm(conn, termId, true);
  if (!term) throw fail(404, 'NOT_FOUND', 'No such role term');
  if (term.ended_at) throw fail(409, 'ALREADY_ENDED', 'This role has already ended');
  const today = societyToday();
  const endsOn = readDate(body && body.ends_on, today, 'INVALID_DATE');
  const start = term.starts_on instanceof Date ? term.starts_on.toISOString().slice(0, 10) : String(term.starts_on).slice(0, 10);
  if (endsOn > today) throw fail(400, 'END_IN_FUTURE', 'A role ends today or on an earlier date');
  if (endsOn < start) throw fail(400, 'END_BEFORE_START', 'The end date is before the start date');
  await endTermRow(conn, term, { endsOn, reason: body && body.reason, actor });
  await syncLegacy(conn, term.member_id, actor);
  return { memberId: term.member_id };
}

// Make sure a member does / does not hold a role, from an older screen
// (attendance-staff switch, Users dialog). Never pushes, never replaces.
async function ensureRole(conn, memberId, code, want, actor, reason) {
  const [[role]] = await conn.query('SELECT id, code FROM roles WHERE code = ?', [code]);
  if (!role) return;
  const [[term]] = await conn.query(
    'SELECT id FROM member_roles WHERE member_id = ? AND role_id = ? AND ended_at IS NULL', [memberId, role.id]
  );
  if (want && !term) {
    const [res] = await conn.query(
      'INSERT INTO member_roles (member_id, role_id, starts_on, assigned_by_user_id, assigned_by_name, note) VALUES (?, ?, ?, ?, ?, ?)',
      [memberId, role.id, societyToday(), actor?.userId ?? null, actor?.name ?? null, reason || null]
    );
    await logAction(conn, { memberId, userId: actor?.userId, actorName: actor?.name, roleCodes: code, action: 'role_assign', refTable: 'member_roles', refId: res.insertId, detail: reason || null });
  } else if (!want && term) {
    await endTermRow(conn, { id: term.id, member_id: memberId, role_code: code }, { endsOn: societyToday(), reason, actor });
  }
}

// The Users dialog changed a user's Society Position or linked member:
// mirror it onto the members' terms (§2, both places stay in step).
async function syncFromUser(conn, before, after, actor) {
  const b = { pos: before.society_position || null, member: before.member_id ?? null, active: before.is_active !== 0 };
  const a = { pos: after.society_position || null, member: after.member_id ?? null, active: after.is_active !== 0 };
  if (b.pos === a.pos && b.member === a.member) return;
  if (b.pos && b.member) await ensureRole(conn, b.member, POSITION_ROLES[b.pos], false, actor, 'Society Position changed in Users');
  if (a.pos && a.member) {
    const [[role]] = await conn.query('SELECT id, max_holders FROM roles WHERE code = ?', [POSITION_ROLES[a.pos]]);
    if (role && role.max_holders !== null) {
      // The Users dialog has already decided who holds the post: end the others
      const [others] = await conn.query(
        'SELECT id, member_id FROM member_roles WHERE role_id = ? AND ended_at IS NULL AND member_id <> ? ORDER BY starts_on, id',
        [role.id, a.member]
      );
      const over = others.length - Number(role.max_holders) + 1;
      for (const o of others.slice(0, Math.max(0, over))) {
        await endTermRow(conn, { id: o.id, member_id: o.member_id, role_code: POSITION_ROLES[a.pos] }, { endsOn: societyToday(), reason: 'Society Position given to another user', actor });
        await syncLegacy(conn, o.member_id, actor);
      }
    }
    await ensureRole(conn, a.member, POSITION_ROLES[a.pos], true, actor, 'Society Position set in Users');
  }
}

async function setRolePermissions(conn, code, list, actor) {
  const role = await roleByCode(conn, code);
  if (!Array.isArray(list)) throw fail(400, 'INVALID_PERMISSIONS', 'permissions must be a list');
  const want = [...new Set(list.map(String))];
  const unknown = want.filter((p) => !CATALOGUE[p]);
  if (unknown.length) throw fail(400, 'UNKNOWN_PERMISSION', `Unknown permission: ${unknown.join(', ')}`);
  const [cur] = await conn.query('SELECT permission FROM role_permissions WHERE role_id = ? FOR UPDATE', [role.id]);
  const have = new Set(cur.map((c) => c.permission));
  const add = want.filter((p) => !have.has(p));
  const remove = [...have].filter((p) => !want.includes(p));
  if (!add.length && !remove.length) return { changed: false };
  if (remove.length) await conn.query('DELETE FROM role_permissions WHERE role_id = ? AND permission IN (?)', [role.id, remove]);
  for (const p of add) await conn.query('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)', [role.id, p]);
  await logAction(conn, {
    userId: actor?.userId, actorName: actor?.name, roleCodes: role.code, action: 'role_permissions',
    refTable: 'roles', refId: role.id,
    detail: [add.length ? `+${add.join(' +')}` : '', remove.length ? `-${remove.join(' -')}` : ''].filter(Boolean).join(' ')
  });
  return { changed: true, added: add, removed: remove };
}

function defaultPermissions(code) {
  const r = BUILTIN_ROLES.find((x) => x.code === code);
  return r ? r.perms.slice() : null;
}

// "You are now the Treasurer of <society>" — after commit, never undoes it
async function notifyRole(pool, tenant, memberId, role) {
  try {
    const [[row]] = await pool.query("SELECT `value` FROM settings WHERE `key` = 'society_name'");
    const society = row && row.value ? row.value : 'eSamithi';
    await sendPushToMembers(pool, [memberId], {
      title: `ඔබ දැන් ${role.name_si} · You are now ${role.name_en}`,
      body: `${society}: ඔබගේ නිලධාරී මෙවලම් යෙදුමේ ඇත · Your officer tools are in the app`,
      data: { type: 'officer_role', role: role.code, sam: tenant }
    });
  } catch (err) {
    console.error('[roles] role push skipped:', err.message);
  }
}

module.exports = {
  listRoles,
  listTerms,
  assignRole,
  endRole,
  ensureRole,
  syncFromUser,
  syncLegacy,
  setRolePermissions,
  defaultPermissions,
  notifyRole,
  logAction
};
