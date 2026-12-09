const express = require('express');
const { getPool } = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { getSetting, isMigrationMode } = require('../lib/settings');
// Accrual engine lives in lib/ so the member app's /me routes share it
const { syncLoan, previewPayment, previewAdjustment, getRates, loadLoan } = require('../lib/loanAccrual');
const { societyToday } = require('../lib/attendance');
const router = express.Router();
router.use(authMiddleware);

// GET /api/v1/loans — accrues pending interest/fines, then lists the portfolio
router.get('/', async (_req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const { interestRate, fineRate } = await getRates(conn);

    const [activeLoans] = await conn.query("SELECT id FROM loans WHERE status IN ('Active', 'Overdue')");
    for (const l of activeLoans) {
      await syncLoan(conn, l.id, { interestRate, fineRate });
    }
    await conn.commit();

    // Starting figures and what has been paid since go with each row, for the
    // treasurer's check list (Export CSV) and the "no payments entered" warning
    const [rows] = await conn.query(`
      SELECT l.*, m.full_name as member_name, m.nic as member_nic,
             m.society_id as member_society_id,
             w.name as disbursement_wallet_name,
             DATE_FORMAT(l.opening_charge_date, '%Y-%m-%d') as opening_charge_date,
             (SELECT COUNT(*) FROM loan_guarantors WHERE loan_id = l.id) as guarantor_count,
             (SELECT COUNT(*) FROM loan_payments WHERE loan_id = l.id AND in_opening = 0) as payments_since_count,
             (SELECT COALESCE(SUM(amount), 0) FROM loan_payments WHERE loan_id = l.id AND in_opening = 0) as payments_since_total,
             (SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') FROM loan_payments WHERE loan_id = l.id) as last_payment_date,
             (SELECT COUNT(*) FROM loan_adjustments WHERE loan_id = l.id) as corrections_count
      FROM loans l
      JOIN members m ON l.member_id = m.id
      LEFT JOIN wallets w ON l.disbursement_wallet_id = w.id
      ORDER BY l.date_issued DESC, l.id DESC
    `);
    res.json(rows.map(r => ({
      ...r,
      principal_amount: Number(r.principal_amount),
      principal_owed: Number(r.principal_owed),
      interest_owed: Number(r.interest_owed),
      fines_owed: Number(r.fines_owed),
      is_migrated: Number(r.is_migrated),
      guarantor_count: Number(r.guarantor_count),
      opening_principal: r.opening_principal == null ? null : Number(r.opening_principal),
      opening_interest: r.opening_interest == null ? null : Number(r.opening_interest),
      opening_fines: r.opening_fines == null ? null : Number(r.opening_fines),
      payments_since_count: Number(r.payments_since_count),
      payments_since_total: Number(r.payments_since_total),
      corrections_count: Number(r.corrections_count)
    })));
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// Shared issuance validations (Req 5).
// A member may hold several loans at once; max_loan_limit caps their TOTAL
// outstanding principal, so repayments free up borrowing headroom. A limit of
// 0 disables the cap entirely.
// How many different borrowers one member may guarantee at once (staff asked
// for 10, up from 2, on 9 Dec 2026).
const MAX_BORROWERS_PER_GUARANTOR = 10;

async function validateLoanRules(conn, memberId, principalAmount, guarantorIds) {
  const maxLimit = Number(await getSetting('max_loan_limit', conn)) || 0;
  if (maxLimit > 0) {
    const [[exp]] = await conn.query(
      `SELECT COALESCE(SUM(principal_owed), 0) AS exposure
       FROM loans WHERE member_id = ? AND status IN ('Active', 'Overdue')`,
      [memberId]
    );
    const exposure = Number(exp.exposure);
    const headroom = maxLimit - exposure;
    if (principalAmount > headroom) {
      throw Object.assign(new Error(
        `This loan would exceed the member's loan limit of Rs. ${maxLimit / 100}. ` +
        `Outstanding principal is Rs. ${exposure / 100}; only Rs. ${Math.max(headroom, 0) / 100} is available.`
      ), { statusCode: 400 });
    }
  }

  const ids = (guarantorIds || []).map(Number);
  if (ids.length !== 2 || ids[0] === ids[1]) {
    throw Object.assign(new Error('Exactly two different guarantors must be selected'), { statusCode: 400 });
  }
  if (ids.includes(Number(memberId))) {
    throw Object.assign(new Error('The borrower cannot be their own guarantor'), { statusCode: 400 });
  }
  for (const gid of ids) {
    // The cap is on DISTINCT borrowers, not loans: backing another loan of a
    // borrower they already guarantee consumes no extra slot.
    const [gRows] = await conn.query(
      `SELECT COUNT(DISTINCT l.member_id) as borrowers
       FROM loan_guarantors lg
       JOIN loans l ON lg.loan_id = l.id
       WHERE lg.member_id = ? AND l.status IN ('Active', 'Overdue') AND l.member_id <> ?`,
      [gid, memberId]
    );
    if (Number(gRows[0].borrowers) >= MAX_BORROWERS_PER_GUARANTOR) {
      const [nameRows] = await conn.query('SELECT full_name FROM members WHERE id = ?', [gid]);
      const name = nameRows.length > 0 ? nameRows[0].full_name : `Member #${gid}`;
      throw Object.assign(new Error(`${name} is already guaranteeing loans for ${MAX_BORROWERS_PER_GUARANTOR} other members and cannot guarantee an additional borrower`), { statusCode: 400 });
    }
  }
  return ids;
}

// POST /api/v1/loans — issue a new loan (deducts from wallet)
router.post('/', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;

    const guarantorIds = await validateLoanRules(conn, d.member_id, d.principal_amount, d.guarantor_ids);

    const [wallet] = await conn.query('SELECT balance FROM wallets WHERE id = ?', [d.disbursement_wallet_id]);
    if (wallet.length === 0) throw Object.assign(new Error('Disbursement wallet not found'), { statusCode: 404 });
    if (Number(wallet[0].balance) < d.principal_amount) throw Object.assign(new Error('Insufficient funds to disburse this loan'), { statusCode: 400 });

    // accrual_day pins the monthly charge to the issue day-of-month so it never
    // drifts through short months (see migration 012).
    const [result] = await conn.query(
      `INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, notes, date_issued, status, is_migrated, last_accrual_date, accrual_day, disbursement_wallet_id,
                          opening_principal, opening_interest, opening_fines, opening_charge_date)
       VALUES (?, ?, ?, 0, 0, ?, ?, ?, 'Active', 0, ?, DAY(?), ?, ?, 0, 0, ?)`,
      [d.member_id, d.principal_amount, d.principal_amount, d.purpose || null, String(d.notes ?? '').trim().slice(0, 255) || null, d.date_issued, d.date_issued, d.date_issued, d.disbursement_wallet_id, d.principal_amount, d.date_issued]
    );
    const loanId = result.insertId;

    for (const gid of guarantorIds) {
      await conn.query('INSERT INTO loan_guarantors (loan_id, member_id) VALUES (?, ?)', [loanId, gid]);
    }

    await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [d.principal_amount, d.disbursement_wallet_id]);

    await conn.commit();
    res.json({ success: true, id: loanId });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// POST /api/v1/loans/migrate — enter an existing active loan (Migration Mode only).
// Records the loan's current position without touching wallets or ledgers.
router.post('/migrate', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const d = req.body;

    if (!(await isMigrationMode(conn))) {
      throw Object.assign(new Error('Existing loans can only be entered while the system is in Migration Mode'), { statusCode: 400 });
    }
    if (!d.member_id || !d.principal_owed || Number(d.principal_owed) <= 0) {
      throw Object.assign(new Error('Borrower and remaining principal are required'), { statusCode: 400 });
    }

    const principalOwed = Number(d.principal_owed);
    // The original face value must be stated explicitly. Defaulting it to the
    // remaining balance (the old behaviour) recorded a figure the loan never had.
    const principalAmount = d.principal_amount == null || d.principal_amount === ''
      ? principalOwed
      : Number(d.principal_amount);
    if (!Number.isFinite(principalAmount) || principalAmount < principalOwed) {
      throw Object.assign(new Error('Original principal cannot be less than the remaining principal'), { statusCode: 400 });
    }

    const interestOwed = Number(d.interest_owed) || 0;
    const finesOwed = Number(d.fines_owed) || 0;
    if (interestOwed < 0 || finesOwed < 0) {
      throw Object.assign(new Error('Outstanding interest and fines cannot be negative'), { statusCode: 400 });
    }

    // "Balances as of" — the date the society's paper figures were computed
    // through. Interest resumes from exactly here, so no part-month is lost or
    // double-charged and the charge day keeps matching the borrower's passbook.
    // Defaults to today, which is the old behaviour.
    // DATE_FORMAT, not raw CURDATE(): mysql2 hands DATE values back as JS Date
    // objects, and String(date).slice(0,10) yields "Tue Jul 28" — which then
    // fails to insert. Formatting in SQL guarantees 'YYYY-MM-DD' strings.
    const [[dateCheck]] = await conn.query(
      `SELECT DATE_FORMAT(COALESCE(?, CURDATE()), '%Y-%m-%d') AS as_of,
              DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today,
              DATE_FORMAT(?, '%Y-%m-%d') AS issued`,
      [d.as_of_date || null, d.date_issued || null]
    );
    const asOf = String(dateCheck.as_of).slice(0, 10);
    const today = String(dateCheck.today).slice(0, 10);
    // An unknown issue date falls back to the as-of date, not today: the paper
    // record often omits it, and defaulting to today would make every past
    // as-of date look like it predates the loan.
    const issued = dateCheck.issued ? String(dateCheck.issued).slice(0, 10) : asOf;
    if (asOf > today) {
      throw Object.assign(new Error('The "balances as of" date cannot be in the future'), { statusCode: 400 });
    }
    if (asOf < issued) {
      throw Object.assign(new Error('The "balances as of" date cannot be before the loan was issued'), { statusCode: 400 });
    }

    // No one-loan guard and no exposure cap here: migration records the paper
    // ledger as it stands, and a member may genuinely hold several loans on
    // paper (possibly above today's configured limit).

    // Guarantors are optional here (old paper records often omit them), but
    // whatever is entered must be sane — and it counts toward the society's
    // exposure limits from then on.
    const guarantorIds = [...new Set((d.guarantor_ids || []).map(Number).filter(Boolean))];
    if (guarantorIds.includes(Number(d.member_id))) {
      throw Object.assign(new Error('The borrower cannot be their own guarantor'), { statusCode: 400 });
    }
    if (guarantorIds.length > 0) {
      const [known] = await conn.query('SELECT id FROM members WHERE id IN (?)', [guarantorIds]);
      if (known.length !== guarantorIds.length) {
        throw Object.assign(new Error('One of the selected guarantors is not a member'), { statusCode: 400 });
      }
    }

    // Status follows the figures instead of being hardcoded 'Active': unpaid
    // fines mean the loan is behind. 'Defaulted' can be stated explicitly.
    const status = d.status === 'Defaulted' ? 'Defaulted' : finesOwed > 0 ? 'Overdue' : 'Active';

    const [result] = await conn.query(
      `INSERT INTO loans (member_id, principal_amount, principal_owed, interest_owed, fines_owed, purpose, date_issued, status, is_migrated, last_accrual_date, accrual_day, disbursement_wallet_id,
                          opening_principal, opening_interest, opening_fines, opening_charge_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, DAY(?), NULL, ?, ?, ?, ?)`,
      [
        d.member_id,
        principalAmount,
        principalOwed,
        interestOwed,
        finesOwed,
        d.purpose || 'Migrated from paper records',
        issued,
        status,
        asOf,
        asOf,
        principalOwed,
        interestOwed,
        finesOwed,
        asOf
      ]
    );
    const loanId = result.insertId;

    for (const gid of guarantorIds) {
      await conn.query('INSERT INTO loan_guarantors (loan_id, member_id) VALUES (?, ?)', [loanId, gid]);
    }

    await conn.commit();
    res.json({ success: true, id: loanId });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(String(v)));
const rupees = (cents) => `Rs. ${(cents / 100).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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

// GET /api/v1/loans/:id/preview?date=&amount= — the balance on that date and
// how a payment would be split, before anything is recorded. A GET, so a
// view-only login can see it too; it writes nothing.
router.get('/:id(\\d+)/preview', async (req, res, next) => {
  try {
    const pool = getPool();
    const loanId = parseInt(req.params.id);
    const date = String(req.query.date || '');
    const amount = Math.max(0, Math.round(Number(req.query.amount) || 0));
    // ?principal_part= previews a split by hand; past the payment it is left to
    // the error below rather than refused, so the dialog can say why
    const chosen = req.query.principal_part === undefined || req.query.principal_part === '' ? null : Math.max(0, Math.round(Number(req.query.principal_part) || 0));
    const today = societyToday();
    const loan = await loadLoan(pool, loanId, { lock: false });
    if (!loan) throw fail(404, 'Loan not found');
    checkPaymentDate(loan, date, today);
    const rates = await getRates(pool);
    const p = await previewPayment(pool, loanId, { date, amount, chosenPrincipal: chosen }, rates, { today });
    const before = p.split.before;
    res.json({
      date,
      before: { principal_owed: before.principal, interest_owed: before.interest, fines_owed: before.fines },
      allocation: { fines_paid: p.split.fines, interest_paid: p.split.interest, principal_paid: p.split.principal },
      by_hand: chosen != null,
      later_payments: p.later,
      error: p.overpaid.length > 0 ? overpayError(p.overpaid).message : p.misfits.length > 0 ? misfitError(p.misfits).message : null
    });
  } catch (err) { next(err); }
});

// POST /api/v1/loans/:id/repay — record a payment on its real date.
// The loan is worked out again from its starting figures with this payment in
// date order (lib/loanAccrual.js): fines → interest → principal on the balance
// of that day. Interest and fine portions become Income rows; principal never
// does. The whole amount goes into the chosen wallet.
router.post('/:id/repay', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const loanId = parseInt(req.params.id);
    const { amount, wallet_id, payment_method, notes } = req.body;
    // Receipt-book number from the paper bill the officer just wrote (optional)
    const billNo = String(req.body.bill_no ?? '').trim().slice(0, 50) || null;
    const today = societyToday();
    const date = req.body.date ? String(req.body.date).slice(0, 10) : today;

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
    // Split by hand: the capital part the officer chose (the fine is still paid first)
    const chosenPrincipal = chosenPrincipalOf(req.body.principal_part, payment);
    const check = await previewPayment(conn, loanId, { date, amount: payment, chosenPrincipal }, rates, { today });
    if (check.overpaid.length > 0) throw overpayError(check.overpaid);
    if (check.misfits.length > 0) throw misfitError(check.misfits);

    const [ins] = await conn.query(
      `INSERT INTO loan_payments (loan_id, date, amount, principal_paid, interest_paid, fines_paid, bill_no, wallet_id, payment_method, notes, in_opening, chosen_principal)
       VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?, ?, 0, ?)`,
      [loanId, date, payment, billNo, wallet_id, payment_method || 'Cash', notes ? String(notes).slice(0, 255) : null, chosenPrincipal]
    );

    // The full payment (principal included) lands in the wallet as cash
    await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [payment, wallet_id]);

    // Splits and income rows for this payment and any later one it moves
    const after = await syncLoan(conn, loanId, rates, { today });
    const [[row]] = await conn.query('SELECT principal_paid, interest_paid, fines_paid FROM loan_payments WHERE id = ?', [ins.insertId]);

    await conn.commit();
    res.json({
      success: true,
      id: ins.insertId,
      allocation: { fines_paid: Number(row.fines_paid), interest_paid: Number(row.interest_paid), principal_paid: Number(row.principal_paid) },
      status: after.status,
      later_payments: check.later
    });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// DELETE /api/v1/loans/:id/payments/:paymentId — undo a payment entered by
// mistake. Its income rows go, the wallet gives the cash back, and the loan
// (and any later payment's split) is worked out again. Payments inside the
// starting figures cannot be undone here.
router.delete('/:id(\\d+)/payments/:paymentId(\\d+)', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const loanId = parseInt(req.params.id);
    const paymentId = parseInt(req.params.paymentId);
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
    await conn.commit();
    res.json({ success: true, status: after.status });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// The overpay message for a correction: the payment it would leave paying
// more than was owed on its date
function correctionOverpayError(overpaid) {
  const first = overpaid[0];
  return fail(400, `This correction would make the payment of ${first.date} more than was owed then (${rupees(first.owed)}). Check the figures.`, 'CORRECTION_OVERPAY');
}

const centsOrNull = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e13) throw fail(400, 'Amounts must be zero or more', 'BAD_AMOUNT');
  return Math.round(n);
};

// POST /api/v1/loans/:id/adjustments — correct the interest and/or fine owed
// to the figure in the paper book on a date (lib/loanAccrual.js). The figure
// is set, not added; later payments are split again on the corrected balance.
// A reason is required and the person is recorded, so every correction can be
// seen in the loan's history and undone.
router.post('/:id(\\d+)/adjustments', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const loanId = parseInt(req.params.id);
    const today = societyToday();
    const date = req.body.date ? String(req.body.date).slice(0, 10) : today;
    const interestTo = centsOrNull(req.body.interest_owed);
    const finesTo = centsOrNull(req.body.fines_owed);
    const reason = String(req.body.reason ?? '').trim().slice(0, 255);
    if (interestTo == null && finesTo == null) throw fail(400, 'Enter the corrected interest or fine', 'NO_CHANGE');
    if (reason.length < 3) throw fail(400, 'Please give a reason for the correction', 'REASON_REQUIRED');

    const rates = await getRates(conn);
    const loan = await syncLoan(conn, loanId, rates, { today });
    if (!loan) throw fail(404, 'Loan not found');
    if (loan.status === 'Defaulted') throw fail(400, 'Cannot correct a Defaulted loan');
    checkPaymentDate(loan, date, today);

    const check = await previewAdjustment(conn, loanId, { date, interest: interestTo, fines: finesTo }, rates, { today });
    const before = check.correction.before;
    const changesInterest = interestTo != null && interestTo !== before.interest;
    const changesFines = finesTo != null && finesTo !== before.fines;
    if (!changesInterest && !changesFines) throw fail(400, 'These are already the figures on that date', 'NO_CHANGE');
    if (check.overpaid.length > 0) throw correctionOverpayError(check.overpaid);
    if (check.misfits.length > 0) throw misfitError(check.misfits);

    const [[who]] = await conn.query('SELECT COALESCE(full_name, username) AS name FROM users WHERE id = ?', [req.user?.id || 0]);
    const [ins] = await conn.query(
      `INSERT INTO loan_adjustments (loan_id, date, after_payment_id, interest_from, interest_to, fines_from, fines_to, reason, created_by, created_by_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        loanId, date, check.lastPayment || null,
        changesInterest ? before.interest : null, changesInterest ? interestTo : null,
        changesFines ? before.fines : null, changesFines ? finesTo : null,
        reason, req.user?.id || null, who?.name || req.user?.username || null
      ]
    );

    const after = await syncLoan(conn, loanId, rates, { today });
    await conn.commit();
    res.json({
      success: true,
      id: ins.insertId,
      status: after.status,
      principal_owed: after.principal_owed,
      interest_owed: after.interest_owed,
      fines_owed: after.fines_owed,
      later_payments: check.later
    });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// DELETE /api/v1/loans/:id/adjustments/:adjustmentId — undo a correction.
