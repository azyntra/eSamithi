const express = require('express');
const { getPool } = require('../db');
const { authMiddleware } = require('../middleware/auth');
// The one rule book for money (OFFICER-ROLES §8.4)
const wallets = require('../lib/money/wallets');

const router = express.Router();
router.use(authMiddleware);

router.get('/', async (_req, res, next) => {
  try {
    res.json(await wallets.listWallets(getPool()));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const id = await wallets.createWallet(getPool(), req.body);
    res.json({ success: true, id });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    await wallets.updateWallet(getPool(), parseInt(req.params.id), req.body);
    res.json({ success: true });
  } catch (err) { next(err); }
});

router.patch('/:id/toggle', async (req, res, next) => {
  try {
    await wallets.toggleWallet(getPool(), parseInt(req.params.id));
    res.json({ success: true });
  } catch (err) { next(err); }
});

// Writes that move money between rows run in one transaction
const inTransaction = (work) => async (req, res, next) => {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await work(conn, req);
    await conn.commit();
    res.json({ success: true });
  } catch (err) { await conn.rollback().catch(() => {}); next(err); } finally { conn.release(); }
};

router.post('/transfer', inTransaction((conn, req) => wallets.transfer(conn, req.body)));
router.post('/:id/deposit', inTransaction((conn, req) => wallets.deposit(conn, parseInt(req.params.id), req.body.amount)));
router.delete('/:id', inTransaction((conn, req) => wallets.deleteWallet(conn, parseInt(req.params.id))));

module.exports = router;
