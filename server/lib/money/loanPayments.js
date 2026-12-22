// Loan repayments: the one rule book for recording, previewing and undoing a
// payment on a loan (OFFICER-ROLES §8.4). The office routes
// (routes/loans.routes.js) call these, and so will the officer routes. The
// figures themselves come from lib/loanAccrual.js. Writes take a connection
// already inside a transaction.
const { syncLoan, previewPayment, getRates, loadLoan } = require('../loanAccrual');
const { societyToday } = require('../attendance');
const { fail, isDate, rupees } = require('./common');

// The date rules for a payment: a real date, not in the future, not before
// the loan was issued, and not before the loan's starting figures (payments
// before then are already inside them).
function checkPaymentDate(loan, date, today) {
  if (!isDate(date)) throw fail(400, 'A valid payment date is required', 'BAD_DATE');
  if (date > today) throw fail(400, 'The payment date cannot be in the future', 'FUTURE_DATE');
  if (date < loan.date_issued) throw fail(400, 'The payment date cannot be before the loan was issued', 'BEFORE_ISSUE');
  const start = loan.opening_charge_date || loan.last_accrual_date;
  if (start && date < start) {
    throw fail(400, `Payments dated before ${start} are already part of this loan's starting figures`, 'BEFORE_OPENING');
  }
}

function overpayError(overpaid) {
  const first = overpaid[0];
  if (first.id === 'new') {
    return fail(400, `Payment exceeds the balance owed on ${first.date} (${rupees(first.owed)})`, 'OVERPAY');
  }
  return fail(400, `This payment would make the later payment of ${first.date} more than was owed then. Check the dates and amounts.`, 'OVERPAY_LATER');
}

// A split by hand that does not fit the balance on its date (lib/loanAccrual.js
// `misfits`): the new payment's own split, or a later one this change would
// break. A split chosen by hand never moves, so the change is refused.
function misfitError(misfits) {
  const m = misfits[0];
  if (m.id !== 'new') {
    return fail(400, `This would no longer fit the split chosen by hand for the payment of ${m.date}. Undo that payment first, then enter it again.`, 'SPLIT_LATER');
  }
  if (m.reason === 'fine_first') {
    return fail(400, `The fine of ${rupees(m.before.fines)} is paid first, so only ${rupees(m.available)} is left for interest and capital`, 'SPLIT_FINE_FIRST');
  }
  if (m.reason === 'fine') {
    return fail(400, `The fine part is more than the fine owed on ${m.date} (${rupees(m.before.fines)})`, 'SPLIT_FINE');
  }
  if (m.reason === 'parts') {
    return fail(400, 'The fine and capital parts together are more than the payment', 'BAD_SPLIT');
  }
  if (m.reason === 'principal') {
    return fail(400, `The capital part is more than the capital owed on ${m.date} (${rupees(m.before.principal)})`, 'SPLIT_PRINCIPAL');
  }
  return fail(400, `The interest part (${rupees(m.available - m.chosen)}) is more than the interest owed on ${m.date} (${rupees(m.before.interest)}). Put more in capital.`, 'SPLIT_INTEREST');
}

// The capital part of a payment split by hand, in cents; null = split automatically
function chosenPrincipalOf(v, amount) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw fail(400, 'The capital part must be zero or more', 'BAD_SPLIT');
  const c = Math.round(n);
  if (c > amount) throw fail(400, 'The capital part cannot be more than the payment', 'BAD_SPLIT');
  return c;
}

// The fine part of a payment split by hand in all three parts, in cents; null =
// the fine is paid first. Only with a capital part.
function chosenFinesOf(v, amount, chosenPrincipal) {
  if (v === undefined || v === null || v === '') return null;
  if (chosenPrincipal == null) throw fail(400, 'A fine part needs a capital part too', 'BAD_SPLIT');
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw fail(400, 'The fine part must be zero or more', 'BAD_SPLIT');
  const c = Math.round(n);
  if (c + chosenPrincipal > amount) throw fail(400, 'The fine and capital parts together are more than the payment', 'BAD_SPLIT');
  return c;
}

