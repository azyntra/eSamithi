// GET /reports/loan-ledger (lib/loanLedger.js): each loan not paid off, its entries
// and balances, matching what the engine stores.
// Skips itself when DB_HOST is not set.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/loanLedger.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('loan ledger DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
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
const { loanLedgerReport } = require('../lib/loanLedger');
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
  await pool.query("DELETE p FROM loan_payments p JOIN loans l ON l.id = p.loan_id WHERE l.purpose = 'LLG loan'");
  await pool.query("DELETE g FROM loan_guarantors g JOIN loans l ON l.id = g.loan_id WHERE l.purpose = 'LLG loan'");
  await pool.query("DELETE FROM loans WHERE purpose = 'LLG loan'");
  await pool.query("DELETE FROM members WHERE society_id LIKE 'LLG-%'");
  await pool.query("DELETE FROM users WHERE username = 'llg_viewer'");
}

async function seed(key, { chargeDate, status = 'Active', interest = 0 }) {
  const [m] = await pool.query('INSERT INTO members (society_id, full_name, phone, is_active) VALUES (?, ?, ?, 1)', [`LLG-${key}`, `Llg ${key}`, '0700000000']);
  const [r] = await pool.query(
    `INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, ledger_page, date_issued, status, is_migrated,
                        last_accrual_date, accrual_day, opening_principal, opening_interest, opening_fines, opening_charge_date)
     VALUES (?, ?, ?, ?, 0, 'LLG loan', '42', '2024-01-10', ?, 1, ?, DAY(?), ?, ?, 0, ?)`,
    [m.insertId, rs(100000), rs(100000), interest, status, chargeDate, chargeDate, rs(100000), interest, chargeDate]
  );
  loan[key] = { id: r.insertId, member: m.insertId };
}

const mine = (report) => report.loans.filter((l) => String(l.society_id).startsWith('LLG-'));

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

  const [u] = await pool.query("INSERT INTO users (username, password, full_name, role) VALUES ('llg_viewer', 'x', 'LLG viewer', 'viewer')");
  token = generateToken({ id: u.insertId, username: 'llg_viewer', role: 'viewer' }, T);
  const app = express();
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/reports', reportsRoutes);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ error: err.message }));
  await new Promise((resolve) => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}/api/v1/reports/loan-ledger`; resolve(); }); });
});

test.after(async () => {
  await cleanup();
  for (const r of savedRates) await pool.query('UPDATE settings SET value = ? WHERE `key` = ?', [r.value, r.key]);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('entries run from the starting figures to the balance now; paid loans are left out', async () => {
  const [w] = await pool.query("SELECT id FROM wallets LIMIT 1");
  await pool.query("INSERT INTO loan_payments (loan_id, date, amount, principal_paid, interest_paid, fines_paid, wallet_id, bill_no, in_opening) VALUES (?, '2026-10-20', ?, 0, 0, 0, ?, 'B77', 0)", [loan.four.id, rs(4100), w[0]?.id ?? null]);
  await pool.query("UPDATE loans SET status = 'Paid' WHERE id = ?", [loan.one.id]);
  const r = await loanLedgerReport(pool, { today: TODAY });
  const by = (key) => r.loans.find((l) => l.id === loan[key].id);
  assert.strictEqual(by('one'), undefined);
  const four = by('four');
  assert.deepStrictEqual(four.entries.map((e) => [e.kind, e.date, e.balance.interest, e.balance.fines]), [
    ['charge', '2026-09-10', rs(2000), 0],
    ['charge', '2026-10-10', rs(4000), rs(100)],
    ['payment', '2026-10-20', 0, 0],
    ['charge', '2026-11-10', rs(2000), 0],
    ['charge', '2026-12-10', rs(4000), rs(100)]
  ]);
  assert.deepStrictEqual([four.entries[2].amount, four.entries[2].bill_no], [rs(4100), 'B77']);
  assert.deepStrictEqual({ principal: four.principal_owed, interest: four.interest_owed, fines: four.fines_owed }, four.entries.at(-1).balance);
  const gone = by('gone');
  assert.deepStrictEqual([gone.status, gone.interest_owed, gone.entries], ['Defaulted', rs(20000), []]);
});

test('view-only staff may print it; no login may not', async () => {
  assert.strictEqual((await fetch(base, { headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T } })).status, 200);
  assert.strictEqual((await fetch(base, { headers: { 'X-Samithi': T } })).status, 401);
});
