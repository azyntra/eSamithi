const express = require('express');
const { getPool } = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { dashboardStats } = require('../lib/reports');
const router = express.Router();
router.use(authMiddleware);

// GET /api/v1/dashboard/stats (the queries live in lib/reports.js)
router.get('/stats', async (_req, res, next) => {
  try {
    res.json(await dashboardStats(getPool()));
  } catch (err) { next(err); }
});

module.exports = router;
