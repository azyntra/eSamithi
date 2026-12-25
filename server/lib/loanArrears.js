const { societyToday, dayOffset } = require('./attendance');
const { computeLoan, shiftMonths, openingOf, getRates, loadLoan, loadReplayPayments, loadAdjustments, loadTopups } = require('./loanAccrual');

// Members behind on their loan by more than N months (Reports → Arrears).
//
// A loan here has no instalment plan: the only thing that falls due every
// month is the interest. So "months in arrears" is the number of monthly
// interest charges not fully paid. Payments clear the oldest month first, so
// what is still owed belongs to the newest charges: count back from the last
// one until the interest owed is used up. A month paid in part still counts.
//
// "More than 3 months" is therefore 4 or more unpaid charges, which is the
// same as saying the oldest unpaid one fell due at least 3 months ago.

const DEFAULT_MONTHS = 3;
const MAX_MONTHS = 120;
const MAX_DAYS_AHEAD = 62;

// interest:    interest owed now (cents)
// charges:     [{ date, amount }] oldest first, from computeLoan
// opening:     the loan's starting figures; interest inside them was charged on
//              the same day of earlier months, on the starting principal
// firstCharge: the earliest date interest can have been charged, when known
// Returns { months, since, part }: `since` is the oldest unpaid charge date, and
// `part` what is left of that month when some of it was paid (null = all of it),
// so an officer can see when only a little puts a member over the line.
function unpaidMonths({ interest, charges, opening, interestRate, firstCharge = null }) {
  let left = Math.round(Number(interest) || 0);
  let months = 0;
  let since = null;
  let part = null;
  for (let i = charges.length - 1; i >= 0 && left > 0; i--) {
    part = left < charges[i].amount ? left : null;
    left -= charges[i].amount;
    months++;
    since = charges[i].date;
  }
  const monthly = Math.round(Number(opening.principal) * (interestRate / 100));
  let date = opening.chargeDate;
  while (left > 0 && months < MAX_MONTHS) {
    months++;
    since = date;
    part = left < monthly ? left : null;
    if (monthly <= 0) break; // nothing to measure by: at least this one month
    left -= monthly;
    date = shiftMonths(date, -1, opening.anchorDay);
    if (firstCharge && date < firstCharge) break;
  }
  return { months, since, part };
}

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

function readQuery(q, today) {
  const months = q.months === undefined || q.months === '' ? DEFAULT_MONTHS : Number(q.months);
  if (!Number.isInteger(months) || months < 0 || months > MAX_MONTHS) throw badRequest('Months must be a whole number');
  const asOf = q.as_of === undefined || q.as_of === '' ? today : String(q.as_of);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(asOf) && !Number.isNaN(Date.parse(asOf)) && new Date(asOf).toISOString().slice(0, 10) === asOf;
  if (!real) throw badRequest('The date is not valid');
  const ahead = dayOffset(asOf, today);
  if (ahead < 0) throw badRequest('The date cannot be in the past');
  if (ahead > MAX_DAYS_AHEAD) throw badRequest(`The date can be at most ${MAX_DAYS_AHEAD} days ahead`);
  return { months, asOf };
}

// Read only: figures are worked out for the date and nothing is saved.
async function loanArrearsReport(pool, q = {}, { today = societyToday() } = {}) {
  const { months, asOf } = readQuery(q, today);
  const rates = await getRates(pool);
  const [open] = await pool.query(
    `SELECT l.id, l.member_id, l.ledger_page, m.full_name AS member_name, m.society_id, m.phone,
            (SELECT DATE_FORMAT(MAX(p.date), '%Y-%m-%d') FROM loan_payments p WHERE p.loan_id = l.id) AS last_payment_date
       FROM loans l JOIN members m ON m.id = l.member_id
      WHERE l.status IN ('Active', 'Overdue')`
  );

  const loans = [];
  for (const row of open) {
    const loan = await loadLoan(pool, row.id, { lock: false });
    if (!loan) continue;
    const opening = openingOf(loan);
    const result = computeLoan({
      opening,
      payments: await loadReplayPayments(pool, row.id),
      adjustments: await loadAdjustments(pool, row.id),
      topups: await loadTopups(pool, row.id),
      until: asOf,
      ...rates
    });
    // An unknown issue date was saved as the starting date, so it says nothing
    // about how old the interest can be
    const issued = String(loan.date_issued || '').slice(0, 10);
    const firstCharge = issued && issued < opening.chargeDate ? shiftMonths(issued, 1, opening.anchorDay) : null;
    const { months: unpaid, since, part } = unpaidMonths({ interest: result.interest, charges: result.charges, opening, interestRate: rates.interestRate, firstCharge });
    if (unpaid <= months) continue;
    loans.push({
      ...row,
      months_unpaid: unpaid,
      unpaid_since: since,
      oldest_part: part,
      principal_owed: result.principal,
      interest_owed: result.interest,
      fines_owed: result.fines
    });
  }

  if (loans.length) {
    const [guarantors] = await pool.query(
      `SELECT g.loan_id, m.full_name, m.society_id, m.phone
         FROM loan_guarantors g JOIN members m ON m.id = g.member_id
        WHERE g.loan_id IN (?) ORDER BY g.loan_id, m.id`,
      [loans.map((l) => l.id)]
    );
    for (const l of loans) l.guarantors = guarantors.filter((g) => g.loan_id === l.id).map(({ loan_id, ...g }) => g);
  }
  // The longest behind first, then the most owed
  loans.sort((a, b) => b.months_unpaid - a.months_unpaid || b.interest_owed + b.fines_owed - (a.interest_owed + a.fines_owed) || a.id - b.id);

  const [[defaulted]] = await pool.query("SELECT COUNT(*) AS n FROM loans WHERE status = 'Defaulted'");
  const [[latest]] = await pool.query("SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') AS d FROM loan_payments");
  return {
    months,
    as_of: asOf,
    open_loans: open.length,
    // Defaulted loans are not charged any more, so they have no month count
    defaulted_loans: Number(defaulted.n),
    last_payment_entered: latest.d,
    loans
  };
}

module.exports = { unpaidMonths, loanArrearsReport };
