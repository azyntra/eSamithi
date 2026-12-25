const { societyToday } = require('./attendance');
const { getRates, replayLoan } = require('./loanAccrual');

// The loan ledger for printing (Loans → Print ledger): every loan not paid
// off, with what moved its balance since the starting figures, worked out by
// the loan engine. Read only. A defaulted loan is no longer charged, so it is
// shown with its stored figures and no entries.
async function loanLedgerReport(pool, { today = societyToday() } = {}) {
  const rates = await getRates(pool);
  const [rows] = await pool.query(
    `SELECT l.id, l.status, l.ledger_page, l.principal_amount, l.principal_owed, l.interest_owed, l.fines_owed,
            DATE_FORMAT(l.date_issued, '%Y-%m-%d') AS date_issued, m.full_name AS member_name, m.society_id,
            (SELECT DATE_FORMAT(MAX(p.date), '%Y-%m-%d') FROM loan_payments p WHERE p.loan_id = l.id) AS last_payment_date
       FROM loans l JOIN members m ON m.id = l.member_id
      WHERE l.status <> 'Paid' ORDER BY l.id`
  );
  const loans = [];
  for (const row of rows) {
    const replay = await replayLoan(pool, row.id, today, rates);
    if (!replay) continue;
    const { opening, result, payments } = replay;
    const defaulted = row.status === 'Defaulted';
    const bills = new Map(payments.map((p) => [p.id, p.bill_no]));
    loans.push({
      ...row,
      principal_amount: Number(row.principal_amount),
      status: defaulted ? row.status : result.status,
      principal_owed: defaulted ? Number(row.principal_owed) : result.principal,
      interest_owed: defaulted ? Number(row.interest_owed) : result.interest,
      fines_owed: defaulted ? Number(row.fines_owed) : result.fines,
      opening: { date: opening.chargeDate, principal: opening.principal, interest: opening.interest, fines: opening.fines },
      entries: defaulted ? [] : result.entries.map((e) => (e.kind === 'payment' ? { ...e, bill_no: bills.get(e.id) || null } : e))
    });
  }
  return { as_of: today, loans };
}

module.exports = { loanLedgerReport };
