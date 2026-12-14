// Loan payments on their real dates (lib/loanAccrual.js, routes/loans.routes.js):
// paper bills entered late and out of order give the figures they would have
// given on the day; earlier bills re-split later ones and their income rows;
// a payment entered by mistake can be undone.
// Skips itself when DB_HOST is not set.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/loans.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('loan payments DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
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
const { societyToday } = require('../lib/attendance');
const { computeLoan, shiftMonths } = require('../lib/loanAccrual');
const loansRoutes = require('../routes/loans.routes');
const meRoutes = require('../routes/me.routes');

const T = 'ci1';
const RATES = { interestRate: 2, fineRate: 5 };
const rs = (rupees) => Math.round(rupees * 100);
const OPENING = { principal: rs(100000), interest: rs(2000), fines: 0, chargeDate: '2026-09-19', anchorDay: 19 };

let pool;
let server;
let base;
let staffToken;
let memberToken;
let memberId;
let walletId;
let savedRates;

async function call(method, pathname, token, body) {
  const res = await fetch(base + pathname, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

// A migrated loan as SAM-4217 has them: starting figures at the 19 Sep charge,
// with one bill from before then already inside them.
async function seedLoan() {
  const [r] = await pool.query(
    `INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status, is_migrated,
                        last_accrual_date, accrual_day, opening_principal, opening_interest, opening_fines, opening_charge_date)
     VALUES (?, ?, ?, ?, 0, 'LNT loan', '2024-07-19', 'Active', 1, '2026-09-19', 19, ?, ?, 0, '2026-09-19')`,
    [memberId, rs(100000), OPENING.principal, OPENING.interest, OPENING.principal, OPENING.interest]
  );
  await pool.query(
    "INSERT INTO loan_payments (loan_id, date, amount, principal_paid, interest_paid, fines_paid, wallet_id, in_opening) VALUES (?, '2026-09-10', ?, 0, ?, 0, ?, 1)",
    [r.insertId, rs(2000), rs(2000), walletId]
  );
  return r.insertId;
}

const expected = (payments) => computeLoan({ opening: OPENING, payments, until: societyToday(), ...RATES });
const walletBalance = async () => Number((await pool.query('SELECT balance FROM wallets WHERE id = ?', [walletId]))[0][0].balance);
const payRows = async (loanId) =>
  (await pool.query("SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, amount, fines_paid, interest_paid, principal_paid, income_ledger_id, fine_ledger_id, in_opening FROM loan_payments WHERE loan_id = ? ORDER BY date, id", [loanId]))[0];
const ledgerRows = async (loanId) =>
  (await pool.query("SELECT il.id, DATE_FORMAT(il.date, '%Y-%m-%d') AS date, il.amount, it.code FROM income_ledger il JOIN income_types it ON it.id = il.income_type_id WHERE il.loan_id = ? ORDER BY il.date, it.code", [loanId]))[0]
    .map((r) => ({ date: r.date, code: r.code, amount: Number(r.amount) }));

async function cleanup() {
  const [loans] = await pool.query("SELECT id FROM loans WHERE purpose = 'LNT loan'");
  for (const l of loans) {
    await pool.query('DELETE FROM loan_payments WHERE loan_id = ?', [l.id]);
    await pool.query('DELETE FROM loan_guarantors WHERE loan_id = ?', [l.id]);
    await pool.query('DELETE FROM income_ledger WHERE loan_id = ?', [l.id]);
    await pool.query('DELETE FROM loans WHERE id = ?', [l.id]);
  }
  await pool.query("DELETE FROM wallets WHERE name = 'LNT wallet'");
  await pool.query("DELETE FROM members WHERE society_id IN ('LNT-001', 'LNT-002', 'LNT-003') OR society_id LIKE 'LNT-G%'");
  await pool.query("DELETE FROM users WHERE username = 'lnt_admin'");
}

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();

  const [rates] = await pool.query("SELECT `key`, value FROM settings WHERE `key` IN ('monthly_interest_rate', 'late_fine_rate', 'second_loan_mode', 'max_loan_limit')");
  savedRates = rates;
  await pool.query("INSERT INTO settings (`key`, value) VALUES ('monthly_interest_rate', '2'), ('late_fine_rate', '5'), ('second_loan_mode', 'topup_or_separate') ON DUPLICATE KEY UPDATE value = VALUES(value)");

  // The system income types loan payments post to (seeded by migration 003 in
  // real databases; a fresh CI database starts from the base schema)
  await pool.query(`INSERT IGNORE INTO income_types (name, standard_amount, category_group, code, is_active)
                    VALUES ('Loan Interest', 0, 'Loans', 'loan_interest', 1), ('Loan Fine', 0, 'Loans', 'loan_fine', 1)`);

  const [u] = await pool.query("INSERT INTO users (username, password, full_name, role) VALUES ('lnt_admin', 'x', 'LNT admin', 'admin')");
  staffToken = generateToken({ id: u.insertId, username: 'lnt_admin', role: 'admin' }, T);
  const [m] = await pool.query("INSERT INTO members (society_id, full_name, is_active) VALUES ('LNT-001', 'LNT member', 1)");
  memberId = m.insertId;
  memberToken = jwt.sign({ member_id: memberId, typ: 'member', sam: T }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const [w] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('LNT wallet', 'Cash', 0, 1)");
  walletId = w.insertId;

  const app = express();
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/loans', loansRoutes);
  app.use('/api/v1/me', meRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ error: err.message, code: err.code });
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
  for (const r of savedRates) await pool.query('UPDATE settings SET value = ? WHERE `key` = ?', [r.value, r.key]);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('bills entered late and out of order give the on-the-day figures, splits and income', async () => {
  const loanId = await seedLoan();
  const pay = (date, amount, bill) => call('POST', `/loans/${loanId}/repay`, staffToken, { amount, wallet_id: walletId, date, payment_method: 'Cash', bill_no: bill });

  // Nothing entered since September: every month fines the unpaid interest
  const before = await call('GET', `/loans/${loanId}`, staffToken);
  const none = expected([]);
  assert.deepStrictEqual([before.body.interest_owed, before.body.fines_owed, before.body.status], [none.interest, none.fines, 'Overdue']);

  // The November bill is entered first: alone, it pays October's fine first
  const nov = await pay('2026-11-15', rs(2000), 'B-1102');
  assert.strictEqual(nov.status, 200, JSON.stringify(nov.body));
  assert.deepStrictEqual(nov.body.allocation, { fines_paid: rs(100), interest_paid: rs(1900), principal_paid: 0 });

  // Then the October bill: November's payment is re-split, its fine row goes
  const oct = await pay('2026-10-10', rs(2000), 'B-1001');
  assert.strictEqual(oct.status, 200, JSON.stringify(oct.body));
  assert.deepStrictEqual(oct.body.allocation, { fines_paid: 0, interest_paid: rs(2000), principal_paid: 0 });
  assert.strictEqual(oct.body.later_payments, 1);

  const want = expected([{ id: 1, date: '2026-10-10', amount: rs(2000) }, { id: 2, date: '2026-11-15', amount: rs(2000) }]);
  const loan = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  assert.deepStrictEqual([loan.principal_owed, loan.interest_owed, loan.fines_owed, loan.status], [want.principal, want.interest, want.fines, want.status]);

  const rows = (await payRows(loanId)).filter((p) => !p.in_opening);
  assert.deepStrictEqual(rows.map((p) => [p.date, Number(p.fines_paid), Number(p.interest_paid)]), [['2026-10-10', 0, rs(2000)], ['2026-11-15', 0, rs(2000)]]);
  assert.ok(rows.every((p) => p.income_ledger_id && !p.fine_ledger_id));
  assert.deepStrictEqual(await ledgerRows(loanId), [
    { date: '2026-10-10', code: 'loan_interest', amount: rs(2000) },
    { date: '2026-11-15', code: 'loan_interest', amount: rs(2000) }
  ]);
  assert.strictEqual(await walletBalance(), rs(4000));

  // The member app shows the same figures
  const mine = await call('GET', `/me/loans/${loanId}`, memberToken);
  assert.deepStrictEqual([mine.body.interest_owed, mine.body.fines_owed], [want.interest, want.fines]);

  // Undo the October bill: November pays October's fine first again
  const octId = rows[0].id;
  const undo = await call('DELETE', `/loans/${loanId}/payments/${octId}`, staffToken);
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  const back = (await payRows(loanId)).filter((p) => !p.in_opening);
  assert.deepStrictEqual(back.map((p) => [p.date, Number(p.fines_paid), Number(p.interest_paid)]), [['2026-11-15', rs(100), rs(1900)]]);
  assert.deepStrictEqual(await ledgerRows(loanId), [
    { date: '2026-11-15', code: 'loan_fine', amount: rs(100) },
    { date: '2026-11-15', code: 'loan_interest', amount: rs(1900) }
  ]);
  assert.strictEqual(await walletBalance(), rs(2000));

  // Deleting the loan takes back every payment it received
  const del = await call('DELETE', `/loans/${loanId}`, staffToken);
  assert.strictEqual(del.status, 200, JSON.stringify(del.body));
  assert.strictEqual(await walletBalance(), 0);
  assert.deepStrictEqual(await ledgerRows(loanId), []);
});

test('the preview shows the balance on the chosen date and writes nothing', async () => {
  const loanId = await seedLoan();
  const p = await call('GET', `/loans/${loanId}/preview?date=2026-10-25&amount=${rs(2000)}`, staffToken);
  assert.strictEqual(p.status, 200, JSON.stringify(p.body));
  assert.deepStrictEqual(p.body.before, { principal_owed: rs(100000), interest_owed: rs(4000), fines_owed: rs(100) });
  assert.deepStrictEqual(p.body.allocation, { fines_paid: rs(100), interest_paid: rs(1900), principal_paid: 0 });
  assert.strictEqual(p.body.error, null);
  assert.strictEqual((await payRows(loanId)).filter((x) => !x.in_opening).length, 0);

  const over = await call('GET', `/loans/${loanId}/preview?date=2026-10-01&amount=${rs(102001)}`, staffToken);
  assert.match(over.body.error, /exceeds the balance owed on 2026-10-01/);
});

test('dates before the starting figures, in the future, and overpayments are refused', async () => {
  const loanId = await seedLoan();
  const pay = (date, amount) => call('POST', `/loans/${loanId}/repay`, staffToken, { amount, wallet_id: walletId, date });

  const early = await pay('2026-09-18', rs(100));
  assert.deepStrictEqual([early.status, early.body.code], [400, 'BEFORE_OPENING']);

  const [y, m, d] = societyToday().split('-').map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const future = await pay(tomorrow, rs(100));
  assert.deepStrictEqual([future.status, future.body.code], [400, 'FUTURE_DATE']);

  const first = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(100), wallet_id: walletId, date: '2026-09-20', bill_no: 'B-77' });
  assert.strictEqual(first.status, 200);
  const twice = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(100), wallet_id: walletId, date: '2026-09-20', bill_no: 'B-77' });
  assert.deepStrictEqual([twice.status, twice.body.code], [409, 'DUPLICATE_BILL']);
  await call('DELETE', `/loans/${loanId}/payments/${first.body.id}`, staffToken);

  const over = await pay('2026-10-01', rs(102001));
  assert.deepStrictEqual([over.status, over.body.code], [400, 'OVERPAY']);

  // A later bill that an earlier one would push past the balance is refused too
  // (101,000 leaves 1,000 owing; a 2,000 bill before it leaves it 1,000 too big)
  assert.strictEqual((await pay('2026-10-01', rs(101000))).status, 200);
  const before = await pay('2026-09-25', rs(2000));
  assert.deepStrictEqual([before.status, before.body.code], [400, 'OVERPAY_LATER']);
  assert.strictEqual(await walletBalance(), rs(101000));
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('a payment inside the starting figures cannot be undone', async () => {
  const loanId = await seedLoan();
  const [opening] = (await payRows(loanId)).filter((p) => p.in_opening);
  const res = await call('DELETE', `/loans/${loanId}/payments/${opening.id}`, staffToken);
  assert.deepStrictEqual([res.status, res.body.code], [400, 'IN_OPENING']);
});

