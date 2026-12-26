const express = require('express');
const { getPool } = require('../db');
const { memberAuthMiddleware } = require('../middleware/memberAuth');
const { requireOfficer } = require('../lib/permissions');
const { isAppAttendanceEnabled, societyToday, parseCardPayload } = require('../lib/attendance');
const { isMigrationMode } = require('../lib/settings');
const { syncLoan, getRates } = require('../lib/loanAccrual');
const { getLoanView } = require('../lib/memberQueries');
const { monthlyReport, annualReport, arrearsReport } = require('../lib/reports');
const { logAction } = require('../lib/roles');

// /api/v1/me/officer — the member app's Officer hub
// (docs/OFFICER-ROLES-REQUIREMENTS.md §6.2, §8.5). Every route needs a member
// token and an officer role, both read from the database on every request.
const router = express.Router();
router.use(memberAuthMiddleware);

// GET /me/officer — who I am as an officer, what I may do, what needs me
router.get('/', requireOfficer(null), async (req, res, next) => {
  try {
    const pool = getPool();
    const ctx = req.officer;
    const needs = [];
    const today = {};

    // Attendance: events open for phone marking today
    if (ctx.permissions.has('attendance.mark') && (await isAppAttendanceEnabled(pool))) {
      const [[row]] = await pool.query(
        "SELECT COUNT(*) AS n FROM society_events WHERE DATE_FORMAT(event_date, '%Y-%m-%d') = ?", [societyToday()]
      );
      today.events_today = Number(row.n);
    } else {
      // The scanner is switched off for the society: don't offer it
      ctx.permissions.delete('attendance.mark');
    }

    res.json({
      roles: ctx.roles.map((r) => ({ code: r.code, name_en: r.name_en, name_si: r.name_si })),
      permissions: [...ctx.permissions],
      enabled: ctx.enabled,
      needs,
      today
    });
  } catch (err) { next(err); }
});

// ── Read-only officer views (release O2, OFFICER-ROLES §6.3, §6.7, §6.11) ──
// Never the NIC. A phone number only with members.contact; money figures only
// with members.money. Each list carries what this officer may see, so the app
// never has to guess.

const notFound = (message) => Object.assign(new Error(message), { statusCode: 404 });
const toInt = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
const money = (n) => Number(n || 0);

// Bring running loans up to date (interest and fines to today) before showing
// them, as the office list and the member's own screens do
async function bringUpToDate(loanIds) {
  if (!loanIds.length) return;
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const rates = await getRates(conn);
    for (const id of loanIds) await syncLoan(conn, id, rates);
    await conn.commit();
  } catch (err) { await conn.rollback().catch(() => {}); throw err; } finally { conn.release(); }
}

// The membership-fee check the office arrears report uses; null while the
// society is still entering its history (migration mode)
async function feeCheckLive(pool) { return !(await isMigrationMode(pool)); }

const FEE_PAID_SQL = `EXISTS (SELECT 1 FROM income_ledger il JOIN income_types it ON it.id = il.income_type_id
  WHERE il.member_id = m.id AND il.status = 'Active' AND it.code = 'membership_fee')`;

