const { getSetting } = require('./settings');
const { societyToday } = require('./attendance');

// The loan engine, shared by the staff loan routes and the member app's /me
// routes so both always see identical, up-to-date figures.
//
// A loan's balance is not a running total that each request pushes forward.
// It is worked out from the loan's *starting figures* (opening_principal,
// opening_interest, opening_fines, as they stood on opening_charge_date) and
// every payment entered since, taken in date order:
//
//   - each month, on the loan's charge day, the interest still unpaid is fined
//     (late_fine_rate %), then the month's interest is added on the principal
//     still owed (monthly_interest_rate %);
//   - a payment pays fines, then interest, then principal, using the balance
//     on the payment's own date. A payment dated on the charge day counts as
//     on time: it is applied before that day's charge.
//   - a payment *split by hand* (chosen_principal set) pays the capital the
//     officer chose and the rest to interest; the fine is paid first, unless
//     the officer chose the fine part too (chosen_fines), as on the paper bill.
//     That choice never moves: if a later change (an older bill entered, a
//     correction, an undo) would leave it not fitting the balance on its date,
//     it is listed in `misfits` and the routes refuse that change.
//
// So a paper bill entered weeks late, with its real date, gives exactly the
// figures it would have given on the day. The stored principal_owed,
// interest_owed and fines_owed are a cache of the result up to today, and each
// payment's split (and the income rows it spawns) is rewritten whenever an
// earlier payment changes it.
//
// Payments that were already part of the starting figures (in_opening = 1)
// are history: they are never replayed, re-split or undone.
//
// A *balance correction* (loan_adjustments) sets the interest and/or fine
// owed to the figure in the paper book on a given date — for the months when
// the office could not enter bills and the system's figures drifted from the
// book. It takes its place in the same date order: on its date, after the
// payments that were already entered when it was saved and before any entered
// later, and before that day's charge (like a payment on the charge day). It
// sets the figure (it does not add to it), so a bill entered afterwards with
// an earlier date does not move what the book said on that day.
//
// A *top-up* (loan_topups, docs/LOAN-TOP-UP-REQUIREMENTS.md) lends more money
// on the same loan: it adds to the principal on its date, after that day's
// charge, so new money is never charged interest on the day it is lent. The
// interest and fine owed at that moment are settled out of the top-up by an
// ordinary payment entered just before it (settlement_payment_id), which also
// comes after the day's charge.

// ── Date helpers (pure calendar math on 'YYYY-MM-DD' strings) ────
function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate(); // month is 1-based
}