test('the list carries the starting figures and what has been paid since', async () => {
  const loanId = await seedLoan();
  await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(2000), wallet_id: walletId, date: '2026-10-10' });
  const list = await call('GET', '/loans', staffToken);
  const row = list.body.find((l) => l.id === loanId);
  assert.deepStrictEqual(
    [row.opening_charge_date, row.opening_principal, row.opening_interest, row.opening_fines, row.payments_since_count, row.payments_since_total, row.last_payment_date],
    ['2026-09-19', rs(100000), rs(2000), 0, 1, rs(2000), '2026-10-10']
  );
});

test('a new loan starts from its principal on the issue date', async () => {
  await pool.query('UPDATE wallets SET balance = ? WHERE id = ?', [rs(50000), walletId]);
  const [g] = await pool.query("INSERT INTO members (society_id, full_name, is_active) VALUES ('LNT-002', 'LNT guarantor 1', 1), ('LNT-003', 'LNT guarantor 2', 1)");
  const res = await call('POST', '/loans', staffToken, {
    member_id: memberId, principal_amount: rs(10000), purpose: 'LNT loan', notes: '  Ledger book page 42  ', date_issued: '2026-11-01', disbursement_wallet_id: walletId, guarantor_ids: [g.insertId, g.insertId + 1]
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  // The office note is kept and shown to staff, never to the member
  const detail = await call('GET', `/loans/${res.body.id}`, staffToken);
  assert.strictEqual((detail.body.loan ?? detail.body).notes, 'Ledger book page 42');
  const mine = await call('GET', `/me/loans/${res.body.id}`, memberToken);
  assert.ok(!JSON.stringify(mine.body).includes('Ledger book page'), JSON.stringify(mine.body));
  const [[l]] = await pool.query("SELECT opening_principal, opening_interest, opening_fines, DATE_FORMAT(opening_charge_date, '%Y-%m-%d') AS d FROM loans WHERE id = ?", [res.body.id]);
  assert.deepStrictEqual([Number(l.opening_principal), Number(l.opening_interest), Number(l.opening_fines), l.d], [rs(10000), 0, 0, '2026-11-01']);
  await pool.query('DELETE FROM loan_guarantors WHERE loan_id = ?', [res.body.id]);
});

test('a balance correction sets the figures on its date, re-splits later bills, and can be undone', async () => {
  const loanId = await seedLoan();
  const pay = (date, amount) => call('POST', `/loans/${loanId}/repay`, staffToken, { amount, wallet_id: walletId, date });
  const correct = (body) => call('POST', `/loans/${loanId}/adjustments`, staffToken, body);
  const wallet0 = await walletBalance();

  // The November bill alone pays October's fine first
  assert.strictEqual((await pay('2026-11-15', rs(2000))).status, 200);
  assert.deepStrictEqual(await ledgerRows(loanId), [
    { date: '2026-11-15', code: 'loan_fine', amount: rs(100) },
    { date: '2026-11-15', code: 'loan_interest', amount: rs(1900) }
  ]);

  // A reason is required, and a correction must change something
  const noReason = await correct({ date: '2026-10-25', interest_owed: rs(2000), fines_owed: 0 });
  assert.deepStrictEqual([noReason.status, noReason.body.code], [400, 'REASON_REQUIRED']);
  const same = await correct({ date: '2026-10-25', interest_owed: rs(4000), fines_owed: rs(100), reason: 'same as book' });
  assert.deepStrictEqual([same.status, same.body.code], [400, 'NO_CHANGE']);
  const early = await correct({ date: '2026-09-01', fines_owed: 0, reason: 'too early' });
  assert.deepStrictEqual([early.status, early.body.code], [400, 'BEFORE_OPENING']);

  // The paper book says on 25 Oct: interest 2,000 and no fine
  const ok = await correct({ date: '2026-10-25', interest_owed: rs(2000), fines_owed: 0, reason: 'October bill paid on time (book page 12)' });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.strictEqual(ok.body.later_payments, 1);

  // November's bill is split again on the corrected balance: no fine row now
  const rows = (await payRows(loanId)).filter((p) => !p.in_opening);
  assert.deepStrictEqual(rows.map((p) => [Number(p.fines_paid), Number(p.interest_paid)]), [[0, rs(2000)]]);
  assert.deepStrictEqual(await ledgerRows(loanId), [{ date: '2026-11-15', code: 'loan_interest', amount: rs(2000) }]);

  const want = computeLoan({
    opening: OPENING,
    payments: [{ id: rows[0].id, date: '2026-11-15', amount: rs(2000) }],
    adjustments: [{ id: 1, date: '2026-10-25', after: 0, interest: rs(2000), fines: 0 }],
    until: societyToday(),
    ...RATES
  });
  const loan = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  assert.deepStrictEqual([loan.interest_owed, loan.fines_owed], [want.interest, want.fines]);
  assert.strictEqual(loan.adjustments.length, 1);
  const [a] = loan.adjustments;
  assert.deepStrictEqual(
    [a.date, a.interest_from, a.interest_to, a.fines_from, a.fines_to, a.reason, a.created_by_name],
    ['2026-10-25', rs(4000), rs(2000), rs(100), 0, 'October bill paid on time (book page 12)', 'LNT admin']
  );

  // The member app shows the same figures
  const mine = await call('GET', `/me/loans/${loanId}`, memberToken);
  assert.deepStrictEqual([mine.body.interest_owed, mine.body.fines_owed], [want.interest, want.fines]);

  // The list counts it for the treasurer's check list
  const listed = (await call('GET', '/loans', staffToken)).body.find((l) => l.id === loanId);
  assert.strictEqual(listed.corrections_count, 1);

  // Undo: November pays October's fine first again
  const undo = await call('DELETE', `/loans/${loanId}/adjustments/${a.id}`, staffToken);
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  assert.deepStrictEqual(await ledgerRows(loanId), [
    { date: '2026-11-15', code: 'loan_fine', amount: rs(100) },
    { date: '2026-11-15', code: 'loan_interest', amount: rs(1900) }
  ]);
  // Corrections never move cash: only the bill did
  assert.strictEqual(await walletBalance(), wallet0 + rs(2000));
  await call('DELETE', `/loans/${loanId}`, staffToken);
  assert.strictEqual(Number((await pool.query('SELECT COUNT(*) AS n FROM loan_adjustments WHERE loan_id = ?', [loanId]))[0][0].n), 0);
});

test('a correction that would leave a later payment paying more than was owed is refused', async () => {
  const loanId = await seedLoan();
  // Paid off in full on 25 Oct: 100,000 + 4,000 interest + 100 fine
  const full = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(104100), wallet_id: walletId, date: '2026-10-25' });
  assert.strictEqual(full.status, 200, JSON.stringify(full.body));
  const res = await call('POST', `/loans/${loanId}/adjustments`, staffToken, { date: '2026-10-20', interest_owed: 0, fines_owed: 0, reason: 'test' });
  assert.deepStrictEqual([res.status, res.body.code], [400, 'CORRECTION_OVERPAY']);
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('a repayment split by hand keeps the chosen principal, and its income follows the split', async () => {
  const loanId = await seedLoan();
  const preview = await call('GET', `/loans/${loanId}/preview?date=2026-10-10&amount=${rs(12000)}&principal_part=${rs(10000)}`, staffToken);
  assert.deepStrictEqual([preview.body.allocation, preview.body.by_hand, preview.body.error], [{ fines_paid: 0, interest_paid: rs(2000), principal_paid: rs(10000) }, true, null]);
  const res = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(12000), principal_part: rs(10000), wallet_id: walletId, date: '2026-10-10' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.allocation, { fines_paid: 0, interest_paid: rs(2000), principal_paid: rs(10000) });
  const rows = await payRows(loanId);
  assert.deepStrictEqual(rows.filter((r) => !r.in_opening).map((r) => [Number(r.principal_paid), Number(r.interest_paid)]), [[rs(10000), rs(2000)]]);
  assert.deepStrictEqual((await ledgerRows(loanId)).map((r) => [r.code, r.amount]), [['loan_interest', rs(2000)]]);
  const detail = await call('GET', `/loans/${loanId}`, staffToken);
  assert.strictEqual(detail.body.payments.find((p) => !p.in_opening).chosen_principal, rs(10000));
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('a split by hand that does not fit is refused with the reason', async () => {
  const loanId = await seedLoan();
  // 10 Oct: interest owed 2,000; putting only 1,000 of 5,000 in principal leaves 4,000 for interest
  const preview = await call('GET', `/loans/${loanId}/preview?date=2026-10-10&amount=${rs(5000)}&principal_part=${rs(1000)}`, staffToken);
  assert.match(preview.body.error, /interest part/);
  const res = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(5000), principal_part: rs(1000), wallet_id: walletId, date: '2026-10-10' });
  assert.deepStrictEqual([res.status, res.body.code], [400, 'SPLIT_INTEREST']);
  // 25 Oct: the fine of 100 comes first
  const fine = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(1000), principal_part: rs(1000), wallet_id: walletId, date: '2026-10-25' });
  assert.deepStrictEqual([fine.status, fine.body.code], [400, 'SPLIT_FINE_FIRST']);
  const bad = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(1000), principal_part: rs(2000), wallet_id: walletId, date: '2026-10-25' });
  assert.deepStrictEqual([bad.status, bad.body.code], [400, 'BAD_SPLIT']);
  assert.strictEqual((await payRows(loanId)).filter((r) => !r.in_opening).length, 0);
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('a repayment split by hand in all three parts keeps the chosen fine, and the fine income follows it', async () => {
  const loanId = await seedLoan();
  // 25 Oct: fine 100, interest 4,000. The bill says fine 50, interest 2,000, capital 1,000
  const preview = await call('GET', `/loans/${loanId}/preview?date=2026-10-25&amount=${rs(3050)}&principal_part=${rs(1000)}&fine_part=${rs(50)}`, staffToken);
  assert.deepStrictEqual([preview.body.allocation, preview.body.fine_by_hand, preview.body.error], [{ fines_paid: rs(50), interest_paid: rs(2000), principal_paid: rs(1000) }, true, null]);
  const res = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(3050), principal_part: rs(1000), fine_part: rs(50), wallet_id: walletId, date: '2026-10-25' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.allocation, { fines_paid: rs(50), interest_paid: rs(2000), principal_paid: rs(1000) });
  assert.deepStrictEqual((await ledgerRows(loanId)).map((r) => [r.code, r.amount]).sort(), [['loan_fine', rs(50)], ['loan_interest', rs(2000)]]);
  const detail = await call('GET', `/loans/${loanId}`, staffToken);
  const pay = detail.body.payments.find((p) => !p.in_opening);
  assert.deepStrictEqual([pay.chosen_principal, pay.chosen_fines], [rs(1000), rs(50)]);
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('a chosen fine part that does not fit is refused with the reason', async () => {
  const loanId = await seedLoan();
  const fine = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(1200), principal_part: rs(1000), fine_part: rs(200), wallet_id: walletId, date: '2026-10-25' });
  assert.deepStrictEqual([fine.status, fine.body.code], [400, 'SPLIT_FINE']);
  const alone = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(100), fine_part: rs(100), wallet_id: walletId, date: '2026-10-25' });
  assert.deepStrictEqual([alone.status, alone.body.code], [400, 'BAD_SPLIT']);
  const parts = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(1000), principal_part: rs(1000), fine_part: rs(50), wallet_id: walletId, date: '2026-10-25' });
  assert.deepStrictEqual([parts.status, parts.body.code], [400, 'BAD_SPLIT']);
  assert.strictEqual((await payRows(loanId)).filter((r) => !r.in_opening).length, 0);
  await call('DELETE', `/loans/${loanId}`, staffToken);
});