// GET /me/officer/members?q=&filter=all|arrears&offset=&limit= — the directory
router.get('/members', requireOfficer('members.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const can = { contact: req.officer.permissions.has('members.contact'), money: req.officer.permissions.has('members.money') };
    const q = String(req.query.q || '').trim().slice(0, 80);
    const limit = Math.min(toInt(req.query.limit, 30) || 30, 100);
    const offset = toInt(req.query.offset, 0);
    const live = can.money ? await feeCheckLive(pool) : false;
    const where = ['(m.is_active = 1 OR m.is_active IS NULL)'];
    const params = [];
    if (q) { where.push('(m.full_name LIKE ? OR m.society_id LIKE ?)'); params.push(`%${q}%`, `${q}%`); }
    if (req.query.filter === 'arrears') {
      if (!can.money) throw Object.assign(new Error('You may not see who is in arrears'), { statusCode: 403, code: 'NOT_PERMITTED' });
      where.push(`(EXISTS (SELECT 1 FROM loans lo WHERE lo.member_id = m.id AND lo.status = 'Overdue')${live ? ` OR NOT ${FEE_PAID_SQL}` : ''})`);
    }
    const [rows] = await pool.query(
      `SELECT m.id, m.society_id, m.full_name, m.phone,
              (SELECT COALESCE(SUM(principal_owed + interest_owed + fines_owed), 0) FROM loans lo WHERE lo.member_id = m.id AND lo.status IN ('Active', 'Overdue')) AS owed,
              EXISTS (SELECT 1 FROM loans lo WHERE lo.member_id = m.id AND lo.status = 'Overdue') AS overdue,
              ${FEE_PAID_SQL} AS fee_paid
       FROM members m WHERE ${where.join(' AND ')}
       ORDER BY m.full_name ASC, m.id ASC LIMIT ? OFFSET ?`,
      [...params, limit + 1, offset]
    );
    const more = rows.length > limit;
    res.json({
      can,
      members: rows.slice(0, limit).map((r) => ({
        id: r.id,
        society_id: r.society_id,
        full_name: r.full_name,
        ...(can.contact ? { phone: r.phone || null } : {}),
        ...(can.money ? { owed: money(r.owed), overdue: Number(r.overdue) === 1, fee_paid: live ? Number(r.fee_paid) === 1 : null } : {})
      })),
      next_offset: more ? offset + limit : null
    });
  } catch (err) { next(err); }
});

// GET /me/officer/members/by-card?code= — the membership card QR carries the society ID
router.get('/members/by-card', requireOfficer('members.view'), async (req, res, next) => {
  try {
    const code = parseCardPayload(req.query.code);
    if (!code) throw Object.assign(new Error('This is not a membership card'), { statusCode: 400, code: 'NOT_A_CARD' });
    const [[m]] = await getPool().query('SELECT id FROM members WHERE society_id = ?', [code]);
    if (!m) throw notFound('No member has this card');
    res.json({ id: m.id });
  } catch (err) { next(err); }
});

// GET /me/officer/members/:id — the member sheet
router.get('/members/:id(\\d+)', requireOfficer('members.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const id = parseInt(req.params.id, 10);
    const can = {
      contact: req.officer.permissions.has('members.contact'),
      money: req.officer.permissions.has('members.money'),
      loans: req.officer.permissions.has('loans.view')
    };
    const [[m]] = await pool.query(
      "SELECT id, society_id, full_name, phone, DATE_FORMAT(date_of_joining, '%Y-%m-%d') AS date_of_joining, is_active FROM members WHERE id = ?",
      [id]
    );
    if (!m) throw notFound('Member not found');
    const out = {
      can,
      id: m.id,
      society_id: m.society_id,
      full_name: m.full_name,
      date_of_joining: m.date_of_joining,
      is_active: m.is_active === null ? true : Number(m.is_active) === 1,
      ...(can.contact ? { phone: m.phone || null } : {})
    };
    if (can.money) {
      const [running] = await pool.query("SELECT id FROM loans WHERE member_id = ? AND status IN ('Active', 'Overdue')", [id]);
      await bringUpToDate(running.map((l) => l.id));
      const [loans] = await pool.query(
        `SELECT id, status, principal_amount, principal_owed, interest_owed, fines_owed, DATE_FORMAT(date_issued, '%Y-%m-%d') AS date_issued
         FROM loans WHERE member_id = ? AND status IN ('Active', 'Overdue') ORDER BY date_issued DESC, id DESC`,
        [id]
      );
      // Income rows and loan repayments together. A repayment's interest and
      // fine parts also have income rows (with loan_id); those are left out,
      // so each payment shows once, at its full amount. Catch-up (opening)
      // repayments are included, as on the borrower's own loan screen.
      const [payments] = await pool.query(
        `SELECT * FROM (
           SELECT CONCAT('i', i.id) AS id, DATE_FORMAT(i.date, '%Y-%m-%d') AS date, i.amount, t.name AS type_name, t.code AS type_code, i.id AS sort_id
           FROM income_ledger i JOIN income_types t ON t.id = i.income_type_id
           WHERE i.member_id = ? AND i.status = 'Active' AND i.loan_id IS NULL
           UNION ALL
           SELECT CONCAT('l', lp.id), DATE_FORMAT(lp.date, '%Y-%m-%d'), lp.amount, 'Loan repayment', 'loan_repayment', lp.id
           FROM loan_payments lp JOIN loans l ON l.id = lp.loan_id
           WHERE l.member_id = ?
         ) x ORDER BY x.date DESC, x.sort_id DESC LIMIT 3`,
        [id, id]
      );
      let feePaid = null;
      if (await feeCheckLive(pool)) {
        const [[f]] = await pool.query(`SELECT ${FEE_PAID_SQL} AS paid FROM members m WHERE m.id = ?`, [id]);
        feePaid = Number(f.paid) === 1;
      }
      out.loans = loans.map((l) => ({
        id: l.id, status: l.status, date_issued: l.date_issued, principal_amount: money(l.principal_amount),
        principal_owed: money(l.principal_owed), interest_owed: money(l.interest_owed), fines_owed: money(l.fines_owed)
      }));
      out.membership_fee_paid = feePaid;
      out.last_payments = payments.map((r) => ({ id: r.id, date: r.date, amount: money(r.amount), type_name: r.type_name, type_code: r.type_code }));
    }
    res.json(out);
  } catch (err) { next(err); }
});

