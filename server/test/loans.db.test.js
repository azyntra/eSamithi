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
const { computeLoan } = require('../lib/loanAccrual');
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

  const [rates] = await pool.query("SELECT `key`, value FROM settings WHERE `key` IN ('monthly_interest_rate', 'late_fine_rate')");
  savedRates = rates;
  await pool.query("INSERT INTO settings (`key`, value) VALUES ('monthly_interest_rate', '2'), ('late_fine_rate', '5') ON DUPLICATE KEY UPDATE value = VALUES(value)");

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