test('an older bill, an undo or a correction that would break a later split by hand is refused', async () => {
  // Later bill on 25 Oct by hand: fine 100, principal 1,000, interest 4,000
  const a = await seedLoan();
  const later = await call('POST', `/loans/${a}/repay`, staffToken, { amount: rs(5100), principal_part: rs(1000), wallet_id: walletId, date: '2026-10-25' });
  assert.strictEqual(later.status, 200, JSON.stringify(later.body));
  // An older bill on 10 Oct would leave only 2,000 interest owed on 25 Oct
  const older = await call('POST', `/loans/${a}/repay`, staffToken, { amount: rs(2000), wallet_id: walletId, date: '2026-10-10' });
  assert.deepStrictEqual([older.status, older.body.code], [400, 'SPLIT_LATER']);
  // So would a correction of the interest on 20 Oct
  const fix = await call('POST', `/loans/${a}/adjustments`, staffToken, { date: '2026-10-20', interest_owed: rs(3000), reason: 'paper book' });
  assert.deepStrictEqual([fix.status, fix.body.code], [400, 'SPLIT_LATER']);
  await call('DELETE', `/loans/${a}`, staffToken);

  // Undo: with the 10 Oct bill in, 25 Oct has no fine and all 1,000 can go to principal
  const b = await seedLoan();
  const first = await call('POST', `/loans/${b}/repay`, staffToken, { amount: rs(2000), wallet_id: walletId, date: '2026-10-10' });
  const second = await call('POST', `/loans/${b}/repay`, staffToken, { amount: rs(1000), principal_part: rs(1000), wallet_id: walletId, date: '2026-10-25' });
  assert.strictEqual(second.status, 200, JSON.stringify(second.body));
  // Undoing 10 Oct would bring back a fine the 25 Oct payment has no room for
  const undo = await call('DELETE', `/loans/${b}/payments/${first.body.id}`, staffToken);
  assert.deepStrictEqual([undo.status, undo.body.code], [400, 'SPLIT_LATER']);
  // Undoing the split payment itself is fine
  const undoLater = await call('DELETE', `/loans/${b}/payments/${second.body.id}`, staffToken);
  assert.strictEqual(undoLater.status, 200, JSON.stringify(undoLater.body));
  await call('DELETE', `/loans/${b}`, staffToken);
});