function parseDateStr(str) {
  const [y, m, d] = String(str).slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

function toDateStr({ y, m, d }) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Move `months` months (may be negative), landing on `anchorDay` clamped to
// the month's length. Clamping from the anchor rather than from the previous
// date stops the drift: a loan charged on the 31st stays on the 31st (or the
// month's last day), instead of sliding to the 28th after February for good.
function shiftMonths(dateStr, months, anchorDay) {
  const { y, m } = parseDateStr(dateStr);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return toDateStr({ y: year, m: month, d: Math.min(anchorDay, daysInMonth(year, month)) });
}

function loanStatus(principal, interest, fines) {
  if (principal === 0 && interest === 0 && fines === 0) return 'Paid';
  return fines > 0 ? 'Overdue' : 'Active';
}

// ── The pure calculation ─────────────────────────────────────────
// opening:  { principal, interest, fines, chargeDate, anchorDay } in cents;
//           chargeDate is the last charge already inside the figures.
// payments: [{ id, date, amount, chosenPrincipal?, chosenFines? }] — sorted by
//           date, then entry order. chosenPrincipal (cents) marks a split by
//           hand; chosenFines (cents, only with it) chooses the fine part too.
// adjustments: [{ id, date, after, interest, fines }] — `after` is the last
//           payment id entered before it was saved; interest/fines null means
//           "leave as it is". Id 'new' (and after null) means "not saved yet".
// topups:   [{ id, date, after, amount }] — `after` as for adjustments. A
//           payment with afterCharge settles a top-up's arrears.
// until:    charges falling on or before this date are applied.
// Returns the balance, the last charge applied, and for every payment the
// balance just before it and how it was split. A payment larger than what was
// owed on its date pays off what it can and is listed in `overpaid`. A split
// by hand that does not fit is listed in `misfits` (and, so the figures stay
// sensible, split automatically instead).
// One timeline of payments and corrections. On the same date, a correction
// comes after the payments entered before it was saved; a payment not saved
// yet comes after everything already saved, and a correction not saved yet
// after that. A top-up comes after the payments and corrections of its turn.
function orderEvents(payments, adjustments, topups = []) {
  const INF = Number.POSITIVE_INFINITY;
  const key = (e) =>
    e.kind === 'payment'
      ? [e.date, e.id === 'new' ? INF : Number(e.id), 0, 0]
      : [e.date, e.after == null || e.id === 'new' ? INF : Number(e.after), e.kind === 'topup' ? 2 : 1, e.id === 'new' ? INF : Number(e.id)];
  const events = [
    ...payments.map((p) => ({ ...p, kind: 'payment' })),
    ...adjustments.map((a) => ({ ...a, kind: 'adjustment' })),
    ...topups.map((u) => ({ ...u, kind: 'topup' }))
  ];
  return events
    .map((e) => ({ e, k: key(e) }))
    .sort((x, y) => {
      for (let i = 0; i < 4; i++) {
        if (x.k[i] < y.k[i]) return -1;
        if (x.k[i] > y.k[i]) return 1;
      }
      return 0;
    })
    .map((x) => x.e);
}

function computeLoan({ opening, payments = [], adjustments = [], topups = [], until, interestRate, fineRate }) {
  let principal = Number(opening.principal) || 0;
  let interest = Number(opening.interest) || 0;
  let fines = Number(opening.fines) || 0;
  const anchorDay = Number(opening.anchorDay) || parseDateStr(opening.chargeDate).d;
  let lastCharge = opening.chargeDate;
  let next = shiftMonths(lastCharge, 1, anchorDay);
  const charges = []; // each month's interest, for counting unpaid months (lib/loanArrears.js)
  const entries = []; // everything that moved the balance, in order, as a ledger page (lib/loanLedger.js)
  const enter = (kind, date, more) => entries.push({ kind, date, ...more, balance: { principal, interest, fines } });

  const charge = () => {
    const was = { interest, fines };
    if (interest > 0 && fineRate > 0) fines += Math.round(interest * (fineRate / 100));
    if (principal > 0 && interestRate > 0) {
      const amount = Math.round(principal * (interestRate / 100));
      interest += amount;
      charges.push({ date: next, amount });
    }
    if (interest !== was.interest || fines !== was.fines) enter('charge', next, { interest: interest - was.interest, fines: fines - was.fines });
    lastCharge = next;
    next = shiftMonths(next, 1, anchorDay);
  };

  const splits = [];
  const overpaid = [];
  const misfits = [];
  const corrections = [];
  const raised = [];
  for (const p of orderEvents(payments, adjustments, topups)) {
    const afterCharge = p.kind === 'topup' || Boolean(p.afterCharge);
    while ((afterCharge ? next <= p.date : next < p.date) && next <= until) charge();
    const before = { principal, interest, fines };
    if (p.kind === 'topup') {
      principal += Math.round(Number(p.amount));
      raised.push({ id: p.id, date: p.date, before, principal, nextCharge: next });
      enter('topup', p.date, { id: p.id, amount: Math.round(Number(p.amount)) });
      continue;
    }
    if (p.kind === 'adjustment') {
      if (p.interest != null) interest = Math.max(0, Math.round(Number(p.interest)));
      if (p.fines != null) fines = Math.max(0, Math.round(Number(p.fines)));
      corrections.push({ id: p.id, date: p.date, before, after: { principal, interest, fines } });
      enter('correction', p.date, { id: p.id });
      continue;
    }
    const amount = Math.round(Number(p.amount));
    let remaining = amount;
    const owed = principal + interest + fines;
    if (remaining > owed) overpaid.push({ id: p.id, date: p.date, amount: remaining, owed });
    const chosen = p.chosenPrincipal == null ? null : Math.round(Number(p.chosenPrincipal));
    const chosenFines = chosen == null || p.chosenFines == null ? null : Math.round(Number(p.chosenFines));
    // The fine part: the officer's choice, else the fine is paid first
    let finesPaid = chosenFines != null && chosenFines <= fines && chosenFines <= remaining ? chosenFines : Math.min(remaining, fines);
    let interestPaid;
    let principalPaid;
    if (chosen != null) {
      // The chosen fine (or the whole fine), then the chosen capital, then the rest to interest
      const left = remaining - (chosenFines != null ? chosenFines : finesPaid);
      const misfit =
        chosenFines != null && chosenFines > fines ? 'fine'
        : chosen > left ? (chosenFines != null ? 'parts' : 'fine_first')
        : chosen > principal ? 'principal'
        : left - chosen > interest ? 'interest'
        : null;
      if (misfit) {
        misfits.push({ id: p.id, date: p.date, reason: misfit, chosen, chosenFines, available: left, before });
        finesPaid = Math.min(remaining, fines);
      } else {
        principalPaid = chosen;
        interestPaid = left - chosen;
      }
    }
    remaining -= finesPaid;
    if (principalPaid == null) {
      interestPaid = Math.min(remaining, interest);
      principalPaid = Math.min(remaining - interestPaid, principal);
    }
    fines -= finesPaid;
    interest -= interestPaid;
    principal -= principalPaid;
    splits.push({ id: p.id, date: p.date, before, fines: finesPaid, interest: interestPaid, principal: principalPaid, byHand: chosen != null, fineByHand: chosenFines != null });
    enter('payment', p.date, { id: p.id, amount: finesPaid + interestPaid + principalPaid });
  }
  while (next <= until) charge();

  return { principal, interest, fines, lastCharge, status: loanStatus(principal, interest, fines), splits, overpaid, misfits, corrections, topups: raised, charges, entries };
}

// Undo the monthly charges that fell after `cutoff` (exclusive), assuming no
// payment was entered after it, so the principal did not move. This is how a
// loan's starting point is moved back to a date when its figures were still
// right (scripts/loan-starting-point.js). Returns null when the figures don't
// unwind cleanly — that loan is left alone.
function unwindCharges({ principal, interest, fines, chargeDate, anchorDay, cutoff, interestRate, fineRate }) {
  let i = Number(interest);
  let f = Number(fines);
  const p = Number(principal);
  let cursor = chargeDate;
  let undone = 0;
  while (cursor > cutoff) {
    if (p > 0 && interestRate > 0) i -= Math.round(p * (interestRate / 100));
    if (i > 0 && fineRate > 0) f -= Math.round(i * (fineRate / 100));
    if (i < 0 || f < 0) return null;
    cursor = shiftMonths(cursor, -1, anchorDay);
    undone++;
  }
  return { principal: p, interest: i, fines: f, chargeDate: cursor, undone };
}

// ── Database side ────────────────────────────────────────────────
async function getRates(runner) {
  const interestRate = parseFloat(await getSetting('monthly_interest_rate', runner)) || 0;
  const fineRate = parseFloat(await getSetting('late_fine_rate', runner)) || 0;
  return { interestRate, fineRate };
}

const dateOnly = (v) => (v instanceof Date ? toDateStr({ y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() }) : String(v).slice(0, 10));

function openingOf(loan) {
  // Rows the opening migration has not reached yet (or a hand-made row):
  // the cached figures at the last charge are the same thing.
  const chargeDate = dateOnly(loan.opening_charge_date || loan.last_accrual_date || loan.date_issued);
  const anchorDay = Number(loan.accrual_day) || Number(loan.issued_day) || parseDateStr(chargeDate).d;
  const known = loan.opening_charge_date != null;
  return {
    principal: Number(known ? loan.opening_principal : loan.principal_owed),
    interest: Number(known ? loan.opening_interest : loan.interest_owed),
    fines: Number(known ? loan.opening_fines : loan.fines_owed),
    chargeDate,
    anchorDay
  };
}

async function loadLoan(conn, loanId, { lock = true } = {}) {
  const [rows] = await conn.query(
    `SELECT id, member_id, principal_owed, interest_owed, fines_owed, status, accrual_day,
            opening_principal, opening_interest, opening_fines,
            DATE_FORMAT(opening_charge_date, '%Y-%m-%d') AS opening_charge_date,
            DATE_FORMAT(last_accrual_date, '%Y-%m-%d') AS last_accrual_date,
            DATE_FORMAT(date_issued, '%Y-%m-%d') AS date_issued,
            DAY(date_issued) AS issued_day
     FROM loans WHERE id = ?${lock ? ' FOR UPDATE' : ''}`,
    [loanId]
  );
  return rows[0] || null;
}

// Payments entered since the starting figures, in the order they are applied
async function loadReplayPayments(conn, loanId) {
  const [rows] = await conn.query(
    `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, amount, principal_paid, interest_paid, fines_paid,
            income_ledger_id, fine_ledger_id, payment_method, wallet_id, notes, bill_no, chosen_principal, chosen_fines,
            (SELECT u.id FROM loan_topups u WHERE u.settlement_payment_id = loan_payments.id LIMIT 1) AS settles_topup_id
     FROM loan_payments WHERE loan_id = ? AND in_opening = 0
     ORDER BY date ASC, id ASC`,
    [loanId]
  );
  return rows.map((r) => ({
    ...r,
    amount: Number(r.amount),
    chosenPrincipal: r.chosen_principal == null ? null : Number(r.chosen_principal),
    chosenFines: r.chosen_fines == null ? null : Number(r.chosen_fines),
    afterCharge: r.settles_topup_id != null
  }));
}

// Top-ups, in the shape computeLoan takes
async function loadTopups(conn, loanId) {
  const [rows] = await conn.query(
    `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, after_payment_id, amount, settlement_payment_id
     FROM loan_topups WHERE loan_id = ? ORDER BY date ASC, id ASC`,
    [loanId]
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    after: r.after_payment_id == null ? 0 : Number(r.after_payment_id),
    amount: Number(r.amount),
    settlement: r.settlement_payment_id == null ? null : Number(r.settlement_payment_id)
  }));
}

