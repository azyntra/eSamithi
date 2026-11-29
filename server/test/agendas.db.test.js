// Meeting agendas end to end (docs/MEETING-AGENDAS-REQUIREMENTS.md §12.1):
// category isolation (older apps never see agendas inside minutes), future
// meeting dates, time and venue, the 20-page limit and no audio, idempotent
// publish with one notice, members seeing only the latest version, updates
// that keep suggestions and notify when the meeting moves, next / upcoming /
// past, any member replying, Added / Noted, closing at the end of the meeting
// day in Sri Lanka, the reminder sent once, and links to attendance and
// minutes. Runs on tenant ci2 after the minutes suite. Skips without DB_HOST.
//   DB_HOST=127.0.0.1 DB_PORT=3307 DB_USER=root DB_PASSWORD=citest node --test test/agendas.db.test.js
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');

if (!process.env.DB_HOST) {
  test('meeting agendas DB suite', { skip: 'DB_HOST not set — no database available' }, () => {});
  return;
}

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DEFAULT_TENANT = process.env.DEFAULT_TENANT || 'ci1';
process.env.TENANTS_FILE = process.env.TENANTS_FILE || path.join(__dirname, 'fixtures', 'tenants.ci.json');
process.env.PRIVATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'esm-private-'));

const express = require('express');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const { getPool } = require('../db');
const { migrateTenant } = require('../migrations/runner');
const { tenantMiddleware } = require('../middleware/tenant');
const { generateToken } = require('../middleware/auth');
const privateFiles = require('../lib/privateFiles');
const agendas = require('../lib/agendas');
const meMeetingRecords = require('../routes/meMeetingRecords.routes');
const meetingRecords = require('../routes/meetingRecords.routes');
const eventsRoutes = require('../routes/events.routes');

const T = 'ci2';
let pool;
let server;
let origin;
const M = {};
const MT = {};
const S = {};
const uuid = () => crypto.randomUUID();
const today = agendas.colombo().date;
const inDays = (n) => agendas.addDays(today, n);