test('one member may guarantee loans for up to 10 different borrowers, not 11', async () => {
  await pool.query('UPDATE wallets SET balance = ? WHERE id = ?', [rs(50000), walletId]);
  const people = [];
  for (let i = 0; i <= 12; i++) {
    const [m] = await pool.query("INSERT INTO members (society_id, full_name, is_active) VALUES (?, ?, 1)", [`LNT-G${String(i).padStart(2, '0')}`, `LNT person ${i}`]);
    people.push(m.insertId);
  }
  const [guarantor, second, ...borrowers] = people; // 11 borrowers
  // Nine borrowers already backed by the same guarantor
  for (const b of borrowers.slice(0, 9)) {
    const [l] = await pool.query(
      "INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status) VALUES (?, ?, ?, 0, 0, 'LNT loan', '2026-11-01', 'Active')",
      [b, rs(1000), rs(1000)]
    );
    await pool.query('INSERT INTO loan_guarantors (loan_id, member_id) VALUES (?, ?)', [l.insertId, guarantor]);
  }
  const issue = (borrower) => call('POST', '/loans', staffToken, {
    member_id: borrower, principal_amount: rs(1000), purpose: 'LNT loan', date_issued: '2026-11-01', disbursement_wallet_id: walletId, guarantor_ids: [guarantor, second]
  });
  const tenth = await issue(borrowers[9]);
  assert.strictEqual(tenth.status, 200, JSON.stringify(tenth.body));
  const eleventh = await issue(borrowers[10]);
  assert.strictEqual(eleventh.status, 400);
  assert.match(JSON.stringify(eleventh.body), /already guaranteeing loans for 10 other members/);
});

