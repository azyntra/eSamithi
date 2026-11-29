# eSamithi — Meeting Agendas (රැස්වීම් න්‍යාය පත්‍ර) Requirements

**Status:** Approved 29 Nov 2026 · built (A1–A5), not yet deployed (§11.1) · **Date:** 29 November 2026
**Owner:** Sachira · **Applies to:** `server/` (API), `web/` (office web app and the desktop shell that loads it), `mobile/` (member app, runtimes 1.6.1 and 1.7.0)
**Visual mockups:** <https://claude.ai/artifact/BTCbah2tQpa8V9J3mjnZaj> (private until shared from its Share menu). Frames G1–G3 and G5 (members), S1–S5 (Secretary) and W1–W3 (office web) each cite their section here.
**Builds on:** `MEETING-MINUTES-REQUIREMENTS.md`, which this document calls **MM**. Meeting Agendas reuses the minutes engine, so anything this document doesn't restate works exactly as described in MM.
**Also depends on:**
- `MOBILE-APP-REDESIGN-REQUIREMENTS.md` (eSamithi Calm)
- `MOBILE-STAFF-ATTENDANCE-REQUIREMENTS.md` (attendance events)
- `ESAMITHI-WEB-APP-REQUIREMENTS.md`

---

## 0. Summary

Before each meeting, the society's **Secretary** photographs the agenda pages on their phone and publishes them. This is the list of topics and issues planned for discussion. Publishing does two things:
- it creates an **in-app notice**;
- it sends a **push notification** to every member who has the app.

Members open the agenda, zoom into the pages, and **post suggestions** as comments that the whole society can see. Suggestions can be about existing topics or new issues the member wants discussed. Members can reply to each other, and the Secretary replies with a visible **Secretary** label.

The Secretary can **update** the agenda after publishing (title, date, time, venue, pages). Every suggestion is kept, and the published agenda stays readable while new photos upload. On the evening before the meeting, members get a **reminder push**. Suggestions close at the end of the meeting day. The agenda and its discussion then move into history and stay readable under the year and month of the meeting.

The agenda, the minutes and the attendance register of the same meeting are **linked**:
- from an agenda a member can open that meeting's minutes once they're published, and the other way round;
- the office sees the attendance of the meeting next to its agenda.

The member app's **Home** shows a "Next meeting" card.

**Agendas are a second category on the Meeting Records engine that already runs Meeting Minutes.** The engine already provides:
- the Secretary check;
- private page storage and signed links;
- photo processing and the PDF;
- drafts, revisions and idempotent publishing;
- notices and pushes;
- comments and moderation.

This feature adds a category, a few columns, the agenda-only rules (upcoming/past, closing, reminder, links) and the screens. **No new native module is needed**, so the whole member-app part ships over the air to both live app versions (1.6.1 and 1.7.0).

### 0.1 Owner decisions (29 Nov 2026)

| # | Question | Decision |
|---|---|---|
| A1 | Extras beyond the brief | All four are in v1: **(1)** link a meeting's agenda, minutes and attendance (§3); **(2)** a reminder push the evening before the meeting (§7.6); **(3)** optional meeting **time and venue** (§5.1); **(4)** a Home **"Next meeting"** card (§8.1.5). |
| A2 | Suggestions after the meeting | They **close at the end of the meeting day** (Sri Lanka time) and stay readable. The Secretary or an Administrator can reopen them (§7.5). |
| A3 | What members see after an update | **The latest agenda only**, with "Updated on <date>" and an optional note on what changed. The office web keeps and shows the full version history (§8.3.2). |
| A4 | Deliverable | This document (MD + PDF) plus visual mockups. |

### 0.2 What this document is

It is a development specification. A developer who has read MM should be able to build the feature from it, and a tester should be able to check it. Each requirement has an ID (for example **AG-PUB-3**) that the tests in §12 refer to. Appendix D maps every line of the owner's brief to the section that covers it. Appendix E lists, in one place, everything that differs from Meeting Minutes.

---

## 1. Goals, users and non-goals

### 1.1 Goals

1. **Members know what the next meeting is about, before it happens.** The agenda arrives as a notice and a push, 7–10 days ahead by custom, though there is no minimum lead time.
2. **Members can shape the agenda.** They post suggestions that everyone sees, so the same point isn't raised twelve times, and they get an answer from the Secretary.
3. **The Secretary needs nothing but their phone** and the member account they already use.
4. **The society has a record:** every past agenda with its discussion, by year, month and meeting date, linked to the minutes and attendance of the same meeting.

### 1.2 Users

| User | What we know | What it means for design |
|---|---|---|
| **Secretary** | Often an older member, Sinhala-first, on a budget Android phone, doing this once or twice a month. Already knows the Meeting Minutes flow. | The same editor as minutes. Big targets, plain words, nothing lost if the app closes. |
| **Members** | Hundreds per society, mostly Sinhala, on prepaid data, often on weak signal. | Thumbnails first, Sinhala first, typed text never lost, no login prompts. |
| **Office staff** (Administrator, Staff, View only) | Work in the office web app or the desktop shell. | Read, moderate, see history and links. Can publish for a Secretary who has no smartphone. |

### 1.3 Non-goals (v1)

* Typed or structured agendas: no item list or numbering. The agenda is photos of the paper agenda, as in the brief.
* Audio, text recognition, translation.
* Votes, likes or polls on suggestions.
* A recurring meeting schedule ("first Sunday of every month") or calendar export.
* SMS for members without the app.
* An approval step by the President or Treasurer. Those positions remain labels only (MM §2).
* A minimum lead time. The Secretary can publish at any time before the meeting (brief), and even after it.

---

## 2. Roles and permissions

### 2.1 Who is who

The same as MM §2.1. The **Secretary** is the member linked to the system user whose Society Position is Secretary, set in **Settings → System Users** (MM §3, live since 24 Nov 2026). The check is `lib/officers.secretaryPermission`, re-read from the database **on every request** (`server/routes/meMeetingRecords.routes.js`). The app sees it as `GET /me/profile → permissions: ['minutes']`.

**AG-PERM-1:** The same permission covers agendas. No new flag. In code and copy it means "meeting records officer". The flag keeps its value `'minutes'` so existing app builds keep working.

### 2.2 Permission matrix

| Action | Member | Secretary (member app) | Administrator (web) | Staff (web) | View only (web) |
|---|---|---|---|---|---|
| Browse agendas, read pages, save PDF | ✔ | ✔ | ✔ | ✔ | ✔ |
| See earlier versions of an agenda | — | ✔ (hub, own society) | ✔ | ✔ | ✔ |
| Post a suggestion, reply | ✔ | ✔ (labelled Secretary) | — | — | — |
| Delete own suggestion within 15 min | ✔ | ✔ | — | — | — |
| Report a suggestion | ✔ | ✔ | — | — | — |
| Create, edit, discard a draft; add, reorder, rotate, replace, remove pages | — | ✔ | ✔ | ✔ only if their own system user is the Secretary | — |
| Publish; publish an update; choose notify on update | — | ✔ | ✔ | as above | — |
| Mark a suggestion **Added to agenda** / **Noted**, undo | — | ✔ | ✔ | ✔ | — |
| Close / reopen discussion | — | ✔ | ✔ | — | — |
| Hide / unhide a suggestion | — | ✔ | ✔ | ✔ | — |
| Link or unlink minutes and attendance | — | ✔ | ✔ | ✔ | — |
| See the linked attendance count | — | ✔ | ✔ | ✔ | ✔ |
| Withdraw / restore a published version | — | — | ✔ (typed confirmation) | — | — |

The web columns repeat the minutes decisions:
- **OD1:** Administrators publish, and so does the Secretary's own system-user login.
- **OD2:** Administrators and Staff moderate.

Both come from `resolveStaff` in `server/routes/meetingRecords.routes.js`.

### 2.3 Rules

* **AG-PERM-2:** Every write is checked on the server. A non-Secretary member calling a Secretary endpoint gets `403 NOT_PUBLISHER`, the existing code.
* **AG-PERM-3:** **Per society.** A person in two societies is two member rows in two databases, so being Secretary in one gives no rights in the other. Pushes carry `sam` (MM §7.5).
* **AG-PERM-4:** **Reassignment.** When the Secretary changes, publishing rights move on the next request. The new Secretary inherits every agenda draft. Published versions keep the old author's name and position as a snapshot. These are MM §3.3 and §3.4, unchanged.
* **AG-PERM-5:** Members only ever see **published, not withdrawn** agendas of **their own society**. Drafts are visible only to publishers.

---

## 3. One meeting: linking agenda, minutes and attendance (A1-1)

### 3.1 Model

A **meeting** is identified by its **agenda**. There is no separate meetings table: the agenda report carries the meeting's date, time and venue, and the other two records point at it.

```
          society_events (attendance)            meeting_reports (category='minutes')
                 ▲  event_id                               │ agenda_report_id
                 │                                         ▼
          meeting_reports (category='agenda')  ◄───────────┘
```

