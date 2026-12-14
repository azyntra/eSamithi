// The loan engine's pure calculation (lib/loanAccrual.js): balances worked out
// from the starting figures plus payments in date order.
//   node --test test/loanAccrual.test.js
const test = require('node:test');
const assert = require('node:assert');
const { computeLoan, unwindCharges, shiftMonths, loanStatus } = require('../lib/loanAccrual');

const RATES = { interestRate: 2, fineRate: 5 };
const rs = (rupees) => Math.round(rupees * 100);

// The production loan in the owner's screenshot: Rs 100,000 principal,
// one month's interest owed at the 19 Sep charge, nothing entered since.
const OPENING = { principal: rs(100000), interest: rs(2000), fines: 0, chargeDate: '2026-09-19', anchorDay: 19 };

test('with no payments entered, October and November charge interest and fine the unpaid interest', () => {
  const r = computeLoan({ opening: OPENING, until: '2026-12-07', ...RATES });
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(100000), rs(6000), rs(300)]);
  assert.strictEqual(r.lastCharge, '2026-11-19');
  assert.strictEqual(r.status, 'Overdue');
});

test('paper bills entered late with their real dates leave no fine when they were on time', () => {
  const payments = [
    { id: 1, date: '2026-10-10', amount: rs(2000) },
    { id: 2, date: '2026-11-15', amount: rs(2000) }
  ];
  const r = computeLoan({ opening: OPENING, payments, until: '2026-12-07', ...RATES });
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(100000), rs(2000), 0]);
  assert.strictEqual(r.status, 'Active');
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal]), [[0, rs(2000), 0], [0, rs(2000), 0]]);
});

test('a payment dated on the charge day counts as on time', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-19', amount: rs(2000) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual([r.interest, r.fines], [rs(2000), 0]);
});

test('a payment made after the charge day pays the fine first, as the rules say', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-25', amount: rs(2000) }], until: '2026-10-31', ...RATES });
  // Oct 19: fine 5% of 2,000 = 100, interest 2,000 + 2,000 = 4,000
  assert.deepStrictEqual(r.splits[0].before, { principal: rs(100000), interest: rs(4000), fines: rs(100) });
  assert.deepStrictEqual([r.splits[0].fines, r.splits[0].interest, r.splits[0].principal], [rs(100), rs(1900), 0]);
  assert.deepStrictEqual([r.interest, r.fines], [rs(2100), 0]);
});

test('principal paid down lowers the next interest charge', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-01', amount: rs(52000) }], until: '2026-10-31', ...RATES });
  // 2,000 interest, 50,000 principal; Oct 19 interest = 2% of 50,000
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(50000), rs(1000), 0]);
});

test('paying everything closes the loan and stops the charges', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-01', amount: rs(102000) }], until: '2027-03-01', ...RATES });
  assert.deepStrictEqual([r.principal, r.interest, r.fines, r.status], [0, 0, 0, 'Paid']);
  assert.deepStrictEqual(r.overpaid, []);
});

test('a payment larger than the balance on its date is reported', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-01', amount: rs(102001) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.overpaid, [{ id: 'new', date: '2026-10-01', amount: rs(102001), owed: rs(102000) }]);
});

test('charges keep the loan’s own day, clamped in short months', () => {
  assert.strictEqual(shiftMonths('2026-01-31', 1, 31), '2026-02-28');
  assert.strictEqual(shiftMonths('2026-02-28', 1, 31), '2026-03-31');
  assert.strictEqual(shiftMonths('2026-01-15', -1, 15), '2025-12-15');
  assert.strictEqual(shiftMonths('2026-03-31', -1, 31), '2026-02-28');
  const r = computeLoan({ opening: { ...OPENING, chargeDate: '2026-01-31', anchorDay: 31 }, until: '2026-03-31', ...RATES });
  assert.strictEqual(r.lastCharge, '2026-03-31');
});