// ── Top-ups (docs/LOAN-TOP-UP-REQUIREMENTS.md): more money on the same loan ──

const setSetting = (key, value) => pool.query('INSERT INTO settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [key, value]);
const setWallet = (balance) => pool.query('UPDATE wallets SET balance = ? WHERE id = ?', [balance, walletId]);
const loanRow = async (id) => (await pool.query('SELECT * FROM loans WHERE id = ?', [id]))[0][0];
async function member(code) {
  const [r] = await pool.query('INSERT INTO members (society_id, full_name, is_active) VALUES (?, ?, 1)', [code, code]);
  return r.insertId;
}
async function guarantee(loanId, ids) {
  await pool.query('DELETE FROM loan_guarantors WHERE loan_id = ?', [loanId]);
  for (const g of ids) await pool.query('INSERT INTO loan_guarantors (loan_id, member_id) VALUES (?, ?)', [loanId, g]);
}
const guarantorsOf = async (loanId) => (await pool.query('SELECT member_id FROM loan_guarantors WHERE loan_id = ? ORDER BY member_id', [loanId]))[0].map((r) => r.member_id);
let topupGuarantors;
async function topupLoan() {
  topupGuarantors ??= [await member('LNT-G-T1'), await member('LNT-G-T2')];
  await setSetting('max_loan_limit', '0');
  // One open loan for this member, so the limit tests see only this one
  await pool.query("UPDATE loans SET status = 'Paid' WHERE member_id = ?", [memberId]);
  const id = await seedLoan();
  await guarantee(id, topupGuarantors);
  return id;
}
const topup = (loanId, body) => call('POST', `/loans/${loanId}/topups`, staffToken, { wallet_id: walletId, ...body });

test('a top-up settles the arrears, pays out the rest, and is one loan with one balance', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(60000));
  // On 25 Oct: fine 100, interest 4,000 owed
  const before = await call('GET', `/loans/${loanId}/topup-preview?date=2026-10-25&amount=${rs(50000)}&wallet_id=${walletId}`, staffToken);
  assert.strictEqual(before.status, 200, JSON.stringify(before.body));
  assert.deepStrictEqual(
    [before.body.before, before.body.arrears, before.body.cash_to_member, before.body.new_principal, before.body.next_charge, before.body.error],
    [{ principal_owed: rs(100000), interest_owed: rs(4000), fines_owed: rs(100) }, rs(4100), rs(45900), rs(150000), { date: '2026-11-19', amount: rs(3000) }, null]
  );
  assert.deepStrictEqual((await payRows(loanId)).length, 1, 'the preview writes nothing');

  const r = await topup(loanId, { date: '2026-10-25', amount: rs(50000), reference: 'V-7', notes: 'office note', client_ref: 'lnt-ref-1' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.cash_paid, rs(45900));
  assert.strictEqual(await walletBalance(), rs(60000 - 45900));

  const l = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  // 19 Nov charged 2 % of 150,000; nothing was owed, so nothing was fined
  const months = (() => { let n = 0; for (let d = '2026-11-19'; d <= societyToday(); d = shiftMonths(d, 1, 19)) n++; return n; })();
  assert.deepStrictEqual([l.principal_amount, l.first_amount, l.principal_owed], [rs(150000), rs(100000), rs(150000)]);
  if (months === 1) assert.deepStrictEqual([l.interest_owed, l.fines_owed, l.status], [rs(3000), 0, 'Active']);
  assert.deepStrictEqual(
    [l.topups.length, l.topups[0].amount, l.topups[0].arrears_interest, l.topups[0].arrears_fines, l.topups[0].cash_paid, l.topups[0].created_by_name],
    [1, rs(50000), rs(4000), rs(100), rs(45900), 'LNT admin']
  );
  const settlement = l.payments.find((p) => p.settles_topup_id === l.topups[0].id);
  assert.deepStrictEqual([settlement.fines_paid, settlement.interest_paid, settlement.principal_paid], [rs(100), rs(4000), 0]);
  assert.deepStrictEqual(await ledgerRows(loanId), [
    { date: '2026-10-25', code: 'loan_fine', amount: rs(100) },
    { date: '2026-10-25', code: 'loan_interest', amount: rs(4000) }
  ]);

  // Sent again (network retry): the first result, nothing written twice
  const again = await topup(loanId, { date: '2026-10-25', amount: rs(50000), client_ref: 'lnt-ref-1' });
  assert.deepStrictEqual([again.status, again.body.id, again.body.repeated], [200, r.body.id, true]);
  assert.strictEqual((await loanRow(loanId)).principal_amount, rs(150000));
  assert.strictEqual(await walletBalance(), rs(60000 - 45900));

  // The list and the member's own view
  const row = (await call('GET', '/loans', staffToken)).body.find((x) => x.id === loanId);
  assert.deepStrictEqual([row.topup_count, row.topup_total, row.topup_cash, row.last_topup_date], [1, rs(50000), rs(45900), '2026-10-25']);
  const mine = (await call('GET', `/me/loans/${loanId}`, memberToken)).body;
  assert.deepStrictEqual(mine.topups, [{ id: r.body.id, date: '2026-10-25', amount: rs(50000), arrears_interest: rs(4000), arrears_fines: rs(100), cash_paid: rs(45900) }]);
  assert.strictEqual(mine.first_amount, rs(100000));
  assert.ok(!JSON.stringify(mine).includes('office note') && !JSON.stringify(mine).includes('V-7'));

  // The settlement is undone only with its top-up
  const alone = await call('DELETE', `/loans/${loanId}/payments/${settlement.id}`, staffToken);
  assert.deepStrictEqual([alone.status, alone.body.code], [400, 'TOPUP_SETTLEMENT']);

  // Undo: everything as it was
  const undo = await call('DELETE', `/loans/${loanId}/topups/${r.body.id}`, staffToken);
  assert.strictEqual(undo.status, 200, JSON.stringify(undo.body));
  assert.strictEqual(await walletBalance(), rs(60000));
  const back = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  const none = expected([]);
  assert.deepStrictEqual([back.principal_amount, back.principal_owed, back.interest_owed, back.fines_owed, back.topups.length], [rs(100000), none.principal, none.interest, none.fines, 0]);
  assert.deepStrictEqual(await ledgerRows(loanId), []);
  assert.strictEqual((await payRows(loanId)).length, 1);
});