// The balance on a date and how a payment would be split, before anything is
// recorded. Writes nothing. q = { date, amount, principal_part?, fine_part? }
async function previewRepayment(runner, loanId, q) {
  const date = String(q.date || '');
  const amount = Math.max(0, Math.round(Number(q.amount) || 0));
  // principal_part previews a split by hand; past the payment it is left to
  // the error below rather than refused, so the dialog can say why
  const chosen = q.principal_part === undefined || q.principal_part === '' ? null : Math.max(0, Math.round(Number(q.principal_part) || 0));
  // fine_part (with principal_part) chooses the fine part too
  const chosenFines = chosen == null || q.fine_part === undefined || q.fine_part === '' ? null : Math.max(0, Math.round(Number(q.fine_part) || 0));
  const today = societyToday();
  const loan = await loadLoan(runner, loanId, { lock: false });
  if (!loan) throw fail(404, 'Loan not found');
  checkPaymentDate(loan, date, today);
  const rates = await getRates(runner);
  const p = await previewPayment(runner, loanId, { date, amount, chosenPrincipal: chosen, chosenFines }, rates, { today });
  const before = p.split.before;
  return {
    date,
    before: { principal_owed: before.principal, interest_owed: before.interest, fines_owed: before.fines },
    allocation: { fines_paid: p.split.fines, interest_paid: p.split.interest, principal_paid: p.split.principal },
    by_hand: chosen != null,
    fine_by_hand: chosenFines != null,
    later_payments: p.later,
    error: p.overpaid.length > 0 ? overpayError(p.overpaid).message : p.misfits.length > 0 ? misfitError(p.misfits).message : null
  };
}

// Record a payment on its real date. The loan is worked out again from its
// starting figures with this payment in date order: fines → interest →
// principal on the balance of that day. Interest and fine portions become
// Income rows; principal never does. The whole amount goes into the wallet.
// b = { amount, wallet_id, payment_method?, notes?, bill_no?, date?, principal_part?, fine_part? }
async function recordRepayment(conn, loanId, b) {
  const { amount, wallet_id, payment_method, notes } = b;
  // Receipt-book number from the paper bill the officer just wrote (optional)
  const billNo = String(b.bill_no ?? '').trim().slice(0, 50) || null;
  const today = societyToday();
  const date = b.date ? String(b.date).slice(0, 10) : today;

  if (!amount || Number(amount) <= 0) throw fail(400, 'Repayment amount must be greater than zero');
  if (!wallet_id) throw fail(400, 'A wallet must be selected to receive the repayment');

  const [walletRows] = await conn.query('SELECT id, is_active FROM wallets WHERE id = ?', [wallet_id]);
  if (walletRows.length === 0) throw fail(404, 'Wallet not found');
  if (!Number(walletRows[0].is_active)) throw fail(400, 'Cannot receive payments into an inactive wallet');

  // Bring the loan up to date (and lock it) before anything else
  const rates = await getRates(conn);
  const loan = await syncLoan(conn, loanId, rates, { today });
  if (!loan) throw fail(404, 'Loan not found');
  if (loan.status !== 'Active' && loan.status !== 'Overdue') {
    throw fail(400, `Cannot record a repayment on a ${loan.status} loan`);
  }
  checkPaymentDate(loan, date, today);

  // The same bill entered twice is the likeliest mistake when a pile of
  // paper bills is caught up on: one bill number, one payment per loan
  if (billNo) {
    const [[dup]] = await conn.query(
      "SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date FROM loan_payments WHERE loan_id = ? AND bill_no = ? LIMIT 1",
      [loanId, billNo]
    );
    if (dup) throw fail(409, `Bill No ${billNo} is already recorded for this loan (dated ${dup.date})`, 'DUPLICATE_BILL');
  }

  const payment = Math.round(Number(amount));
  // Split by hand: the capital part the officer chose, and the fine part if
  // they chose that too (else the fine is paid first); the rest is interest
  const chosenPrincipal = chosenPrincipalOf(b.principal_part, payment);
  const chosenFines = chosenFinesOf(b.fine_part, payment, chosenPrincipal);
  const check = await previewPayment(conn, loanId, { date, amount: payment, chosenPrincipal, chosenFines }, rates, { today });
  if (check.overpaid.length > 0) throw overpayError(check.overpaid);
  if (check.misfits.length > 0) throw misfitError(check.misfits);

  const [ins] = await conn.query(
    `INSERT INTO loan_payments (loan_id, date, amount, principal_paid, interest_paid, fines_paid, bill_no, wallet_id, payment_method, notes, in_opening, chosen_principal, chosen_fines)
       VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?, ?, 0, ?, ?)`,
    [loanId, date, payment, billNo, wallet_id, payment_method || 'Cash', notes ? String(notes).slice(0, 255) : null, chosenPrincipal, chosenFines]
  );

  // The full payment (principal included) lands in the wallet as cash
  await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [payment, wallet_id]);

  // Splits and income rows for this payment and any later one it moves
  const after = await syncLoan(conn, loanId, rates, { today });
  const [[row]] = await conn.query('SELECT principal_paid, interest_paid, fines_paid FROM loan_payments WHERE id = ?', [ins.insertId]);

  return {
    id: ins.insertId,
    allocation: { fines_paid: Number(row.fines_paid), interest_paid: Number(row.interest_paid), principal_paid: Number(row.principal_paid) },
    status: after.status,
    later_payments: check.later
  };
}