// Balance corrections, in the shape computeLoan takes
async function loadAdjustments(conn, loanId) {
  const [rows] = await conn.query(
    `SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, after_payment_id, interest_to, fines_to
     FROM loan_adjustments WHERE loan_id = ? ORDER BY date ASC, id ASC`,
    [loanId]
  );
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    after: r.after_payment_id == null ? 0 : Number(r.after_payment_id),
    interest: r.interest_to == null ? null : Number(r.interest_to),
    fines: r.fines_to == null ? null : Number(r.fines_to)
  }));
}

async function incomeTypeId(conn, code) {
  const [rows] = await conn.query('SELECT id FROM income_types WHERE code = ? LIMIT 1', [code]);
  if (rows.length === 0) {
    throw Object.assign(new Error(`System income type "${code}" is missing. Run migration 003 to seed it.`), { statusCode: 500 });
  }
  return rows[0].id;
}

function ledgerNote(pay, kind) {
  if (pay.notes) return pay.notes;
  const base = kind === 'fine' ? 'Loan late-payment fine' : 'Loan interest payment';
  return pay.bill_no ? `${base} · Bill No ${pay.bill_no}` : base;
}

// Make one income row (interest or fine) match `amount`: update it, create it,
// or remove it. Loan-generated rows are only ever changed here.
async function syncLedgerRow(conn, loan, pay, kind, amount) {
  const column = kind === 'fine' ? 'fine_ledger_id' : 'income_ledger_id';
  const rowId = pay[column];
  if (amount > 0 && rowId) {
    await conn.query('UPDATE income_ledger SET amount = ?, interest_part = ? WHERE id = ?', [amount, kind === 'fine' ? null : amount, rowId]);
  } else if (amount > 0) {
    const typeId = await incomeTypeId(conn, kind === 'fine' ? 'loan_fine' : 'loan_interest');
    const [r] = await conn.query(
      `INSERT INTO income_ledger (date, payer_type, member_id, income_type_id, amount, interest_part, payment_method, wallet_id, loan_id, notes, status)
       VALUES (?, 'Member', ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`,
      [pay.date, loan.member_id, typeId, amount, kind === 'fine' ? null : amount, pay.payment_method || 'Cash', pay.wallet_id, loan.id, ledgerNote(pay, kind)]
    );
    await conn.query(`UPDATE loan_payments SET ${column} = ? WHERE id = ?`, [r.insertId, pay.id]);
  } else if (rowId) {
    await conn.query(`UPDATE loan_payments SET ${column} = NULL WHERE id = ?`, [pay.id]);
    await conn.query('DELETE FROM income_ledger WHERE id = ?', [rowId]);
  }
}

