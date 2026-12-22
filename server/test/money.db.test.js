// Office money routes — income, expenses and wallets — pinned to how they
// behave today (OFFICER-ROLES §8.4, release O1b): the money rules move into
// lib/money/*, and this suite must pass unchanged before and after the move.
// Skips itself when DB_HOST is not set.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/money.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('office money DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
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
const incomeRoutes = require('../routes/income.routes');
const expensesRoutes = require('../routes/expenses.routes');
const walletsRoutes = require('../routes/wallets.routes');

const T = 'ci1';
const DAY = '2026-12-01';

let pool;
let server;
let base;
let token;
let memberId;
let walletId;
let otherWalletId;
let savedMigration;
const createdTypes = { income: [], expense: [] };
const types = {};

async function call(method, pathname, body) {
  const res = await fetch(base + pathname, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const balanceOf = async (id) => Number((await pool.query('SELECT balance FROM wallets WHERE id = ?', [id]))[0][0].balance);
const setBalance = (id, cents) => pool.query('UPDATE wallets SET balance = ? WHERE id = ?', [cents, id]);
const setMigrationMode = (on) =>
  pool.query("INSERT INTO settings (`key`, value) VALUES ('migration_completed', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [on ? 'false' : 'true']);

// An income type with this code, made for the suite when the database has none
async function incomeType(code, name) {
  const [[row]] = await pool.query('SELECT id, name FROM income_types WHERE code = ? LIMIT 1', [code]);
  if (row) return row;
  const [r] = await pool.query("INSERT INTO income_types (name, standard_amount, category_group, code, is_active) VALUES (?, 0, 'MNY', ?, 1)", [name, code]);
  createdTypes.income.push(r.insertId);
  return { id: r.insertId, name };
}

async function cleanup() {
  const [ws] = await pool.query("SELECT id FROM wallets WHERE name LIKE 'MNY %'");
  const ids = ws.map((w) => w.id);
  if (ids.length) {
    await pool.query('DELETE FROM income_ledger WHERE wallet_id IN (?)', [ids]);
    await pool.query('DELETE FROM expense_ledger WHERE wallet_id IN (?)', [ids]);
    await pool.query('DELETE FROM loans WHERE disbursement_wallet_id IN (?)', [ids]);
    await pool.query('DELETE FROM wallets WHERE id IN (?)', [ids]);
  }
  await pool.query("DELETE FROM loans WHERE purpose = 'MNY loan'");
  await pool.query("DELETE FROM members WHERE society_id LIKE 'MNY-%'");
  await pool.query("DELETE FROM users WHERE username = 'mny_admin'");
}

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();
  const [[mig]] = await pool.query("SELECT value FROM settings WHERE `key` = 'migration_completed'");
  savedMigration = mig ? mig.value : null;

  types.fee = await incomeType('membership_fee', 'Membership Fee');
  types.interest = await incomeType('loan_interest', 'Loan Interest');
  const [g] = await pool.query("INSERT INTO income_types (name, standard_amount, category_group, is_active) VALUES ('MNY Donation', 0, 'MNY', 1)");
  createdTypes.income.push(g.insertId);
  types.donation = { id: g.insertId, name: 'MNY Donation' };
  const [e] = await pool.query("INSERT INTO expense_types (name, standard_payout, is_active) VALUES ('MNY Stationery', 0, 1)");
  createdTypes.expense.push(e.insertId);
  types.stationery = { id: e.insertId };

  const [u] = await pool.query("INSERT INTO users (username, password, full_name, role) VALUES ('mny_admin', 'x', 'MNY admin', 'admin')");
  token = generateToken({ id: u.insertId, username: 'mny_admin', role: 'admin' }, T);
  const [m] = await pool.query("INSERT INTO members (society_id, full_name, is_active) VALUES ('MNY-001', 'MNY member', 1)");
  memberId = m.insertId;
  const [w] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('MNY cash', 'Cash', 0, 1)");
  walletId = w.insertId;
  const [w2] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('MNY bank', 'Bank', 0, 1)");
  otherWalletId = w2.insertId;

  const app = express();
  app.use(express.json());
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/income', incomeRoutes);
  app.use('/api/v1/expenses', expensesRoutes);
  app.use('/api/v1/wallets', walletsRoutes);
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
  if (createdTypes.income.length) await pool.query('DELETE FROM income_types WHERE id IN (?)', [createdTypes.income]);
  if (createdTypes.expense.length) await pool.query('DELETE FROM expense_types WHERE id IN (?)', [createdTypes.expense]);
  if (savedMigration === null) await pool.query("DELETE FROM settings WHERE `key` = 'migration_completed'");
  else await pool.query("UPDATE settings SET value = ? WHERE `key` = 'migration_completed'", [savedMigration]);
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

const income = (over = {}) => ({
  date: DAY, payer_type: 'Member', member_id: memberId, income_type_id: types.donation.id,
  amount: 50000, payment_method: 'Cash', wallet_id: walletId, ...over
});
const expense = (over = {}) => ({
  date: DAY, recipient_type: 'Vendor', vendor_name: 'MNY shop', expense_type_id: types.stationery.id,
  amount: 20000, payment_method: 'Cash', wallet_id: walletId, ...over
});

test('income: recorded in the ledger and added to the wallet; void takes it back; only a void row can be deleted', async () => {
  await setBalance(walletId, 0);
  const r = await call('POST', '/income', income({ months_covered: 'Jan, Feb', notes: 'MNY note' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.success, true);
  assert.ok(r.body.id > 0);
  assert.strictEqual(await balanceOf(walletId), 50000);
  const [[row]] = await pool.query("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, payer_type, member_id, amount, principal_part, interest_part, months_covered, payment_method, status, notes FROM income_ledger WHERE id = ?", [r.body.id]);
  assert.deepStrictEqual({ ...row, amount: Number(row.amount), principal_part: Number(row.principal_part), interest_part: Number(row.interest_part) }, {
    date: DAY, payer_type: 'Member', member_id: memberId, amount: 50000, principal_part: 0, interest_part: 0,
    months_covered: 'Jan, Feb', payment_method: 'Cash', status: 'Active', notes: 'MNY note'
  });

  const del = await call('DELETE', `/income/${r.body.id}`);
  assert.deepStrictEqual([del.status, del.body.error], [400, 'Only voided transactions can be permanently deleted']);

  const v = await call('PATCH', `/income/${r.body.id}/void`, { reason: 'MNY wrong' });
  assert.deepStrictEqual([v.status, v.body], [200, { success: true }]);
  assert.strictEqual(await balanceOf(walletId), 0);
  const [[voided]] = await pool.query('SELECT status, void_reason FROM income_ledger WHERE id = ?', [r.body.id]);
  assert.deepStrictEqual({ ...voided }, { status: 'Void', void_reason: 'MNY wrong' });

  const again = await call('PATCH', `/income/${r.body.id}/void`, { reason: 'twice' });
  assert.deepStrictEqual([again.status, again.body.error], [400, 'Transaction is already voided']);
  assert.strictEqual(await balanceOf(walletId), 0);

  const gone = await call('DELETE', `/income/${r.body.id}`);
  assert.deepStrictEqual([gone.status, gone.body], [200, { success: true }]);
  const missing = await call('DELETE', `/income/${r.body.id}`);
  assert.deepStrictEqual([missing.status, missing.body.error], [404, 'Transaction not found']);
  const missingVoid = await call('PATCH', `/income/${r.body.id}/void`, { reason: 'x' });
  assert.deepStrictEqual([missingVoid.status, missingVoid.body.error], [404, 'Transaction not found']);
});

test('income: the refusals, each with its message, leave the wallet untouched', async () => {
  await setBalance(walletId, 0);
  const unknown = await call('POST', '/income', income({ income_type_id: 999999 }));
  assert.deepStrictEqual([unknown.status, unknown.body.error], [400, 'Income type not found']);

  const loanRow = await call('POST', '/income', income({ income_type_id: types.interest.id }));
  assert.deepStrictEqual([loanRow.status, loanRow.body.error], [400, 'Loan-related income cannot be recorded manually. Record a repayment in the Loan Portfolio instead.']);

  const guest = await call('POST', '/income', income({ income_type_id: types.fee.id, member_id: null, payer_type: 'Guest', guest_name: 'Someone' }));
  assert.deepStrictEqual([guest.status, guest.body.error], [400, `${types.fee.name} must be recorded against a registered member`]);

  const first = await call('POST', '/income', income({ income_type_id: types.fee.id, amount: 10000 }));
  assert.strictEqual(first.status, 200);
  const second = await call('POST', '/income', income({ income_type_id: types.fee.id, amount: 10000 }));
  assert.deepStrictEqual([second.status, second.body.error], [400, `This member already has a ${types.fee.name} recorded. Only one is allowed per member.`]);
  assert.strictEqual(await balanceOf(walletId), 10000);

  // Once the first fee is voided, a new one may be recorded
  await call('PATCH', `/income/${first.body.id}/void`, { reason: 'MNY redo' });
  const redo = await call('POST', '/income', income({ income_type_id: types.fee.id, amount: 12000 }));
  assert.strictEqual(redo.status, 200);
  assert.strictEqual(await balanceOf(walletId), 12000);
});

test('income: a row made by the loan module cannot be voided here', async () => {
  const [l] = await pool.query("INSERT INTO loans (member_id, principal_amount, principal_owed, purpose, date_issued, status) VALUES (?, 100000, 100000, 'MNY loan', ?, 'Active')", [memberId, DAY]);
  const [r] = await pool.query("INSERT INTO income_ledger (date, payer_type, member_id, income_type_id, amount, payment_method, wallet_id, loan_id, status) VALUES (?, 'Member', ?, ?, 500, 'Cash', ?, ?, 'Active')", [DAY, memberId, types.interest.id, walletId, l.insertId]);
  const before = await balanceOf(walletId);
  const v = await call('PATCH', `/income/${r.insertId}/void`, { reason: 'x' });
  assert.deepStrictEqual([v.status, v.body.error], [400, 'This entry was auto-generated by the Loan module and cannot be voided from the Income ledger.']);
  assert.strictEqual(await balanceOf(walletId), before);
  await pool.query('DELETE FROM income_ledger WHERE id = ?', [r.insertId]);
});

test('income list: totals count every row, the sum counts only active rows, pages are newest first', async () => {
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM income_ledger');
  const all = await call('GET', '/income');
  assert.strictEqual(all.status, 200);
  assert.strictEqual(all.body.total, Number(n));
  assert.strictEqual(all.body.transactions.length, Number(n));
  const mine = await call('GET', `/income?search=MNY%20member&type_id=${types.fee.id}`);
  assert.strictEqual(mine.body.total, 2);
  assert.strictEqual(mine.body.active_total, 12000);
  const page = await call('GET', `/income?search=MNY%20member&type_id=${types.fee.id}&page=1&limit=1`);
  assert.strictEqual(page.body.transactions.length, 1);
  assert.strictEqual(page.body.transactions[0].amount, 12000);
  assert.strictEqual(page.body.transactions[0].payer_name, 'MNY member');
  assert.strictEqual(typeof page.body.transactions[0].principal_part, 'number');
});

test('expenses: taken from the wallet; refused without the funds; void gives it back; only a void row can be deleted', async () => {
  await setBalance(walletId, 30000);
  const noWallet = await call('POST', '/expenses', expense({ wallet_id: 999999 }));
  assert.deepStrictEqual([noWallet.status, noWallet.body.error], [404, 'Selected wallet not found']);
  const tooMuch = await call('POST', '/expenses', expense({ amount: 30001 }));
  assert.deepStrictEqual([tooMuch.status, tooMuch.body.error], [400, 'Insufficient funds in the selected wallet']);
  assert.strictEqual(await balanceOf(walletId), 30000);

  const r = await call('POST', '/expenses', expense({ voucher_no: 'MNY-V1', quantity: 2, unit_price: 10000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(await balanceOf(walletId), 10000);
  const [[row]] = await pool.query('SELECT recipient_type, vendor_name, amount, quantity, unit_price, voucher_no, status FROM expense_ledger WHERE id = ?', [r.body.id]);
  assert.deepStrictEqual({ ...row, amount: Number(row.amount), unit_price: Number(row.unit_price) }, {
    recipient_type: 'Vendor', vendor_name: 'MNY shop', amount: 20000, quantity: 2, unit_price: 10000, voucher_no: 'MNY-V1', status: 'Active'
  });

  const del = await call('DELETE', `/expenses/${r.body.id}`);
  assert.deepStrictEqual([del.status, del.body.error], [400, 'Only voided transactions can be permanently deleted']);
  const v = await call('PATCH', `/expenses/${r.body.id}/void`, { reason: 'MNY wrong' });
  assert.deepStrictEqual([v.status, v.body], [200, { success: true }]);
  assert.strictEqual(await balanceOf(walletId), 30000);
  const again = await call('PATCH', `/expenses/${r.body.id}/void`, { reason: 'x' });
  assert.deepStrictEqual([again.status, again.body.error], [400, 'Transaction is already voided']);
  assert.strictEqual(await balanceOf(walletId), 30000);

  const list = await call('GET', '/expenses?search=MNY-V1');
  assert.deepStrictEqual([list.body.total, list.body.active_total], [1, 0]);
  assert.strictEqual(list.body.transactions[0].recipient_name, 'MNY shop');

  assert.deepStrictEqual((await call('DELETE', `/expenses/${r.body.id}`)).body, { success: true });
  const missing = await call('DELETE', `/expenses/${r.body.id}`);
  assert.deepStrictEqual([missing.status, missing.body.error], [404, 'Transaction not found']);
});

test('wallets: opening balances and deposits only in migration mode', async () => {
  await setMigrationMode(false);
  const open = await call('POST', '/wallets', { name: 'MNY opening', wallet_type: 'Cash', opening_balance: 5000 });
  assert.deepStrictEqual([open.status, open.body.error], [400, 'Opening balances can only be entered during Migration Mode. In the live system, funds must enter wallets through Income transactions or transfers.']);
  const zero = await call('POST', '/wallets', { name: 'MNY empty', wallet_type: 'Cash' });
  assert.strictEqual(zero.status, 200);
  assert.strictEqual(await balanceOf(zero.body.id), 0);
  const dep = await call('POST', `/wallets/${zero.body.id}/deposit`, { amount: 100 });
  assert.deepStrictEqual([dep.status, dep.body.error], [400, 'Opening balances are no longer editable. Use an Income transaction to add funds to a wallet.']);

  await setMigrationMode(true);
  const opened = await call('POST', '/wallets', { name: 'MNY opened', wallet_type: 'Bank', opening_balance: 5000 });
  assert.strictEqual(opened.status, 200);
  assert.strictEqual(await balanceOf(opened.body.id), 5000);
  const dep2 = await call('POST', `/wallets/${zero.body.id}/deposit`, { amount: 700 });
  assert.deepStrictEqual([dep2.status, dep2.body], [200, { success: true }]);
  assert.strictEqual(await balanceOf(zero.body.id), 700);
  const depMissing = await call('POST', '/wallets/999999/deposit', { amount: 1 });
  assert.deepStrictEqual([depMissing.status, depMissing.body.error], [404, 'Wallet not found']);

  const edit = await call('PUT', `/wallets/${zero.body.id}`, { name: 'MNY renamed', wallet_type: 'Bank' });
  assert.strictEqual(edit.status, 200);
  const list = await call('GET', '/wallets');
  const w = list.body.find((x) => x.id === zero.body.id);
  assert.deepStrictEqual({ name: w.name, wallet_type: w.wallet_type, balance: w.balance, is_active: w.is_active }, { name: 'MNY renamed', wallet_type: 'Bank', balance: 700, is_active: 1 });
  await setMigrationMode(false);
});

test('wallets: transfers move the money and are refused without funds or to an inactive wallet', async () => {
  await setBalance(walletId, 10000);
  await setBalance(otherWalletId, 0);
  const tooMuch = await call('POST', '/wallets/transfer', { fromId: walletId, toId: otherWalletId, amount: 10001 });
  assert.deepStrictEqual([tooMuch.status, tooMuch.body.error], [400, 'Insufficient funds in source wallet']);
  const noFrom = await call('POST', '/wallets/transfer', { fromId: 999999, toId: otherWalletId, amount: 1 });
  assert.deepStrictEqual([noFrom.status, noFrom.body.error], [400, 'Source wallet not found or inactive']);

  const ok = await call('POST', '/wallets/transfer', { fromId: walletId, toId: otherWalletId, amount: 4000 });
  assert.deepStrictEqual([ok.status, ok.body], [200, { success: true }]);
  assert.deepStrictEqual([await balanceOf(walletId), await balanceOf(otherWalletId)], [6000, 4000]);

  // A wallet holding money cannot be switched off; an empty one can, and then receives nothing
  const busy = await call('PATCH', `/wallets/${otherWalletId}/toggle`);
  assert.deepStrictEqual([busy.status, busy.body.error], [400, 'Cannot inactivate a wallet with a balance > 0. Transfer funds first.']);
  await call('POST', '/wallets/transfer', { fromId: otherWalletId, toId: walletId, amount: 4000 });
  const off = await call('PATCH', `/wallets/${otherWalletId}/toggle`);
  assert.strictEqual(off.status, 200);
  const toOff = await call('POST', '/wallets/transfer', { fromId: walletId, toId: otherWalletId, amount: 1 });
  assert.deepStrictEqual([toOff.status, toOff.body.error], [400, 'Destination wallet not found or inactive']);
  assert.strictEqual(await balanceOf(walletId), 10000);
  const on = await call('PATCH', `/wallets/${otherWalletId}/toggle`);
  assert.strictEqual(on.status, 200);
  const missing = await call('PATCH', '/wallets/999999/toggle');
  assert.deepStrictEqual([missing.status, missing.body.error], [404, 'Wallet not found']);
});

test('wallets: delete is refused while it holds money, has live rows or any history; an unused one goes', async () => {
  const [a] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('MNY del funds', 'Cash', 100, 1)");
  const funds = await call('DELETE', `/wallets/${a.insertId}`);
  assert.deepStrictEqual([funds.status, funds.body.error], [400, 'Cannot delete a wallet that still holds funds. Transfer its balance to another wallet first.']);

  const [b] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('MNY del live', 'Cash', 0, 1)");
  await pool.query("INSERT INTO expense_ledger (date, recipient_type, vendor_name, expense_type_id, amount, payment_method, wallet_id, status) VALUES (?, 'Vendor', 'x', ?, 1, 'Cash', ?, 'Active')", [DAY, types.stationery.id, b.insertId]);
  const live = await call('DELETE', `/wallets/${b.insertId}`);
  assert.deepStrictEqual([live.status, live.body.error], [400, 'Cannot delete a wallet that has active transactions, loans, or fixed deposits linked to it. Transfer funds and resolve those first.']);
  await pool.query("UPDATE expense_ledger SET status = 'Void' WHERE wallet_id = ?", [b.insertId]);
  const history = await call('DELETE', `/wallets/${b.insertId}`);
  assert.deepStrictEqual([history.status, history.body.error], [400, 'This wallet has transaction history and cannot be deleted. Inactivate it instead to preserve the records.']);

  // A negative balance is a bookkeeping artefact and does not block the delete
  const [c] = await pool.query("INSERT INTO wallets (name, wallet_type, balance, is_active) VALUES ('MNY del clean', 'Cash', -50, 1)");
  const gone = await call('DELETE', `/wallets/${c.insertId}`);
  assert.deepStrictEqual([gone.status, gone.body], [200, { success: true }]);
  const missing = await call('DELETE', `/wallets/${c.insertId}`);
  assert.deepStrictEqual([missing.status, missing.body.error], [404, 'Wallet not found']);
});
