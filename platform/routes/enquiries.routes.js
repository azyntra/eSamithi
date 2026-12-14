// Operator console: website enquiries (website spec §10.3). Mounted under
// /pa/v1, so requireAuth + the audit log already apply; auditors are read-only.
const express = require('express');
const enq = require('../lib/enquiries');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    res.json(await enq.list({ status: req.query.status, limit: req.query.limit, offset: req.query.offset }));
  } catch (err) { next(err); }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(404).json({ error: 'NOT_FOUND' });
    res.json(await enq.update(id, req.body || {}, req.admin && req.admin.id));
  } catch (err) {
    if (err instanceof enq.EnquiryError) return res.status(err.statusCode).json({ error: err.code, fields: err.fields });
    next(err);
  }
});

module.exports = router;
