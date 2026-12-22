// Expenses: the one rule book for money going out (OFFICER-ROLES §8.4).
// Each write takes a connection already inside a transaction.
const { refuse } = require('./common');

// GET list: { transactions, total, active_total }. Without page/limit it
// returns everything (used by CSV export).
async function listExpenses(runner, query) {
  const { from, to, search, type_id } = query;
  const where = [];
  const params = [];

  if (from) { where.push('e.date >= ?'); params.push(from); }
  if (to) { where.push('e.date <= ?'); params.push(to); }
  if (type_id) { where.push('e.expense_type_id = ?'); params.push(parseInt(type_id)); }
  if (search && search.trim()) {
    where.push('(m.full_name LIKE ? OR e.vendor_name LIKE ? OR m.nic LIKE ? OR m.society_id LIKE ? OR t.name LIKE ? OR e.voucher_no LIKE ? OR e.notes LIKE ?)');
    const pattern = `%${search.trim()}%`;
    params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const baseFrom = `
      FROM expense_ledger e
      JOIN wallets w ON e.wallet_id = w.id
      JOIN expense_types t ON e.expense_type_id = t.id
      LEFT JOIN members m ON e.member_id = m.id
      ${whereClause}
    `;

  const [countRows] = await runner.query(`SELECT COUNT(*) as total, COALESCE(SUM(CASE WHEN e.status = 'Active' THEN e.amount ELSE 0 END), 0) as active_total ${baseFrom}`, params);
  const total = Number(countRows[0].total);
  const activeTotal = Number(countRows[0].active_total);

  let limitClause = '';
  if (query.page || query.limit) {
    const page = parseInt(query.page) || 1;
    const limit = Math.min(parseInt(query.limit) || 25, 500);
    limitClause = `LIMIT ${limit} OFFSET ${(page - 1) * limit}`;
  }

  const [rows] = await runner.query(`
      SELECT e.*, w.name as wallet_name, t.name as expense_type_name, t.code as expense_type_code,
             COALESCE(m.full_name, e.vendor_name) as recipient_name,
             m.nic as member_nic
      ${baseFrom}
      ORDER BY e.date DESC, e.id DESC
      ${limitClause}
    `, params);

  return {
    transactions: rows.map(r => ({
      ...r,
      amount: Number(r.amount),
      quantity: Number(r.quantity),
      unit_price: Number(r.unit_price)
    })),
    total,
    active_total: activeTotal
  };
}

// Record one expense and take it from its wallet. Returns the new row's id.
async function recordExpense(conn, d) {
  const [wallet] = await conn.query('SELECT balance FROM wallets WHERE id = ?', [d.wallet_id]);
  if (wallet.length === 0) throw refuse(404, 'Selected wallet not found');
  if (Number(wallet[0].balance) < d.amount) throw refuse(400, 'Insufficient funds in the selected wallet');

  const [result] = await conn.query(
    `INSERT INTO expense_ledger (
        date, recipient_type, member_id, vendor_name, expense_type_id,
        amount, quantity, unit_price, death_reference, payment_method,
        wallet_id, voucher_no, notes, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
    [d.date, d.recipient_type, d.member_id || null, d.vendor_name || null,
      d.expense_type_id, d.amount, d.quantity || 1, d.unit_price || 0,
      d.death_reference || null, d.payment_method, d.wallet_id,
      d.voucher_no || null, d.notes || null]
  );

  await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [d.amount, d.wallet_id]);
  return result.insertId;
}

// Void an expense and give its amount back to the wallet
async function voidExpense(conn, id, reason) {
  const [ledger] = await conn.query('SELECT amount, wallet_id, status FROM expense_ledger WHERE id = ?', [id]);
  if (ledger.length === 0) throw refuse(404, 'Transaction not found');
  if (ledger[0].status === 'Void') throw refuse(400, 'Transaction is already voided');

  await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [Number(ledger[0].amount), ledger[0].wallet_id]);
  await conn.query("UPDATE expense_ledger SET status = 'Void', void_reason = ? WHERE id = ?", [reason, id]);
}

// Delete a row for good: only once it is void
async function deleteVoidExpense(conn, id) {
  const [ledger] = await conn.query('SELECT status FROM expense_ledger WHERE id = ?', [id]);
  if (ledger.length === 0) throw refuse(404, 'Transaction not found');
  if (ledger[0].status !== 'Void') throw refuse(400, 'Only voided transactions can be permanently deleted');
  await conn.query('DELETE FROM expense_ledger WHERE id = ?', [id]);
}

module.exports = { listExpenses, recordExpense, voidExpense, deleteVoidExpense };