// GET /me/officer/loans?list=active|arrears|closed&offset=&limit=
router.get('/loans', requireOfficer('loans.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const list = ['active', 'arrears', 'closed'].includes(req.query.list) ? req.query.list : 'active';
    const limit = Math.min(toInt(req.query.limit, 50) || 50, 100);
    const offset = toInt(req.query.offset, 0);
    if (list !== 'closed') {
      const [running] = await pool.query("SELECT id FROM loans WHERE status IN ('Active', 'Overdue')");
      await bringUpToDate(running.map((l) => l.id));
    }
    const status = list === 'active' ? "l.status IN ('Active', 'Overdue')" : list === 'arrears' ? "l.status = 'Overdue'" : "l.status = 'Paid'";
    const order = list === 'closed' ? 'last_payment_date DESC, l.id DESC' : list === 'arrears' ? '(l.interest_owed + l.fines_owed) DESC, l.id ASC' : 'm.full_name ASC, l.id ASC';
    const [rows] = await pool.query(
      `SELECT l.id, l.status, l.principal_amount, l.principal_owed, l.interest_owed, l.fines_owed,
              DATE_FORMAT(l.date_issued, '%Y-%m-%d') AS date_issued, m.full_name AS member_name, m.society_id,
              (SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') FROM loan_payments WHERE loan_id = l.id) AS last_payment_date
       FROM loans l JOIN members m ON m.id = l.member_id
       WHERE ${status} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [limit + 1, offset]
    );
    const [[totals]] = await pool.query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(principal_owed + interest_owed + fines_owed), 0) AS owed FROM loans l WHERE ${status}`
    );
    res.json({
      list,
      count: Number(totals.n),
      total_owed: money(totals.owed),
      loans: rows.slice(0, limit).map((l) => ({
        ...l,
        principal_amount: money(l.principal_amount),
        principal_owed: money(l.principal_owed),
        interest_owed: money(l.interest_owed),
        fines_owed: money(l.fines_owed)
      })),
      next_offset: rows.length > limit ? offset + limit : null
    });
  } catch (err) { next(err); }
});

