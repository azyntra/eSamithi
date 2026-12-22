const express = require('express');
const { getPool } = require('../db');
const { authMiddleware, requireAdmin } = require('../middleware/auth');
const roles = require('../lib/roles');
const { CATALOGUE, officerAppEnabled } = require('../lib/permissions');

// /api/v1/officers — the office's view of officer roles
// (docs/OFFICER-ROLES-REQUIREMENTS.md §5). Every staff role reads; only
// Administrators assign or end roles, change a role's permissions or turn the
// society's Officer tools switch on and off. View-only accounts are refused
// every write by authMiddleware already.
const router = express.Router();
router.use(authMiddleware);

async function actorOf(req, runner) {
  const [[me]] = await runner.query('SELECT full_name, username FROM users WHERE id = ?', [req.user.id]);
  return { userId: req.user.id, name: me ? (me.full_name || me.username) : req.user.username || null };
}

// ROLE_FULL carries who holds the role, so the office can confirm the
// handover by name; the global handler only echoes error + code.
function sendError(res, next, err) {
  if (err && err.code === 'ROLE_FULL') {
    return res.status(409).json({ error: err.message, code: err.code, current: err.current || [] });
  }
  return next(err);
}

async function inTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally { conn.release(); }
}

// GET /officers?ended=1 — current officers (and ended terms), the switch
router.get('/', async (req, res, next) => {
  try {
    const pool = getPool();
    const terms = await roles.listTerms(pool, { ended: req.query.ended === '1' });
    res.json({ enabled: await officerAppEnabled(pool), terms });
  } catch (err) { next(err); }
});

// GET /officers/member/:memberId — one member's terms, current and past
router.get('/member/:memberId(\\d+)', async (req, res, next) => {
  try {
    res.json(await roles.listTerms(getPool(), { ended: true, memberId: Number(req.params.memberId) }));
  } catch (err) { next(err); }
});

// GET /officers/roles — every role with its permissions and holder count
router.get('/roles', async (_req, res, next) => {
  try {
    res.json({ permissions: Object.entries(CATALOGUE).map(([key, v]) => ({ key, risk: v.risk })), roles: await roles.listRoles(getPool()) });
  } catch (err) { next(err); }
});

// GET /officers/activity — the officer activity log, newest first
router.get('/activity', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const [rows] = await getPool().query(
      `SELECT a.id, a.member_id, a.user_id, a.actor_name, a.role_codes, a.permission, a.action, a.ref_table, a.ref_id,
              a.amount, a.detail, a.created_at, m.full_name AS member_name, m.society_id
         FROM officer_actions a LEFT JOIN members m ON m.id = a.member_id
        ORDER BY a.id DESC LIMIT ?`,
      [limit]
    );
    res.json(rows);
  } catch (err) { next(err); }
});

// POST /officers — give a member a role. { member_id, role, starts_on?, area?, note?, replace? }
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const out = await inTransaction(async (conn) => roles.assignRole(conn, req.body || {}, await actorOf(req, conn)));
    roles.notifyRole(getPool(), req.tenant, out.push.memberId, out.push.role);
    res.json({ success: true, id: out.termId, replaced: out.replaced, never_signed_in: out.neverSignedIn });
  } catch (err) { sendError(res, next, err); }
});

// PATCH /officers/:id/end — end a term. { ends_on?, reason? }
router.patch('/:id(\\d+)/end', requireAdmin, async (req, res, next) => {
  try {
    await inTransaction(async (conn) => roles.endRole(conn, Number(req.params.id), req.body || {}, await actorOf(req, conn)));
    res.json({ success: true });
  } catch (err) { next(err); }
});

// PUT /officers/roles/:code/permissions — { permissions: [...] }
router.put('/roles/:code/permissions', requireAdmin, async (req, res, next) => {
  try {
    const out = await inTransaction(async (conn) =>
      roles.setRolePermissions(conn, req.params.code, (req.body || {}).permissions, await actorOf(req, conn)));
    res.json({ success: true, ...out });
  } catch (err) { next(err); }
});

// POST /officers/roles/:code/reset — back to the built-in defaults
router.post('/roles/:code/reset', requireAdmin, async (req, res, next) => {
  try {
    const defaults = roles.defaultPermissions(req.params.code);
    if (!defaults) return res.status(400).json({ error: 'This role has no built-in defaults', code: 'NO_DEFAULTS' });
    const out = await inTransaction(async (conn) => roles.setRolePermissions(conn, req.params.code, defaults, await actorOf(req, conn)));
    res.json({ success: true, ...out });
  } catch (err) { next(err); }
});

// PUT /officers/settings — { enabled: boolean }, the Officer tools switch
router.put('/settings', requireAdmin, async (req, res, next) => {
  try {
    const enabled = (req.body || {}).enabled;
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
    await inTransaction(async (conn) => {
      await conn.query("INSERT INTO settings (`key`, `value`) VALUES ('officer_app_enabled', ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)", [enabled ? '1' : '0']);
      const actor = await actorOf(req, conn);
      await roles.logAction(conn, { userId: actor.userId, actorName: actor.name, action: enabled ? 'officer_tools_on' : 'officer_tools_off' });
    });
    res.json({ success: true, enabled });
  } catch (err) { next(err); }
});

module.exports = router;