test('a top-up on the charge day comes after that day\'s charge', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(60000));
  const p = (await call('GET', `/loans/${loanId}/topup-preview?date=2026-10-19&amount=${rs(20000)}`, staffToken)).body;
  assert.deepStrictEqual([p.arrears, p.next_charge], [rs(4100), { date: '2026-11-19', amount: rs(2400) }]);
  const r = await topup(loanId, { date: '2026-10-19', amount: rs(20000) });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const s = (await payRows(loanId)).find((x) => !x.in_opening);
  assert.deepStrictEqual([Number(s.fines_paid), Number(s.interest_paid), Number(s.principal_paid)], [rs(100), rs(4000), 0]);
});

test('each top-up refusal has its reason', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(10000));
  const code = async (body) => { const r = await topup(loanId, { date: '2026-10-25', ...body }); return [r.status, r.body.code]; };
  assert.deepStrictEqual(await code({ amount: 0 }), [400, 'BAD_AMOUNT']);
  assert.deepStrictEqual(await code({ amount: rs(4000) }), [400, 'TOPUP_BELOW_ARREARS']);
  assert.deepStrictEqual(await code({ amount: rs(50000) }), [400, 'INSUFFICIENT_FUNDS']);
  assert.deepStrictEqual(await code({ amount: rs(5000), date: '2099-01-01' }), [400, 'FUTURE_DATE']);
  assert.deepStrictEqual(await code({ amount: rs(5000), date: '2026-09-01' }), [400, 'BEFORE_OPENING']);
  await setSetting('max_loan_limit', String(rs(103000)));
  assert.deepStrictEqual(await code({ amount: rs(5000) }), [400, 'LOAN_LIMIT']);
  await setSetting('max_loan_limit', '0');
  await guarantee(loanId, [topupGuarantors[0]]);
  assert.deepStrictEqual(await code({ amount: rs(5000) }), [400, 'GUARANTORS_REQUIRED']);
  assert.deepStrictEqual(await code({ amount: rs(5000), guarantor_ids: [topupGuarantors[0], memberId] }), [400, 'BAD_GUARANTORS']);
  await guarantee(loanId, topupGuarantors);
  await pool.query("UPDATE loans SET status = 'Defaulted' WHERE id = ?", [loanId]);
  assert.deepStrictEqual(await code({ amount: rs(5000) }), [400, 'TOPUP_NOT_ALLOWED']);
  // Nothing was written by any of them
  assert.deepStrictEqual([await walletBalance(), (await payRows(loanId)).length], [rs(10000), 1]);
});