* `meeting_reports.event_id`: agenda → attendance event (`society_events`, type `meeting`). NULL if not linked.
* `meeting_reports.agenda_report_id`: minutes → agenda. NULL if not linked.

**AG-LINK-1:** Each link is optional and at most one-to-one:
- an agenda links to at most one attendance event, and an event belongs to at most one agenda;
- minutes link to at most one agenda, and an agenda has at most one minutes report.

A unique key on each column enforces this.

**AG-LINK-2:** `agenda_report_id` must point to a report whose category is `agenda`, and `event_id` must be on an agenda. Anything else is rejected with `400 LINK_CATEGORY_MISMATCH`.

### 3.2 How links get made

The system **suggests** a link and never links silently:

| When | Suggestion |
|---|---|
| Secretary or office creates **minutes** (draft details step) | "Is this the minutes of *Monthly general meeting · 7 Dec 2026*?" The candidates are published agendas with the same meeting date, then those within ±3 days. One tap to link; "No / choose another" lists all agendas of the last 60 days. |
| Secretary edits an **agenda** (details step) | "Attendance register for this meeting:" lists meeting events with the same date. Tap to link. |
| Office creates an **attendance event** of type Meeting (web `CreateEventDialog`) or mobile staff create one in the app | If a published agenda has the same date, then after creation the office web shows a one-tap "Link to agenda *…*" banner. The mobile staff flow does **not** link; it stays as simple as it is today. |

**AG-LINK-3:** If several agendas share a date (for example, a general meeting and a special meeting on the same day), the system **lists** them and never guesses.

**AG-LINK-4:** Links can be changed or removed later by a publisher (§2.2) from the agenda or minutes detail.

### 3.3 What people see

| Where | Shows |
|---|---|
| Agenda (members) | "Minutes of this meeting ›" once the linked minutes are published. Before that: "Minutes will appear here after the meeting." |
| Minutes (members) | "Agenda of this meeting ›" when linked and the agenda is published. |
| Agenda (office, Secretary) | The above plus "Attendance: 168 present of 279 ›", which opens `/attendance?event=<id>`. |
| Attendance register (office web) | "Agenda ›" and "Minutes ›" chips beside the event title. |

**AG-LINK-5:** By default, members do not see attendance counts on the agenda (open decision OD-G3).

### 3.4 When things change

* **AG-LINK-6:** Links and comments hang on the **report id**, never on the date. Changing the agenda's meeting date keeps both (brief: "Preserve the connection between an agenda and its discussion if the meeting date changes").
* **AG-LINK-7:** Deleting an attendance event sets `event_id` to NULL (`ON DELETE SET NULL`). A withdrawn agenda hides "Agenda of this meeting" from members but keeps the link for the office.
* **AG-LINK-8:** Discarding a never-published agenda draft clears any minutes link that points to it.

---

## 4. Navigation and information architecture

### 4.1 Member app

The brief's "More" is today's **Me** tab.

* **Me → Society → Meeting Records** (exists). The screen gains a second tab: **Meeting Minutes | Meeting Agendas** (`SegmentedTabs`, `mobile/src/app/meeting-records/index.tsx:45`).
* **AG-NAV-1:** The chosen tab is remembered per society on the phone. A push or notice about an agenda opens the Agendas tab, or the agenda itself.
* **Me → Society officer → "Meeting minutes and agendas"** (Secretary only; the row exists as `mob.mmSecretaryRow`, and only its label changes). It opens the Secretary hub, which gains an **Agendas** section (§8.2.1).
* **Home → "Next meeting" card** (§8.1.5).
* **Notices:** a new notice kind **Agenda** with a "Read agenda" button (§8.4).

Routes (expo-router, inside the signed-in `Stack.Protected`):

| Route | Screen | Change |
|---|---|---|
| `meeting-records/index?category=agenda` | Agendas tab | new tab content |
| `meeting-records/[id]` | Reader | category-aware: agenda layout, no versions link for members, no audio |
| `meeting-records/[id]/comments` | Full discussion | category-aware copy ("Suggestions") and closed state |
| `meeting-records/secretary` | Secretary hub | Agendas section |
| `meeting-records/draft/[id]` | Draft editor | agenda fields (time, venue, attendance link), no audio step, change note |

### 4.2 Office web

* Sidebar → Society → **Meeting Records** (exists, `web/src/app/shell/nav.ts:37`). The page's tabs become **Meeting Minutes | Meeting Agendas** (`web/src/features/meeting-records/MeetingRecordsPage.tsx:125`).
* **AG-NAV-2:** URL search parameters are `category=agenda`, `year`, `month`, `when=upcoming|past`, `report`, `v`, and `edit`. A link to an agenda is shareable within the office. A missing `category` means `minutes`, so existing links keep working.
* Command palette: "Go to Meeting Agendas". Add `/meeting-records?category=agenda` to the a11y route list (`web/e2e/a11y.spec.ts`).

### 4.3 Browsing rules

"Today" always means **today in Sri Lanka** (Asia/Colombo, UTC+05:30, no daylight saving), computed on the server. A phone whose clock is wrong can't change which meetings count as upcoming.

* **AG-BRW-1, Next meeting:** the published agenda with the **earliest** `meeting_date >= today`. Ties on the same day go by `meeting_time` (empty times last), then by publication time. It is shown as a hero card at the top of the tab.
* **AG-BRW-2, Upcoming:** other published agendas with `meeting_date >= today`, soonest first.
* **AG-BRW-3, Past:** published agendas with `meeting_date < today`, **most recent first**, grouped by **year → month** of the meeting date.
* **AG-BRW-4:** Year chips and a month selector filter both lists. Chips appear only for years that have agendas. Choosing a year or month hides the hero, and the list shows that period with Upcoming and Past still labelled.
* **AG-BRW-5:** Several meetings in one month are separate rows, each with its own agenda and discussion (brief).
* **AG-BRW-6:** Each row shows:
  - a date block, plus the time if set;
  - the title and venue if set;
  - a badge: **Upcoming**, **Today** or **Past**;
  - "Updated" if updated after the first publication;
  - the suggestion count, plus "Discussion closed" when closed.
* **AG-BRW-7:** With no upcoming published agenda, the hero is replaced by "No upcoming meeting agenda yet. The Secretary will publish the next one here." Past agendas stay listed below it (brief).
* **AG-BRW-8:** A withdrawn agenda never appears to members. If the newest version is withdrawn and an older published version exists, members see the older one, as MM §4.3 does.

### 4.4 Sinhala vocabulary (to confirm with a native reader, OD-G6)

| English | Sinhala (proposed) |
|---|---|
| Meeting Agendas | රැස්වීම් න්‍යාය පත්‍ර |
| Agenda (one) | න්‍යාය පත්‍රය |
| Next meeting | ඊළඟ රැස්වීම |
| Upcoming / Past | ඉදිරි / පසුගිය |
| Suggestions | යෝජනා |
| Add a suggestion | යෝජනාවක් එක් කරන්න |
| Added to agenda | න්‍යාය පත්‍රයට එක් කළා |
| Noted | සටහන් කර ගත්තා |
| Discussion closed | සාකච්ඡාව අවසන් |
| Time / Venue | වේලාව / ස්ථානය |
| Updated on … | … යාවත්කාලීන කළා |
| Add Agenda | න්‍යාය පත්‍රයක් එක් කරන්න |
| Publish Agenda | න්‍යාය පත්‍රය ප්‍රකාශයට පත් කරන්න |

---

## 5. Data model

Tenant database. Migrations are appended to `server/migrations/index.js` after `023_member_sessions_year`. Every `up()` must be idempotent, checking `INFORMATION_SCHEMA` before each `ALTER`. An applied migration is never edited.

### 5.1 024_meeting_agendas

```sql
-- the category (designed for this in 021)
ALTER TABLE meeting_reports
  MODIFY category ENUM('minutes','agenda') NOT NULL DEFAULT 'minutes',
  ADD COLUMN agenda_report_id INT NULL,               -- minutes → agenda (§3)
  ADD COLUMN event_id INT NULL,                      -- agenda → society_events (§3)
  ADD COLUMN discussion_reopened_at DATETIME NULL,   -- set ⇒ open past the meeting day (§7.5)
  ADD COLUMN discussion_closed_at DATETIME NULL,     -- set ⇒ closed early by hand
  ADD COLUMN discussion_changed_by VARCHAR(255) NULL,
  ADD COLUMN reminder_sent_for DATE NULL,            -- meeting date the reminder went out for (§7.6)
  ADD UNIQUE KEY uq_mr_agenda_link (agenda_report_id),
  ADD UNIQUE KEY uq_mr_event_link (event_id),
  ADD INDEX idx_mr_category (category, deleted_at),
  ADD CONSTRAINT fk_mr_agenda FOREIGN KEY (agenda_report_id) REFERENCES meeting_reports(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_mr_event  FOREIGN KEY (event_id) REFERENCES society_events(id) ON DELETE SET NULL;

ALTER TABLE meeting_report_versions
  ADD COLUMN meeting_time TIME NULL,                 -- optional (A1-3)
  ADD COLUMN venue VARCHAR(160) NULL;                -- optional (A1-3)
  -- change_summary (exists) holds the agenda's "what changed" note

ALTER TABLE meeting_report_comments
  MODIFY status ENUM('open','addressed','noted') NOT NULL DEFAULT 'open';
```

