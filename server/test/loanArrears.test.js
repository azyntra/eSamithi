// Counting unpaid interest months (lib/loanArrears.js) — no database needed
const test = require('node:test');
const assert = require('node:assert');
const { unpaidMonths } = require('../lib/loanArrears');
const { computeLoan } = require('../lib/loanAccrual');

const rs = (n) => n * 100;
const RATES = { interestRate: 2, fineRate: 5 };
const opening = (o = {}) => ({ principal: rs(100000), interest: 0, fines: 0, chargeDate: '2026-08-10', anchorDay: 10, ...o });
const count = (o, events, until, firstCharge) => {
  const r = computeLoan({ opening: o, ...events, until, ...RATES });
  const { part, ...rest } = unpaidMonths({ interest: r.interest, charges: r.charges, opening: o, interestRate: 2, firstCharge });
  return part == null ? rest : { ...rest, part };
};

test('nothing owed is no months', () => {
  assert.deepStrictEqual(count(opening(), {}, '2026-09-09'), { months: 0, since: null });
});

test('every unpaid charge is a month, and the day before the fourth is still three', () => {
  assert.deepStrictEqual(count(opening(), {}, '2026-12-09'), { months: 3, since: '2026-09-10' });
  assert.deepStrictEqual(count(opening(), {}, '2026-12-10'), { months: 4, since: '2026-09-10' });
});

test('a payment clears the oldest month first; a part-paid month still counts', () => {
  // On 15 Dec: 4 × 2,000 interest, and fines of 100 + 200 + 300
  const owed = computeLoan({ opening: opening(), until: '2026-12-15', ...RATES });
  const pay = (interestPaid) => ({ payments: [{ id: 1, date: '2026-12-15', amount: owed.fines + interestPaid }] });
  assert.deepStrictEqual(count(opening(), pay(rs(2000)), '2026-12-20'), { months: 3, since: '2026-10-10' });
  assert.deepStrictEqual(count(opening(), pay(rs(1500)), '2026-12-20'), { months: 4, since: '2026-09-10', part: rs(500) });
});

test('interest inside the starting figures counts back from the starting date', () => {
  assert.deepStrictEqual(count(opening({ interest: rs(5000) }), {}, '2026-09-10'), { months: 4, since: '2026-06-10', part: rs(1000) });
  // …but never to before the loan could first be charged
  assert.deepStrictEqual(count(opening({ interest: rs(50000) }), {}, '2026-08-10', '2026-07-10'), { months: 2, since: '2026-07-10' });
});

test('a smaller principal later does not inflate the older months', () => {
  // Capital paid down by hand while interest stays owed: 2,000 + 2,000, then 200 a month
  const events = { payments: [{ id: 1, date: '2026-10-11', amount: rs(90000 + 100), chosenPrincipal: rs(90000), chosenFines: rs(100) }] };
  assert.deepStrictEqual(count(opening(), events, '2026-12-10'), { months: 4, since: '2026-09-10' });
});

test('a correction to the paper book moves the count', () => {
  const events = { adjustments: [{ id: 1, date: '2026-12-11', after: 0, interest: rs(2000), fines: 0 }] };
  assert.deepStrictEqual(count(opening(), events, '2026-12-20'), { months: 1, since: '2026-12-10' });
});

test('interest left after the capital is paid off still counts', () => {
  const o = opening({ principal: 0, interest: rs(3000) });
  assert.deepStrictEqual(count(o, {}, '2026-12-20'), { months: 1, since: '2026-08-10' });
});