test('undo of a top-up is refused once a later payment depends on it, and brings back the guarantors', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(200000));
  const g3 = await member('LNT-G-T3');
  const r = await topup(loanId, { date: '2026-10-25', amount: rs(100000), guarantor_ids: [topupGuarantors[0], g3] });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(await guarantorsOf(loanId), [topupGuarantors[0], g3]);
  const pay = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(150000), wallet_id: walletId, date: '2026-10-28' });
  assert.strictEqual(pay.status, 200, JSON.stringify(pay.body));
  const no = await call('DELETE', `/loans/${loanId}/topups/${r.body.id}`, staffToken);
  assert.deepStrictEqual([no.status, no.body.code], [400, 'OVERPAY_LATER']);
  await call('DELETE', `/loans/${loanId}/payments/${pay.body.id}`, staffToken);
  const yes = await call('DELETE', `/loans/${loanId}/topups/${r.body.id}`, staffToken);
  assert.strictEqual(yes.status, 200, JSON.stringify(yes.body));
  assert.deepStrictEqual(await guarantorsOf(loanId), topupGuarantors);
  assert.strictEqual(await walletBalance(), rs(200000));
});

test('a bill found later and dated before a top-up leaves the wallet and books in balance', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(60000));
  await topup(loanId, { date: '2026-10-25', amount: rs(50000) });
  // September's interest was paid on 10 Oct after all: 25 Oct owed only 2,000
  const bill = await call('POST', `/loans/${loanId}/repay`, staffToken, { amount: rs(2000), wallet_id: walletId, date: '2026-10-10', bill_no: 'B-OLD' });
  assert.strictEqual(bill.status, 200, JSON.stringify(bill.body));
  const l = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  const s = l.payments.find((p) => p.settles_topup_id);
  // The member got 4,100 less in cash, so what interest no longer needs pays principal
  assert.deepStrictEqual([s.fines_paid, s.interest_paid, s.principal_paid], [0, rs(2000), rs(2100)]);
  assert.strictEqual(l.principal_owed, rs(147900));
});