// The loan (and every later payment's split) is worked out again without it.
router.delete('/:id(\\d+)/adjustments/:adjustmentId(\\d+)', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const loanId = parseInt(req.params.id);
    const adjustmentId = parseInt(req.params.adjustmentId);
    const loan = await loadLoan(conn, loanId);
    if (!loan) throw fail(404, 'Loan not found');
    if (loan.status === 'Defaulted') throw fail(400, 'Cannot change a Defaulted loan');
    const [[adj]] = await conn.query('SELECT id FROM loan_adjustments WHERE id = ? AND loan_id = ? FOR UPDATE', [adjustmentId, loanId]);
    if (!adj) throw fail(404, 'Correction not found');

    const rates = await getRates(conn);
    const check = await previewAdjustment(conn, loanId, { without: adjustmentId }, rates);
    if (check.overpaid.length > 0) throw correctionOverpayError(check.overpaid);
    if (check.misfits.length > 0) throw misfitError(check.misfits);

    await conn.query('DELETE FROM loan_adjustments WHERE id = ?', [adjustmentId]);
    const after = await syncLoan(conn, loanId, rates);
    await conn.commit();
    res.json({ success: true, status: after.status });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

// GET /api/v1/loans/:id — full loan detail: borrower, guarantors, payment history
router.get('/:id(\\d+)', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    const id = parseInt(req.params.id);

    // Bring accruals up to date so the detail view always shows current figures
    await conn.beginTransaction();
    await syncLoan(conn, id, await getRates(conn));
    await conn.commit();

    const [loanRows] = await conn.query(`
      SELECT l.*, DATE_FORMAT(l.opening_charge_date, '%Y-%m-%d') as opening_charge_date,
             m.full_name as member_name, m.nic as member_nic, m.phone as member_phone,
             m.society_id as member_society_id, w.name as disbursement_wallet_name
      FROM loans l
      JOIN members m ON l.member_id = m.id
      LEFT JOIN wallets w ON l.disbursement_wallet_id = w.id
      WHERE l.id = ?
    `, [id]);
    if (loanRows.length === 0) throw Object.assign(new Error('Loan not found'), { statusCode: 404 });

    const [guarantors] = await conn.query(`
      SELECT m.id, m.full_name, m.nic, m.phone
      FROM loan_guarantors lg JOIN members m ON lg.member_id = m.id
      WHERE lg.loan_id = ?
    `, [id]);

    const [payments] = await conn.query(
      "SELECT *, DATE_FORMAT(date, '%Y-%m-%d') as date FROM loan_payments WHERE loan_id = ? ORDER BY date DESC, id DESC",
      [id]
    );

    const [adjustments] = await conn.query(
      `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, interest_from, interest_to, fines_from, fines_to,
              reason, created_by_name, created_at
       FROM loan_adjustments WHERE loan_id = ? ORDER BY date DESC, id DESC`,
      [id]
    );
    const num = (v) => (v == null ? null : Number(v));

    const l = loanRows[0];
    res.json({
      ...l,
      principal_amount: Number(l.principal_amount),
      principal_owed: Number(l.principal_owed),
      interest_owed: Number(l.interest_owed),
      fines_owed: Number(l.fines_owed),
      is_migrated: Number(l.is_migrated),
      opening_principal: l.opening_principal == null ? null : Number(l.opening_principal),
      opening_interest: l.opening_interest == null ? null : Number(l.opening_interest),
      opening_fines: l.opening_fines == null ? null : Number(l.opening_fines),
      guarantors,
      adjustments: adjustments.map(a => ({
        ...a,
        interest_from: num(a.interest_from),
        interest_to: num(a.interest_to),
        fines_from: num(a.fines_from),
        fines_to: num(a.fines_to)
      })),
      payments: payments.map(p => ({
        ...p,
        amount: p.amount == null ? null : Number(p.amount),
        in_opening: Number(p.in_opening),
        chosen_principal: num(p.chosen_principal),
        principal_paid: Number(p.principal_paid),
        interest_paid: Number(p.interest_paid),
        fines_paid: Number(p.fines_paid)
      }))
    });
  } catch (err) { await conn.rollback().catch(() => {}); next(err); } finally { conn.release(); }
});