test('unwinding the charges after a date gives back the figures before them', () => {
  const cases = [
    { opening: OPENING, until: '2026-12-07' },
    { opening: { principal: rs(70140), interest: rs(5645.6), fines: rs(494.14), chargeDate: '2026-09-25', anchorDay: 25 }, until: '2026-11-30' },
    { opening: { principal: rs(75), interest: 0, fines: 0, chargeDate: '2026-09-25', anchorDay: 25 }, until: '2026-11-30' },
    { opening: { principal: rs(48000), interest: rs(5760), fines: rs(582), chargeDate: '2026-08-31', anchorDay: 31 }, until: '2026-12-07' }
  ];
  for (const { opening, until } of cases) {
    const now = computeLoan({ opening, until, ...RATES });
    const back = unwindCharges({ principal: now.principal, interest: now.interest, fines: now.fines, chargeDate: now.lastCharge, anchorDay: opening.anchorDay, cutoff: opening.chargeDate, ...RATES });
    assert.deepStrictEqual(
      { principal: back.principal, interest: back.interest, fines: back.fines, chargeDate: back.chargeDate },
      { principal: opening.principal, interest: opening.interest, fines: opening.fines, chargeDate: opening.chargeDate }
    );
  }
});

test('figures that cannot have come from the charges are not unwound', () => {
  assert.strictEqual(unwindCharges({ principal: rs(100000), interest: rs(1000), fines: 0, chargeDate: '2026-11-19', anchorDay: 19, cutoff: '2026-09-29', ...RATES }), null);
});

test('a correction sets the interest and fine on its date; later months build on it', () => {
  // The paper book says on 10 Nov: interest 2,000, no fine
  const adjustments = [{ id: 1, date: '2026-11-10', after: 0, interest: rs(2000), fines: 0 }];
  const r = computeLoan({ opening: OPENING, adjustments, until: '2026-12-07', ...RATES });
  assert.deepStrictEqual(r.corrections[0].before, { principal: rs(100000), interest: rs(4000), fines: rs(100) });
  // 19 Nov: fine 5% of 2,000 = 100, interest + 2,000
  assert.deepStrictEqual([r.interest, r.fines], [rs(4000), rs(100)]);
});