test('deleting a topped-up loan puts every wallet back', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(60000));
  await pool.query('DELETE FROM loan_payments WHERE loan_id = ?', [loanId]);
  const r = await topup(loanId, { date: '2026-10-25', amount: rs(50000) });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const del = await call('DELETE', `/loans/${loanId}`, staffToken);
  assert.strictEqual(del.status, 200, JSON.stringify(del.body));
  assert.strictEqual(await walletBalance(), rs(60000));
  assert.strictEqual((await pool.query('SELECT COUNT(*) AS n FROM loan_topups WHERE loan_id = ?', [loanId]))[0][0].n, 0);
});

test('a member with an open loan gets a top-up, not a second loan, unless the society allows both', async () => {
  const loanId = await topupLoan();
  await setWallet(rs(60000));
  const issue = () => call('POST', '/loans', staffToken, {
    member_id: memberId, principal_amount: rs(1000), purpose: 'LNT loan', date_issued: societyToday(), disbursement_wallet_id: walletId, guarantor_ids: topupGuarantors, ledger_page: ' 12 '
  });
  const ask = (body) => call('POST', '/me/requests', memberToken, { type: 'loan', amount: rs(1000), purpose: 'LNT', ...body });
  const lastRequest = async () => (await pool.query('SELECT mode, loan_id FROM member_requests WHERE member_id = ? ORDER BY id DESC LIMIT 1', [memberId]))[0][0];
  try {
    await setSetting('second_loan_mode', 'topup');
    const no = await issue();
    assert.deepStrictEqual([no.status, no.body.code], [409, 'HAS_OPEN_LOAN']);
    // An older app build says nothing about a top-up; the server knows
    assert.strictEqual((await ask({})).status, 200);
    assert.deepStrictEqual(await lastRequest(), { mode: 'topup', loan_id: loanId });
    await setSetting('second_loan_mode', 'topup_or_separate');
    const yes = await issue();
    assert.strictEqual(yes.status, 200, JSON.stringify(yes.body));
    assert.strictEqual((await loanRow(yes.body.id)).ledger_page, '12');
    assert.strictEqual((await ask({ mode: 'topup', loan_id: loanId })).status, 200);
    assert.deepStrictEqual(await lastRequest(), { mode: 'topup', loan_id: loanId });
    assert.strictEqual((await ask({ mode: 'topup', loan_id: 999999 })).status, 400);
  } finally {
    await setSetting('second_loan_mode', 'topup_or_separate');
    await pool.query('DELETE FROM member_requests WHERE member_id = ?', [memberId]);
  }
});

test('the ledger page can be changed, keeps its history, and never reaches the member', async () => {
  const loanId = await topupLoan();
  const set = (page, token = staffToken) => call('PUT', `/loans/${loanId}/ledger-page`, token, { ledger_page: page });
  assert.deepStrictEqual((await set('12')).body, { success: true, ledger_page: '12' });
  await set('12'); // no change, no history row
  await set(' Book 2 / 45 ');
  const l = (await call('GET', `/loans/${loanId}`, staffToken)).body;
  assert.strictEqual(l.ledger_page, 'Book 2 / 45');
  assert.deepStrictEqual(l.ledger_pages.map((p) => [p.page_from, p.page_to, p.changed_by_name]), [['12', 'Book 2 / 45', 'LNT admin'], [null, '12', 'LNT admin']]);
  assert.ok(!('ledger_page' in (await call('GET', `/me/loans/${loanId}`, memberToken)).body));
  const viewer = generateToken({ id: 1, username: 'v', role: 'viewer' }, T);
  assert.strictEqual((await set('99', viewer)).status, 403);
});
