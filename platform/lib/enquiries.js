// Website enquiries ("Book a demo" on esamithi.com) — website spec §5.8, §10.3.
//
// The public endpoint is unauthenticated, so everything here assumes hostile
// input: strict field rules, a honeypot, a minimum fill time, per-IP and
// global hourly caps, and no echo of the input in error messages.
const { getPool } = require('../db');

const ROLES = ['secretary', 'treasurer', 'president', 'committee', 'adviser', 'other'];
const BANDS = ['lt100', '100-300', '300-1000', 'gt1000'];
const DISTRICTS = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota',
  'Jaffna', 'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale',
  'Matara', 'Monaragala', 'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura',
  'Trincomalee', 'Vavuniya'
];
const LANGS = ['en', 'si', 'ta'];
const STATUSES = ['new', 'contacted', 'demo_booked', 'society_created', 'not_now'];

const MIN_FILL_MS = 3000;          // a human takes longer than this to fill the form
const PER_IP_PER_HOUR = 5;
const GLOBAL_PER_HOUR = 200;       // backstop if the per-IP key is spoofed
const RETENTION_MONTHS = 24;

class EnquiryError extends Error {
  constructor(code, fields, status = 400) { super(code); this.code = code; this.fields = fields || []; this.statusCode = status; }
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max) : '');

// Sri Lankan numbers in any common spelling → +94XXXXXXXXX. Mobiles (7x) and
// landlines (area codes 11–91) both have nine digits after the leading 0.
function normalisePhone(raw) {
  const d = String(raw || '').replace(/[\s\-().]/g, '');
  let m = d.match(/^(?:\+94|0094|94)(\d{9})$/) || d.match(/^0(\d{9})$/);
  if (!m) return null;
  if (!/^[1-9]/.test(m[1])) return null;
  return '+94' + m[1];
}

function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {
    name: str(b.name, 120),
    role: str(b.role, 40).toLowerCase(),
    society: str(b.society, 160),
    district: str(b.district, 40) || null,
    members_band: str(b.members_band, 20) || null,
    phone: normalisePhone(b.phone),
    whatsapp: b.whatsapp === undefined ? 1 : (b.whatsapp === true || b.whatsapp === 'on' || b.whatsapp === '1' || b.whatsapp === 1) ? 1 : 0,
    email: str(b.email, 160) || null,
    lang: LANGS.includes(b.lang) ? b.lang : 'en',
    call_lang: LANGS.includes(b.call_lang) ? b.call_lang : null,
    message: str(b.message, 2000) || null,
    source_page: str(b.source_page, 120) || null
  };
  const bad = [];
  if (out.name.length < 2) bad.push('name');
  if (!ROLES.includes(out.role)) bad.push('role');
  if (out.society.length < 2) bad.push('society');
  if (!out.phone) bad.push('phone');
  if (out.district && !DISTRICTS.includes(out.district)) bad.push('district');
  if (out.members_band && !BANDS.includes(out.members_band)) bad.push('members_band');
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) bad.push('email');
  if (bad.length) throw new EnquiryError('VALIDATION', bad);

  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) { const v = str(b[k], 80); if (v) utm[k] = v; }
  out.utm = Object.keys(utm).length ? utm : null;
  return out;
}

// Bot checks. Returns true when the submission should be silently dropped
// (we still answer 201 so a bot learns nothing).
function looksAutomated(body) {
  if (str(body && body.website, 200)) return true;             // honeypot field, hidden from people
  const t = Number(body && body.started_at);
  if (!Number.isFinite(t) || t <= 0) return false;              // no-JS form: no timing available
  return Date.now() - t < MIN_FILL_MS;
}

// Fixed-window counters, in memory: one platform-api process serves the
// control plane. A restart resets them, which is acceptable for spam limits.
function createLimiter({ perIp = PER_IP_PER_HOUR, global = GLOBAL_PER_HOUR, windowMs = 3600_000, now = () => Date.now() } = {}) {
  let windowStart = now();
  let total = 0;
  const byIp = new Map();
  return {
    take(ip) {
      const t = now();
      if (t - windowStart >= windowMs) { windowStart = t; total = 0; byIp.clear(); }
      const n = byIp.get(ip) || 0;
      if (n >= perIp || total >= global) return false;
      byIp.set(ip, n + 1);
      total += 1;
      return true;
    }
  };
}

async function create(data) {
  const [r] = await getPool().query(
    `INSERT INTO public_enquiries
       (name, role, society, district, members_band, phone, whatsapp, email, lang, call_lang, message, source_page, utm)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [data.name, data.role, data.society, data.district, data.members_band, data.phone, data.whatsapp,
     data.email, data.lang, data.call_lang, data.message, data.source_page, data.utm ? JSON.stringify(data.utm) : null]
  );
  return r.insertId;
}

async function list({ status, limit = 100, offset = 0 } = {}) {
  const where = STATUSES.includes(status) ? 'WHERE status = ?' : '';
  const args = where ? [status] : [];
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const [rows] = await getPool().query(
    `SELECT * FROM public_enquiries ${where} ORDER BY created_at DESC, id DESC LIMIT ${lim} OFFSET ${off}`, args);
  const [counts] = await getPool().query('SELECT status, COUNT(*) AS n FROM public_enquiries GROUP BY status');
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const c of counts) byStatus[c.status] = Number(c.n);
  return { items: rows, counts: byStatus };
}

async function update(id, patch, adminId) {
  const sets = [];
  const args = [];
  if (patch.status !== undefined) {
    if (!STATUSES.includes(patch.status)) throw new EnquiryError('VALIDATION', ['status']);
    sets.push('status = ?'); args.push(patch.status);
  }
  if (patch.notes !== undefined) { sets.push('notes = ?'); args.push(str(patch.notes, 4000) || null); }
  if (patch.samithi_slug !== undefined) {
    const s = str(patch.samithi_slug, 30);
    if (s && !/^[a-z0-9-]{2,30}$/.test(s)) throw new EnquiryError('VALIDATION', ['samithi_slug']);
    sets.push('samithi_slug = ?'); args.push(s || null);
  }
  if (!sets.length) throw new EnquiryError('VALIDATION', []);
  sets.push('updated_by = ?'); args.push(adminId || null);
  const [r] = await getPool().query(`UPDATE public_enquiries SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
  if (!r.affectedRows) throw new EnquiryError('NOT_FOUND', [], 404);
  const [[row]] = await getPool().query('SELECT * FROM public_enquiries WHERE id = ?', [id]);
  return row;
}

// PDPA retention (§13): enquiries that never became a customer go after 24 months.
async function sweep() {
  const [r] = await getPool().query(
    `DELETE FROM public_enquiries
     WHERE status <> 'society_created' AND created_at < (NOW() - INTERVAL ${RETENTION_MONTHS} MONTH)`);
  return r.affectedRows;
}

module.exports = {
  ROLES, BANDS, DISTRICTS, STATUSES, MIN_FILL_MS,
  EnquiryError, normalisePhone, validate, looksAutomated, createLimiter, create, list, update, sweep
};