test('a correction leaves a figure alone when it is not given', () => {
  const r = computeLoan({ opening: OPENING, adjustments: [{ id: 1, date: '2026-10-25', after: 0, interest: null, fines: 0 }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual([r.interest, r.fines], [rs(4000), 0]);
});

test('a correction on the charge day comes before that day’s charge', () => {
  const r = computeLoan({ opening: OPENING, adjustments: [{ id: 1, date: '2026-10-19', after: 0, interest: 0, fines: null }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual([r.interest, r.fines], [rs(2000), 0]);
});

test('on the same date, a correction falls after the payments entered before it and before those entered later', () => {
  const payments = [{ id: 5, date: '2026-10-25', amount: rs(1000) }, { id: 9, date: '2026-10-25', amount: rs(500) }];
  const adjustments = [{ id: 1, date: '2026-10-25', after: 5, interest: rs(2000), fines: 0 }];
  const r = computeLoan({ opening: OPENING, payments, adjustments, until: '2026-10-31', ...RATES });
  // Payment 5 pays the 100 fine and 900 interest; the correction sets 2,000 / 0; payment 9 pays 500 interest
  assert.deepStrictEqual(r.splits.map((s) => [s.id, s.fines, s.interest]), [[5, rs(100), rs(900)], [9, 0, rs(500)]]);
  assert.deepStrictEqual([r.interest, r.fines], [rs(1500), 0]);

  // A correction not saved yet goes after every saved payment of its date;
  // a payment not saved yet goes after every saved correction of its date
  const unsaved = computeLoan({ opening: OPENING, payments, adjustments: [{ id: 'new', date: '2026-10-25', after: null, interest: 0, fines: 0 }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(unsaved.corrections[0].before.interest, rs(4000) - rs(900) - rs(500));
  const pay = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-25', amount: rs(2000) }], adjustments, until: '2026-10-31', ...RATES });
  assert.deepStrictEqual([pay.splits[0].fines, pay.splits[0].interest], [0, rs(2000)]);
});

test('a correction that lowers the balance below a later payment shows it as overpaid', () => {
  // With interest and fine set to nil on 20 Oct, only the 1,000 principal is owed on the 25th
  const small = computeLoan({ opening: { ...OPENING, principal: rs(1000) }, payments: [{ id: 1, date: '2026-10-25', amount: rs(1500) }], adjustments: [{ id: 'new', date: '2026-10-20', after: null, interest: 0, fines: 0 }], until: '2026-10-31', ...RATES });
  assert.strictEqual(small.overpaid[0].id, 1);
});

test('status follows the figures', () => {
  assert.strictEqual(loanStatus(0, 0, 0), 'Paid');
  assert.strictEqual(loanStatus(1, 0, 0), 'Active');
  assert.strictEqual(loanStatus(1, 1, 1), 'Overdue');
});

// ── Split by hand (chosenPrincipal): fine first, then the chosen principal,
// then the rest to interest; a split that no longer fits is a misfit ──

test('a split by hand pays the chosen principal and the rest to interest', () => {
  const payments = [{ id: 1, date: '2026-10-10', amount: rs(12000), chosenPrincipal: rs(10000) }];
  const r = computeLoan({ opening: OPENING, payments, until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal, s.byHand]), [[0, rs(2000), rs(10000), true]]);
  // The 19 Oct interest is on the lower principal, and nothing was left to fine
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(90000), rs(1800), 0]);
  assert.deepStrictEqual(r.misfits, []);
});

test('principal paid before interest leaves the interest to be fined', () => {
  const payments = [{ id: 1, date: '2026-10-10', amount: rs(10000), chosenPrincipal: rs(10000) }];
  const r = computeLoan({ opening: OPENING, payments, until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal]), [[0, 0, rs(10000)]]);
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(90000), rs(3800), rs(100)]);
});

test('the fine is always paid first, even when split by hand', () => {
  // On 25 Oct: fine 100, interest 4,000
  const ok = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-25', amount: rs(1100), chosenPrincipal: rs(1000) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(ok.splits.map((s) => [s.fines, s.interest, s.principal]), [[rs(100), 0, rs(1000)]]);
  const tooMuch = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-25', amount: rs(1000), chosenPrincipal: rs(1000) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(tooMuch.misfits.map((m) => [m.id, m.reason, m.available]), [['new', 'fine_first', rs(900)]]);
  // A misfit is split automatically so the figures stay sensible
  assert.deepStrictEqual(tooMuch.splits.map((s) => [s.fines, s.interest, s.principal]), [[rs(100), rs(900), 0]]);
});

test('a split by hand cannot pay more interest or principal than was owed', () => {
  const interest = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-10', amount: rs(5000), chosenPrincipal: rs(1000) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(interest.misfits.map((m) => m.reason), ['interest']);
  const principal = computeLoan({ opening: { ...OPENING, principal: rs(1000) }, payments: [{ id: 'new', date: '2026-10-10', amount: rs(3000), chosenPrincipal: rs(1500) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(principal.misfits.map((m) => m.reason), ['principal']);
});

test('an older bill entered later that breaks a split by hand is a misfit of the later payment', () => {
  // 25 Oct by hand: fine 100, principal 1,000, interest 4,000 (all of it)
  const later = { id: 1, date: '2026-10-25', amount: rs(5100), chosenPrincipal: rs(1000) };
  assert.deepStrictEqual(computeLoan({ opening: OPENING, payments: [later], until: '2026-10-31', ...RATES }).misfits, []);
  // A 10 Oct bill pays September's interest: on 25 Oct only 2,000 interest is owed
  const r = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-10', amount: rs(2000) }, later], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.misfits.map((m) => [m.id, m.reason]), [[1, 'interest']]);
});

// ── All three parts by hand (chosenFines with chosenPrincipal): as on the
// paper bill; the fine is not paid first, and the rest is interest ──

test('a split by hand in all three parts pays the chosen fine, capital and the rest to interest', () => {
  // On 25 Oct: fine 100, interest 4,000
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-25', amount: rs(3050), chosenPrincipal: rs(1000), chosenFines: rs(50) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal, s.byHand, s.fineByHand]), [[rs(50), rs(2000), rs(1000), true, true]]);
  // The fine not paid stays owed; it does not grow (fines are charged on interest only)
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(99000), rs(2000), rs(50)]);
  assert.deepStrictEqual(r.misfits, []);
});

test('a fine part of zero leaves the whole fine owed', () => {
  const r = computeLoan({ opening: OPENING, payments: [{ id: 1, date: '2026-10-25', amount: rs(1000), chosenPrincipal: rs(1000), chosenFines: 0 }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal]), [[0, 0, rs(1000)]]);
  assert.deepStrictEqual(r.fines, rs(100));
});

test('a chosen fine part cannot be more than the fine owed, nor the parts more than the payment', () => {
  const fine = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-25', amount: rs(1200), chosenPrincipal: rs(1000), chosenFines: rs(200) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(fine.misfits.map((m) => m.reason), ['fine']);
  // A misfit is split automatically: fine first
  assert.deepStrictEqual(fine.splits.map((s) => [s.fines, s.interest, s.principal]), [[rs(100), rs(1100), 0]]);
  const parts = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-25', amount: rs(1000), chosenPrincipal: rs(1000), chosenFines: rs(50) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(parts.misfits.map((m) => m.reason), ['parts']);
  const interest = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-25', amount: rs(6000), chosenPrincipal: rs(1000), chosenFines: 0 }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(interest.misfits.map((m) => m.reason), ['interest']);
});

test('an older bill that removes the fine a later chosen fine part paid makes it a misfit', () => {
  const later = { id: 1, date: '2026-10-25', amount: rs(1100), chosenPrincipal: rs(1000), chosenFines: rs(100) };
  assert.deepStrictEqual(computeLoan({ opening: OPENING, payments: [later], until: '2026-10-31', ...RATES }).misfits, []);
  // A 10 Oct bill pays September's interest, so nothing is fined on 19 Oct
  const r = computeLoan({ opening: OPENING, payments: [{ id: 'new', date: '2026-10-10', amount: rs(2000) }, later], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual(r.misfits.map((m) => [m.id, m.reason]), [[1, 'fine']]);
});

// ── Top-ups: more principal on the same loan, after the day's charge ──

test('a top-up adds to the principal and the next charge is on all of it', () => {
  const r = computeLoan({ opening: { ...OPENING, interest: 0 }, topups: [{ id: 1, date: '2026-10-10', after: 0, amount: rs(50000) }], until: '2026-10-31', ...RATES });
  assert.deepStrictEqual([r.principal, r.interest, r.fines], [rs(150000), rs(3000), 0]);
  assert.deepStrictEqual(r.topups.map((u) => [u.before.principal, u.principal, u.nextCharge]), [[rs(100000), rs(150000), '2026-10-19']]);
});

test('on the charge day a top-up and its settlement come after the charge', () => {
  const settlement = { id: 5, date: '2026-10-19', amount: rs(4100), afterCharge: true };
  const r = computeLoan({ opening: OPENING, payments: [settlement], topups: [{ id: 1, date: '2026-10-19', after: 5, amount: rs(50000) }], until: '2026-11-19', ...RATES });
  assert.deepStrictEqual(r.splits.map((s) => [s.fines, s.interest, s.principal]), [[rs(100), rs(4000), 0]]);
  // Only 19 Nov is charged on the new money
  assert.deepStrictEqual([r.principal, r.interest, r.fines, r.status], [rs(150000), rs(3000), 0, 'Active']);
});

test('a backdated top-up re-splits later automatic payments and unsettles a later split by hand', () => {
  const auto = { id: 1, date: '2026-10-25', amount: rs(10000) };
  const topups = [{ id: 1, date: '2026-10-10', after: 0, amount: rs(50000) }];
  // 19 Oct: fine 100, interest 2,000 + 3,000
  assert.deepStrictEqual(computeLoan({ opening: OPENING, payments: [auto], topups, until: '2026-10-31', ...RATES }).splits.map((s) => [s.fines, s.interest, s.principal]), [[rs(100), rs(5000), rs(4900)]]);
  const settled = [{ id: 2, date: '2026-10-10', amount: rs(2000), afterCharge: true }, { id: 1, date: '2026-10-25', amount: rs(5100), chosenPrincipal: rs(1000) }];
  assert.deepStrictEqual(computeLoan({ opening: OPENING, payments: settled, topups, until: '2026-10-31', ...RATES }).misfits.map((m) => m.reason), ['interest']);
});
