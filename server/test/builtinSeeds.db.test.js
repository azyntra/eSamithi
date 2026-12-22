// Migration 034 — a new society gets the built-in income and expense types the
// loan engine and adaptive forms depend on, without duplicating a same-named
// custom type. Skips without DB_HOST.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/builtinSeeds.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

if (!process.env.DB_HOST) {
  test('built-in seeds DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const migrations = require('../migrations');

const T = 'ci2';
const seeds = migrations.find((m) => m.id === '034_builtin_seeds').up;
let pool;

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
});
test.after(async () => { await pool.end?.(); });

test('every built-in code is present once', async () => {
  const [inc] = await pool.query('SELECT code, COUNT(*) n FROM income_types WHERE code IS NOT NULL GROUP BY code');
  const [exp] = await pool.query('SELECT code, COUNT(*) n FROM expense_types WHERE code IS NOT NULL GROUP BY code');
  for (const c of ['membership_fee', 'loan_interest', 'loan_fine', 'bank_interest', 'other_income']) assert.ok(inc.find((r) => r.code === c), c);
  for (const c of ['funeral_benefit', 'hospital_assistance', 'other_expense']) assert.ok(exp.find((r) => r.code === c), c);
  assert.ok(inc.every((r) => Number(r.n) === 1) && exp.every((r) => Number(r.n) === 1));
});

test('a same-named custom type is adopted, not duplicated', async () => {
  const [[row]] = await pool.query("SELECT id FROM income_types WHERE code = 'bank_interest'");
  await pool.query('UPDATE income_types SET code = NULL WHERE id = ?', [row.id]);
  await seeds(pool);
  const [named] = await pool.query("SELECT id, code FROM income_types WHERE LOWER(name) = 'bank interest'");
  assert.strictEqual(named.length, 1);
  assert.strictEqual(named[0].id, row.id);
  assert.strictEqual(named[0].code, 'bank_interest');
});

test('running again changes nothing', async () => {
  const [[a]] = await pool.query('SELECT (SELECT COUNT(*) FROM income_types) i, (SELECT COUNT(*) FROM expense_types) e, (SELECT COUNT(*) FROM settings) s');
  await seeds(pool);
  const [[b]] = await pool.query('SELECT (SELECT COUNT(*) FROM income_types) i, (SELECT COUNT(*) FROM expense_types) e, (SELECT COUNT(*) FROM settings) s');
  assert.deepStrictEqual(b, a);
});