// Recompute one loan up to today and bring the stored figures, payment splits
// and income rows in line. Call inside a transaction. Defaulted loans are left
// as they are (a manual state). Returns the loan with current figures.
async function syncLoan(conn, loanId, rates, { today = societyToday() } = {}) {
  const loan = await loadLoan(conn, loanId);
  if (!loan) return null;
  if (loan.status === 'Defaulted') {
    return { ...loan, principal_owed: Number(loan.principal_owed), interest_owed: Number(loan.interest_owed), fines_owed: Number(loan.fines_owed) };
  }

  const payments = await loadReplayPayments(conn, loanId);
  const adjustments = await loadAdjustments(conn, loanId);
  const topups = await loadTopups(conn, loanId);
  const result = computeLoan({ opening: openingOf(loan), payments, adjustments, topups, until: today, ...rates });

  if (
    Number(loan.principal_owed) !== result.principal ||
    Number(loan.interest_owed) !== result.interest ||
    Number(loan.fines_owed) !== result.fines ||
    loan.status !== result.status ||
    loan.last_accrual_date !== result.lastCharge
  ) {
    await conn.query(
      'UPDATE loans SET principal_owed = ?, interest_owed = ?, fines_owed = ?, last_accrual_date = ?, status = ? WHERE id = ?',
      [result.principal, result.interest, result.fines, result.lastCharge, result.status, loanId]
    );
  }

  const splitOf = new Map(result.splits.map((s) => [s.id, s]));
  for (const pay of payments) {
    const split = splitOf.get(pay.id);
    if (Number(pay.principal_paid) !== split.principal || Number(pay.interest_paid) !== split.interest || Number(pay.fines_paid) !== split.fines) {
      await conn.query('UPDATE loan_payments SET principal_paid = ?, interest_paid = ?, fines_paid = ? WHERE id = ?', [split.principal, split.interest, split.fines, pay.id]);
    }
    if ((split.interest > 0) !== Boolean(pay.income_ledger_id) || (split.interest > 0 && Number(pay.interest_paid) !== split.interest)) {
      await syncLedgerRow(conn, loan, pay, 'interest', split.interest);
    }
    if ((split.fines > 0) !== Boolean(pay.fine_ledger_id) || (split.fines > 0 && Number(pay.fines_paid) !== split.fines)) {
      await syncLedgerRow(conn, loan, pay, 'fine', split.fines);
    }
  }

  return { ...loan, principal_owed: result.principal, interest_owed: result.interest, fines_owed: result.fines, last_accrual_date: result.lastCharge, status: result.status };
}

