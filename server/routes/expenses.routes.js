const express = require('express');
const { getPool } = require('../db');
const { authMiddleware } = require('../middleware/auth');
// The one rule book for money (OFFICER-ROLES §8.4)
const { listExpenses, recordExpense, voidExpense, deleteVoidExpense } = require('../lib/money/expenses');
const router = express.Router();
router.use(authMiddleware);

// GET /api/v1/expenses?page=&limit=&from=&to=&search=&type_id=
// Returns { transactions, total, active_total }. Without pagination params it
// returns everything (used by CSV export).
router.get('/', async (req, res, next) => {
  try {
    res.json(await listExpenses(getPool(), req.query));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const id = await recordExpense(conn, req.body);
    await conn.commit();
    res.json({ success: true, id });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

router.patch('/:id/void', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await voidExpense(conn, parseInt(req.params.id), req.body.reason);
    await conn.commit();
    res.json({ success: true });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

router.delete('/:id', async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await deleteVoidExpense(conn, parseInt(req.params.id));
    await conn.commit();
    res.json({ success: true });
  } catch (err) { await conn.rollback(); next(err); } finally { conn.release(); }
});

module.exports = router;