async function call(method, pathname, token, body) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(origin + '/api/v1' + pathname, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Samithi': T, ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const me = (who, method, p, body) => call(method, `/me/meeting-records${p}`, MT[who], body);
const office = (who, method, p, body) => call(method, `/meeting-records${p}`, S[who], body);

async function addPage(who, reportId, width = 600) {
  const form = new FormData();
  form.append('client_ref', uuid());
  const jpg = await sharp({ create: { width, height: 800, channels: 3, background: { r: 245, g: 245, b: 240 } } }).jpeg().toBuffer();
  form.append('photo', new Blob([jpg], { type: 'image/jpeg' }), 'page.jpg');
  return me(who, 'POST', `/${reportId}/draft/pages`, form);
}

// A published agenda with one page, by the Secretary
async function publishedAgenda(title, date, extra = {}) {
  const c = await me('kamal', 'POST', '', { category: 'agenda', client_ref: uuid(), title, meeting_date: date, ...extra });
  assert.strictEqual(c.status, 200, JSON.stringify(c.body));
  const id = c.body.report_id;
  assert.strictEqual((await addPage('kamal', id)).status, 200);
  const p = await me('kamal', 'POST', `/${id}/draft/publish`, { publish_ref: uuid() });
  assert.strictEqual(p.status, 200, JSON.stringify(p.body));
  return id;
}

async function cleanup() {
  for (const t of ['meeting_report_comments', 'meeting_audio_uploads', 'meeting_report_pages']) await pool.query(`DELETE FROM ${t}`);
  await pool.query('UPDATE meeting_reports SET current_version_id = NULL, agenda_report_id = NULL, event_id = NULL');
  await pool.query('DELETE FROM meeting_report_versions');
  await pool.query('DELETE FROM meeting_reports');
  await pool.query("DELETE FROM announcements WHERE type IN ('minutes','agenda','agenda_rem')");
  await pool.query("DELETE FROM society_events WHERE title LIKE 'AGT %'");
  await pool.query("DELETE FROM member_requests WHERE member_id IN (SELECT id FROM members WHERE society_id LIKE 'AGT-%')");
  await pool.query("DELETE FROM officer_events WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'agt\\_%')");
  await pool.query("DELETE FROM users WHERE username LIKE 'agt\\_%'");
  await pool.query("DELETE FROM members WHERE society_id LIKE 'AGT-%'");
}

test.before(async () => {
  pool = getPool(T);
  await migrateTenant(pool, T);
  await cleanup();
  for (const [key, num, name] of [['kamal', 'AGT-001', 'Kamal Perera'], ['sunil', 'AGT-002', 'Sunil Silva'], ['nimali', 'AGT-003', 'Nimali Fernando']]) {
    const [r] = await pool.query("INSERT INTO members (society_id, full_name, is_active, pin_hash) VALUES (?, ?, 1, 'x')", [num, name]);
    M[key] = r.insertId;
    MT[key] = jwt.sign({ member_id: r.insertId, typ: 'member', sam: T }, process.env.JWT_SECRET, { expiresIn: '30m' });
  }
  for (const [key, role, extra] of [['admin', 'admin', {}], ['staff', 'user', {}], ['viewer', 'viewer', {}], ['kamal', 'user', { society_position: 'secretary', member_id: M.kamal }]]) {
    const [r] = await pool.query('INSERT INTO users (username, password, full_name, role) VALUES (?, ?, ?, ?)', [`agt_${key}`, 'x', `Staff ${key}`, role]);
    if (Object.keys(extra).length) await pool.query('UPDATE users SET ? WHERE id = ?', [extra, r.insertId]);
    S[key] = generateToken({ id: r.insertId, username: `agt_${key}`, role }, T);
  }
  const app = express();
  app.use(express.json());
  app.get('/api/v1/files/:token', privateFiles.serve);
  app.use('/api/v1', tenantMiddleware);
  app.use('/api/v1/me/meeting-records', meMeetingRecords);
  app.use('/api/v1/meeting-records', meetingRecords);
  app.use('/api/v1/events', eventsRoutes);
  app.use((err, _req, res, _next) => {
    if (!err.statusCode) console.error('[agendas test] unexpected', err.stack);
    const body = { error: err.message };
    if (err.statusCode && typeof err.code === 'string') body.code = err.code;
    res.status(err.statusCode || 500).json(body);
  });
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      origin = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await cleanup();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
  fs.rmSync(process.env.PRIVATE_DIR, { recursive: true, force: true });
});

let mainId;

test('Sri Lanka dates: the meeting day ends at 18:30 UTC', () => {
  assert.strictEqual(agendas.colombo(new Date('2026-12-06T18:29:00Z')).date, '2026-12-06');
  assert.strictEqual(agendas.colombo(new Date('2026-12-06T18:31:00Z')).date, '2026-12-07');
  const report = { category: 'agenda' };
  assert.strictEqual(agendas.discussionState(report, '2026-12-07', new Date('2026-12-07T18:29:59Z')).open, true);
  assert.strictEqual(agendas.discussionState(report, '2026-12-07', new Date('2026-12-07T18:30:00Z')).open, false);
  assert.strictEqual(agendas.timing('2026-12-07', '2026-12-07'), 'today');
});

test('only the Secretary creates an agenda; a future date, time and venue are fine', async () => {
  const body = { category: 'agenda', client_ref: uuid(), title: 'Monthly general meeting', meeting_date: inDays(8) };
  assert.strictEqual((await me('nimali', 'POST', '', body)).body.code, 'NOT_SECRETARY');
  assert.strictEqual((await office('staff', 'POST', '', body)).body.code, 'NOT_PUBLISHER');
  assert.strictEqual((await me('kamal', 'POST', '', { ...body, client_ref: uuid(), meeting_time: '25:00' })).body.code, 'BAD_TIME');
  assert.strictEqual((await me('kamal', 'POST', '', { ...body, client_ref: uuid(), category: 'notes' })).body.code, 'BAD_CATEGORY');
  // Minutes still refuse a future meeting
  assert.strictEqual((await me('kamal', 'POST', '', { ...body, client_ref: uuid(), category: undefined })).body.code, 'MEETING_DATE_FUTURE');

  const ref = uuid();
  const c = await me('kamal', 'POST', '', { ...body, client_ref: ref, meeting_time: '09:30', venue: '  Society hall  ' });
  assert.strictEqual(c.status, 200);
  assert.strictEqual(c.body.category, 'agenda');
  assert.strictEqual(c.body.meeting_time, '09:30');
  assert.strictEqual(c.body.venue, 'Society hall');
  assert.strictEqual(c.body.max_pages, 20);
  mainId = c.body.report_id;
  assert.strictEqual((await me('kamal', 'POST', '', { ...body, client_ref: ref })).body.report_id, mainId, 'retry → same agenda');

  const patched = await me('kamal', 'PATCH', `/${mainId}/draft`, { meeting_time: null });
  assert.strictEqual(patched.body.meeting_time, null);
  await me('kamal', 'PATCH', `/${mainId}/draft`, { meeting_time: '09:30' });
});

// A phone photo is hundreds of KB and arrives in many chunks; the society
// must still be known when it has been read (testbed, 29 Nov 2026: "No
// tenant context" on every real upload)
test('a large real-world photo uploads', async () => {
  const noise = Buffer.alloc(1600 * 1200 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const jpg = await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
  assert.ok(jpg.length > 500 * 1024, `photo is ${jpg.length} bytes`);
  const form = new FormData();
  form.append('client_ref', uuid());
  form.append('photo', new Blob([jpg], { type: 'image/jpeg' }), 'big.jpg');
  const r = await office('admin', 'POST', `/${mainId}/draft/pages`, form);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const last = r.body.pages[r.body.pages.length - 1];
  await office('admin', 'DELETE', `/${mainId}/draft/pages/${last.id}`);
});

test('an agenda has no audio and at most 20 pages', async () => {
  const audio = await me('kamal', 'POST', `/${mainId}/draft/audio/uploads`, { upload_id: uuid(), total_bytes: 100 });
  assert.strictEqual(audio.body.code, 'UNSUPPORTED_FOR_CATEGORY');
  assert.strictEqual((await addPage('kamal', mainId, 600)).status, 200);
  await pool.query("UPDATE meeting_report_versions SET page_count = 20 WHERE report_id = ? AND state = 'draft'", [mainId]);
  assert.strictEqual((await addPage('kamal', mainId, 610)).body.code, 'TOO_MANY_PAGES');
  await pool.query("UPDATE meeting_report_versions SET page_count = 1 WHERE report_id = ? AND state = 'draft'", [mainId]);
});

test('publish once: one notice with the meeting date; old apps never see agendas in minutes', async () => {
  const ref = uuid();
  const a = await me('kamal', 'POST', `/${mainId}/draft/publish`, { publish_ref: ref });
  assert.strictEqual(a.status, 200);
  assert.strictEqual(a.body.notified, true, 'a first publication always notifies');
  const b = await me('kamal', 'POST', `/${mainId}/draft/publish`, { publish_ref: ref });
  assert.strictEqual(b.body.already, true);
  const [notices] = await pool.query("SELECT type, DATE_FORMAT(event_date, '%Y-%m-%d') AS d, body FROM announcements WHERE meeting_report_id = ?", [mainId]);
  assert.strictEqual(notices.length, 1);
  assert.strictEqual(notices[0].type, 'agenda');
  assert.strictEqual(notices[0].d, inDays(8));
  assert.match(notices[0].body, /09:30, Society hall/);

  // A minutes report alongside
  const m = await me('kamal', 'POST', '', { client_ref: uuid(), title: 'Minutes of last month', meeting_date: inDays(-20) });
  await addPage('kamal', m.body.report_id);
  await me('kamal', 'POST', `/${m.body.report_id}/draft/publish`, { publish_ref: uuid() });

  const legacy = await me('nimali', 'GET', '');
  assert.deepStrictEqual(legacy.body.items.map((i) => i.id), [m.body.report_id], 'no category → minutes only');
  const list = await me('nimali', 'GET', '?category=agenda');
  assert.deepStrictEqual(list.body.items.map((i) => i.id), [mainId]);
  assert.strictEqual(list.body.items[0].timing, 'upcoming');
  assert.strictEqual(list.body.items[0].meeting_time, '09:30');
  const hub = await me('kamal', 'GET', '/secretary');
  assert.ok(hub.body.published.every((r) => r.id !== mainId), 'the hub’s old fields stay minutes-only');
  assert.deepStrictEqual(hub.body.agendas.upcoming.map((r) => r.id), [mainId]);
});

test('members see only the latest agenda; the office keeps the history', async () => {
  const r = await me('nimali', 'GET', `/${mainId}`);
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.versions, []);
  assert.strictEqual(r.body.agenda.venue, 'Society hall');
  assert.strictEqual(r.body.agenda.discussion.open, true);
  assert.strictEqual(r.body.agenda.last_updated_at, null);
  assert.strictEqual((await me('nimali', 'GET', `/${mainId}/versions/1`)).status, 403);
  const o = await office('viewer', 'GET', `/${mainId}`);
  assert.strictEqual(o.body.versions.length, 1);
});

test('suggestions: any member replies; Added / Noted; the update keeps them and notifies when the meeting moves', async () => {
  const s1 = await me('sunil', 'POST', `/${mainId}/comments`, { client_ref: uuid(), body: 'Please discuss the road near the temple' });
  assert.strictEqual(s1.status, 200);
  const empty = await me('sunil', 'POST', `/${mainId}/comments`, { client_ref: uuid(), body: '   ' });
  assert.strictEqual(empty.body.code, 'COMMENT_REQUIRED');
  const reply = await me('nimali', 'POST', `/${mainId}/comments`, { client_ref: uuid(), body: 'Agree', parent_id: s1.body.id });
  assert.strictEqual(reply.status, 200, 'another member can reply to a suggestion');
  const s2 = await me('nimali', 'POST', `/${mainId}/comments`, { client_ref: uuid(), body: 'මරණාධාර මුදල ගැන කතා කරමු' });

  assert.strictEqual((await me('nimali', 'POST', `/comments/${s2.body.id}/noted`)).status, 403);
  assert.strictEqual((await office('staff', 'POST', `/comments/${s2.body.id}/noted`)).status, 200);
  assert.strictEqual((await me('kamal', 'POST', `/comments/${s1.body.id}/addressed`, {})).status, 200);

  // Update: new time, a new page, no notify flag → notified because the time moved
  await me('kamal', 'POST', `/${mainId}/revision`);
  await me('kamal', 'PATCH', `/${mainId}/draft`, { meeting_time: '15:00' });
  await addPage('kamal', mainId, 640);
  const during = await me('nimali', 'GET', `/${mainId}`);
  assert.strictEqual(during.body.version.page_count, 1, 'members keep the published agenda while the update is prepared');
  const up = await me('kamal', 'POST', `/${mainId}/draft/publish`, { publish_ref: uuid(), change_summary: 'Time moved to 3 PM' });
  assert.strictEqual(up.status, 200, JSON.stringify(up.body));
  assert.strictEqual(up.body.notified, true);

  // Update with only a note → no notice by default
  await me('kamal', 'POST', `/${mainId}/revision`);
  const quiet = await me('kamal', 'POST', `/${mainId}/draft/publish`, { publish_ref: uuid() });
  assert.strictEqual(quiet.body.notified, false);

  const after = await me('nimali', 'GET', `/${mainId}`);
  assert.strictEqual(after.body.version.page_count, 2);
  assert.strictEqual(after.body.agenda.meeting_time, '15:00');
  assert.ok(after.body.agenda.last_updated_at);
  const thread = await me('nimali', 'GET', `/${mainId}/comments`);
  const statuses = Object.fromEntries(thread.body.items.filter((c) => !c.parent_id).map((c) => [c.id, c.status]));
  assert.deepStrictEqual(statuses, { [s1.body.id]: 'addressed', [s2.body.id]: 'noted' });
  assert.strictEqual(thread.body.items.length, 3, 'suggestions and the reply survive two updates');
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM announcements WHERE meeting_report_id = ? AND type = 'agenda'", [mainId]);
  assert.strictEqual(Number(n), 2);

  // Noted is an agenda thing only
  const [[minutesComment]] = await pool.query("SELECT r.id FROM meeting_reports r WHERE r.category = 'minutes' LIMIT 1");
  const mc = await me('sunil', 'POST', `/${minutesComment.id}/comments`, { client_ref: uuid(), body: 'Typo on page 1' });
  assert.strictEqual((await office('admin', 'POST', `/comments/${mc.body.id}/noted`)).body.code, 'UNSUPPORTED_FOR_CATEGORY');
});

test('next / upcoming / past, several meetings in a month', async () => {
  const soon = await publishedAgenda('Special meeting', inDays(2), { meeting_time: '16:00' });
  const sameDayEarly = await publishedAgenda('Committee meeting', inDays(2), { meeting_time: '08:00' });
  const past = await publishedAgenda('Last month', inDays(-5));
  const next = await me('nimali', 'GET', '/next');
  assert.strictEqual(next.body.next.id, sameDayEarly, 'earliest date, then earliest time');
  assert.strictEqual(next.body.next.days_until, 2);
  const upcoming = await me('nimali', 'GET', '?category=agenda&when=upcoming');
  assert.deepStrictEqual(upcoming.body.items.map((i) => i.id), [sameDayEarly, soon, mainId]);
  const pastList = await me('nimali', 'GET', '?category=agenda&when=past');
  assert.deepStrictEqual(pastList.body.items.map((i) => i.id), [past]);
  assert.strictEqual(pastList.body.items[0].timing, 'past');
  assert.strictEqual(pastList.body.items[0].discussion_open, false, 'a past meeting’s suggestions are closed');
});

test('closing: after the meeting day, reopen, close by hand', async () => {
  const id = await publishedAgenda('Closing test', inDays(1));
  await pool.query('UPDATE meeting_report_versions SET meeting_date = ? WHERE report_id = ?', [inDays(-1), id]);
  const closed = await me('sunil', 'POST', `/${id}/comments`, { client_ref: uuid(), body: 'Too late?' });
  assert.strictEqual(closed.status, 409);
  assert.strictEqual(closed.body.code, 'DISCUSSION_CLOSED');
  assert.strictEqual((await me('sunil', 'POST', `/${id}/discussion`, { open: true })).status, 403);
  assert.strictEqual((await me('kamal', 'POST', `/${id}/discussion`, { open: true })).status, 200);
  assert.strictEqual((await me('sunil', 'POST', `/${id}/comments`, { client_ref: uuid(), body: 'Thanks for reopening' })).status, 200);
  assert.strictEqual((await office('admin', 'POST', `/${id}/discussion`, { open: false })).status, 200);
  const view = await me('sunil', 'GET', `/${id}/comments`);
  assert.strictEqual(view.body.discussion.open, false);
  assert.strictEqual(view.body.discussion.closed_reason, 'closed');
  assert.strictEqual(view.body.items.length, 1, 'reading is never affected');
});

test('reminder: from 6 PM the day before, once, and again after the date moves', async () => {
  await pool.query("DELETE FROM announcements WHERE type = 'agenda_rem'");
  const id = await publishedAgenda('Reminder test', inDays(1));
  await pool.query('UPDATE meeting_report_versions SET published_at = DATE_SUB(NOW(), INTERVAL 3 DAY) WHERE report_id = ?', [id]);
  const at = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00+05:30`);
  const countFor = async () => {
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM announcements WHERE type = 'agenda_rem' AND meeting_report_id = ?", [id]);
    return Number(n);
  };

  assert.strictEqual(await agendas.sendReminders(pool, T, at(today, '17:59')), 0, 'not before 6 PM');
  const both = await Promise.all([agendas.sendReminders(pool, T, at(today, '18:05')), agendas.sendReminders(pool, T, at(today, '18:05'))]);
  assert.strictEqual(both.reduce((a, b) => a + b, 0) >= 1, true);
  assert.strictEqual(await countFor(), 1, 'two runs at once send one reminder');
  assert.strictEqual(await agendas.sendReminders(pool, T, at(today, '20:00')), 0);

  // The meeting moves a day later: a reminder is due again the evening before
  await pool.query('UPDATE meeting_report_versions SET meeting_date = ? WHERE report_id = ?', [inDays(2), id]);
  await agendas.sendReminders(pool, T, at(inDays(1), '18:30'));
  assert.strictEqual(await countFor(), 2);

  // First published after 6 PM the day before: the publish push was enough
  const late = await publishedAgenda('Late agenda', inDays(1));
  await agendas.sendReminders(pool, T, at(today, '18:00'));
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM announcements WHERE type = 'agenda_rem' AND meeting_report_id = ?", [late]);
  const publishedAfterCutoff = Date.now() >= at(today, '18:00').getTime();
  assert.strictEqual(Number(n), publishedAfterCutoff ? 0 : 1);
});

test('links: agenda ↔ attendance, minutes → agenda, one-to-one, cleared on delete', async () => {
  const [e1] = await pool.query("INSERT INTO society_events (type, title, event_date) VALUES ('meeting', 'AGT monthly meeting', ?)", [inDays(8)]);
  const [e2] = await pool.query("INSERT INTO society_events (type, title, event_date) VALUES ('meeting', 'AGT other meeting', ?)", [inDays(10)]);
  const cand = await me('kamal', 'GET', `/${mainId}/link-candidates`);
  assert.strictEqual(cand.body.items[0].id, e1.insertId, 'the same date first');
  assert.strictEqual(cand.body.items[0].same_date, true);
  assert.strictEqual((await me('nimali', 'PUT', `/${mainId}/links`, { event_id: e1.insertId })).status, 403);
  assert.strictEqual((await me('kamal', 'PUT', `/${mainId}/links`, { event_id: e1.insertId })).status, 200);

  const other = await publishedAgenda('Other agenda', inDays(10));
  assert.strictEqual((await office('staff', 'PUT', `/${other}/links`, { event_id: e1.insertId })).body.code, 'LINK_TAKEN');
  assert.strictEqual((await office('staff', 'PUT', `/${other}/links`, { agenda_report_id: mainId })).body.code, 'LINK_CATEGORY_MISMATCH');

  const m = await me('kamal', 'POST', '', { client_ref: uuid(), title: 'Minutes of the monthly meeting', meeting_date: inDays(-1) });
  const minutesId = m.body.report_id;
  assert.strictEqual((await me('kamal', 'PUT', `/${minutesId}/links`, { agenda_report_id: 2147483000 })).status, 404);
  assert.strictEqual((await me('kamal', 'PUT', `/${minutesId}/links`, { agenda_report_id: minutesId })).body.code, 'LINK_CATEGORY_MISMATCH');
  assert.strictEqual((await me('kamal', 'PUT', `/${minutesId}/links`, { agenda_report_id: mainId })).status, 200);

  const memberView = await me('nimali', 'GET', `/${mainId}`);
  assert.strictEqual(memberView.body.links.minutes, null, 'unpublished minutes stay hidden from members');
  assert.strictEqual(memberView.body.links.event, null, 'members get no attendance');
  const officeView = await office('viewer', 'GET', `/${mainId}`);
  assert.strictEqual(officeView.body.links.event.id, e1.insertId);
  assert.strictEqual(officeView.body.links.minutes.id, minutesId);

  const register = await call('GET', `/events/${e1.insertId}/attendance`, S.admin);
  assert.strictEqual(register.body.meeting_links.agenda.id, mainId);
  assert.strictEqual(register.body.meeting_links.minutes.id, minutesId);
  const unlinked = await call('GET', `/events/${e2.insertId}/attendance`, S.admin);
  assert.deepStrictEqual(unlinked.body.meeting_links.suggest.map((x) => x.id), [other]);

  // Discarding the never-published minutes clears the link to the agenda
  await me('kamal', 'DELETE', `/${minutesId}/draft`);
  const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM meeting_reports WHERE agenda_report_id = ?', [mainId]);
  assert.strictEqual(Number(row.n), 0);
  // Deleting the attendance event clears the agenda's link
  await pool.query('DELETE FROM society_events WHERE id = ?', [e1.insertId]);
  const [[a]] = await pool.query('SELECT event_id FROM meeting_reports WHERE id = ?', [mainId]);
  assert.strictEqual(a.event_id, null);
});

test('reporting a suggestion names the agenda', async () => {
  const s = await me('sunil', 'POST', `/${mainId}/comments`, { client_ref: uuid(), body: 'Something rude' });
  assert.strictEqual((await me('nimali', 'POST', `/comments/${s.body.id}/report`)).status, 200);
  const [[req]] = await pool.query("SELECT message FROM member_requests WHERE member_id = ? ORDER BY id DESC LIMIT 1", [M.nimali]);
  assert.match(req.message, /on meeting agenda "Monthly general meeting"/);
});