* `meeting_time` and `venue` are on the **version**, like `title` and `meeting_date`. An update can therefore change them, and the office history shows what each version said.
* The existing `change_summary` holds the agenda's "what changed" note, up to 500 characters.
* The comment status `addressed` is shown on agendas as **Added to agenda**, and `noted` as **Noted**. Minutes never use `noted`.

### 5.2 Notices

Nothing to migrate. `announcements.type` is `VARCHAR(20)`, and 022 added `meeting_report_id` and `meeting_version_id UNIQUE`.

* New type values:
  - **`agenda`**: published or updated with notify on.
  - **`agenda_rem`**: the reminder. It is short because the column is VARCHAR(20).
* **AG-NTC-1, expiry:** add `WHEN 'agenda'` and `WHEN 'agenda_rem'` to the retention CASE in `server/lib/announcements.js`. Both use the **`meeting` rule** (`event_date + 1 day`). The agenda notice stores the meeting date in `event_date`, so the notice leaves the list the day after the meeting. Staff can still override with `show_until`, as for every notice. When an update moves the meeting date, the notice's `event_date` follows it.
* **AG-NTC-2:** The reminder notice has `meeting_version_id = NULL`, because the version slot belongs to the publish notice. It is kept unique by `reminder_sent_for` (§7.6).

### 5.3 Invariants

1. One draft per report (`uq_one_draft`, existing).
2. One notice per published version (`meeting_version_id UNIQUE`, existing).
3. One reminder per report per meeting date (`reminder_sent_for`, claimed atomically, §7.6).
4. A report's category never changes after creation.
5. The link targets have the right category (AG-LINK-2), and each link is one-to-one (unique keys).
6. Audio columns stay NULL on agenda versions.

---

## 6. Files, storage and security

Everything in MM §6 applies unchanged:
- private storage under `/app/private/<tenant>/minutes/<report>/…`, where agendas share the folder layout keyed by report id;
- signed short-lived file URLs with Range support;
- page processing with sharp: orientation, rotation, a 2000 px longest side, mozjpeg, 320 px thumbnails;
- 10 MB per page;
- the PDF built with pdf-lib, page order = `position`;
- clean-up by the 12-hour sweep, and published files never deleted;
- backups through `deploy/prod/backup.sh`.

Agenda deltas:

* **AG-FILE-1:** At most **20 pages** per agenda version (OD-G1). Minutes keep their limit of 40, `MAX_PAGES` in `server/lib/minutes.js:18`, which becomes a per-category limit.
* **AG-FILE-2:** **No audio.** The audio endpoints return `400 UNSUPPORTED_FOR_CATEGORY` for an agenda.
* **AG-FILE-3:** The PDF is built on publish, as for minutes, so "Save or share PDF" works. Its file name is `Agenda-<yyyy-mm-dd>-<slug>.pdf`.
* **AG-FILE-4, compression:** the phone resizes to a 2000 px longest side at JPEG 0.8 before upload (MM §6.3), which keeps typed and handwritten text readable. Acceptance: an A4 agenda photographed at arm's length can be read at 2× zoom on a 5.5" phone.
* **Storage estimate:** about 8 pages × 350 KB plus thumbnails plus the PDF is roughly 3–4 MB per agenda, or about 50 MB per society per year. That is small next to minutes audio.
* **Privacy:** agenda images, suggestions and replies are visible only to signed-in members and staff of the same society (AG-PERM-5). The privacy page's Meeting Records section gains a sentence on agendas and suggestions. Members can delete their own suggestion within 15 minutes and report others; the office can hide.

---

## 7. Server API

All agenda endpoints are the **existing Meeting Records routes** (`server/routes/meetingRecords.shared.js`), mounted at:
- `/api/v1/me/meeting-records` (member auth, `meMeetingRecords.routes.js`);
- `/api/v1/meeting-records` (staff auth, `meetingRecords.routes.js`).

This section lists only the **changes**. Appendix A has the full list.

### 7.1 Category everywhere

* **AG-API-1 (compatibility, critical):** `GET /` (browse) takes `category=minutes|agenda`, **defaulting to `minutes`**. `browse()` in `server/lib/minutes.js:158` has no category filter today, and every live app build calls it without one. Without this default, agendas would appear inside the Minutes list on phones that haven't taken the update.
* **AG-API-2:** `POST /` (create) takes `category`, defaulting to `minutes`. The category is fixed for the life of the report.
* **AG-API-3:** Every function that loads a report returns `category`, and the category decides the rules: page limit, audio refused, versions hidden from members, closing, notice text.
* **AG-API-4:** Places where the minutes wording is fixed in the code today become category-aware:
  - `noticeText()` (`minutes.js:599`);
  - the comment report message in `reportComment()` (`minutes.js:950`, "meeting minutes");
  - the Secretary push text in `notifySecretary()`;
  - the PDF metadata title.
* **AG-API-5:** `secretaryHub()` (`minutes.js:711`) returns drafts and published items **per category**: `{ minutes: {...}, agendas: {...} }`. Its draft query has no category filter today. Old app builds read the top-level `drafts`/`published`, so the response keeps those fields filled with minutes only.

### 7.2 Member reading (`/me/meeting-records`)