// One loan worked out up to `until`, for reports: nothing is locked or saved.
async function replayLoan(conn, loanId, until, rates) {
  const loan = await loadLoan(conn, loanId, { lock: false });
  if (!loan) return null;
  const opening = openingOf(loan);
  const payments = await loadReplayPayments(conn, loanId);
  const adjustments = await loadAdjustments(conn, loanId);
  const topups = await loadTopups(conn, loanId);
  return { loan, opening, payments, topups, result: computeLoan({ opening, payments, adjustments, topups, until, ...rates }) };
}

// What a payment of `amount` on `date` would do, without writing anything:
// the balance on that date, the split, and whether it (or a later payment it
// pushes forward) would pay more than was owed or leave a split by hand not
// fitting. `chosenPrincipal` splits it by hand (`chosenFines` too, for all
// three parts). With `without` (a payment id)
// and no date, it shows what undoing that payment would do instead.
async function previewPayment(conn, loanId, { date, amount, chosenPrincipal = null, chosenFines = null, without = null }, rates, { today = societyToday() } = {}) {
  const loan = await loadLoan(conn, loanId, { lock: false });
  if (!loan) return null;
  let payments = await loadReplayPayments(conn, loanId);
  if (without != null) payments = payments.filter((p) => Number(p.id) !== Number(without));
  const adjustments = await loadAdjustments(conn, loanId);
  const topups = await loadTopups(conn, loanId);
  const all = date ? [...payments, { id: 'new', date, amount, chosenPrincipal, chosenFines }] : payments;
  const result = computeLoan({ opening: openingOf(loan), payments: all, adjustments, topups, until: today, ...rates });
  const split = result.splits.find((s) => s.id === 'new') || null;
  const later = date ? payments.filter((p) => p.date > date).length : 0;
  return { loan, split, result, later, overpaid: result.overpaid, misfits: result.misfits };
}

