// Website enquiries — DB test (website spec §5.8, §10.3, §13).
// Needs a throwaway MySQL schema:
//   DB_HOST=127.0.0.1 DB_PORT=3307 PLATFORM_DB_USER=root PLATFORM_DB_PASSWORD=… \
//   PLATFORM_DB_NAME=esamithi_platform_test TENANTS_FILE=/nonexistent node --test test/*.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { initDb, getPool } = require('../db');
const enq = require('../lib/enquiries');

if (!/_test$/.test(process.env.PLATFORM_DB_NAME || '')) {
  throw new Error('Refusing to run: PLATFORM_DB_NAME must end in _test');
}
process.env.PLATFORM_JWT_SECRET = process.env.PLATFORM_JWT_SECRET || 'test-secret';
process.env.SITE_ORIGIN = 'https://esamithi.com';

let server; let base;
const good = () => ({
  name: 'Nimal Perera', role: 'secretary', society: 'Sarana Welfare Society', district: 'Kandy',
  members_band: '100-300', phone: '077 123 4567', lang: 'en', call_lang: 'si',
  started_at: Date.now() - 20_000, source_page: '/demo/'
});
const post = (body, { form = false, ip = '203.0.113.' + Math.floor(Math.random() * 250) } = {}) => fetch(`${base}/pa/public/enquiries`, {
  method: 'POST', redirect: 'manual',
  headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'x-forwarded-for': ip },
  body: form ? new URLSearchParams(body).toString() : JSON.stringify(body)
});
const token = (role = 'superadmin') => jwt.sign({ id: 1, role, email: 'op@example.test', typ: 'pa' }, process.env.PLATFORM_JWT_SECRET);

before(async () => {
  await initDb();
  await getPool().query('DELETE FROM public_enquiries');
  const { requireAuth } = require('../middleware/auth');
  const app = express();
  app.use('/pa/public/enquiries', require('../routes/enquiries.public'));
  app.use(express.json());
  app.use('/pa/v1/enquiries', requireAuth, require('../routes/enquiries.routes'));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server && server.close(); await getPool().end(); });

test('phone numbers normalise to +94 and junk is refused', () => {
  assert.equal(enq.normalisePhone('077 123 4567'), '+94771234567');
  assert.equal(enq.normalisePhone('+94 77 123-4567'), '+94771234567');
  assert.equal(enq.normalisePhone('0094771234567'), '+94771234567');
  assert.equal(enq.normalisePhone('0112 345 678'), '+94112345678');
  assert.equal(enq.normalisePhone('12345'), null);
  assert.equal(enq.normalisePhone('0012345678'), null);
});

test('a good JSON enquiry is stored and answers 201', async () => {
  const r = await post(good());
  assert.equal(r.status, 201);
  const { id } = await r.json();
  const [[row]] = await getPool().query('SELECT * FROM public_enquiries WHERE id = ?', [id]);
  assert.equal(row.phone, '+94771234567');
  assert.equal(row.status, 'new');
  assert.equal(row.call_lang, 'si');
  assert.equal(row.society, 'Sarana Welfare Society');
});

test('missing fields are named, nothing is echoed and nothing is stored', async () => {
  const [[{ n: before }]] = await getPool().query('SELECT COUNT(*) AS n FROM public_enquiries');
  const r = await post({ ...good(), name: '', phone: '<script>1</script>', role: 'king' });
  assert.equal(r.status, 400);
  const body = await r.json();
  assert.deepEqual(body.fields.sort(), ['name', 'phone', 'role']);
  assert.ok(!JSON.stringify(body).includes('script'));
  const [[{ n: afterN }]] = await getPool().query('SELECT COUNT(*) AS n FROM public_enquiries');
  assert.equal(afterN, before);
});

test('honeypot and too-fast submissions answer 201 but are not stored', async () => {
  const [[{ n: b }]] = await getPool().query('SELECT COUNT(*) AS n FROM public_enquiries');
  assert.equal((await post({ ...good(), website: 'http://spam.example' })).status, 201);
  assert.equal((await post({ ...good(), started_at: Date.now() - 500 })).status, 201);
  const [[{ n: a }]] = await getPool().query('SELECT COUNT(*) AS n FROM public_enquiries');
  assert.equal(a, b);
});

test('the no-JavaScript form redirects to the right thank-you or back to the form', async () => {
  const { started_at, ...noTiming } = good();
  let r = await post({ ...noTiming, lang: 'si', whatsapp: 'on' }, { form: true });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), 'https://esamithi.com/si/demo/thanks/');
  r = await post({ ...noTiming, society: '' }, { form: true });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), 'https://esamithi.com/demo/check/?fields=society');
});

test('a sixth enquiry from one address in an hour is refused', async () => {
  const ip = '198.51.100.7';
  for (let i = 0; i < 5; i++) assert.equal((await post(good(), { ip })).status, 201);
  assert.equal((await post(good(), { ip })).status, 429);
  assert.equal((await post(good(), { ip: '198.51.100.8' })).status, 201);
});

test('limiter: window resets, global cap holds', () => {
  let t = 0;
  const l = enq.createLimiter({ perIp: 2, global: 3, windowMs: 1000, now: () => t });
  assert.ok(l.take('a')); assert.ok(l.take('a')); assert.ok(!l.take('a'));
  assert.ok(l.take('b')); assert.ok(!l.take('c'));
  t = 1000; assert.ok(l.take('a'));
});

test('oversized and malformed bodies are refused without a 500', async () => {
  let r = await post({ ...good(), message: 'x'.repeat(9000) });
  assert.equal(r.status, 400);
  r = await fetch(`${base}/pa/public/enquiries`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(r.status, 400);
});

test('the console lists, counts and updates enquiries; auditors cannot change them', async () => {
  let r = await fetch(`${base}/pa/v1/enquiries`);
  assert.equal(r.status, 401);
  r = await fetch(`${base}/pa/v1/enquiries?status=new`, { headers: { authorization: `Bearer ${token()}` } });
  assert.equal(r.status, 200);
  const { items, counts } = await r.json();
  assert.ok(items.length > 0 && items.every((i) => i.status === 'new'));
  assert.equal(counts.new, items.length);
  const id = items[0].id;
  r = await fetch(`${base}/pa/v1/enquiries/${id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'contacted', notes: 'Called, demo on Friday' })
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'contacted');
  r = await fetch(`${base}/pa/v1/enquiries/${id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'sold' })
  });
  assert.equal(r.status, 400);
  r = await fetch(`${base}/pa/v1/enquiries/${id}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${token('auditor')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'not_now' })
  });
  assert.equal(r.status, 403);
});

test('retention sweep removes old enquiries unless they became customers', async () => {
  const pool = getPool();
  const [a] = await pool.query("INSERT INTO public_enquiries (name, role, society, phone, created_at) VALUES ('Old','other','Old Soc','+94771111111', NOW() - INTERVAL 25 MONTH)");
  const [b] = await pool.query("INSERT INTO public_enquiries (name, role, society, phone, status, created_at) VALUES ('Kept','other','Customer Soc','+94772222222','society_created', NOW() - INTERVAL 30 MONTH)");
  const removed = await enq.sweep();
  assert.ok(removed >= 1);
  const [rows] = await pool.query('SELECT id FROM public_enquiries WHERE id IN (?, ?)', [a.insertId, b.insertId]);
  assert.deepEqual(rows.map((r) => r.id), [b.insertId]);
});