| Method & path | Change |
|---|---|
| `GET /?category=agenda&when=upcoming\|past&year&month&page` | `when=upcoming` orders by `meeting_date ASC, meeting_time ASC`. `when=past` orders by `meeting_date DESC`. Neither means both, each item flagged. Each item adds `meeting_time`, `venue`, `timing` (`upcoming`\|`today`\|`past`), `updated` (bool), `last_updated_at`, `comment_count`, `discussion_open`. |
| `GET /next?category=agenda` (new) | The single next meeting (AG-BRW-1), or `null`. It feeds the hero and the Home card. It is cheap (one indexed query) and is cached on the phone. |
| `GET /:id` | For an agenda it adds: `meeting_time`, `venue`, `first_published_at`, `last_updated_at`, `change_note` (the latest version's `change_summary`), `discussion: { open, closes_at, closed_reason }`, and `links: { minutes: {id,title}\|null, event: {id, present, total}\|null }`. A member never receives `event` counts (AG-LINK-5). **For members, `versions` is omitted for agendas (A3).** |
| `GET /:id/versions/:no` | For agendas: **403 `FORBIDDEN`** for members; allowed for publishers and staff. |
| `GET /:id/comments` | Unchanged, plus `discussion` (as above). |

### 7.3 Secretary and office writes (changes only)

| Method & path | Change |
|---|---|
| `POST /` | `{category:'agenda', title, meeting_date, meeting_time?, venue?, client_ref}` |
| `PATCH /:id/draft` | Also accepts `meeting_time` (`HH:MM`, 24 h, or null) and `venue` (≤160 characters, trimmed, or null). |
| `POST /:id/draft/pages` | The limit is per category (AG-FILE-1). |
| `POST /:id/draft/audio/…` | `400 UNSUPPORTED_FOR_CATEGORY` for agendas. |
| `POST /:id/draft/publish` | The body is `{publish_ref, change_summary?, notify?}`. Notify defaults are in §7.4. The response adds `notified`. |
| `PUT /:id/links` (new) | `{agenda_report_id?: id\|null}` on minutes; `{event_id?: id\|null}` on an agenda. Publishers only. Validated per AG-LINK-1/2. A link already taken gives `409 LINK_TAKEN`. |
| `GET /:id/link-candidates` (new) | Agenda: meeting events within ±3 days, same date first. Minutes: published agendas within ±3 days, same date first. Each lists `{id, title, date, linked_to}`. |
| `POST /:id/discussion` (new) | `{open: true\|false}`. Publishers, and Administrators on the web. See §7.5. |
| `POST /comments/:cid/noted` (new) | Sets status `noted`. Publishers and moderators. `POST /comments/:cid/addressed` (exists) means **Added to agenda** for agendas, with `{version_no?}` optional. `POST /comments/:cid/reopen` (new) puts either status back to `open`. |

### 7.4 Publishing an agenda

The same transaction as MM §7.4:
1. lock the draft;
2. refuse if a page is still processing (`DRAFT_INCOMPLETE`);
3. `version_no = max + 1`;
4. state becomes published;
5. `current_version_id` is updated;
6. the notice is inserted when notify is on;
7. the push goes out after commit, once.

A retry with the same `publish_ref` returns the original result without a second notice (MM §9). Agenda specifics:

* **AG-PUB-1:** A first publication **always** notifies. The notice title is the agenda title. The body is the following, with the venue and time parts left out when empty:

  "රැස්වීම් න්‍යාය පත්‍රය · Meeting agenda — <date>, <time> · <venue>. ඔබේ යෝජනා එක් කරන්න · Add your suggestions."
* **AG-PUB-2:** An **update** notifies only when the publisher turns it on. The toggle is **on by default if the date, time or venue changed**, and off otherwise. The update notice says "Agenda updated" plus the change note.
* **AG-PUB-3:** The published version stays live until the update is published. Members never see a half-uploaded update (brief).
* **AG-PUB-4:** The meeting date may be in the past. The editor warns ("This date has passed. Publish anyway?") with `MEETING_DATE_PAST` as a warning code in the draft view. It is not an error.
* **AG-PUB-5:** Publishing does not depend on the lead time (brief). The Secretary hub hints "Members like 7–10 days' notice" when the date is less than 3 days away, but never blocks.

### 7.5 Discussion closing (A2)

* **AG-DSC-1:** The discussion of an agenda is **open** when:

  ```
  discussion_closed_at IS NULL
  AND ( now_colombo < (meeting_date + 1 day at 00:00 Colombo)
        OR discussion_reopened_at IS NOT NULL )
  ```

  "End of the meeting day" is 23:59:59 Sri Lanka time, which is `meeting_date 18:30 UTC`. Changing the meeting date moves the closing time with it.
* **AG-DSC-2:** When the discussion is closed, `POST /:id/comments` and `POST /comments/:cid/reply` return `409 DISCUSSION_CLOSED` with the message "Suggestions for this meeting are closed." Reading is never affected. The Secretary can still mark Added to agenda or Noted, and the office can still hide.
* **AG-DSC-3:** `POST /:id/discussion {open:true}` sets `discussion_reopened_at` and clears `discussion_closed_at`. `{open:false}` sets `discussion_closed_at`, for example to stop a heated thread before the meeting. Both record `discussion_changed_by`.
* **AG-DSC-4:** Minutes are not affected. Their comments stay open as today.

### 7.6 Reminder push (A1-2)

* **AG-REM-1:** An **hourly** loop per active tenant, next to the existing 12-hour sweeps (`server.js:182-203`), calls `agendas.sendReminders(pool, tenant)`.
* **AG-REM-2:** It claims each due agenda with one guarded update, so two API containers or a restart can never send twice:

  ```sql
  UPDATE meeting_reports r JOIN meeting_report_versions v ON v.id = r.current_version_id
     SET r.reminder_sent_for = v.meeting_date
   WHERE r.id = ? AND r.category = 'agenda' AND r.deleted_at IS NULL
     AND v.state = 'published'
     AND (r.reminder_sent_for IS NULL OR r.reminder_sent_for <> v.meeting_date)
  ```

  Only a row the update changed (affectedRows = 1) gets a reminder.
* **AG-REM-3, due:** `meeting_date = tomorrow (Colombo)` and Colombo time ≥ **18:00** (OD-G2). The loop picks up candidates with one query on `(state, meeting_date)`.
* **AG-REM-4, skip rules:**
  - no reminder if the agenda was **first published after 18:00 on the day before**, because the publish push has just gone out;
  - no reminder for withdrawn agendas, or for meetings already past (a server that was down catches up only for tomorrow's meetings, never for yesterday's).
* **AG-REM-5:** Moving the meeting date to another day makes the agenda due again for the new date, because `reminder_sent_for` no longer matches.
* **AG-REM-6, content:** the push is "හෙට රැස්වීම · Meeting tomorrow — <time> · <venue>" with the agenda title as the body. Data is `{type:'agenda_reminder', report_id, sam}`. An `agenda_rem` notice is inserted with `event_date` = the meeting date.

### 7.7 Push payloads

| Type | Sent to | Data | Tap opens |
|---|---|---|---|
| `agenda` | all members with push on | `{type, report_id, v, sam}` | the agenda |
| `agenda_reminder` | all members with push on | `{type, report_id, sam}` | the agenda |
| `agenda_comment` | the member whose suggestion was marked **Added to agenda** | `{type, report_id, comment_id, sam}` | the discussion, scrolled to the comment |
| `agenda_secretary` | the Secretary: new suggestions, throttled to one push per agenda per 30 min (`notifySecretary`, `minutes.js:807`) | `{type, report_id, sam}` | the agenda's discussion |

**AG-PSH-1:** If `sam` names a different society the phone has, the app switches society first (existing code in `mobile/src/app/(tabs)/_layout.tsx:38-49`).

**AG-PSH-2:** App builds older than this feature get an unknown `type`, which falls through to the Notices list (`_layout.tsx:52-53`). No crash, and the notice is there.

### 7.8 Limits and error codes

The rate limits are unchanged (`meetingRecords.shared.js:26-28`):
- comments: 10 per hour per member;
- uploads: 300 per day;
- publications: 20 per day.

New codes:

| Code | HTTP | When |
|---|---|---|
| `DISCUSSION_CLOSED` | 409 | Comment or reply after closing (§7.5) |
| `UNSUPPORTED_FOR_CATEGORY` | 400 | Audio on an agenda; `noted` on minutes |
| `LINK_CATEGORY_MISMATCH` | 400 | Linking the wrong kind of record |
| `LINK_TAKEN` | 409 | The target is already linked to something else |
| `TOO_MANY_PAGES` | 400 | Existing, with the per-category limit |
| `MEETING_DATE_PAST` | — | Warning in the draft view, never an error |

---

## 8. Screen specifications

Each screen lists its purpose, wireframe, states and interactions, then numbered acceptance criteria. Common states, as in MM §8:
- **Loading:** skeletons.
- **Error with no cache:** ErrorView + Retry.
- **Stale:** StaleBanner.
- **Offline:** cached content plus a banner.
- **No permission:** the Secretary-only controls are simply absent.

Copy keys are `mob.ag*` in the app and `ag.*` on the web, in English and Sinhala. Text is Sinhala-first where the brief is.

### 8.1 Member app: members

#### 8.1.1 Meeting Records → Meeting Agendas tab (frame G1)

**Purpose:** find the next meeting at once, and any past one quickly.

```
┌───────────────────────────────┐
│ ← Meeting Records             │
│ [ Minutes ][▌Agendas ▐]       │  category tabs
│ ┌───────────────────────────┐ │
│ │ NEXT MEETING      UPCOMING│ │  hero (AG-BRW-1)
│ │ ┌──┐ Monthly general mtg  │ │
│ │ │ 7│ Sun 7 Dec · 9:30 AM  │ │
│ │ │DEC Society hall         │ │
│ │ 💬 12 suggestions          │ │
│ │ [ Read agenda › ]         │ │
│ └───────────────────────────┘ │
│ UPCOMING                      │
│ ┌──┐ Special meeting: rules   │
│ │21│ 21 Dec · 4 suggestions   │
│ PAST     (2026)(2025) [Month▾]│  year chips + month select
│ NOVEMBER                      │
│ ┌──┐ Monthly general meeting  │
│ │ 9│ Past · Updated · 31 💬 🔒│  🔒 = discussion closed
│ ┌──┐ Funeral fund special mtg │
│ │ 2│ Past · 6 💬 🔒           │
│ OCTOBER …                     │
│                        [ + ]  │  FAB "Add Agenda" (Secretary only)
└───────────────────────────────┘
```

* **Empty (no upcoming):** the hero is replaced by a calm card: "No upcoming meeting agenda yet. The Secretary will publish the next one here." The Past list stays visible.
* **Empty (nothing ever):** EmptyState with "Meeting agendas will appear here when the Secretary publishes one."
* **Interactions:**
  - tap the hero or a row to open the reader;
  - year chips and the month select filter (AG-BRW-4);
  - pull to refresh;
  - the FAB is visible only with `permissions` including `minutes` and opens the new-agenda editor.
* **Acceptance:**
  * G1-1: the hero shows the earliest upcoming published agenda (AG-BRW-1); when the meeting is today the badge reads "Today".
  * G1-2: Upcoming is soonest first; Past is most recent first, grouped by month.
  * G1-3: two meetings in one month are two rows.
  * G1-4: with no upcoming agenda the empty hero shows and past agendas remain.
  * G1-5: a non-Secretary never sees the FAB; the server refuses anyway (AG-PERM-2).
  * G1-6: switching tabs keeps each tab's scroll position and filters.

#### 8.1.2 Agenda reader (frame G2)

**Purpose:** read the agenda pages and see and join the discussion on one screen.

```
┌───────────────────────────────┐
│ ← Agenda                      │
│ Monthly general meeting       │  title
│ 📅 Sun 7 Dec 2026 · 9:30 AM    │  meeting date + time
│ 📍 Society hall                │  venue
│ Published 28 Nov · Updated    │
│ 1 Dec by K. Perera, Secretary │
│ ┌ What changed ─────────────┐ │  change note (if any)
│ │ Added item 6: water tank  │ │
│ └───────────────────────────┘ │
│ ┌───────────────────────────┐ │
│ │      (page image)         │ │  pager, pinch zoom,
│ │                           │ │  double-tap, full screen
│ └───────────────────────────┘ │
│   ‹  Page 2 of 4  ›    [▦]    │
│ [ Save or share PDF ]         │
│ 📖 Minutes of this meeting ›  │  when linked & published
│ ───────────────────────────── │
│ SUGGESTIONS (12)              │
│ Nimal Silva · 29 Nov 7:14 PM  │
│ Please discuss the road repair│
│ near the temple.              │
│   ↳ K. Perera [Secretary]     │
│     Added as item 7.          │
│   [Added to agenda]           │
│ Reply · Report                │
│ … (first 5, "See all 12 ›")   │
│ ┌───────────────────────────┐ │
│ │ Add a suggestion…     [➤] │ │  composer
│ └───────────────────────────┘ │
└───────────────────────────────┘
```

* **Header:**
  - title, meeting date (large), time and venue when set;
  - "Published <date>"; when updated, "Updated <date>" (brief: "Show when a published agenda was last updated");
  - the author's name and position.
* **Pages:** the same viewer as minutes. Thumbnails first, pinch zoom and double-tap, full screen, ‹ › buttons, the page-grid sheet, "Page n of m" (brief).
* **No version list for members (A3).** The "What changed" card shows the latest change note if there is one.
* **Links:** "Minutes of this meeting ›" when linked and published (§3.3). Before the meeting it reads "Minutes will appear here after the meeting." Members see nothing about attendance.
* **Suggestions:** see §8.1.3 for the full rules. The reader shows the first 5 top-level suggestions, newest first, and "See all n ›" opens the comments screen.
* **Closed state:** a banner in place of the composer: "🔒 Suggestions for this meeting are closed. You can still read the discussion." The meeting has passed or the Secretary closed it.
* **Acceptance:**
  * G2-1: pages appear in the Secretary's order.
  * G2-2: zoom shows a 2000 px page sharply.
  * G2-3: after an update, members see only the latest pages and "Updated <date>".
  * G2-4: a withdrawn-only agenda opened from an old notice shows "This agenda is no longer available."
  * G2-5: an agenda from another society can't be opened (404).

#### 8.1.3 Suggestions (discussion) (frame G3)

Built on the minutes comment thread (`meeting-records/[id]/comments`, MM §8.1.4), with these rules:

* **AG-CMT-1:** Any signed-in member of the society can post a top-level **suggestion** or **reply** to one. Replies are one level deep and appear under their suggestion (brief).
* **AG-CMT-2:** Each item shows the author's name, date and time (the phone's locale, Colombo time) and the text (brief). The Secretary's items carry a **Secretary** badge (brief), using the existing `author_is_secretary`.
* **AG-CMT-3:** Empty or whitespace-only text is refused in the app (the send button is disabled) and on the server (`400`), with the message "Write your suggestion first." The maximum is 1000 characters, with a counter from 900.
* **AG-CMT-4:** **A failed send keeps the typed text** in the box, with an inline error and a "Try again" button. A `client_ref` generated when the text was typed makes a retry after a timeout safe: it never posts twice (brief).
* **AG-CMT-5:** The draft text is kept per agenda on the phone if the member leaves the screen, so it is there when they come back.
* **AG-CMT-6:** Sinhala and English (and mixed) text is stored and shown as typed, in utf8mb4.
* **AG-CMT-7:** **Status chips:**
  - **Added to agenda**: the Secretary has taken the point. With an update, it reads "Added to agenda (updated 1 Dec)".
  - **Noted**: acknowledged but not added.

  The Secretary sets these, and can undo them. The member gets a push when theirs is marked Added (§7.7).
