// Wallets: where the society's money sits, and how it moves between them
// (OFFICER-ROLES §8.4). Writes that touch two rows take a connection already
// inside a transaction; single-row writes take any runner.
const { isMigrationMode } = require('../settings');
const { refuse } = require('./common');

async function listWallets(runner) {
  const [rows] = await runner.query('SELECT * FROM wallets ORDER BY name ASC');
  // Convert numeric fields from potential BigInt
  return rows.map(w => ({ ...w, balance: Number(w.balance), is_active: Number(w.is_active) }));
}

// A new wallet. An opening balance only in Migration Mode. Returns its id.
async function createWallet(runner, { name, wallet_type, opening_balance }) {
  const balance = opening_balance || 0;
  if (balance > 0 && !(await isMigrationMode())) {
    throw refuse(400, 'Opening balances can only be entered during Migration Mode. In the live system, funds must enter wallets through Income transactions or transfers.');
  }
  const [result] = await runner.query('INSERT INTO wallets (name, wallet_type, balance) VALUES (?, ?, ?)', [name, wallet_type, balance]);
  return result.insertId;
}

async function updateWallet(runner, id, { name, wallet_type }) {
  await runner.query('UPDATE wallets SET name=?, wallet_type=? WHERE id=?', [name, wallet_type, id]);
}

// Switch a wallet off (only when empty) or back on
async function toggleWallet(runner, id) {
  const [rows] = await runner.query('SELECT is_active, balance FROM wallets WHERE id = ?', [id]);
  if (rows.length === 0) throw refuse(404, 'Wallet not found');

  const wallet = rows[0];
  if (Number(wallet.is_active) === 1 && Number(wallet.balance) > 0) {
    throw refuse(400, 'Cannot inactivate a wallet with a balance > 0. Transfer funds first.');
  }
  const newStatus = Number(wallet.is_active) === 1 ? 0 : 1;
  await runner.query('UPDATE wallets SET is_active = ? WHERE id = ?', [newStatus, id]);
}

// Move money from one active wallet to another
async function transfer(conn, { fromId, toId, amount }) {
  const [fromRows] = await conn.query('SELECT balance FROM wallets WHERE id = ? AND is_active = 1', [fromId]);
  if (fromRows.length === 0) throw refuse(400, 'Source wallet not found or inactive');
  if (Number(fromRows[0].balance) < amount) throw refuse(400, 'Insufficient funds in source wallet');

  const [toRows] = await conn.query('SELECT id FROM wallets WHERE id = ? AND is_active = 1', [toId]);
  if (toRows.length === 0) throw refuse(400, 'Destination wallet not found or inactive');

  await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [amount, fromId]);
  await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [amount, toId]);
}

// Direct deposits are opening-balance adjustments — Migration Mode only.
// In the live system all money entering a wallet must go through Income,
// loan repayments, or wallet transfers.
async function deposit(conn, id, amount) {
  if (!(await isMigrationMode(conn))) {
    throw refuse(400, 'Opening balances are no longer editable. Use an Income transaction to add funds to a wallet.');
  }

  const [wallet] = await conn.query('SELECT id, is_active FROM wallets WHERE id = ?', [id]);
  if (wallet.length === 0) throw refuse(404, 'Wallet not found');
  if (!Number(wallet[0].is_active)) throw refuse(400, 'Cannot deposit to an inactive wallet');

  // Migration-mode balance entry establishes the current financial position
  // without recreating historical income transactions.
  await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [amount, id]);
}

async function deleteWallet(conn, id) {
  const [walletRows] = await conn.query('SELECT balance FROM wallets WHERE id = ?', [id]);
  if (walletRows.length === 0) throw refuse(404, 'Wallet not found');
  // A positive balance is real money that would vanish with the wallet. A
  // negative balance is only ever a bookkeeping artefact, so it may be deleted.
  if (Number(walletRows[0].balance) > 0) {
    throw refuse(400, 'Cannot delete a wallet that still holds funds. Transfer its balance to another wallet first.');
  }

  // Only *live* references should block deletion — the error message promises
  // this. Withdrawn FDs, settled loans and voided ledger rows are historical.
  const [incomeRef] = await conn.query("SELECT COUNT(*) as count FROM income_ledger WHERE wallet_id = ? AND status = 'Active'", [id]);
  const [expenseRef] = await conn.query("SELECT COUNT(*) as count FROM expense_ledger WHERE wallet_id = ? AND status = 'Active'", [id]);
  const [loanRef] = await conn.query(
    `SELECT COUNT(*) as count FROM loans WHERE status IN ('Active', 'Overdue')
         AND (disbursement_wallet_id = ? OR id IN (SELECT loan_id FROM loan_topups WHERE wallet_id = ?))`,
    [id, id]
  );
  const [fdRef] = await conn.query("SELECT COUNT(*) as count FROM fixed_deposits WHERE linked_wallet_id = ? AND status = 'Active'", [id]);

  if (Number(incomeRef[0].count) > 0 || Number(expenseRef[0].count) > 0 || Number(loanRef[0].count) > 0 || Number(fdRef[0].count) > 0) {
    throw refuse(400, 'Cannot delete a wallet that has active transactions, loans, or fixed deposits linked to it. Transfer funds and resolve those first.');
  }

  // Ledger rows carry a NOT NULL wallet_id foreign key and must be kept for
  // audit, so a wallet with any transaction history can't be hard-deleted —
  // it can only be inactivated. Loans/FDs use nullable FKs, so their closed
  // rows can simply be detached before the delete.
  const [ledgerHistory] = await conn.query(
    'SELECT (SELECT COUNT(*) FROM income_ledger WHERE wallet_id = ?) + (SELECT COUNT(*) FROM expense_ledger WHERE wallet_id = ?) AS count',
    [id, id]
  );
  if (Number(ledgerHistory[0].count) > 0) {
    throw refuse(400, 'This wallet has transaction history and cannot be deleted. Inactivate it instead to preserve the records.');
  }

  await conn.query('UPDATE fixed_deposits SET linked_wallet_id = NULL WHERE linked_wallet_id = ?', [id]);
  await conn.query('UPDATE loans SET disbursement_wallet_id = NULL WHERE disbursement_wallet_id = ?', [id]);
  await conn.query('DELETE FROM wallets WHERE id = ?', [id]);
}

module.exports = { listWallets, createWallet, updateWallet, toggleWallet, transfer, deposit, deleteWallet };