// GET /api/v1/loans/:id/payments — repayment history for one loan
router.get('/:id/payments', async (req, res, next) => {
  try {
    const [rows] = await getPool().query(
      'SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY date DESC, id DESC',
      [parseInt(req.params.id)]
    );
    res.json(rows.map(r => ({
      ...r,
      principal_paid: Number(r.principal_paid),
      interest_paid: Number(r.interest_paid),
      fines_paid: Number(r.fines_paid)
    })));
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const id = parseInt(req.params.id);

    const [loanRows] = await conn.query('SELECT * FROM loans WHERE id = ?', [id]);
    if (loanRows.length === 0) throw Object.assign(new Error('Loan not found'), { statusCode: 404 });
    const loan = loanRows[0];

    // Reverse every repayment so wallets and the ledger end up exactly as if
    // the loan never existed. Loan-generated ledger rows are always 'Active'
    // (the income module refuses to void them), so their cash is still in the
    // wallet and can be subtracted unconditionally.
    const [ledgerRows] = await conn.query(
      'SELECT id, amount, wallet_id FROM income_ledger WHERE loan_id = ?', [id]
    );
    for (const row of ledgerRows) {
      if (row.wallet_id) {
        await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [Number(row.amount), row.wallet_id]);
      }
    }

    // Principal portions aren't in the ledger — reverse them per payment.
    // Older payments predate the wallet_id column: fall back to the wallet of
    // the payment's linked interest ledger row, then the disbursement wallet.
    const [payments] = await conn.query(
      `SELECT lp.principal_paid, lp.wallet_id, il.wallet_id AS ledger_wallet_id
       FROM loan_payments lp
       LEFT JOIN income_ledger il ON il.id = lp.income_ledger_id
       WHERE lp.loan_id = ?`, [id]
    );
    for (const p of payments) {
      const walletId = p.wallet_id || p.ledger_wallet_id || loan.disbursement_wallet_id;
      if (Number(p.principal_paid) > 0 && walletId) {
        await conn.query('UPDATE wallets SET balance = balance - ? WHERE id = ?', [Number(p.principal_paid), walletId]);
      }
    }

    // loan_payments references income_ledger (income_ledger_id FK) — delete it first
    await conn.query('DELETE FROM loan_payments WHERE loan_id = ?', [id]);  // drops both ledger links
    await conn.query('DELETE FROM income_ledger WHERE loan_id = ?', [id]);

    // Return the disbursed principal to the wallet it was paid out from
    // (migrated loans never took wallet money)
    if (!Number(loan.is_migrated) && loan.disbursement_wallet_id) {
      await conn.query('UPDATE wallets SET balance = balance + ? WHERE id = ?', [Number(loan.principal_amount), loan.disbursement_wallet_id]);
    }

    // Delete guarantors
    await conn.query('DELETE FROM loan_guarantors WHERE loan_id = ?', [id]);

    // Delete loan
    await conn.query('DELETE FROM loans WHERE id = ?', [id]);

    await conn.commit();
    res.json({ success: true });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

module.exports = router;