// GET /me/officer/loans/:id — the same view the member has of their loan
router.get('/loans/:id(\\d+)', requireOfficer('loans.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const id = parseInt(req.params.id, 10);
    const [[own]] = await pool.query(
      'SELECT l.status, m.full_name AS member_name, m.society_id, m.id AS member_id FROM loans l JOIN members m ON m.id = l.member_id WHERE l.id = ?',
      [id]
    );
    if (!own) throw notFound('Loan not found');
    if (own.status === 'Active' || own.status === 'Overdue') await bringUpToDate([id]);
    res.json({ ...(await getLoanView(pool, id)), member_name: own.member_name, society_id: own.society_id, member_id: own.member_id });
  } catch (err) { next(err); }
});

// GET /me/officer/money — the society money dashboard, from the office's own queries
router.get('/money', requireOfficer('money.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const [wallets] = await pool.query('SELECT id, name, wallet_type, balance FROM wallets WHERE is_active = 1 ORDER BY name ASC');
    const [[fd]] = await pool.query(
      "SELECT COUNT(*) AS n, IFNULL(SUM(principal), 0) AS total, DATE_FORMAT(MIN(maturity_date), '%Y-%m-%d') AS next_maturity FROM fixed_deposits WHERE status = 'Active'"
    );
    // This month and the five before it, in Sri Lanka time
    const [y, mo] = societyToday().split('-').map(Number);
    const months = [];
    for (let k = 5; k >= 0; k--) {
      const d = new Date(Date.UTC(y, mo - 1 - k, 1));
      const r = await monthlyReport(pool, { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 });
      months.push({ year: r.year, month: r.month, income: r.totals.income, expenses: r.totals.expenses, net: r.totals.net });
    }
    const arrears = await arrearsReport(pool);
    const p = req.officer.permissions;
    res.json({
      wallets: wallets.map((w) => ({ id: w.id, name: w.name, wallet_type: w.wallet_type, balance: money(w.balance) })),
      cash_total: wallets.reduce((s, w) => s + money(w.balance), 0),
      this_month: months[months.length - 1],
      months,
      fixed_deposits: { count: Number(fd.n), total: money(fd.total), next_maturity: fd.next_maturity },
      arrears: {
        overdue_loans: arrears.overdueLoans.length,
        overdue_owed: arrears.overdueLoans.reduce((s, l) => s + l.principal_owed + l.interest_owed + l.fines_owed, 0),
        members_without_fee: arrears.membersWithoutFee ? arrears.membersWithoutFee.length : null,
        can_open: p.has('loans.view') || p.has('members.money')
      }
    });
  } catch (err) { next(err); }
});

// GET /me/officer/reports/:name?year=&month= — monthly, annual, arrears
router.get('/reports/:name', requireOfficer('reports.view'), async (req, res, next) => {
  try {
    const pool = getPool();
    const name = req.params.name;
    if (name === 'monthly') return res.json(await monthlyReport(pool, req.query));
    if (name === 'annual') return res.json(await annualReport(pool, req.query));
    if (name !== 'arrears') throw notFound('No such report');
    const r = await arrearsReport(pool);
    // The paper book page is for the office only
    r.overdueLoans = r.overdueLoans.map(({ ledger_page, ...rest }) => rest);
    // Phone numbers only for officers who may call members
    if (!req.officer.permissions.has('members.contact')) {
      r.overdueLoans = r.overdueLoans.map(({ phone, ...rest }) => rest);
      if (r.membersWithoutFee) r.membersWithoutFee = r.membersWithoutFee.map(({ phone, ...rest }) => rest);
    }
    res.json(r);
  } catch (err) { next(err); }
});

