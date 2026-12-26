// Read-only officer views (docs/OFFICER-ROLES-REQUIREMENTS.md, release O2):
// each view needs its permission, a phone number only with members.contact,
// money only with members.money, never a NIC, and every number the same as
// the office's own report. Skips without DB_HOST.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/officerViews.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('officer views DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');

const express = require('express');
const jwt = require('jsonwebtoken');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const { tenantMiddleware } = require('../middleware/tenant');
const { generateToken } = require('../middleware/auth');
const meRoutes = require('../routes/me.routes');
const officersRoutes = require('../routes/officers.routes');
const meOfficerRoutes = require('../routes/meOfficer.routes');
const reportsRoutes = require('../routes/reports.routes');
const dashboardRoutes = require('../routes/dashboard.routes');

const T = 'ci1';

// Pushes go nowhere in tests
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  if (String(url).includes('exp.host')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
  return realFetch(url, init);
};

let pool;
let server;
let base;
let adminToken;
let walletId;
let loanId;
let overdueLoanId;
const m = {};
const mt = {};

async function call(method, pathname, token, body) {
  const res = await realFetch(base + pathname, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const setSwitch = (on) => pool.query("UPDATE settings SET `value` = ? WHERE `key` = 'officer_app_enabled'", [on ? '1' : '0']);
const give = (who, role) => call('POST', '/officers', adminToken, { member_id: m[who], role });

async function cleanup() {
  const [ms] = await pool.query("SELECT id FROM members WHERE society_id LIKE 'OVW-%'");
  const ids = ms.map((r) => r.id);
  if (ids.length) {
    const [ls] = await pool.query('SELECT id FROM loans WHERE member_id IN (?)', [ids]);
    for (const l of ls) {
      await pool.query('DELETE FROM loan_payments WHERE loan_id = ?', [l.id]);
      await pool.query('DELETE FROM income_ledger WHERE loan_id = ?', [l.id]);
      await pool.query('DELETE FROM loan_guarantors WHERE loan_id = ?', [l.id]);
      await pool.query('DELETE FROM loans WHERE id = ?', [l.id]);
    }
    await pool.query('DELETE FROM income_ledger WHERE member_id IN (?)', [ids]);
    await pool.query('DELETE FROM officer_actions WHERE member_id IN (?)', [ids]);
    await pool.query('DELETE FROM puruka_reports WHERE member_id IN (?) OR post_id IN (SELECT id FROM puruka_posts WHERE member_id IN (?))', [ids, ids]);
    await pool.query('DELETE FROM puruka_posts WHERE member_id IN (?)', [ids]);
    await pool.query('DELETE FROM member_staff_events WHERE member_id IN (?)', [ids]);
    await pool.query('DELETE FROM members WHERE id IN (?)', [ids]);
  }
  await pool.query("DELETE FROM wallets WHERE name = 'OVW wallet'");
  await pool.query("DELETE FROM users WHERE username = 'ovw_admin'");
  await setSwitch(false);
}

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();
  await pool.query(`INSERT IGNORE INTO income_types (name, standard_amount, category_group, code, is_active)
                    VALUES ('Loan Interest', 0, 'Loans', 'loan_interest', 1), ('Loan Fine', 0, 'Loans', 'loan_fine', 1)`);

  const [u] = await pool.query("INSERT INTO users (username, password, full_name, role) VALUES ('ovw_admin', 'x', 'OVW Admin', 'admin')");
  adminToken = generateToken({ id: u.insertId, username: 'ovw_admin', role: 'admin' }, T);
  for (const [key, num, name] of [
    ['treasurer', 'OVW-001', 'Ovw Treasurer'], ['committee', 'OVW-002', 'Ovw Committee'],
    ['borrower', 'OVW-003', 'Ovw Borrower'], ['late', 'OVW-004', 'Ovw Late'], ['plain', 'OVW-005', 'Ovw Plain'],
    ['secretary', 'OVW-006', 'Ovw Secretary']
  ]) {
    const [r] = await pool.query(
      "INSERT INTO members (society_id, nic, full_name, phone, is_active, app_enabled, pin_hash) VALUES (?, ?, ?, ?, 1, 1, 'x')",
      [num, `OVWNIC${num.slice(-3)}V`, name, `07100000${num.slice(-2)}`]
    );
    m[key] = r.insertId;
    mt[key] = jwt.sign({ member_id: r.insertId, typ: 'member', sam: T }, process.env.JWT_SECRET, { expiresIn: '10m' });
  }
  const [w] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('OVW wallet', 'Cash', 0, 1)");
  walletId = w.insertId;
  const today = new Date().toISOString().slice(0, 10);
  const [l] = await pool.query(
    "INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status, last_accrual_date) VALUES (?, 5000000, 5000000, 0, 0, 'OVW loan', ?, 'Active', ?)",
    [m.borrower, today, today]
  );
  loanId = l.insertId;
  // An overdue loan, left as Defaulted-free 'Overdue' with fixed figures
  const [o] = await pool.query(
    "INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status, last_accrual_date) VALUES (?, 2000000, 1500000, 30000, 7500, 'OVW loan', ?, 'Overdue', ?)",
    [m.late, today, today]
  );
  overdueLoanId = o.insertId;

  const app = express();
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/officers', officersRoutes);
  app.use('/api/v1/me/officer', meOfficerRoutes);
  app.use('/api/v1/me', meRoutes);
  app.use('/api/v1/reports', reportsRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ error: err.message, code: err.code });
  });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${server.address().port}/api/v1`;
      resolve();
    });
  });

  await setSwitch(true);
  assert.strictEqual((await give('treasurer', 'treasurer')).status, 200);
  assert.strictEqual((await give('committee', 'committee')).status, 200);
  assert.strictEqual((await give('secretary', 'secretary')).status, 200);
});

test.after(async () => {
  await cleanup();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('each view needs its permission; a member without a role, or with the switch off, gets nothing', async () => {
  // Committee: members.view, money.view, reports.view, attendance.view — no loans.view
  assert.strictEqual((await call('GET', '/me/officer/members', mt.committee)).status, 200);
  assert.strictEqual((await call('GET', '/me/officer/money', mt.committee)).status, 200);
  assert.strictEqual((await call('GET', '/me/officer/loans', mt.committee)).status, 403);
  assert.strictEqual((await call('GET', `/me/officer/loans/${loanId}`, mt.committee)).status, 403);
  assert.strictEqual((await call('GET', '/me/officer/members', mt.plain)).status, 403);
  assert.strictEqual((await call('GET', '/me/officer/activity', mt.plain)).status, 403);

  await setSwitch(false);
  assert.strictEqual((await call('GET', '/me/officer/members', mt.treasurer)).status, 403);
  assert.strictEqual((await call('GET', '/me/officer/money', mt.treasurer)).status, 403);
  await setSwitch(true);
});

test('the directory: phone only with members.contact, money only with members.money, never a NIC', async () => {
  const t = await call('GET', '/me/officer/members?q=Ovw', mt.treasurer);
  assert.strictEqual(t.status, 200);
  assert.deepStrictEqual(t.body.can, { contact: true, money: true });
  const late = t.body.members.find((x) => x.id === m.late);
  assert.strictEqual(late.phone, '0710000004');
  assert.strictEqual(late.owed, 1537500);
  assert.strictEqual(late.overdue, true);
  assert.ok(!JSON.stringify(t.body).includes('OVWNIC'), 'no NIC in the directory');

  const c = await call('GET', '/me/officer/members?q=Ovw', mt.committee);
  assert.deepStrictEqual(c.body.can, { contact: false, money: false });
  const row = c.body.members.find((x) => x.id === m.late);
  assert.deepStrictEqual(Object.keys(row).sort(), ['full_name', 'id', 'society_id']);

  // Search by society ID, paging, and the arrears filter (money only)
  const byId = await call('GET', '/me/officer/members?q=OVW-00&limit=2', mt.treasurer);
  assert.strictEqual(byId.body.members.length, 2);
  assert.strictEqual(byId.body.next_offset, 2);
  const arrears = await call('GET', '/me/officer/members?q=Ovw&filter=arrears', mt.treasurer);
  assert.ok(arrears.body.members.some((x) => x.id === m.late));
  assert.ok(!arrears.body.members.some((x) => x.id === m.borrower && !x.overdue && x.fee_paid !== false));
  const refused = await call('GET', '/me/officer/members?filter=arrears', mt.committee);
  assert.deepStrictEqual([refused.status, refused.body.code], [403, 'NOT_PERMITTED']);
});

test('the member sheet and the card lookup', async () => {
  const t = await call('GET', `/me/officer/members/${m.borrower}`, mt.treasurer);
  assert.strictEqual(t.status, 200);
  assert.strictEqual(t.body.phone, '0710000003');
  assert.strictEqual(t.body.loans.length, 1);
  assert.strictEqual(t.body.loans[0].id, loanId);
  assert.deepStrictEqual(t.body.last_payments, []);
  // A repayment shows once, at its full amount, even with its interest part in the income ledger
  // (on a closed loan, which the loan engine leaves as it is)
  const [paid] = await pool.query("INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status) VALUES (?, 10000, 0, 0, 0, 'OVW loan', CURDATE(), 'Paid')", [m.borrower]);
  const [pay] = await pool.query("INSERT INTO loan_payments (loan_id, date, amount, principal_paid, interest_paid, fines_paid, wallet_id, in_opening) VALUES (?, CURDATE(), 15000, 10000, 5000, 0, ?, 0)", [paid.insertId, walletId]);
  const [[it]] = await pool.query("SELECT id FROM income_types WHERE code = 'loan_interest' LIMIT 1");
  await pool.query("INSERT INTO income_ledger (date, payer_type, member_id, income_type_id, amount, payment_method, wallet_id, loan_id, status) VALUES (CURDATE(), 'Member', ?, ?, 5000, 'Cash', ?, ?, 'Active')", [m.borrower, it.id, walletId, paid.insertId]);
  const again = await call('GET', `/me/officer/members/${m.borrower}`, mt.treasurer);
  assert.deepStrictEqual(again.body.last_payments.map((r) => [r.id, r.amount, r.type_code]), [[`l${pay.insertId}`, 15000, 'loan_repayment']]);
  assert.ok(!JSON.stringify(t.body).includes('OVWNIC'));

  const c = await call('GET', `/me/officer/members/${m.borrower}`, mt.committee);
  assert.strictEqual(c.body.phone, undefined);
  assert.strictEqual(c.body.loans, undefined);
  assert.strictEqual(c.body.last_payments, undefined);

  assert.deepStrictEqual((await call('GET', '/me/officer/members/by-card?code=OVW-003', mt.committee)).body, { id: m.borrower });
  assert.strictEqual((await call('GET', '/me/officer/members/by-card?code=OVW-999', mt.committee)).status, 404);
  const link = await call('GET', `/me/officer/members/by-card?code=${encodeURIComponent('https://example.com/x')}`, mt.committee);
  assert.deepStrictEqual([link.status, link.body.code], [400, 'NOT_A_CARD']);
  assert.strictEqual((await call('GET', '/me/officer/members/999999', mt.committee)).status, 404);
});

test('loans: the lists, and the detail is the same view the borrower has', async () => {
  const active = await call('GET', '/me/officer/loans?list=active', mt.treasurer);
  assert.strictEqual(active.status, 200);
  assert.ok(active.body.loans.some((l) => l.id === loanId));
  assert.ok(active.body.loans.some((l) => l.id === overdueLoanId));
  const arrears = await call('GET', '/me/officer/loans?list=arrears', mt.treasurer);
  assert.ok(arrears.body.loans.every((l) => l.status === 'Overdue'));
  assert.ok(arrears.body.loans.some((l) => l.id === overdueLoanId));
  assert.ok(!arrears.body.loans.some((l) => l.id === loanId));
  assert.ok(!JSON.stringify(active.body).includes('OVWNIC'));

  const officerView = await call('GET', `/me/officer/loans/${loanId}`, mt.treasurer);
  const ownView = await call('GET', `/me/loans/${loanId}`, mt.borrower);
  assert.strictEqual(officerView.status, 200);
  const { member_name, society_id, member_id, ...same } = officerView.body;
  assert.deepStrictEqual(same, ownView.body);
  assert.deepStrictEqual([member_name, society_id, member_id], ['Ovw Borrower', 'OVW-003', m.borrower]);
  assert.strictEqual((await call('GET', '/me/officer/loans/999999', mt.treasurer)).status, 404);
});

test('society money and reports give the office\'s own numbers', async () => {
  await pool.query('UPDATE wallets SET balance = 123400 WHERE id = ?', [walletId]);
  const money = await call('GET', '/me/officer/money', mt.treasurer);
  const dash = await call('GET', '/dashboard/stats', adminToken);
  assert.strictEqual(money.status, 200);
  assert.strictEqual(money.body.cash_total, dash.body.totalLiquid);
  assert.strictEqual(money.body.fixed_deposits.total, dash.body.totalFDs);
  assert.strictEqual(money.body.months.length, 6);
  assert.ok(money.body.wallets.some((w) => w.id === walletId && w.balance === 123400));
  const [y, mo] = [money.body.this_month.year, money.body.this_month.month];
  const office = await call('GET', `/reports/monthly?year=${y}&month=${mo}`, adminToken);
  assert.deepStrictEqual(
    { income: money.body.this_month.income, expenses: money.body.this_month.expenses, net: money.body.this_month.net },
    office.body.totals
  );
  assert.ok(money.body.arrears.overdue_loans >= 1);
  assert.strictEqual(money.body.arrears.can_open, true);

  for (const name of ['monthly', 'annual']) {
    const mine = await call('GET', `/me/officer/reports/${name}?year=${y}&month=${mo}`, mt.committee);
    const theirs = await call('GET', `/reports/${name}?year=${y}&month=${mo}`, adminToken);
    assert.deepStrictEqual(mine.body, theirs.body, `${name} report matches the office`);
  }
  // Arrears: the committee may not call members, so no phone numbers
  const cArrears = await call('GET', '/me/officer/reports/arrears', mt.committee);
  const late = cArrears.body.overdueLoans.find((l) => l.id === overdueLoanId);
  assert.ok(late);
  assert.strictEqual(late.phone, undefined);
  // The paper book page is for the office only
  assert.strictEqual('ledger_page' in late, false);
  const officeArrears = await call('GET', '/reports/arrears', adminToken);
  assert.strictEqual('ledger_page' in officeArrears.body.overdueLoans[0], true);
  assert.strictEqual(cArrears.body.overdueLoans.length, officeArrears.body.overdueLoans.length);
  assert.strictEqual((await call('GET', '/me/officer/reports/nope', mt.committee)).status, 404);
});

test('my activity lists the role the office gave me', async () => {
  const a = await call('GET', '/me/officer/activity', mt.treasurer);
  assert.strictEqual(a.status, 200);
  const given = a.body.actions.find((x) => x.action === 'role_assign');
  assert.ok(given);
  assert.deepStrictEqual([given.role, given.by_office, given.by_name], ['treasurer', true, 'OVW Admin']);
});

test('every member sees Society → Officers by role and name, once the switch is on', async () => {
  const on = await call('GET', '/me/society-officers', mt.plain);
  assert.strictEqual(on.status, 200);
  assert.strictEqual(on.body.enabled, true);
  const t = on.body.officers.find((o) => o.full_name === 'Ovw Treasurer');
  assert.deepStrictEqual(t.role.code, 'treasurer');
  assert.deepStrictEqual(Object.keys(t).sort(), ['full_name', 'role']);
  await setSwitch(false);
  assert.deepStrictEqual((await call('GET', '/me/society-officers', mt.plain)).body, { enabled: false, officers: [] });
  await setSwitch(true);
});

test('Puruka: the Secretary sees reported posts without reporter names, hides one and brings it back', async () => {
  let [[cat]] = await pool.query('SELECT id FROM puruka_categories ORDER BY id LIMIT 1');
  if (!cat) {
    const [c] = await pool.query("INSERT INTO puruka_categories (code, label_en, label_si, sort_order, is_active) VALUES ('ovw', 'OVW', 'OVW', 99, 1)");
    cat = { id: c.insertId };
  }
  const [p] = await pool.query(
    "INSERT INTO puruka_posts (member_id, category_id, title, price, status, report_count, expires_at) VALUES (?, ?, 'OVW rice cooker', 250000, 'Active', 2, DATE_ADD(CURDATE(), INTERVAL 30 DAY))",
    [m.plain, cat.id]
  );
  const postId = p.insertId;
  await pool.query("INSERT INTO puruka_reports (post_id, member_id, reason) VALUES (?, ?, 'Looks like a scam'), (?, ?, NULL)",
    [postId, m.borrower, postId, m.late]);

  // Only the Secretary's role carries puruka.moderate
  assert.strictEqual((await call('GET', '/me/officer/puruka', mt.treasurer)).status, 403);
  assert.strictEqual((await call('POST', `/me/officer/puruka/${postId}/remove`, mt.treasurer)).status, 403);

  const list = await call('GET', '/me/officer/puruka?list=reported', mt.secretary);
  assert.strictEqual(list.status, 200);
  const row = list.body.posts.find((x) => x.id === postId);
  assert.ok(row);
  assert.deepStrictEqual([row.report_count, row.reasons, row.seller_name], [2, ['Looks like a scam'], 'Ovw Plain']);
  assert.ok(!JSON.stringify(list.body).includes('Ovw Borrower'), 'reporters stay anonymous');

  assert.strictEqual((await call('POST', `/me/officer/puruka/${postId}/remove`, mt.secretary)).status, 200);
  assert.strictEqual((await call('POST', `/me/officer/puruka/${postId}/remove`, mt.secretary)).body.unchanged, true);
  assert.ok(!(await call('GET', '/me/officer/puruka', mt.secretary)).body.posts.some((x) => x.id === postId));
  assert.ok((await call('GET', '/me/officer/puruka?list=removed', mt.secretary)).body.posts.some((x) => x.id === postId));

  assert.strictEqual((await call('POST', `/me/officer/puruka/${postId}/restore`, mt.secretary)).status, 200);
  const [[after]] = await pool.query('SELECT status FROM puruka_posts WHERE id = ?', [postId]);
  assert.strictEqual(after.status, 'Active');
  assert.strictEqual((await call('POST', '/me/officer/puruka/99999999/remove', mt.secretary)).status, 404);

  const acts = (await call('GET', '/me/officer/activity', mt.secretary)).body.actions.filter((a) => a.action.startsWith('puruka_'));
  assert.deepStrictEqual(acts.map((a) => [a.action, a.detail]), [['puruka_restore', 'OVW rice cooker'], ['puruka_remove', 'OVW rice cooker']]);
});