// What a balance correction would do, without writing anything. `change` is
// { date, interest, fines } (null = leave as it is), plus `without` to leave
// out a saved correction (for undo). Returns the balance on that date before
// and after, and any payment it would leave paying more than was owed.
async function previewAdjustment(conn, loanId, change, rates, { today = societyToday() } = {}) {
  const loan = await loadLoan(conn, loanId, { lock: false });
  if (!loan) return null;
  const payments = await loadReplayPayments(conn, loanId);
  let adjustments = await loadAdjustments(conn, loanId);
  if (change.without != null) adjustments = adjustments.filter((a) => a.id !== Number(change.without));
  if (change.date) adjustments = [...adjustments, { id: 'new', date: change.date, after: null, interest: change.interest ?? null, fines: change.fines ?? null }];
  const topups = await loadTopups(conn, loanId);
  const result = computeLoan({ opening: openingOf(loan), payments, adjustments, topups, until: today, ...rates });
  const correction = result.corrections.find((c) => c.id === 'new') || null;
  const lastPayment = payments.reduce((m, p) => Math.max(m, Number(p.id)), 0);
  return { loan, correction, result, overpaid: result.overpaid, misfits: result.misfits, lastPayment, later: payments.filter((p) => change.date && p.date > change.date).length };
}

// What a top-up of `amount` on `date` would do, without writing anything: the
// balance on that date after that day's charge (`before`), the interest and
// fine to settle from it, the new principal, the next charge, and any later
// payment it would break. With `without` (a top-up id) and no date, it shows
// what undoing that top-up and its settlement would do instead.
async function previewTopup(conn, loanId, { date, amount = 0, without = null }, rates, { today = societyToday() } = {}) {
  const loan = await loadLoan(conn, loanId, { lock: false });
  if (!loan) return null;
  let payments = await loadReplayPayments(conn, loanId);
  let topups = await loadTopups(conn, loanId);
  const adjustments = await loadAdjustments(conn, loanId);
  const base = { opening: openingOf(loan), adjustments, until: today, ...rates };
  if (without != null) {
    const gone = topups.find((u) => u.id === Number(without));
    topups = topups.filter((u) => u !== gone);
    if (gone && gone.settlement) payments = payments.filter((p) => Number(p.id) !== gone.settlement);
    const result = computeLoan({ ...base, payments, topups });
    return { loan, result, overpaid: result.overpaid, misfits: result.misfits };
  }
  const withNew = [...topups, { id: 'new', date, after: null, amount }];
  const first = computeLoan({ ...base, payments, topups: withNew });
  const { before } = first.topups.find((u) => u.id === 'new');
  const arrears = before.interest + before.fines;
  const all = arrears > 0 ? [...payments, { id: 'new', date, amount: arrears, afterCharge: true }] : payments;
  const result = arrears > 0 ? computeLoan({ ...base, payments: all, topups: withNew }) : first;
  const done = result.topups.find((u) => u.id === 'new');
  return {
    loan,
    before,
    arrears,
    principal: done.principal,
    nextCharge: { date: done.nextCharge, amount: Math.round(done.principal * (rates.interestRate / 100)) },
    result,
    later: payments.filter((p) => p.date > date).length,
    lastPayment: payments.reduce((m, p) => Math.max(m, Number(p.id)), 0),
    overpaid: result.overpaid,
    misfits: result.misfits
  };
}

// Kept for the callers that only need "bring this loan up to date"
async function accrueLoan(conn, loanId, interestRate, fineRate) {
  return syncLoan(conn, loanId, { interestRate, fineRate });
}

module.exports = {
  accrueLoan,
  syncLoan,
  previewPayment,
  previewAdjustment,
  previewTopup,
  getRates,
  loadLoan,
  replayLoan,
  openingOf,
  computeLoan,
  unwindCharges,
  shiftMonths,
  loanStatus
};