// Undo a payment entered by mistake. Its income rows go, the wallet gives the
// cash back, and the loan (and any later payment's split) is worked out
// again. Payments inside the starting figures cannot be undone. Returns the
// loan's status afterwards.
async function undoRepayment(conn, loanId, paymentId) {
  const loan = await loadLoan(conn, loanId);
  if (!loan) throw fail(404, 'Loan not found');
  if (loan.status === 'Defaulted') throw fail(400, 'Cannot change payments on a Defaulted loan');

  const [[pay]] = await conn.query(
    'SELECT id, amount, wallet_id, in_opening, income_ledger_id, fine_ledger_id FROM loan_payments WHERE id = ? AND loan_id = ? FOR UPDATE',
    [paymentId, loanId]
  );
  if (!pay) throw fail(404, 'Payment not found');
  if (Number(pay.in_opening)) {
    throw fail(400, "This payment is part of the loan's starting figures and cannot be undone", 'IN_OPENING');
  }
  const [[settles]] = await conn.query('SELECT 1 AS yes FROM loan_topups WHERE settlement_payment_id = ? LIMIT 1', [paymentId]);
  if (settles) throw fail(400, 'This payment was settled from a top-up. Undo the top-up instead.', 'TOPUP_SETTLEMENT');
  // Undoing raises what was owed after it: a later split by hand must still fit
  const rates = await getRates(conn);
  const check = await previewPayment(conn, loanId, { without: paymentId }, rates);
  if (check.misfits.length > 0) throw misfitError(check.misfits);

  await conn.query('UPDATE loan_payments SET income_ledger_id = NULL, fine_ledger_id = NULL WHERE id = ?', [paymentId]);
  const ledgerIds = [pay.income_ledger_id, pay.fine_ledger_id].filter(Boolean);
  if (ledgerIds.length) await conn.query('DELETE FROM income_ledger WHERE id IN (?)', [ledgerIds]);
  await conn.query('DELETE FROM loan_payments WHERE id = ?', [paymentId]);
  if (pay.wallet_id) await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [Number(pay.amount), pay.wallet_id]);

  const after = await syncLoan(conn, loanId, rates);
  return after.status;
}

module.exports = {
  checkPaymentDate, overpayError, misfitError, chosenPrincipalOf, chosenFinesOf,
  previewRepayment, recordRepayment, undoRepayment
};
