// Member-scoped queries shared by the staff routes (members.routes.js) and
// the member app's /me routes (me.routes.js), so the two views cannot drift.

// The member's full financial history: contributions, payouts, loans and
// guarantees given. `runner` may be a pool or an open connection.
async function getMemberStatement(runner, memberId) {
  const [income] = await runner.query(`
    SELECT i.id, i.date, i.amount, i.status, i.payment_method, i.loan_id, t.name as type_name, t.code as type_code
    FROM income_ledger i JOIN income_types t ON i.income_type_id = t.id
    WHERE i.member_id = ? ORDER BY i.date DESC, i.id DESC
  `, [memberId]);

  const [expenses] = await runner.query(`
    SELECT e.id, e.date, e.amount, e.status, e.payment_method, t.name as type_name, t.code as type_code
    FROM expense_ledger e JOIN expense_types t ON e.expense_type_id = t.id
    WHERE e.member_id = ? ORDER BY e.date DESC, e.id DESC
  `, [memberId]);

  const [loans] = await runner.query(`
    SELECT id, principal_amount, principal_owed, interest_owed, fines_owed, date_issued, status, is_migrated,
           (SELECT COUNT(*) FROM loan_topups WHERE loan_id = loans.id) AS topup_count,
           (SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') FROM loan_topups WHERE loan_id = loans.id) AS last_topup_date
    FROM loans WHERE member_id = ? ORDER BY date_issued DESC
  `, [memberId]);

  const [guarantees] = await runner.query(`
    SELECT l.id, l.date_issued, l.status, m.full_name as borrower_name
    FROM loan_guarantors lg
    JOIN loans l ON lg.loan_id = l.id
    JOIN members m ON l.member_id = m.id
    WHERE lg.member_id = ? AND l.status IN ('Active', 'Overdue')
  `, [memberId]);

  return {
    income: income.map(r => ({ ...r, amount: Number(r.amount) })),
    expenses: expenses.map(r => ({ ...r, amount: Number(r.amount) })),
    loans: loans.map(r => ({
      ...r,
      principal_amount: Number(r.principal_amount),
      principal_owed: Number(r.principal_owed),
      interest_owed: Number(r.interest_owed),
      fines_owed: Number(r.fines_owed),
      is_migrated: Number(r.is_migrated),
      topup_count: Number(r.topup_count)
    })),
    guarantees
  };
}

// One loan as its member sees it: figures, guarantor names (never their NIC
// or phone), payments and top-ups (never the office's notes, reference,
// wallet or who entered it). The caller checks who may see the loan and
// brings its figures up to date first. Officers with loans.view see the same.
async function getLoanView(conn, loanId) {
  const [loanRows] = await conn.query(
    `SELECT l.id, l.principal_amount, l.principal_owed, l.interest_owed, l.fines_owed,
            l.purpose, DATE_FORMAT(l.date_issued, '%Y-%m-%d') as date_issued, l.status, l.is_migrated
     FROM loans l WHERE l.id = ?`,
    [loanId]
  );

  // Guarantor names only — no NIC/phone of other members to the app
  const [guarantors] = await conn.query(
    `SELECT m.full_name FROM loan_guarantors lg JOIN members m ON lg.member_id = m.id WHERE lg.loan_id = ?`,
    [loanId]
  );

  const [payments] = await conn.query(
    `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') as date, principal_paid, interest_paid, fines_paid
     FROM loan_payments WHERE loan_id = ? ORDER BY date DESC, id DESC`,
    [loanId]
  );

  // Top-ups: the member's own figures, never the office's notes, reference,
  // wallet or who entered it
  const [topups] = await conn.query(
    `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') as date, amount, arrears_interest, arrears_fines, cash_paid, settlement_payment_id
     FROM loan_topups WHERE loan_id = ? ORDER BY date DESC, id DESC`,
    [loanId]
  );
  const settles = new Map(topups.filter(u => u.settlement_payment_id).map(u => [Number(u.settlement_payment_id), u.id]));

  const l = loanRows[0];
  return {
    ...l,
    first_amount: Number(l.principal_amount) - topups.reduce((s, u) => s + Number(u.amount), 0),
    topups: topups.map(u => ({
      id: u.id,
      date: u.date,
      amount: Number(u.amount),
      arrears_interest: Number(u.arrears_interest),
      arrears_fines: Number(u.arrears_fines),
      cash_paid: Number(u.cash_paid)
    })),
    principal_amount: Number(l.principal_amount),
    principal_owed: Number(l.principal_owed),
    interest_owed: Number(l.interest_owed),
    fines_owed: Number(l.fines_owed),
    is_migrated: Number(l.is_migrated),
    guarantors: guarantors.map(g => g.full_name),
    payments: payments.map(p => ({
      ...p,
      settles_topup_id: settles.get(Number(p.id)) ?? null,
      principal_paid: Number(p.principal_paid),
      interest_paid: Number(p.interest_paid),
      fines_paid: Number(p.fines_paid)
    }))
  };
}

module.exports = { getMemberStatement, getLoanView };
