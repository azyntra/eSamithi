const { sendPushToAllMembers } = require('./push');

// Meeting Agendas (docs/MEETING-AGENDAS-REQUIREMENTS.md). An agenda is a
// meeting_reports row with category 'agenda' and goes through the same draft,
// page and publish code as minutes (lib/minutes.js). This file holds what only
// agendas have: Sri Lanka "today", the discussion closing at the end of the
// meeting day (§7.5), the next meeting (§4.3), links to attendance and minutes
// (§3) and the reminder the evening before (§7.6).

const SL_OFFSET_MINUTES = 330; // Asia/Colombo, UTC+05:30, no daylight saving
const REMINDER_HOUR = 18;      // OD-G2: 6 PM the day before the meeting
const LINK_WINDOW_DAYS = 3;

function fail(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

// ── Dates in Sri Lanka ──────────────────────────────────────

function colombo(now = new Date()) {
  const d = new Date(now.getTime() + SL_OFFSET_MINUTES * 60000);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

function addDays(ymd, n) {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const ymdOf = (d) => (d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  : String(d || '').slice(0, 10));

const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

// The end of the meeting day in Sri Lanka, as an instant: midnight after the
// meeting date at +05:30 is 18:30 UTC on the meeting date.
function closesAt(meetingDate) {
  return new Date(`${ymdOf(meetingDate)}T18:30:00.000Z`);
}

// upcoming | today | past, from the meeting date and Sri Lanka's today
function timing(meetingDate, today = colombo().date) {
  const d = ymdOf(meetingDate);
  if (d > today) return 'upcoming';
  if (d === today) return 'today';
  return 'past';
}

// Suggestions are open until the end of the meeting day, unless closed by
// hand; a reopened discussion stays open until closed by hand (AG-DSC-1).
function discussionState(report, meetingDate, now = new Date()) {
  if (!report || report.category !== 'agenda') return { open: true, closes_at: null, closed_reason: null, reopened: false };
  const closes = closesAt(meetingDate);
  if (report.discussion_closed_at) return { open: false, closes_at: closes, closed_reason: 'closed', reopened: false };
  if (report.discussion_reopened_at) return { open: true, closes_at: null, closed_reason: null, reopened: true };
  if (now >= closes) return { open: false, closes_at: closes, closed_reason: 'meeting_passed', reopened: false };
  return { open: true, closes_at: closes, closed_reason: null, reopened: false };
}

function assertDiscussionOpen(report, meetingDate) {
  if (!discussionState(report, meetingDate).open) {
    throw fail(409, 'DISCUSSION_CLOSED', 'Suggestions for this meeting are closed.');
  }
}

// ── Reading ─────────────────────────────────────────────────

// The next published meeting (AG-BRW-1): earliest date from today on, then
// the earliest time (no time last), then the first published
async function nextMeeting(pool) {
  const today = colombo().date;
  const [[row]] = await pool.query(
    `SELECT r.id, v.title, DATE_FORMAT(v.meeting_date, '%Y-%m-%d') AS meeting_date, v.meeting_time, v.venue,
            v.version_no, v.published_at,
            (SELECT COUNT(*) FROM meeting_report_comments c WHERE c.report_id = r.id AND c.parent_id IS NULL
               AND c.deleted_at IS NULL AND c.hidden_at IS NULL) AS comment_count
       FROM meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
      WHERE r.category = 'agenda' AND r.deleted_at IS NULL AND v.state = 'published' AND v.meeting_date >= ?
      ORDER BY v.meeting_date ASC, v.meeting_time IS NULL, v.meeting_time ASC, v.published_at ASC, r.id ASC
      LIMIT 1`,
    [today]
  );
  if (!row) return { next: null };
  return {
    next: {
      id: row.id,
      title: row.title,
      meeting_date: row.meeting_date,
      meeting_time: hhmm(row.meeting_time),
      venue: row.venue,
      version_no: row.version_no,
      updated: Number(row.version_no) > 1,
      comment_count: Number(row.comment_count),
      timing: timing(row.meeting_date, today),
      days_until: Math.round((Date.parse(row.meeting_date) - Date.parse(today)) / 86400000)
    }
  };
}

// Links shown on a report (§3.3). Members never get attendance counts
// (AG-LINK-5), and only see a linked record that is published.
async function linksFor(pool, actor, report) {
  const out = {};
  const memberView = actor.kind === 'member' && !actor.canPublish;
  if (report.category === 'agenda') {
    const [[m]] = await pool.query(
      `SELECT r.id, v.title, r.current_version_id FROM meeting_reports r
         LEFT JOIN meeting_report_versions v ON v.id = r.current_version_id
        WHERE r.agenda_report_id = ? AND r.deleted_at IS NULL`,
      [report.id]
    );
    out.minutes = m && (m.current_version_id || !memberView) ? { id: m.id, title: m.title, published: Boolean(m.current_version_id) } : null;
    out.event = null;
    if (report.event_id && !memberView) {
      const [[e]] = await pool.query('SELECT id, title, DATE_FORMAT(event_date, \'%Y-%m-%d\') AS event_date FROM society_events WHERE id = ?', [report.event_id]);
      if (e) {
        const [[{ present }]] = await pool.query('SELECT COUNT(*) AS present FROM event_attendance WHERE event_id = ?', [e.id]);
        out.event = { id: e.id, title: e.title, event_date: e.event_date, present: Number(present) };
      }
    }
  } else if (report.agenda_report_id) {
    const [[a]] = await pool.query(
      `SELECT r.id, v.title, r.current_version_id FROM meeting_reports r
         LEFT JOIN meeting_report_versions v ON v.id = r.current_version_id
        WHERE r.id = ? AND r.deleted_at IS NULL`,
      [report.agenda_report_id]
    );
    out.agenda = a && (a.current_version_id || !memberView) ? { id: a.id, title: a.title, published: Boolean(a.current_version_id) } : null;
  } else {
    out.agenda = null;
  }
  return out;
}

// ── Links (§3.2, publishers only) ───────────────────────────

async function loadLinkable(pool, reportId) {
  const [[r]] = await pool.query('SELECT * FROM meeting_reports WHERE id = ? AND deleted_at IS NULL', [Number(reportId)]);
  if (!r) throw fail(404, 'NOT_FOUND', 'Meeting record not found');
  return r;
}

async function meetingDateOf(pool, report) {
  const [[v]] = await pool.query(
    `SELECT DATE_FORMAT(meeting_date, '%Y-%m-%d') AS d FROM meeting_report_versions
      WHERE report_id = ? ORDER BY (state = 'draft') DESC, version_no DESC LIMIT 1`,
    [report.id]
  );
  return v ? v.d : null;
}

function requireLinker(actor) {
  if (!actor.canPublish && !actor.canModerate) throw fail(403, 'FORBIDDEN', 'You cannot change meeting links');
}

async function setLinks(pool, actor, reportId, body) {
  requireLinker(actor);
  const report = await loadLinkable(pool, reportId);
  if (report.category === 'agenda') {
    if (body.agenda_report_id !== undefined) throw fail(400, 'LINK_CATEGORY_MISMATCH', 'Link minutes to an agenda from the minutes');
    if (body.event_id === undefined) return { success: true };
    if (body.event_id === null) {
      await pool.query('UPDATE meeting_reports SET event_id = NULL WHERE id = ?', [report.id]);
      return { success: true };
    }
    const [[e]] = await pool.query('SELECT id, type FROM society_events WHERE id = ?', [Number(body.event_id)]);
    if (!e) throw fail(404, 'NOT_FOUND', 'That attendance event does not exist');
    const [[taken]] = await pool.query('SELECT id FROM meeting_reports WHERE event_id = ? AND id <> ? AND deleted_at IS NULL', [e.id, report.id]);
    if (taken) throw fail(409, 'LINK_TAKEN', 'That attendance event is already linked to another agenda');
    await pool.query('UPDATE meeting_reports SET event_id = ? WHERE id = ?', [e.id, report.id]);
    return { success: true };
  }
  if (body.event_id !== undefined) throw fail(400, 'LINK_CATEGORY_MISMATCH', 'Attendance links to the agenda, not the minutes');
  if (body.agenda_report_id === undefined) return { success: true };
  if (body.agenda_report_id === null) {
    await pool.query('UPDATE meeting_reports SET agenda_report_id = NULL WHERE id = ?', [report.id]);
    return { success: true };
  }
  const target = await loadLinkable(pool, body.agenda_report_id);
  if (target.category !== 'agenda') throw fail(400, 'LINK_CATEGORY_MISMATCH', 'Minutes can only link to an agenda');
  const [[taken]] = await pool.query('SELECT id FROM meeting_reports WHERE agenda_report_id = ? AND id <> ? AND deleted_at IS NULL', [target.id, report.id]);
  if (taken) throw fail(409, 'LINK_TAKEN', 'That agenda already has minutes linked to it');
  await pool.query('UPDATE meeting_reports SET agenda_report_id = ? WHERE id = ?', [target.id, report.id]);
  return { success: true };
}

// What a report could link to: within ±3 days of its meeting date, the same
// date first (AG-LINK-3: several on one date are all listed, never guessed)
async function linkCandidates(pool, actor, reportId) {
  requireLinker(actor);
  const report = await loadLinkable(pool, reportId);
  const date = await meetingDateOf(pool, report);
  if (!date) return { items: [] };
  const from = addDays(date, -LINK_WINDOW_DAYS);
  const to = addDays(date, LINK_WINDOW_DAYS);
  if (report.category === 'agenda') {
    const [rows] = await pool.query(
      `SELECT e.id, e.title, e.type, DATE_FORMAT(e.event_date, '%Y-%m-%d') AS date,
              (SELECT r.id FROM meeting_reports r WHERE r.event_id = e.id AND r.deleted_at IS NULL LIMIT 1) AS linked_to
         FROM society_events e
        WHERE e.event_date BETWEEN ? AND ?
        ORDER BY (e.event_date = ?) DESC, ABS(DATEDIFF(e.event_date, ?)), e.id DESC`,
      [from, to, date, date]
    );
    return { items: rows.map((r) => ({ ...r, same_date: r.date === date, linked_to: r.linked_to && r.linked_to !== report.id ? r.linked_to : null })) };
  }
  const [rows] = await pool.query(
    `SELECT r.id, v.title, DATE_FORMAT(v.meeting_date, '%Y-%m-%d') AS date,
            (SELECT m.id FROM meeting_reports m WHERE m.agenda_report_id = r.id AND m.deleted_at IS NULL LIMIT 1) AS linked_to
       FROM meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
      WHERE r.category = 'agenda' AND r.deleted_at IS NULL AND v.meeting_date BETWEEN ? AND ?
      ORDER BY (v.meeting_date = ?) DESC, ABS(DATEDIFF(v.meeting_date, ?)), r.id DESC`,
    [from, to, date, date]
  );
  return { items: rows.map((r) => ({ ...r, same_date: r.date === date, linked_to: r.linked_to && r.linked_to !== report.id ? r.linked_to : null })) };
}

// The attendance register's view: the agenda and minutes of an event
async function linksForEvent(pool, eventId) {
  const [[a]] = await pool.query(
    `SELECT r.id, v.title FROM meeting_reports r LEFT JOIN meeting_report_versions v ON v.id = r.current_version_id
      WHERE r.event_id = ? AND r.deleted_at IS NULL`,
    [Number(eventId)]
  );
  if (!a) {
    // An unlinked published agenda on the same date can be linked in one tap
    const [[e]] = await pool.query("SELECT DATE_FORMAT(event_date, '%Y-%m-%d') AS d FROM society_events WHERE id = ?", [Number(eventId)]);
    if (!e) return { agenda: null, minutes: null, suggest: [] };
    const [suggest] = await pool.query(
      `SELECT r.id, v.title FROM meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
        WHERE r.category = 'agenda' AND r.deleted_at IS NULL AND r.event_id IS NULL AND v.meeting_date = ?
        ORDER BY r.id DESC LIMIT 5`,
      [e.d]
    );
    return { agenda: null, minutes: null, suggest };
  }
  const [[m]] = await pool.query(
    `SELECT r.id, v.title FROM meeting_reports r LEFT JOIN meeting_report_versions v ON v.id = r.current_version_id
      WHERE r.agenda_report_id = ? AND r.deleted_at IS NULL`,
    [a.id]
  );
  return { agenda: { id: a.id, title: a.title }, minutes: m ? { id: m.id, title: m.title } : null, suggest: [] };
}

// ── Discussion (§7.5) ───────────────────────────────────────

async function setDiscussion(pool, actor, reportId, open) {
  if (!actor.canPublish && !actor.canWithdraw) throw fail(403, 'FORBIDDEN', 'Only the Secretary or an administrator can close or reopen suggestions');
  const report = await loadLinkable(pool, reportId);
  if (report.category !== 'agenda') throw fail(400, 'UNSUPPORTED_FOR_CATEGORY', 'Only an agenda has a suggestions period');
  if (open) {
    await pool.query(
      'UPDATE meeting_reports SET discussion_closed_at = NULL, discussion_reopened_at = NOW(), discussion_changed_by = ? WHERE id = ?',
      [actor.name, report.id]
    );
  } else {
    await pool.query('UPDATE meeting_reports SET discussion_closed_at = NOW(), discussion_changed_by = ? WHERE id = ?', [actor.name, report.id]);
  }
  return { success: true };
}

// ── Reminder (§7.6) ─────────────────────────────────────────

function reminderText(title, meetingTime, venue) {
  const when = [hhmm(meetingTime), venue].filter(Boolean).join(' · ');
  return {
    title: `හෙට රැස්වීම · Meeting tomorrow${when ? ` — ${when}` : ''}`.slice(0, 255),
    body: title
  };
}

// Hourly, per society. From 6 PM Sri Lanka time, every published agenda whose
// meeting is tomorrow gets one reminder; the claim is a guarded update, so two
// containers or a restart can't send it twice (AG-REM-2). Skipped when the
// agenda was first published after 6 PM the day before (its publish push just
// went out, AG-REM-4).
async function sendReminders(pool, tenant, now = new Date()) {
  const sl = colombo(now);
  if (sl.hour < REMINDER_HOUR) return 0;
  const tomorrow = addDays(sl.date, 1);
  const [due] = await pool.query(
    `SELECT r.id, v.title, v.meeting_time, v.venue, DATE_FORMAT(v.meeting_date, '%Y-%m-%d') AS meeting_date,
            (SELECT MIN(f.published_at) FROM meeting_report_versions f WHERE f.report_id = r.id AND f.state <> 'draft') AS first_published
       FROM meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
      WHERE r.category = 'agenda' AND r.deleted_at IS NULL AND v.state = 'published' AND v.meeting_date = ?
        AND (r.reminder_sent_for IS NULL OR r.reminder_sent_for <> v.meeting_date)`,
    [tomorrow]
  );
  // 6 PM the day before, as a server-clock instant (published_at is NOW() on the DB)
  const cutoff = new Date(`${sl.date}T${String(REMINDER_HOUR).padStart(2, '0')}:00:00.000+05:30`);
  let sent = 0;
  for (const a of due) {
    const [claim] = await pool.query(
      `UPDATE meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
          SET r.reminder_sent_for = v.meeting_date
        WHERE r.id = ? AND v.state = 'published' AND v.meeting_date = ?
          AND (r.reminder_sent_for IS NULL OR r.reminder_sent_for <> v.meeting_date)`,
      [a.id, tomorrow]
    );
    if (claim.affectedRows !== 1) continue;
    if (a.first_published && new Date(a.first_published) >= cutoff) continue;
    const text = reminderText(a.title, a.meeting_time, a.venue);
    await pool.query(
      `INSERT INTO announcements (type, title, body, event_date, meeting_report_id) VALUES ('agenda_rem', ?, ?, ?, ?)`,
      [text.title, text.body, a.meeting_date, a.id]
    );
    sendPushToAllMembers(pool, { title: text.title, body: text.body, data: { type: 'agenda_reminder', report_id: a.id, sam: tenant } });
    sent++;
  }
  return sent;
}

module.exports = {
  SL_OFFSET_MINUTES,
  REMINDER_HOUR,
  colombo,
  addDays,
  hhmm,
  closesAt,
  timing,
  discussionState,
  assertDiscussionOpen,
  nextMeeting,
  linksFor,
  linksForEvent,
  setLinks,
  linkCandidates,
  setDiscussion,
  sendReminders
};