// GET /me/officer/puruka?list=reported|removed — posts members reported, and
// posts taken down. Reporters stay anonymous on the phone (the office sees names).
router.get('/puruka', requireOfficer('puruka.moderate'), async (req, res, next) => {
  try {
    const removed = req.query.list === 'removed';
    const [rows] = await getPool().query(
      `SELECT p.id, p.title, p.price, p.status, p.report_count, p.created_at,
              m.full_name AS seller_name, m.society_id AS seller_society_id,
              (SELECT GROUP_CONCAT(COALESCE(NULLIF(TRIM(r.reason), ''), '-') ORDER BY r.id SEPARATOR '\n')
                 FROM puruka_reports r WHERE r.post_id = p.id) AS reasons
         FROM puruka_posts p JOIN members m ON m.id = p.member_id
        WHERE ${removed ? "p.status = 'Removed'" : "p.status IN ('Active','Sold') AND p.report_count > 0"}
        ORDER BY ${removed ? '' : 'p.report_count DESC,'} p.id DESC
        LIMIT 200`
    );
    res.json({
      posts: rows.map((r) => ({
        id: Number(r.id),
        title: r.title,
        price: r.price === null ? null : Number(r.price),
        status: r.status,
        report_count: Number(r.report_count) || 0,
        reasons: r.reasons ? String(r.reasons).split('\n').filter((x) => x !== '-') : [],
        seller_name: r.seller_name,
        seller_society_id: r.seller_society_id,
        created_at: r.created_at
      }))
    });
  } catch (err) { next(err); }
});

// POST /me/officer/puruka/:id/remove and /restore — hide a post from the
// marketplace, or bring it back. Logged in the officer's activity.
for (const [verb, from, to, action] of [
  ['remove', "('Active','Sold')", 'Removed', 'puruka_remove'],
  ['restore', "('Removed')", 'Active', 'puruka_restore']
]) {
  router.post(`/puruka/:id(\\d+)/${verb}`, requireOfficer('puruka.moderate'), async (req, res, next) => {
    try {
      const pool = getPool();
      const id = Number(req.params.id);
      const [[post]] = await pool.query('SELECT id, title, status FROM puruka_posts WHERE id = ?', [id]);
      if (!post) throw notFound('Post not found');
      if (post.status === to) return res.json({ success: true, status: to, unchanged: true });
      const [result] = await pool.query(
        `UPDATE puruka_posts SET status = ? WHERE id = ? AND status IN ${from}`, [to, id]
      );
      if (result.affectedRows === 0) {
        throw Object.assign(new Error('This post cannot be changed now'), { statusCode: 409, code: 'PURUKA_STATE' });
      }
      const [[me]] = await pool.query('SELECT full_name FROM members WHERE id = ?', [req.member.id]);
      await logAction(pool, {
        memberId: req.member.id,
        actorName: me ? me.full_name : null,
        roleCodes: req.officer.roles.map((r) => r.code).join(',').slice(0, 100) || null,
        permission: 'puruka.moderate',
        action,
        refTable: 'puruka_posts',
        refId: id,
        detail: post.title,
        ip: req.ip
      });
      res.json({ success: true, status: to });
    } catch (err) { next(err); }
  });
}

// GET /me/officer/activity — what I did from the phone, and the role changes
// the office made for me, newest first
router.get('/activity', requireOfficer(null), async (req, res, next) => {
  try {
    const [rows] = await getPool().query(
      `SELECT a.id, a.action, a.role_codes, a.amount, a.detail, a.actor_name, a.user_id, a.created_at,
              r.name_en AS role_en, r.name_si AS role_si
       FROM officer_actions a LEFT JOIN roles r ON r.code = a.role_codes
       WHERE a.member_id = ? ORDER BY a.id DESC LIMIT 100`,
      [req.member.id]
    );
    res.json({
      actions: rows.map((r) => ({
        id: Number(r.id),
        action: r.action,
        role: r.role_codes,
        role_name: r.role_en ? { en: r.role_en, si: r.role_si } : null,
        amount: r.amount == null ? null : money(r.amount),
        detail: r.detail,
        by_office: r.user_id != null,
        by_name: r.user_id != null ? r.actor_name : null,
        at: r.created_at
      }))
    });
  } catch (err) { next(err); }
});

module.exports = router;