* **AG-CMT-8:** Ordering: suggestions newest first, replies oldest first. A filter (All | Open | Added | Noted) appears for the Secretary.
* **AG-CMT-9:** Members can **delete their own** suggestion within 15 minutes (`DELETE_OWN_MINUTES`, existing) and **report** anyone else's. A report goes to the office as a concern; the message names "meeting agenda" (AG-API-4). Hidden items show "Hidden by the office" to everyone except the office, as for minutes.
* **AG-CMT-10:** Suggestions belong to the **agenda report**, so they survive updates and date changes (brief, AG-LINK-6). Each one remembers which version the author was viewing.
* **Acceptance:**
  * G3-1: a member sees everyone's suggestions in their society.
  * G3-2: a reply appears under its parent.
  * G3-3: the Secretary badge appears only on the current or then-Secretary's posts (snapshot).
  * G3-4: an empty submission is refused.
  * G3-5: in airplane mode, the send keeps the text and the retry posts once.
  * G3-6: after the meeting day, the composer is replaced by the closed banner and a direct API call gets `DISCUSSION_CLOSED`.

#### 8.1.4 Notice detail

The `mobile/src/app/notice/[id].tsx` kinds gain **Agenda** (icon `calendar-outline`) and **Reminder**. The detail shows the title, meeting date, time and venue, and a **"Read agenda"** button that opens `meeting-records/<id>` (like "Open minutes", `notice/[id].tsx:109-111`).

**AG-NTC-3:** Tapping the notice or the push twice opens the same screen once. Navigation uses `router.push` with a de-duplication guard. No duplicate records can be created by tapping.

#### 8.1.5 Home "Next meeting" card (frame G5)

```
┌───────────────────────────────┐
│ NEXT MEETING · in 3 days      │
│ Monthly general meeting       │
│ Sun 7 Dec · 9:30 AM · Society │
│ hall                          │
│ 💬 12 suggestions  [Read ›]   │
└───────────────────────────────┘
```

* **AG-HOME-1:** It uses `GET /next?category=agenda`. It is shown from the agenda's publication until the end of the meeting day. The countdown reads "Today", "Tomorrow" or "in n days".
* **AG-HOME-2:** It is hidden when there is no upcoming agenda, and it never shows an empty card.
* **AG-HOME-3:** It sits below the balance summary and above the notices card. It respects font scale up to 200 % (the text wraps and the card grows).
* **AG-HOME-4:** It is offline-safe: it shows the cached next meeting with the StaleBanner rules, or is hidden if there's no cache.

### 8.2 Member app: the Secretary

#### 8.2.1 Secretary hub (frame S1)

`meeting-records/secretary` gains an **Agendas** section above Minutes. It holds:
- agenda drafts, each with "Continue";
- upcoming published agendas, each with "Update" and the count of open suggestions;
- the "Add Agenda" button;
- the hint "Members like 7–10 days' notice" when the next meeting has no agenda and is within 10 days of an attendance event of type meeting.

The hub reads `secretaryHub().agendas` (AG-API-5).

#### 8.2.2 Agenda editor: details (frame S2)

```
┌───────────────────────────────┐
│ ← New agenda          Draft ✓ │  autosaved
│ Title *                       │
│ [ Monthly general meeting   ] │
│ Meeting date *                │
│ [ 07 / 12 / 2026        📅 ]  │  DateField
│ Time (optional)               │
│ [ 9:30 AM               🕘 ]  │
│ Venue (optional)              │
│ [ Society hall              ] │
│ Attendance register (optional)│
│ ( ) Monthly meeting 7 Dec     │  link candidates (§3.2)
│ ( ) None                      │
│            [ Next: pages › ]  │
└───────────────────────────────┘
```

* The title (≤200 characters) and the meeting date are required. The time uses the system time picker, and the venue is ≤160 characters.
* Every change autosaves with `PATCH /:id/draft` (MM §8.2).
* A past date shows the warning in AG-PUB-4.
* **Acceptance:**
  * S2-1: a new draft is created once, even on a double tap (`client_ref`).
  * S2-2: closing the app and coming back shows the same details.

#### 8.2.3 Agenda editor: pages (frame S3)

The same as the minutes pages step (MM §8.2.3):
- **camera** or **gallery** (brief);
- a "take another" loop to add pages one by one;
- a **numbered** thumbnail grid;
- long-press drag and accessible Move up/Move down to **reorder**;
- **rotate** 90°, **replace**, **remove** with undo (brief);
- **progress per page** with **Retry** on failure (brief).

A page that has uploaded is never lost when another fails (brief, MM §9). With no camera permission, a help card explains why and offers "Open Settings" or "Choose from gallery" (brief). The page limit is 20 (AG-FILE-1).

#### 8.2.4 Preview & publish (frame S4)

```
┌───────────────────────────────┐
│ ← Preview                     │
│ Monthly general meeting       │
│ Sun 7 Dec 2026 · 9:30 AM      │
│ Society hall                  │
│ 4 pages  [ ▦ ▦ ▦ ▦ ]          │  tap to view each
│ ─────────────────────────────  │
│ Members will get a notice and │
│ a notification now.           │
│ [ Publish Agenda ]            │  explicit action (brief)
└───────────────────────────────┘
```

