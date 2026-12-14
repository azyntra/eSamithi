// POST /pa/public/enquiries — the esamithi.com demo form (website spec §5.8, §10.3).
// Unauthenticated. The site's nginx proxies esamithi.com/api/enquiries here,
// so the browser only ever talks to its own origin (no CORS needed).
//
// Two callers:
//   - the form's script: JSON in, JSON out (201 {id} / 400 {error, fields} / 429)
//   - the same form with JavaScript off: urlencoded in, 303 redirect out, to the
//     thank-you page or back to the form with the bad fields named.
const express = require('express');
const enq = require('../lib/enquiries');

const SITE_ORIGIN = (process.env.SITE_ORIGIN || 'https://esamithi.com').replace(/\/$/, '');
// ENQUIRIES_PER_IP_PER_HOUR is for local end-to-end runs only; production keeps the default of 5.
const limiter = enq.createLimiter({ perIp: Number(process.env.ENQUIRIES_PER_IP_PER_HOUR) || undefined });

function clientIp(req) {
  // The site nginx overwrites X-Forwarded-For with the visitor's address, and
  // the console nginx appends its own hop, so the first entry is the visitor.
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || 'unknown';
}

function sitePath(lang, path) {
  return `${SITE_ORIGIN}${lang === 'si' ? '/si' : ''}${path}`;
}

const router = express.Router();
router.use(express.urlencoded({ extended: false, limit: '4kb' }));
router.use(express.json({ limit: '4kb' }));

router.post('/', async (req, res, next) => {
  const isForm = req.is('application/x-www-form-urlencoded');
  const lang = req.body && req.body.lang === 'si' ? 'si' : 'en';
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!limiter.take(clientIp(req))) {
      if (isForm) return res.redirect(303, sitePath(lang, '/demo/check/?why=busy'));
      return res.status(429).json({ error: 'TOO_MANY' });
    }
    const data = enq.validate(req.body);
    let id = 0;
    if (!enq.looksAutomated(req.body)) id = await enq.create(data);
    if (isForm) return res.redirect(303, sitePath(lang, '/demo/thanks/'));
    return res.status(201).json({ id });
  } catch (err) {
    if (err instanceof enq.EnquiryError) {
      if (isForm) return res.redirect(303, sitePath(lang, `/demo/check/?fields=${encodeURIComponent(err.fields.join(','))}`));
      return res.status(err.statusCode).json({ error: err.code, fields: err.fields });
    }
    return next(err);
  }
});

// Body-parser failures (too large, malformed JSON) answer like a bad field,
// without echoing anything back.
router.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.type === 'entity.parse.failed')) {
    return res.status(400).json({ error: 'VALIDATION', fields: [] });
  }
  return next(err);
});

module.exports = router;
