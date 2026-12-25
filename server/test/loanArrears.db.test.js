// GET /reports/loan-arrears (lib/loanArrears.js): who owes more than N months
// of loan interest, on a chosen day, without changing any stored figure.
// Skips itself when DB_HOST is not set.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/loanArrears.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('loan arrears DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');

const express = require('express');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const { tenantMiddleware } = require('../middleware/tenant');
const { generateToken } = require('../middleware/auth');
const { loanArrearsReport } = require('../lib/loanArrears');
const reportsRoutes = require('../routes/reports.routes');

const T = 'ci1';
const rs = (n) => n * 100;
const TODAY = '2026-12-25';
let pool;
let server;
let base;
let token;
let savedRates;
const loan = {};

async function cleanup() {
  await pool.query("DELETE p FROM loan_payments p JOIN loans l ON l.id = p.loan_id WHERE l.purpose = 'LAR loan'");
  await pool.query("DELETE g FROM loan_guarantors g JOIN loans l ON l.id = g.loan_id WHERE l.purpose = 'LAR loan'");
  await pool.query("DELETE FROM loans WHERE purpose = 'LAR loan'");
  await pool.query("DELETE FROM members WHERE society_id LIKE 'LAR-%'");
  await pool.query("DELETE FROM users WHERE username = 'lar_viewer'");
}

async function seed(key, { chargeDate, status = 'Active', interest = 0 }) {
  const [m] = await pool.query('INSERT INTO members (society_id, full_name, phone, is_active) VALUES (?, ?, ?, 1)', [`LAR-${key}`, `Lar ${key}`, '0700000000']);
  const [r] = await pool.query(
    `INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, ledger_page, date_issued, status, is_migrated,
                        last_accrual_date, accrual_day, opening_principal, opening_interest, opening_fines, opening_charge_date)
     VALUES (?, ?, ?, ?, 0, 'LAR loan', '42', '2024-01-10', ?, 1, ?, DAY(?), ?, ?, 0, ?)`,
    [m.insertId, rs(100000), rs(100000), interest, status, chargeDate, chargeDate, rs(100000), interest, chargeDate]
  );
  loan[key] = { id: r.insertId, member: m.insertId };
}

const mine = (report) => report.loans.filter((l) => String(l.society_id).startsWith('LAR-'));

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();
  [savedRates] = await pool.query("SELECT `key`, value FROM settings WHERE `key` IN ('monthly_interest_rate', 'late_fine_rate')");
  await pool.query("INSERT INTO settings (`key`, value) VALUES ('monthly_interest_rate', '2'), ('late_fine_rate', '5') ON DUPLICATE KEY UPDATE value = VALUES(value)");
  await seed('four', { chargeDate: '2026-08-10' }); // charged 10 Sep, Oct, Nov, Dec
  await seed('three', { chargeDate: '2026-08-27' }); // 27 Sep, Oct, Nov; the fourth on 27 Dec
  await seed('one', { chargeDate: '2026-11-01' });
  await seed('six', { chargeDate: '2026-08-05', interest: rs(4000) }); // two older months + four
  await seed('gone', { chargeDate: '2026-01-10', status: 'Defaulted', interest: rs(20000) });
  await pool.query('INSERT INTO loan_guarantors (loan_id, member_id) VALUES (?, ?)', [loan.four.id, loan.one.member]);

  const [u] = await pool.query("INSERT INTO users (username, password, full_name, role) VALUES ('lar_viewer', 'x', 'LAR viewer', 'viewer')");
  token = generateToken({ id: u.insertId, username: 'lar_viewer', role: 'viewer' }, T);
  const app = express();
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/reports', reportsRoutes);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ error: err.message }));
  await new Promise((resolve) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api/v1/reports/loan-arrears`; resolve(); }); });
});

test.after(async () => {
  await cleanup();
  for (const r of savedRates) await pool.query('UPDATE settings SET value = ? WHERE `key` = ?', [r.value, r.key]);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('more than 3 months: four unpaid charges in, three out, longest first', async () => {
  const r = await loanArrearsReport(pool, {}, { today: TODAY });
  assert.deepStrictEqual([r.months, r.as_of], [3, TODAY]);
  assert.deepStrictEqual(mine(r).map((l) => [l.society_id, l.months_unpaid, l.unpaid_since]), [['LAR-six', 6, '2026-07-05'], ['LAR-four', 4, '2026-09-10']]);
  const four = mine(r)[1];
  assert.deepStrictEqual([four.principal_owed, four.interest_owed, four.fines_owed, four.ledger_page, four.phone], [rs(100000), rs(8000), rs(600), '42', '0700000000']);
  assert.deepStrictEqual(four.guarantors.map((g) => g.society_id), ['LAR-one']);
  assert.ok(r.defaulted_loans >= 1);
});

test('on the meeting day the loan charged that day is in too, and nothing is saved', async () => {
  const before = (await pool.query("SELECT id, interest_owed, fines_owed, status, last_accrual_date FROM loans WHERE purpose = 'LAR loan' ORDER BY id"))[0];
  const r = await loanArrearsReport(pool, { as_of: '2026-12-27' }, { today: TODAY });
  assert.deepStrictEqual(mine(r).map((l) => l.society_id).sort(), ['LAR-four', 'LAR-six', 'LAR-three']);
  const after = (await pool.query("SELECT id, interest_owed, fines_owed, status, last_accrual_date FROM loans WHERE purpose = 'LAR loan' ORDER BY id"))[0];
  assert.deepStrictEqual(after, before);
});

test('the number of months can be changed', async () => {
  const names = async (months) => mine(await loanArrearsReport(pool, { months }, { today: TODAY })).map((l) => l.society_id);
  assert.deepStrictEqual(await names('5'), ['LAR-six']);
  assert.deepStrictEqual((await names('0')).length, 4);
});

test('the endpoint is open to view-only staff and refuses bad input', async () => {
  const get = async (qs, headers = { Authorization: `Bearer ${token}`, 'X-Samithi': T }) => (await fetch(base + qs, { headers })).status;
  assert.strictEqual(await get('?months=3'), 200);
  assert.strictEqual(await get('?months=3', { 'X-Samithi': T }), 401);
  for (const bad of ['?months=x', '?months=-1', '?as_of=2020-01-01', '?as_of=2026-02-31', '?as_of=2099-01-01']) assert.strictEqual(await get(bad), 400, bad);
});