* Publishing is refused until every page has finished processing. The button shows "Waiting for 1 page…" until then (brief: "Complete publication once the agenda's included images are uploaded and ready").
* A confirmation dialog repeats the date and "notify all members".
* The phone holds the `publish_ref` until it gets an answer, so a retry is safe (brief).
* Success screen: "Published. Members have been notified." with "Open agenda" and "Share PDF".

#### 8.2.5 Updating a published agenda

* "Update" (from the hub or from the reader's ⋯ menu) starts a revision. The copy is "You're preparing an update. Members keep seeing the current agenda until you publish."
* The editor is the same, with a **What changed** field (optional, ≤500 characters) and the **Notify members** toggle, whose default follows AG-PUB-2.
* "Discard update" deletes only the draft. The published agenda is untouched.
* **Acceptance:**
  * S5-1: comments are unchanged after an update.
  * S5-2: during the update, members still see the previous pages.
  * S5-3: moving the date moves the closing time and makes a new reminder due (AG-REM-5).

#### 8.2.6 Discussion tools (Secretary)

On each suggestion, from a ⋯ menu:
- Reply (with the Secretary badge);
- Mark **Added to agenda**;
- Mark **Noted**;
- Undo;
- Hide (moderation).

On the agenda's ⋯ menu: **Close suggestions now** or **Reopen suggestions**, each with a confirmation.

### 8.3 Office web app

#### 8.3.1 Agendas tab (frame W1)

`/meeting-records?category=agenda` shows the same lists as the app: Next / Upcoming / Past, year and month filters. The table columns are:
- date and time;
- title;
- venue;
- status (Upcoming / Today / Past, plus Draft for publishers);
- latest version;
- updated;
- suggestions (open / total);
- links (📖 minutes, ✔ attendance).

Buttons: "Add Agenda" for publishers, and "Drafts" / "Withdrawn" views as for minutes.

#### 8.3.2 Agenda detail (frame W2)

* Pages with zoom (`PageViewer.tsx`), and Open or Download PDF.
* The header shows the date, time, venue, published and updated dates, and the author.
* **Version history (office only, A3):** v1, v2… each with its date, author, change note and "View".
* **Links panel:** minutes (link, change, remove); attendance event (link, change, remove) with "168 present of 279 ›" opening the register.
* **Suggestions panel** (`CommentsPanel.tsx`):
  - filters: All / Open / Added / Noted / Hidden;
  - actions: Added, Noted, Undo, Hide or Unhide with a reason;
  - Close or Reopen suggestions.
* Withdraw or restore a version: Administrators only, with typed confirmation (MM §8.3).

#### 8.3.3 Office draft editor (frame W3)

`DraftEditor.tsx` with agenda fields (time, venue, attendance link), drag-and-drop images, no audio section, the change note, and the notify toggle. This is for a Secretary without a smartphone (OD1).

#### 8.3.4 Attendance register

`web/src/features/attendance/AttendancePage.tsx` shows **Agenda ›** and **Minutes ›** chips next to the event title when linked. When a meeting event is created and an unlinked published agenda has the same date, a banner offers "Link to agenda *…*" (§3.2).

### 8.4 Notices list

Agenda notices use the **Agenda** kind (calendar icon, "Meeting agenda") and reminders use the **Reminder** kind. Both expire the day after the meeting (AG-NTC-1). Tapping one opens the notice detail with "Read agenda".

---

## 9. Reliability and idempotency

Everything in MM §9 applies. Agenda-specific cases:

| Situation | Required behaviour |
|---|---|
| Network drops while pages upload | Uploaded pages stay; failed ones show Retry; the draft order is kept. |
| App killed in the editor | Reopening shows the draft with its pages and order (brief). |
| Double tap on "Add Agenda" or "Publish" | One draft and one publication (`client_ref`, `publish_ref`). |
| Publish times out but succeeded | The retry gets the original result; one notice, one push. |
| Push service down | Publication still succeeds and the notice exists; the push failure is logged. No retry storm. |
| Secretary reassigned mid-draft | The next save gets `403 NOT_PUBLISHER`; the draft passes to the new Secretary intact (AG-PERM-4). |
| Date changed after the reminder went out | A reminder is due again for the new date (AG-REM-5); the notice's `event_date` follows it. |
| Date moved earlier than today | Allowed with a warning; the discussion closes per the new date; no reminder (AG-REM-4). |
| Two API containers run the reminder loop | Guarded claim, so one push (AG-REM-2). |
| Linked attendance event deleted | The link becomes NULL; the agenda is unaffected (AG-LINK-7). |
| Suggestion sent as the discussion closes | The server decides: `DISCUSSION_CLOSED`, and the text stays in the box. |
| Old app build (before this feature) | Its Minutes list never shows agendas (AG-API-1); an agenda push opens Notices (AG-PSH-2); the agenda notice shows as a general notice with no button. |
| Member of two societies | The push switches society before opening (AG-PSH-1). |

---

## 10. Non-functional requirements

* **Performance:**
  - the Agendas tab and the Next card load in under 1.5 s on 3G (one query each, indexed by `(state, meeting_date)` and `(category, deleted_at)`);
  - an 8-page agenda opens with thumbnails in under 3 s.
* **Reminder loop cost:** at most one query per tenant per hour, plus a claim per due agenda.
* **Accessibility:**
  - TalkBack labels on every control ("Page 2 of 4", "Suggestion by Nimal Silva, 29 November, 7:14 PM");
  - font scale up to 200 % without clipping;
  - targets of at least 48 dp;
  - Move up/Move down as an alternative to dragging.
* **Design gates:** the mobile contrast, type, motion and token gates must stay green; the web a11y e2e must include the Agendas route.
* **Language:** every string exists in English and Sinhala (Appendix C). Dates and times are formatted in the app's language with the Asia/Colombo time zone.
* **Security:** server-side permission checks on every write (AG-PERM-2), society isolation (AG-PERM-3), private files with signed URLs (MM §6), and rate limits (§7.8).
* **Play policy (user-generated content):** report and hide exist for suggestions (AG-CMT-9). Data safety is unchanged; photos and comments are already declared for minutes.

---

## 11. Release plan

Every phase can ship on its own. Nothing reaches `SAM-4217` (production) for testing; use the testbed `DEM-9361` / `TES-5155`.

| Phase | Scope | Ships by |
|---|---|---|
| **A0** | This document and the mockups approved | — |
| **A1** | Server: migration 024; category on browse, create and hub (default minutes, AG-API-1); time and venue; change note; `noted`; discussion open and close; `/next`; links and candidates; the reminder loop; category-aware texts; `agendas.db.test.js` | API deploy (dry run, then `CONFIRM=deploy-a`) |
| **A2** | Office web: Agendas tab, detail, version history, links panel, suggestions moderation, close and reopen, the office editor, attendance chips and banner; vitest and e2e (draft and discard on the testbed, never publish) | Web deploy |
| **A3** | Member app: Agendas tab, reader, suggestions, notice kinds, push routing, the Secretary hub section, the editor (details, pages, preview, publish, update) | OTA on **both** runtimes: 1.7.0 from `main`; 1.6.1 from `ota-1.6.1` (cherry-pick mobile changes, `fingerprint:compare` against 94324b87) |
| **A4** | Home "Next meeting" card; the minutes editor's "agenda of this meeting" link; "Agenda of this meeting" in the minutes reader | OTA on both runtimes, plus web |
| **A5** | Privacy page sentence, Feature Guide section, owner device test plan, first real agenda by the Secretary | Privacy page copy, docs |

### 11.1 Delivery status (29 November 2026)

| Phase | Status | Where |
|---|---|---|
| A0 | Approved 29 Nov 2026 | this document, the mockups |
| A1 | Built and tested, **not deployed** | `6861245b`: migration 024, `server/lib/agendas.js`, category rules in `server/lib/minutes.js`, routes, hourly reminder in `server.js`; `server/test/agendas.db.test.js` (11 tests; all 70 DB tests pass) |
| A2 | Built and tested, **not deployed** | `aa6ec110`: `AgendaList`, `MeetingLinksCard`, agenda-aware `ReportDetail` / `CommentsPanel` / `DraftEditor`, attendance chips; vitest 110/110, lint clean; a11y route added |
| A3, A4 | Built, **not published** | `8a2389bb`: tabs, `ui/agendas.tsx`, reader, suggestions, hub, editor, notices, push routing, Home card, minutes → agenda link; typecheck, design gates and an Android export pass |
| A5 | Privacy page updated in the repo (not yet copied to the server) | `deploy/prod/privacy/index.html` |

To ship: deploy the API (A1) first, then the web, then the app update to **both** runtimes (1.7.0 from `main`; 1.6.1 from `ota-1.6.1` with the mobile commits cherry-picked), then copy the privacy page. Test on the testbed first (DEM-9361 / TES-5155), never on SAM-4217.

**Order matters.** A1 must be live before A3, because the app needs `category` and the API's minutes default protects older apps. A2 and A3 can go in parallel once A1 is live.

---

## 12. Testing and acceptance

### 12.1 Server (`server/test/agendas.db.test.js`, `node:test` against MySQL, `DB_HOST` set; added to `test:db` and CI `.github/workflows/api.yml`)

1. **Category isolation:** `GET /` with no category never returns agendas; `?category=agenda` never returns minutes; the hub's top-level fields are minutes-only.
2. **Permissions:** a member gets 403 on every Secretary endpoint; the Secretary is allowed; reassigning the Secretary moves rights on the next request; a member of tenant ci1 can't read an agenda of ci2.
3. **Create and draft:** double create with one `client_ref` gives one report; time and venue are validated; the 21st page is refused; audio is refused.
4. **Publish:** two calls with one `publish_ref` give one version, one notice and one push; publishing with a page still processing is refused; the first publish notifies; an update notifies only when asked.
5. **Update:** the old version stays current while the draft is built; after publishing, comments are unchanged and `last_updated_at` is set; the members' view has no `versions`; the staff view has them.
6. **Browsing:** next, upcoming and past are computed on Colombo dates (test at 23:50 and 00:10 Colombo around a meeting date, with the server clock in UTC); two meetings in one month; year and month filters.
7. **Closing:** comments are allowed before the end of the meeting day and refused after (`DISCUSSION_CLOSED`); reopen allows them; close-early refuses them; a date change moves the closing time.
8. **Reminder:** due at 18:00 the day before; sent once even if the loop runs twice in parallel; due again after a date change; skipped when first published after 18:00 the day before; skipped for withdrawn agendas.
9. **Links:** the category mismatch is refused; one-to-one is enforced (`LINK_TAKEN`); deleting the event sets the link to NULL; candidates order the same date first.
10. **Comment statuses:** added and noted on agendas, noted refused on minutes; the push to the author when Added.

### 12.2 Web

* vitest: the Agendas tab rendering (hero, upcoming, past, empty states), the history panel, the links panel, the moderation actions.
* Playwright e2e (`E2E_SAMITHI_CODE=TES-5155`): create an agenda draft, add 2 images, reorder, preview, **discard** (never publish on a shared tenant). Also an a11y scan of `/meeting-records?category=agenda`.

### 12.3 Mobile

* Typecheck plus the design gates. A device test plan for the owner on the testbed covers:
  - the Secretary publishing from a phone with the camera;
  - a member reading, zooming and suggesting;
  - airplane-mode retry;
  - the Home card;
  - push taps, including from another society;
  - the reminder (set a meeting for tomorrow on the testbed);
  - closing after the meeting day.

### 12.4 Brief acceptance criteria → tests

| # | Brief acceptance criterion | Requirement | Test |
|---|---|---|---|
| 1 | Meeting Records includes Meeting Agendas in both apps | §4.1, §4.2 | e2e a11y route; device plan |
| 2 | Secretary can photograph, arrange, preview and publish entirely from the phone | §8.2.2–8.2.4 | device plan; server 3–4 |
| 3 | Only the current Secretary can create or change content | AG-PERM-2, AG-PERM-4 | server 2 |
| 4 | Drafts reopen with saved pages and order | §8.2.3, §9 | server 3; device plan |
| 5 | Publication creates a notice that opens the agenda | AG-PUB-1, §8.1.4 | server 4; device plan |
| 6 | Members view and zoom photos in saved order | §8.1.2 | device plan; server 3 (order) |
| 7 | Members suggest, see others' comments, reply | §8.1.3 | server 10; device plan |
| 8 | Secretary replies identified | AG-CMT-2 | server 10 |
| 9 | Updating preserves comments and replies | AG-CMT-10, §8.2.5 | server 5 |
| 10 | Next meeting easy to find; previous by year and month | AG-BRW-1…4, §8.1.5 | server 6; vitest |
| 11 | Multiple meetings in one month have separate pages and discussions | AG-BRW-5 | server 6 |
| 12 | Retries preserve work and avoid duplicate publications | §9 | server 3–4 |
| 13 | Content only within own society | AG-PERM-3, AG-PERM-5 | server 2 |
| 14 | Publish any time, no minimum lead time | AG-PUB-4, AG-PUB-5 | server 4 |

Owner extras: links → server 9; reminder → server 8; time and venue → server 3; Home card → device plan and vitest for `/next`.

---

## 13. Open decisions (each has a default; the build uses the default unless changed)

| # | Question | Default |
|---|---|---|
| OD-G1 | Page limit per agenda | 20 |
| OD-G2 | Reminder time | 18:00 the day before the meeting |
| OD-G3 | Do members see attendance counts on a past agenda? | No (office and Secretary only) |
| OD-G4 | Office publishing of agendas | As minutes OD1: Administrators and the Secretary's own system-user login |
| OD-G5 | Is "Noted" shown to members? | Yes, as a neutral chip |
| OD-G6 | Sinhala terms (§4.4) | As proposed, to confirm with a native reader |
| OD-G7 | Reminder for a meeting that has no agenda | No (reminders are agenda-driven) |
| OD-G8 | Can a member edit a suggestion? | No; delete within 15 minutes and post again (as minutes) |

---

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Phones on older app builds show agendas inside Minutes | The server defaults to `category=minutes` (AG-API-1), tested in server 1 |
| Duplicate reminder pushes (two containers, restarts) | A guarded atomic claim (AG-REM-2) |
| Timezone mistakes around midnight | All "today" logic on the server with an explicit +05:30 helper; tests at 23:50 and 00:10 |
| Heated or abusive suggestions | Report and hide, close early, delete within 15 minutes, rate limit |
| A wrong agenda published | An update with notify, or an Administrator withdraws |
| The Secretary forgets to publish | The hub hint when a meeting event is near (§8.2.1); nothing blocks a late publish |
| Linking mistakes | Suggestions only, never silent links; links editable (§3.2) |
| Storage growth | About 50 MB per society per year; covered by existing backups |

---

## Appendix A — Endpoint list (agenda-relevant)

Base paths are `/api/v1/me/meeting-records` (member) and `/api/v1/meeting-records` (staff).

| Method | Path | Who | New/changed |
|---|---|---|---|
| GET | `/?category&when&year&month&page` | all | changed: category (default minutes), when, agenda fields |
| GET | `/next?category=agenda` | all | **new** |
| GET | `/secretary` | publishers | changed: per-category sections |
| GET | `/:id` | all | changed: agenda fields, links, discussion; members get no versions for agendas |
| GET | `/:id/versions/:no` | publishers, staff (agendas) | changed |
| GET | `/:id/comments` | all | changed: discussion state |
| POST | `/` | publishers | changed: category, time, venue |
| POST | `/:id/revision` | publishers | — |
| GET, PATCH, DELETE | `/:id/draft` | publishers | changed: time, venue |
| POST, PUT, PATCH, DELETE | `/:id/draft/pages…` | publishers | changed: per-category limit |
| POST | `/:id/draft/pdf` | publishers | — |
| POST | `/:id/draft/publish` | publishers | changed: agenda notify rules |
| PUT | `/:id/links` | publishers | **new** |
| GET | `/:id/link-candidates` | publishers | **new** |
| POST | `/:id/discussion` | Secretary, Administrators | **new** |
| POST | `/:id/comments` | members | changed: closing |
| POST | `/comments/:cid/reply` | members, Secretary | changed: closing |
| POST | `/comments/:cid/addressed` | publishers, moderators | label "Added to agenda" |
| POST | `/comments/:cid/noted` | publishers, moderators | **new** |
| POST | `/comments/:cid/reopen` | publishers, moderators | **new** |
| POST | `/comments/:cid/hide`, `/unhide` | moderators | — |
| DELETE | `/comments/:cid` | author (15 min) | — |
| POST | `/comments/:cid/report` | members | changed: message names agenda |
| POST | `/:id/versions/:no/withdraw`, `/restore` | Administrators | — |

## Appendix B — Migrations

| ID | Content |
|---|---|
| `024_meeting_agendas` | category ENUM + `agenda`; `agenda_report_id`, `event_id` (unique, FK, SET NULL); discussion columns; `reminder_sent_for`; `idx_mr_category`; versions `meeting_time`, `venue`; comments status + `noted` |

Notice types `agenda` and `agenda_rem` need no migration (VARCHAR); `server/lib/announcements.js` retention gains the two types (AG-NTC-1).

## Appendix C — Copy (English / Sinhala, to be confirmed by a native reader)

| Key | English | Sinhala |
|---|---|---|
| `mob.agTab` / `ag.tab` | Meeting Agendas | රැස්වීම් න්‍යාය පත්‍ර |
| `mob.agNext` | Next meeting | ඊළඟ රැස්වීම |
| `mob.agUpcoming` | Upcoming | ඉදිරි |
| `mob.agPast` | Past | පසුගිය |
| `mob.agToday` | Today | අද |
| `mob.agNoneUpcoming` | No upcoming meeting agenda yet. The Secretary will publish the next one here. | ඉදිරි රැස්වීමක න්‍යාය පත්‍රයක් තවම නැත. ලේකම් ඊළඟ එක මෙහි ප්‍රකාශ කරනු ඇත. |
| `mob.agEmpty` | Meeting agendas will appear here when the Secretary publishes one. | ලේකම් න්‍යාය පත්‍රයක් ප්‍රකාශ කළ විට එය මෙහි පෙන්වයි. |
| `mob.agRead` | Read agenda | න්‍යාය පත්‍රය කියවන්න |
| `mob.agAdd` | Add Agenda | න්‍යාය පත්‍රයක් එක් කරන්න |
| `mob.agPublish` | Publish Agenda | න්‍යාය පත්‍රය ප්‍රකාශයට පත් කරන්න |
| `mob.agPublishConfirm` | Members will get a notice and a notification now. | සාමාජිකයින්ට දැන්ම දැනුම්දීමක් ලැබේ. |
| `mob.agTime` / `mob.agVenue` | Time (optional) / Venue (optional) | වේලාව (අත්‍යවශ්‍ය නොවේ) / ස්ථානය (අත්‍යවශ්‍ය නොවේ) |
| `mob.agUpdated` | Updated {date} | {date} යාවත්කාලීන කළා |
| `mob.agWhatChanged` | What changed | වෙනස් වූ දේ |
| `mob.agSuggestions` | Suggestions ({count}) | යෝජනා ({count}) |
| `mob.agSuggestPlaceholder` | Add a suggestion… | යෝජනාවක් එක් කරන්න… |
| `mob.agEmptyText` | Write your suggestion first. | පළමුව ඔබේ යෝජනාව ලියන්න. |
| `mob.agSendFailed` | Couldn't send. Your text is kept — try again. | යැවීමට නොහැකි විය. ඔබේ පෙළ ඉතිරිව ඇත — නැවත උත්සාහ කරන්න. |
| `mob.agAdded` | Added to agenda | න්‍යාය පත්‍රයට එක් කළා |
| `mob.agNoted` | Noted | සටහන් කර ගත්තා |
| `mob.agClosed` | Suggestions for this meeting are closed. You can still read the discussion. | මෙම රැස්වීම සඳහා යෝජනා අවසන්. ඔබට සාකච්ඡාව කියවිය හැක. |
| `mob.agMinutesLink` | Minutes of this meeting | මෙම රැස්වීමේ සභා වාර්තාව |
| `mob.agMinutesLater` | Minutes will appear here after the meeting. | රැස්වීමෙන් පසු සභා වාර්තාව මෙහි පෙන්වයි. |
| `mob.agReminderTitle` | Meeting tomorrow | හෙට රැස්වීම |
| `mob.agUpdating` | You're preparing an update. Members keep seeing the current agenda until you publish. | ඔබ යාවත්කාලීනයක් සකසමින් සිටී. ඔබ ප්‍රකාශ කරන තුරු සාමාජිකයින්ට වත්මන් න්‍යාය පත්‍රය පෙනේ. |
| `mob.agLeadHint` | Members like 7–10 days' notice. | සාමාජිකයින්ට දින 7–10 කට පෙර දැනුම් දීම වඩා හොඳයි. |
| `mob.agDatePast` | This date has passed. Publish anyway? | මෙම දිනය ගත වී ඇත. කෙසේ වුවත් ප්‍රකාශ කරන්නද? |

## Appendix D — Brief → section traceability

| Brief line | Section |
|---|---|
| Secretary publishes the upcoming meeting's agenda from their member app account | §2.1, §8.2 |
| Agenda = photographed or uploaded pages | §8.2.3, §6 |
| Members get a notification, view, suggest through shared comments | §7.4, §7.7, §8.1.2–8.1.3 |
| Previous agendas and discussions by year, month and meeting date | §4.3, §8.1.1 |
| Member app: More → Meeting Records → Meeting Agendas | §4.1 |
| Office web: Society → Meeting Records → Meeting Agendas | §4.2 |
| Choose Meeting Minutes or Meeting Agendas | §4.1, §4.2 |
| Show the next upcoming meeting prominently with date and title | AG-BRW-1, §8.1.1, §8.1.5 |
| Browse other upcoming meetings and previous months | AG-BRW-2, AG-BRW-3 |
| Year and month filters | AG-BRW-4 |
| Past meetings most recent first | AG-BRW-3 |
| Multiple meetings in one month, each with its own agenda and discussion | AG-BRW-5 |
| Clearly identify upcoming and past | AG-BRW-6 |
| No upcoming agenda → message, keep previous accessible | AG-BRW-7 |
| Secretary from Settings → System Users | §2.1 |
| Add Agenda and editing controls for the current Secretary | §8.1.1 (FAB), §8.2 |
| Create, edit, publish for their own society | §2.2, AG-PERM-3 |
| Permissions enforced on the server | AG-PERM-2 |
| Separate per society | AG-PERM-3 |
| Secretary changes apply to publishing access and drafts | AG-PERM-4 |
| Create from More → Meeting Records → Meeting Agendas | §8.1.1, §8.2.2 |
| Title and upcoming meeting date | §8.2.2 |
| Camera or existing images | §8.2.3 |
| Multiple pages one by one | §8.2.3 |
| Numbered previews in reading order | §8.2.3 |
| Reorder, rotate, replace, remove | §8.2.3 |
| Save draft and continue later | §8.2.2, §9 |
| Preview details and all pages before publishing | §8.2.4 |
| Draft visible to the Secretary until publication | §8.2.1, AG-PERM-5 |
| 7–10 days custom, publish whenever ready | AG-PUB-5 |
| Explicit Publish Agenda action | §8.2.4 |
| Publish once images are uploaded and ready | §7.4, §8.2.4 |
| Available to members of the society | AG-PERM-5 |
| In-app notice and push | AG-PUB-1, §7.7 |
| Notice includes title and meeting date | AG-PUB-1 |
| Tap opens that agenda | §8.1.4, §7.7 |
| Repeated taps or retries → no duplicates | AG-NTC-3, §9 |
| Viewer shows title, meeting date, publication date, photos in order, suggestions below | §8.1.2 |
| Full screen, zoom, move between pages | §8.1.2 |
| Same agenda and discussion in office web | §8.3.2 |
| Members submit suggestions as comments | AG-CMT-1 |
| Comments visible to other members of the society | AG-CMT-1, G3-1 |
| Suggestions on existing topics and new issues | AG-CMT-1, §1.1 |
| Name, date and time, text | AG-CMT-2 |
| Replies beneath a comment | AG-CMT-1 |
| Secretary replies with a Secretary label | AG-CMT-2, §8.2.6 |
| Comments tied to the specific meeting's agenda | AG-CMT-10 |
| Reject empty comments; clear message on failure | AG-CMT-3, AG-CMT-4 |
| Keep typed text after failed submission | AG-CMT-4, AG-CMT-5 |
| Update title, date and pages after publication | §8.2.5 |
| Show when last updated | §8.1.2 header |
| Updates preserve suggestions and replies | AG-CMT-10 |
| Published agenda available while replacements upload | AG-PUB-3 |
| After the meeting date, keep under previous-month history | AG-BRW-3, §7.5 |
| History stays when a new agenda is published | AG-BRW-3 |
| Agenda–discussion connection survives date change | AG-LINK-6 |
| Upload progress and retry | §8.2.3 |
| Saved draft content kept when another upload fails | §8.2.3, §9 |
| Compress images, text readable | AG-FILE-4 |
| Guidance when the camera is unavailable | §8.2.3 |
| English and Sinhala UI and comments | §10, AG-CMT-6, Appendix C |
| Society access restrictions on images, comments, replies | AG-PERM-5, §6 |
| Acceptance criteria 1–14 | §12.4 |

## Appendix E — Differences from Meeting Minutes (developer quick reference)

| Topic | Minutes | Agendas |
|---|---|---|
| Category | `minutes` | `agenda` |
| Audio | yes (1.7.0) | no (`UNSUPPORTED_FOR_CATEGORY`) |
| Page limit | 40 | 20 |
| Extra fields | — | `meeting_time`, `venue` |
| Members see versions | yes, all | no, latest + "Updated" + change note |
| Browsing | newest first by meeting date | Next hero, Upcoming (soonest first), Past (newest first) |
| Comment statuses | open, addressed ("Fixed in vN") | open, addressed ("Added to agenda"), noted |
| Comments close | never | end of the meeting day (Colombo), reopenable |
| Notice type | `minutes` | `agenda`, `agenda_rem` |
| Notice expiry | general rule (21 days) | meeting rule (meeting date + 1) |
| Notify on revision | publisher chooses, default off | default on if date, time or venue changed |
| Reminder | none | 18:00 the day before |
| Links | → agenda (optional) | → attendance event (optional); ← minutes |
| Home card | none | "Next meeting" |
