// Ordered migrations, applied per tenant and recorded in schema_migrations.
// Every up() is idempotent (safe to run on tenants that predate the runner:
// the first pass no-ops and records). New migrations append to the end —
// never edit an applied one; expand/contract for breaking changes.
const fs = require('fs');
const path = require('path');

// 000 — full base schema for EMPTY tenant databases (CREATE TABLE IF NOT
// EXISTS throughout, so it also no-ops on existing tenants).
async function baseSchema(pool) {
  const sql = fs.readFileSync(path.join(__dirname, '000_base_schema.sql'), 'utf-8');
  const statements = sql
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n')
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  // Single connection: FOREIGN_KEY_CHECKS toggling is session-scoped and the
  // dump's table order doesn't respect FK dependencies
  const conn = await pool.getConnection();
  try {
    for (const stmt of statements) await conn.query(stmt);
  } finally {
    conn.release();
  }
}

// 004 — loan repayments record their receiving wallet
async function loanPaymentWallet(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loan_payments' AND COLUMN_NAME = 'wallet_id'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE loan_payments ADD COLUMN wallet_id INT NULL AFTER fines_paid');
    await pool.query('ALTER TABLE loan_payments ADD CONSTRAINT fk_loan_payments_wallet FOREIGN KEY (wallet_id) REFERENCES wallets(id)');
  }
}

// 005 — member mobile app auth (PIN credentials + refresh tokens)
async function memberAppAuth(pool) {
  const [pinCols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'members' AND COLUMN_NAME = 'pin_hash'`
  );
  if (pinCols.length === 0) {
    await pool.query(`ALTER TABLE members
      ADD COLUMN pin_hash            VARCHAR(255) DEFAULT NULL,
      ADD COLUMN pin_set_at          TIMESTAMP    NULL DEFAULT NULL,
      ADD COLUMN failed_pin_attempts INT          DEFAULT 0,
      ADD COLUMN pin_locked_until    TIMESTAMP    NULL DEFAULT NULL,
      ADD COLUMN app_enabled         TINYINT      DEFAULT 1`);
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS member_refresh_tokens (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    member_id  INT          NOT NULL,
    token_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMP    NOT NULL,
    revoked_at TIMESTAMP    NULL DEFAULT NULL,
    created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_mrt_token_hash (token_hash),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 006 — announcements (death/meeting/general), member requests, push tokens
async function announcementsRequestsPush(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS announcements (
    id                  INT PRIMARY KEY AUTO_INCREMENT,
    type                VARCHAR(20)  NOT NULL,
    title               VARCHAR(255) NOT NULL,
    body                TEXT,
    deceased_name       VARCHAR(255) DEFAULT NULL,
    deceased_member_id  INT          DEFAULT NULL,
    funeral_date        DATE         DEFAULT NULL,
    funeral_location    VARCHAR(255) DEFAULT NULL,
    event_date          DATE         DEFAULT NULL,
    is_active           TINYINT      DEFAULT 1,
    created_by          INT          DEFAULT NULL,
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (deceased_member_id) REFERENCES members(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS member_requests (
    id          INT PRIMARY KEY AUTO_INCREMENT,
    member_id   INT          NOT NULL,
    type        VARCHAR(30)  NOT NULL,
    amount      BIGINT       DEFAULT NULL,
    purpose     TEXT,
    message     TEXT,
    status      VARCHAR(20)  DEFAULT 'Pending',
    staff_note  TEXT,
    reviewed_by INT          DEFAULT NULL,
    reviewed_at TIMESTAMP    NULL DEFAULT NULL,
    created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (member_id) REFERENCES members(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS member_push_tokens (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    member_id  INT          NOT NULL,
    token      VARCHAR(255) NOT NULL,
    platform   VARCHAR(10)  DEFAULT NULL,
    updated_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_push_token (token),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 007 — attendance register (QR card scanning at meetings/funerals)
async function attendance(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS society_events (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    type       VARCHAR(20)  NOT NULL,
    title      VARCHAR(255) NOT NULL,
    event_date DATE         NOT NULL,
    created_by INT          DEFAULT NULL,
    created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS event_attendance (
    id        INT PRIMARY KEY AUTO_INCREMENT,
    event_id  INT       NOT NULL,
    member_id INT       NOT NULL,
    marked_by INT       DEFAULT NULL,
    marked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_event_member (event_id, member_id),
    FOREIGN KEY (event_id) REFERENCES society_events(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 013 — how an event's attendance is recorded. 'present' (the original and
// default behaviour) marks the members who attended and treats everyone else
// as absent. 'absent' inverts it for well-attended meetings: mark the few who
// did NOT come and everyone else counts as present. In both modes the marked
// members are the rows in event_attendance — only their meaning changes.
async function attendanceMode(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'society_events'
       AND COLUMN_NAME = 'attendance_mode'`
  );
  if (cols.length === 0) {
    await pool.query(
      "ALTER TABLE society_events ADD COLUMN attendance_mode VARCHAR(10) NOT NULL DEFAULT 'present' AFTER event_date"
    );
  }
}

// 008 — Puruka (community exchange platform)
async function puruka(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS puruka_categories (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    code       VARCHAR(30)  NOT NULL,
    label_en   VARCHAR(80)  NOT NULL,
    label_si   VARCHAR(120) NOT NULL,
    is_active  TINYINT      DEFAULT 1,
    sort_order INT          DEFAULT 0,
    UNIQUE KEY uq_puruka_cat_code (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  const purukaCats = [
    ['household',  'Household Items',       'ගෘහස්ථ භාණ්ඩ',           1],
    ['tools',      'Tools',                 'උපකරණ',                  2],
    ['furniture',  'Furniture',             'ගෘහ භාණ්ඩ',              3],
    ['farming',    'Farming Items',         'ගොවිතැන් උපකරණ',         4],
    ['food',       'Food',                  'ආහාර',                   5],
    ['produce',    'Agriculture / Produce', 'කෘෂිකාර්මික / අස්වැන්න', 6],
    ['services',   'Services',              'සේවාවන්',                7],
    ['rent',       'Rent / Borrow',         'කුලියට / තාවකාලිකව',     8],
    ['other',      'Other',                 'වෙනත්',                  9]
  ];
  for (const [code, en, si, order] of purukaCats) {
    await pool.query(
      'INSERT IGNORE INTO puruka_categories (code, label_en, label_si, sort_order) VALUES (?, ?, ?, ?)',
      [code, en, si, order]
    );
  }

  await pool.query(`CREATE TABLE IF NOT EXISTS puruka_posts (
    id              INT PRIMARY KEY AUTO_INCREMENT,
    member_id       INT          NOT NULL,
    category_id     INT          NOT NULL,
    title           VARCHAR(120) NOT NULL,
    description     TEXT,
    price           BIGINT       DEFAULT NULL,
    negotiable      TINYINT      DEFAULT 0,
    phone           VARCHAR(20)  DEFAULT NULL,
    location        VARCHAR(120) DEFAULT NULL,
    status          VARCHAR(20)  DEFAULT 'Active',
    report_count    INT          DEFAULT 0,
    expiry_notified TINYINT      DEFAULT 0,
    sold_at         TIMESTAMP    NULL DEFAULT NULL,
    created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    expires_at      DATE         NOT NULL,
    KEY idx_puruka_status (status, created_at),
    FOREIGN KEY (member_id) REFERENCES members(id),
    FOREIGN KEY (category_id) REFERENCES puruka_categories(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS puruka_photos (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    post_id    INT         NOT NULL,
    filename   VARCHAR(80) NOT NULL,
    sort_order TINYINT     DEFAULT 0,
    FOREIGN KEY (post_id) REFERENCES puruka_posts(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS puruka_reports (
    id         INT          PRIMARY KEY AUTO_INCREMENT,
    post_id    INT          NOT NULL,
    member_id  INT          NOT NULL,
    reason     VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_puruka_report (post_id, member_id),
    FOREIGN KEY (post_id) REFERENCES puruka_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Default post lifetime (server-side default; no admin UI by design)
  await pool.query(
    "INSERT IGNORE INTO settings (`key`, `value`) VALUES ('puruka_expiry_days', '30')"
  );
}

// 009 — staff-user lifecycle for the super-admin panel (FR-4.2): disable/enable
// a staff login and record last sign-in. Both nullable/defaulted so existing
// rows keep working (is_active defaults on = no behaviour change for tenants).
async function staffUserLifecycle(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_active'`
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE users
      ADD COLUMN is_active     TINYINT   DEFAULT 1,
      ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL`);
  }
}

// 010 — client error reports: the mobile app posts JS crashes here so closed
// testers' problems are visible without waiting for a complaint. No third
// party SDK (privacy policy promises no trackers); rows are pruned by the
// route itself after 30 days.
async function clientErrors(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS client_errors (
    id          INT PRIMARY KEY AUTO_INCREMENT,
    member_id   INT          NULL DEFAULT NULL,
    platform    VARCHAR(20)  DEFAULT NULL,
    app_version VARCHAR(40)  DEFAULT NULL,
    update_id   VARCHAR(80)  DEFAULT NULL,
    is_fatal    TINYINT      DEFAULT 0,
    message     VARCHAR(500) NOT NULL,
    stack       TEXT,
    context     VARCHAR(200) DEFAULT NULL,
    created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_client_errors_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 011 — Puruka "wanted" listings: a post is either an offer to sell (the
// default and everything that exists today) or a request to buy. One column
// carries the distinction; existing rows are all sells.
async function purukaWanted(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'puruka_posts' AND COLUMN_NAME = 'type'`
  );
  if (cols.length === 0) {
    await pool.query(
      "ALTER TABLE puruka_posts ADD COLUMN type VARCHAR(10) NOT NULL DEFAULT 'sell' AFTER category_id"
    );
  }
}

// 012 — the loan's real monthly charge day. The accrual loop used to clamp the
// day-of-month downward and never restore it, so a loan charged on the 31st
// slid to the 28th after February and stayed there, drifting away from the
// borrower's passbook. Anchoring to a stored day fixes that. Backfilled from
// date_issued so existing loans return to their original day.
async function loanAccrualDay(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loans' AND COLUMN_NAME = 'accrual_day'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE loans ADD COLUMN accrual_day TINYINT DEFAULT NULL AFTER last_accrual_date');
    await pool.query('UPDATE loans SET accrual_day = DAY(date_issued) WHERE accrual_day IS NULL AND date_issued IS NOT NULL');
  }
}

// 016 — the paper receipt-book number written when a loan repayment is taken.
// One payment, one bill: it lives on loan_payments, not on the income rows the
// payment spawns (a principal-only instalment spawns none). Nullable, free
// text, no uniqueness — books repeat across years and offices.
async function loanPaymentBillNo(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loan_payments' AND COLUMN_NAME = 'bill_no'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE loan_payments ADD COLUMN bill_no VARCHAR(50) DEFAULT NULL AFTER fines_paid');
  }
}

// 019 — announcements.show_until: an optional "show in the member app until"
// date. NULL = the automatic period in lib/announcements.js.
async function announcementShowUntil(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'announcements' AND COLUMN_NAME = 'show_until'`
  );
  if (cols.length === 0) {
    await pool.query('ALTER TABLE announcements ADD COLUMN show_until DATE DEFAULT NULL AFTER event_date');
  }
}

// 014 — web staff sessions (requirements §6.6): rotating refresh tokens, one
// family per sign-in, plus lockout / password-change bookkeeping on users.
// Inert for the desktop and mobile apps; all columns nullable or defaulted.
async function staffSessions(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS staff_refresh_tokens (
    id                  INT PRIMARY KEY AUTO_INCREMENT,
    user_id             INT          NOT NULL,
    family_id           CHAR(32)     NOT NULL,
    token_hash          CHAR(64)     NOT NULL,
    client              VARCHAR(20)  NOT NULL DEFAULT 'web',
    ip                  VARCHAR(45)  DEFAULT NULL,
    user_agent          VARCHAR(255) DEFAULT NULL,
    created_at          TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    last_used_at        TIMESTAMP    NULL DEFAULT NULL,
    expires_at          TIMESTAMP    NOT NULL,
    absolute_expires_at TIMESTAMP    NOT NULL,
    revoked_at          TIMESTAMP    NULL DEFAULT NULL,
    revoke_reason       VARCHAR(30)  DEFAULT NULL,
    replaced_by         INT          DEFAULT NULL,
    UNIQUE KEY uq_srt_hash (token_hash),
    KEY idx_srt_user (user_id, revoked_at),
    KEY idx_srt_family (family_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'failed_attempts'`
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE users
      ADD COLUMN failed_attempts      INT       NOT NULL DEFAULT 0,
      ADD COLUMN locked_until         TIMESTAMP NULL DEFAULT NULL,
      ADD COLUMN password_changed_at  TIMESTAMP NULL DEFAULT NULL,
      ADD COLUMN must_change_password TINYINT   NOT NULL DEFAULT 0`);
  }
}

// 015 — staff sign-in forensic trail behind the Sessions UI and lockout
// tuning (login_ok / login_fail / locked / refresh_reuse / logout /
// password_change / password_reset). No FK: events outlive deleted users.
async function staffAuthEvents(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS staff_auth_events (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    user_id    INT          DEFAULT NULL,
    username   VARCHAR(100) DEFAULT NULL,
    event      VARCHAR(30)  NOT NULL,
    client     VARCHAR(20)  DEFAULT NULL,
    ip         VARCHAR(45)  DEFAULT NULL,
    user_agent VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_sae_user (user_id, created_at),
    KEY idx_sae_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 017 — member app usage (the "who is using the app" report). One row per
// member, stamped by memberAuthMiddleware at most once every few minutes.
// Backfilled from member_refresh_tokens: every app open after the 15-minute
// access token lapses rotates a refresh token, and those rows are never
// deleted, so first/last use is recoverable back to launch.
async function memberAppActivity(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS member_app_activity (
    member_id     INT PRIMARY KEY,
    first_seen_at TIMESTAMP   NULL DEFAULT NULL,
    last_seen_at  TIMESTAMP   NULL DEFAULT NULL,
    platform      VARCHAR(20) DEFAULT NULL,
    app_version   VARCHAR(40) DEFAULT NULL,
    KEY idx_maa_last_seen (last_seen_at),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`INSERT IGNORE INTO member_app_activity (member_id, first_seen_at, last_seen_at)
    SELECT member_id, MIN(created_at), MAX(created_at)
    FROM member_refresh_tokens GROUP BY member_id`);
}

// 018 — attendance marking from the member app (requirements:
// docs/MOBILE-STAFF-ATTENDANCE-REQUIREMENTS.md §7.1). A member the office has
// nominated as attendance staff can create events and mark attendance from
// their phone. Everything is additive: marked_by keeps meaning "office user
// id", a phone mark leaves it NULL and fills marked_by_member_id instead.
async function mobileAttendance(pool) {
  const hasColumn = async (table, column) => {
    const [cols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    return cols.length > 0;
  };

  if (!(await hasColumn('members', 'app_staff_attendance'))) {
    await pool.query(`ALTER TABLE members
      ADD COLUMN app_staff_attendance TINYINT   NOT NULL DEFAULT 0,
      ADD COLUMN app_staff_granted_at TIMESTAMP NULL DEFAULT NULL,
      ADD COLUMN app_staff_granted_by INT       NULL DEFAULT NULL`);
  }
  if (!(await hasColumn('event_attendance', 'marked_by_member_id'))) {
    await pool.query(`ALTER TABLE event_attendance
      ADD COLUMN marked_by_member_id INT         NULL DEFAULT NULL,
      ADD COLUMN source              VARCHAR(10) NOT NULL DEFAULT 'office',
      ADD COLUMN client_ref          CHAR(36)    NULL DEFAULT NULL`);
  }
  if (!(await hasColumn('society_events', 'created_by_member_id'))) {
    await pool.query('ALTER TABLE society_events ADD COLUMN created_by_member_id INT NULL DEFAULT NULL');
  }

  // Who granted or removed the permission, and why. No FKs: the trail must
  // outlive a deleted member or user.
  await pool.query(`CREATE TABLE IF NOT EXISTS member_staff_events (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    member_id  INT         NOT NULL,
    action     VARCHAR(10) NOT NULL,
    by_user_id INT         NULL DEFAULT NULL,
    by_name    VARCHAR(255) NULL DEFAULT NULL,
    reason     VARCHAR(40) NULL DEFAULT NULL,
    created_at TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    KEY idx_mse_member (member_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Society-wide switch (FR-1.9); settings PUT only updates existing keys
  await pool.query("INSERT IGNORE INTO settings (`key`, `value`) VALUES ('app_attendance_enabled', '1')");
}

// 020 — society officers (docs/MEETING-MINUTES-REQUIREMENTS.md §3, §5.1).
// A system user can hold a Society Position and be linked to the member
// account they use in the member app. secretary_slot is 1 for the Secretary
// and NULL for everyone else, so its UNIQUE key allows exactly one Secretary
// per society even under a race. A linked member cannot be deleted
// (ON DELETE RESTRICT); members.routes.js explains that before it happens.
async function officers(pool) {
  const hasColumn = async (table, column) => {
    const [cols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    return cols.length > 0;
  };
  const hasIndex = async (table, index) => {
    const [rows] = await pool.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
      [table, index]
    );
    return rows.length > 0;
  };
  const hasConstraint = async (table, name) => {
    const [rows] = await pool.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
      [table, name]
    );
    return rows.length > 0;
  };

  if (!(await hasColumn('users', 'society_position'))) {
    await pool.query(`ALTER TABLE users
      ADD COLUMN society_position ENUM('secretary','president','treasurer') NULL DEFAULT NULL,
      ADD COLUMN member_id INT NULL DEFAULT NULL`);
  }
  if (!(await hasColumn('users', 'secretary_slot'))) {
    await pool.query(`ALTER TABLE users
      ADD COLUMN secretary_slot TINYINT AS (IF(society_position = 'secretary', 1, NULL)) STORED`);
  }
  if (!(await hasIndex('users', 'uq_users_member'))) {
    await pool.query('ALTER TABLE users ADD UNIQUE KEY uq_users_member (member_id)');
  }
  if (!(await hasIndex('users', 'uq_users_secretary'))) {
    await pool.query('ALTER TABLE users ADD UNIQUE KEY uq_users_secretary (secretary_slot)');
  }
  if (!(await hasConstraint('users', 'fk_users_member'))) {
    await pool.query(`ALTER TABLE users ADD CONSTRAINT fk_users_member
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT`);
  }

  // Who changed a position, linked member, role or active flag. No FKs: the
  // trail must outlive a deleted user (by_name keeps it readable).
  await pool.query(`CREATE TABLE IF NOT EXISTS officer_events (
    id           INT PRIMARY KEY AUTO_INCREMENT,
    user_id      INT          NOT NULL,
    field        VARCHAR(32)  NOT NULL,
    before_value VARCHAR(255) NULL DEFAULT NULL,
    after_value  VARCHAR(255) NULL DEFAULT NULL,
    by_user_id   INT          NULL DEFAULT NULL,
    by_name      VARCHAR(255) NULL DEFAULT NULL,
    created_at   TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_oe_user (user_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 021 — meeting records (docs/MEETING-MINUTES-REQUIREMENTS.md §5.2). One
// report, many versions: version_no is given only at publish, so numbers run
// 1, 2, 3 with no gaps; draft_slot allows one open draft per report. A
// published version's files never change (revision drafts point at the same
// page files until a page is changed). Comments belong to the report, so one
// thread spans every version.
async function meetingRecords(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS meeting_reports (
    id                   INT PRIMARY KEY AUTO_INCREMENT,
    category             ENUM('minutes') NOT NULL DEFAULT 'minutes',
    current_version_id   INT          NULL DEFAULT NULL,
    created_by_member_id INT          NULL DEFAULT NULL,
    created_by_user_id   INT          NULL DEFAULT NULL,
    client_ref           CHAR(36)     NULL DEFAULT NULL,
    created_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    deleted_at           DATETIME     NULL DEFAULT NULL,
    UNIQUE KEY uq_report_ref (client_ref)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS meeting_report_versions (
    id                   INT PRIMARY KEY AUTO_INCREMENT,
    report_id            INT          NOT NULL,
    version_no           INT          NULL DEFAULT NULL,
    state                ENUM('draft','published','withdrawn') NOT NULL DEFAULT 'draft',
    draft_slot           TINYINT AS (IF(state = 'draft', 1, NULL)) STORED,
    title                VARCHAR(200) NOT NULL,
    meeting_date         DATE         NOT NULL,
    change_summary       VARCHAR(500) NULL DEFAULT NULL,
    page_count           INT          NOT NULL DEFAULT 0,
    pdf_file             VARCHAR(64)  NULL DEFAULT NULL,
    pdf_hash             CHAR(64)     NULL DEFAULT NULL,
    pdf_bytes            INT          NULL DEFAULT NULL,
    audio_file           VARCHAR(64)  NULL DEFAULT NULL,
    audio_ms             INT          NULL DEFAULT NULL,
    audio_bytes          INT          NULL DEFAULT NULL,
    audio_mime           VARCHAR(40)  NULL DEFAULT NULL,
    author_member_id     INT          NULL DEFAULT NULL,
    author_user_id       INT          NULL DEFAULT NULL,
    author_name          VARCHAR(255) NULL DEFAULT NULL,
    author_position      VARCHAR(32)  NULL DEFAULT NULL,
    author_ref           VARCHAR(64)  NULL DEFAULT NULL,
    published_at         DATETIME     NULL DEFAULT NULL,
    publish_ref          CHAR(36)     NULL DEFAULT NULL,
    notify               TINYINT      NOT NULL DEFAULT 1,
    notified_at          DATETIME     NULL DEFAULT NULL,
    withdrawn_at         DATETIME     NULL DEFAULT NULL,
    withdrawn_by_user_id INT          NULL DEFAULT NULL,
    withdrawn_reason     VARCHAR(300) NULL DEFAULT NULL,
    created_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP    DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_version_no (report_id, version_no),
    UNIQUE KEY uq_one_draft (report_id, draft_slot),
    UNIQUE KEY uq_publish_ref (publish_ref),
    KEY idx_mrv_state_date (state, meeting_date),
    CONSTRAINT fk_mrv_report FOREIGN KEY (report_id) REFERENCES meeting_reports(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS meeting_report_pages (
    id         INT PRIMARY KEY AUTO_INCREMENT,
    version_id INT         NOT NULL,
    position   INT         NOT NULL,
    file       VARCHAR(64) NOT NULL,
    thumb      VARCHAR(64) NOT NULL,
    rotation   SMALLINT    NOT NULL DEFAULT 0,
    width      INT         NOT NULL,
    height     INT         NOT NULL,
    bytes      INT         NOT NULL,
    client_ref CHAR(36)    NOT NULL,
    created_at TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_page_ref (version_id, client_ref),
    KEY idx_mrp_order (version_id, position),
    KEY idx_mrp_file (file),
    CONSTRAINT fk_mrp_version FOREIGN KEY (version_id) REFERENCES meeting_report_versions(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS meeting_audio_uploads (
    id             CHAR(36)    PRIMARY KEY,
    version_id     INT         NOT NULL,
    total_bytes    INT         NOT NULL,
    received_bytes INT         NOT NULL DEFAULT 0,
    duration_ms    INT         NULL DEFAULT NULL,
    tmp_file       VARCHAR(64) NOT NULL,
    expires_at     DATETIME    NOT NULL,
    completed_at   DATETIME    NULL DEFAULT NULL,
    created_at     TIMESTAMP   DEFAULT CURRENT_TIMESTAMP,
    KEY idx_mau_version (version_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE IF NOT EXISTS meeting_report_comments (
    id                      INT PRIMARY KEY AUTO_INCREMENT,
    report_id               INT           NOT NULL,
    version_id              INT           NOT NULL,
    parent_id               INT           NULL DEFAULT NULL,
    author_member_id        INT           NULL DEFAULT NULL,
    author_user_id          INT           NULL DEFAULT NULL,
    author_name             VARCHAR(255)  NOT NULL,
    author_is_secretary     TINYINT       NOT NULL DEFAULT 0,
    body                    VARCHAR(1000) NOT NULL,
    status                  ENUM('open','addressed') NOT NULL DEFAULT 'open',
    addressed_in_version_id INT           NULL DEFAULT NULL,
    addressed_at            DATETIME      NULL DEFAULT NULL,
    addressed_by_name       VARCHAR(255)  NULL DEFAULT NULL,
    hidden_at               DATETIME      NULL DEFAULT NULL,
    hidden_by_name          VARCHAR(255)  NULL DEFAULT NULL,
    hidden_reason           VARCHAR(300)  NULL DEFAULT NULL,
    deleted_at              DATETIME      NULL DEFAULT NULL,
    client_ref              CHAR(36)      NOT NULL,
    created_at              TIMESTAMP     DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_comment_ref (report_id, client_ref),
    KEY idx_mrc_report (report_id, created_at),
    CONSTRAINT fk_mrc_report FOREIGN KEY (report_id) REFERENCES meeting_reports(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 022 — a 'minutes' notice links to the report and the version it announced
// (§5.3). The unique key makes a second notice for one publication impossible.
async function announcementMinutes(pool) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'announcements' AND COLUMN_NAME = 'meeting_report_id'`
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE announcements
      ADD COLUMN meeting_report_id  INT NULL DEFAULT NULL,
      ADD COLUMN meeting_version_id INT NULL DEFAULT NULL,
      ADD UNIQUE KEY uq_ann_minutes_version (meeting_version_id)`);
  }
}

// 023 — member app sessions last a year from last use instead of 30 days
// (memberAuth.routes.js). Live sessions get the new length now, and so do
// sessions that lapsed in the last 90 days without being revoked: those phones
// still hold their token and would otherwise land on the PIN screen.
async function memberSessionsYear(pool) {
  await pool.query(`UPDATE member_refresh_tokens
    SET expires_at = DATE_ADD(NOW(), INTERVAL 365 DAY)
    WHERE revoked_at IS NULL
      AND expires_at > DATE_SUB(NOW(), INTERVAL 90 DAY)
      AND expires_at < DATE_ADD(NOW(), INTERVAL 365 DAY)`);
}

// 024 — Meeting Agendas (docs/MEETING-AGENDAS-REQUIREMENTS.md §5.1): a second
// category on the Meeting Records engine. An agenda carries the meeting's
// optional time and venue (per version), can link to the attendance event of
// that meeting, and minutes can link to their agenda (both one-to-one). The
// discussion columns record a Secretary closing or reopening suggestions; the
// reminder column remembers which meeting date the day-before push went out for.
async function meetingAgendas(pool) {
  const colsOf = async (table) => {
    const [rows] = await pool.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    return new Map(rows.map((r) => [r.COLUMN_NAME, String(r.COLUMN_TYPE)]));
  };
  const indexesOf = async (table) => {
    const [rows] = await pool.query(
      `SELECT DISTINCT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    return new Set(rows.map((r) => r.INDEX_NAME));
  };
  const fksOf = async (table) => {
    const [rows] = await pool.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'`,
      [table]
    );
    return new Set(rows.map((r) => r.CONSTRAINT_NAME));
  };

  let cols = await colsOf('meeting_reports');
  if (!cols.get('category').includes("'agenda'")) {
    await pool.query("ALTER TABLE meeting_reports MODIFY category ENUM('minutes','agenda') NOT NULL DEFAULT 'minutes'");
  }
  const reportCols = [
    ['agenda_report_id', 'INT NULL DEFAULT NULL'],
    ['event_id', 'INT NULL DEFAULT NULL'],
    ['discussion_closed_at', 'DATETIME NULL DEFAULT NULL'],
    ['discussion_reopened_at', 'DATETIME NULL DEFAULT NULL'],
    ['discussion_changed_by', 'VARCHAR(255) NULL DEFAULT NULL'],
    ['reminder_sent_for', 'DATE NULL DEFAULT NULL']
  ];
  for (const [name, def] of reportCols) {
    if (!cols.has(name)) await pool.query(`ALTER TABLE meeting_reports ADD COLUMN ${name} ${def}`);
  }
  const idx = await indexesOf('meeting_reports');
  if (!idx.has('uq_mr_agenda_link')) await pool.query('ALTER TABLE meeting_reports ADD UNIQUE KEY uq_mr_agenda_link (agenda_report_id)');
  if (!idx.has('uq_mr_event_link')) await pool.query('ALTER TABLE meeting_reports ADD UNIQUE KEY uq_mr_event_link (event_id)');
  if (!idx.has('idx_mr_category')) await pool.query('ALTER TABLE meeting_reports ADD KEY idx_mr_category (category, deleted_at)');
  const fks = await fksOf('meeting_reports');
  if (!fks.has('fk_mr_agenda')) {
    await pool.query('ALTER TABLE meeting_reports ADD CONSTRAINT fk_mr_agenda FOREIGN KEY (agenda_report_id) REFERENCES meeting_reports(id) ON DELETE SET NULL');
  }
  if (!fks.has('fk_mr_event')) {
    await pool.query('ALTER TABLE meeting_reports ADD CONSTRAINT fk_mr_event FOREIGN KEY (event_id) REFERENCES society_events(id) ON DELETE SET NULL');
  }

  cols = await colsOf('meeting_report_versions');
  if (!cols.has('meeting_time')) await pool.query('ALTER TABLE meeting_report_versions ADD COLUMN meeting_time TIME NULL DEFAULT NULL AFTER meeting_date');
  if (!cols.has('venue')) await pool.query('ALTER TABLE meeting_report_versions ADD COLUMN venue VARCHAR(160) NULL DEFAULT NULL AFTER meeting_time');

  cols = await colsOf('meeting_report_comments');
  if (!cols.get('status').includes("'noted'")) {
    await pool.query("ALTER TABLE meeting_report_comments MODIFY status ENUM('open','addressed','noted') NOT NULL DEFAULT 'open'");
  }
}

// 025 — the iPhone website's push subscriptions (docs/MEMBER-PWA-REQUIREMENTS.md
// §5.1, WEB-PUSH-1). One row per browser per society; the push service's
// endpoint is the identity. A 404/410 from the service deletes the row.
async function memberWebPush(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS member_web_push_subscriptions (
    id              INT PRIMARY KEY AUTO_INCREMENT,
    member_id       INT          NOT NULL,
    endpoint        VARCHAR(512) NOT NULL,
    p256dh          VARCHAR(128) NOT NULL,
    auth            VARCHAR(64)  NOT NULL,
    user_agent      VARCHAR(255) DEFAULT NULL,
    created_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    last_success_at DATETIME     DEFAULT NULL,
    UNIQUE KEY uq_web_push_endpoint (endpoint),
    KEY idx_web_push_member (member_id),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 026 — loan starting figures (lib/loanAccrual.js). A loan's balance is
// worked out from where it started plus the payments entered since, in date
// order, so a paper bill entered late with its real date gives the figures it
// would have given on the day. Every existing loan starts from its current
// figures at its last charge; every payment already entered is part of that
// starting point (in_opening = 1) and is never re-split. New payments keep
// their amount, method and note so their split and income rows can be
// rewritten when an earlier payment is added.
async function loanOpening(pool) {
  const colsOf = async (table) => {
    const [rows] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
      [table]
    );
    return new Set(rows.map((r) => r.COLUMN_NAME));
  };
  let cols = await colsOf('loans');
  if (!cols.has('opening_principal')) await pool.query('ALTER TABLE loans ADD COLUMN opening_principal BIGINT NULL DEFAULT NULL');
  if (!cols.has('opening_interest')) await pool.query('ALTER TABLE loans ADD COLUMN opening_interest BIGINT NULL DEFAULT NULL');
  if (!cols.has('opening_fines')) await pool.query('ALTER TABLE loans ADD COLUMN opening_fines BIGINT NULL DEFAULT NULL');
  if (!cols.has('opening_charge_date')) await pool.query('ALTER TABLE loans ADD COLUMN opening_charge_date DATE NULL DEFAULT NULL');

  cols = await colsOf('loan_payments');
  if (!cols.has('amount')) await pool.query('ALTER TABLE loan_payments ADD COLUMN amount BIGINT NULL DEFAULT NULL AFTER date');
  if (!cols.has('in_opening')) await pool.query('ALTER TABLE loan_payments ADD COLUMN in_opening TINYINT NOT NULL DEFAULT 0');
  if (!cols.has('payment_method')) await pool.query('ALTER TABLE loan_payments ADD COLUMN payment_method VARCHAR(30) NULL DEFAULT NULL');
  if (!cols.has('notes')) await pool.query('ALTER TABLE loan_payments ADD COLUMN notes VARCHAR(255) NULL DEFAULT NULL');
  if (!cols.has('fine_ledger_id')) {
    await pool.query('ALTER TABLE loan_payments ADD COLUMN fine_ledger_id INT NULL DEFAULT NULL AFTER income_ledger_id');
    await pool.query('ALTER TABLE loan_payments ADD CONSTRAINT fk_loan_payments_fine_ledger FOREIGN KEY (fine_ledger_id) REFERENCES income_ledger(id)');
  }

  await pool.query(
    `UPDATE loans SET opening_principal = principal_owed, opening_interest = interest_owed, opening_fines = fines_owed,
            opening_charge_date = COALESCE(last_accrual_date, date_issued)
      WHERE opening_charge_date IS NULL`
  );
  await pool.query(
    `UPDATE loan_payments SET in_opening = 1, amount = COALESCE(principal_paid, 0) + COALESCE(interest_paid, 0) + COALESCE(fines_paid, 0)
      WHERE amount IS NULL`
  );
}

// 027 — balance corrections (lib/loanAccrual.js). The office sets a loan's
// interest and/or fine owed to the figure in the paper book on a date, with a
// reason; the correction takes its place among the payments in date order.
// `after_payment_id` fixes where it falls among payments of the same date.
// The figures shown when it was saved and who saved it are kept for the
// record; the correction can be undone (deleted) like a payment.
async function loanAdjustments(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS loan_adjustments (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    loan_id          INT          NOT NULL,
    date             DATE         NOT NULL,
    after_payment_id INT          NULL DEFAULT NULL,
    interest_from    BIGINT       NULL DEFAULT NULL,
    interest_to      BIGINT       NULL DEFAULT NULL,
    fines_from       BIGINT       NULL DEFAULT NULL,
    fines_to         BIGINT       NULL DEFAULT NULL,
    reason           VARCHAR(255) NOT NULL,
    created_by       INT          NULL DEFAULT NULL,
    created_by_name  VARCHAR(255) NULL DEFAULT NULL,
    created_at       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_loan_adjustments_loan (loan_id, date),
    CONSTRAINT fk_loan_adjustments_loan FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// Office notes on a new loan, e.g. the paper ledger book page (9 Dec 2026).
// Existing (migrated) loans keep theirs in purpose. Never sent to members.
async function loanNotes(pool) {
  const [rows] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loans' AND COLUMN_NAME = 'notes'`
  );
  if (rows.length === 0) await pool.query('ALTER TABLE loans ADD COLUMN notes VARCHAR(255) NULL DEFAULT NULL');
}

// A loan repayment split by hand (9 Dec 2026): the capital part the officer
// chose. NULL = split automatically (fine → interest → capital).
async function loanPaymentSplit(pool) {
  const [rows] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loan_payments' AND COLUMN_NAME = 'chosen_principal'`
  );
  if (rows.length === 0) await pool.query('ALTER TABLE loan_payments ADD COLUMN chosen_principal BIGINT NULL DEFAULT NULL');
}

// A repayment split by hand in all three parts (10 Dec 2026): the fine part
// the officer chose. NULL = the fine is paid first (the 029 rule); set only
// together with chosen_principal, and the interest is what is left.
async function loanPaymentFinePart(pool) {
  const [rows] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loan_payments' AND COLUMN_NAME = 'chosen_fines'`
  );
  if (rows.length === 0) await pool.query('ALTER TABLE loan_payments ADD COLUMN chosen_fines BIGINT NULL DEFAULT NULL');
}

// 031 — loan top-ups (docs/LOAN-TOP-UP-REQUIREMENTS.md, 13 Dec 2026): more
// money lent on the same loan. `after_payment_id` fixes its place on its date,
// as for loan_adjustments; settlement_payment_id is the payment that settled
// the interest and fine owed, out of the top-up. loans.principal_amount is
// everything lent (first amount + top-ups). second_loan_mode says whether a
// member with an open loan may be given a separate one.
async function loanTopups(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS loan_topups (
    id                    INT AUTO_INCREMENT PRIMARY KEY,
    loan_id               INT          NOT NULL,
    date                  DATE         NOT NULL,
    after_payment_id      INT          NULL DEFAULT NULL,
    amount                BIGINT       NOT NULL,
    arrears_interest      BIGINT       NOT NULL DEFAULT 0,
    arrears_fines         BIGINT       NOT NULL DEFAULT 0,
    cash_paid             BIGINT       NOT NULL,
    wallet_id             INT          NULL DEFAULT NULL,
    settlement_payment_id INT          NULL DEFAULT NULL,
    reference             VARCHAR(50)  NULL DEFAULT NULL,
    notes                 VARCHAR(255) NULL DEFAULT NULL,
    guarantors_before     JSON         NULL,
    guarantors_after      JSON         NULL,
    client_ref            VARCHAR(64)  NULL DEFAULT NULL,
    created_by            INT          NULL DEFAULT NULL,
    created_by_name       VARCHAR(255) NULL DEFAULT NULL,
    created_at            TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_loan_topups_loan (loan_id, date, id),
    UNIQUE KEY uq_loan_topups_ref (client_ref),
    CONSTRAINT fk_loan_topups_loan FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
    CONSTRAINT fk_loan_topups_wallet FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE SET NULL,
    CONSTRAINT fk_loan_topups_settlement FOREIGN KEY (settlement_payment_id) REFERENCES loan_payments(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'member_requests'`
  );
  const has = new Set(cols.map((c) => c.COLUMN_NAME));
  // A member's loan request: 'topup' asks for more on loan_id
  if (!has.has('mode')) await pool.query('ALTER TABLE member_requests ADD COLUMN mode VARCHAR(10) NULL DEFAULT NULL');
  if (!has.has('loan_id')) await pool.query('ALTER TABLE member_requests ADD COLUMN loan_id INT NULL DEFAULT NULL');

  await pool.query("INSERT IGNORE INTO settings (`key`, value) VALUES ('second_loan_mode', 'topup')");
}

// 032 — the paper ledger page a loan's payments are written on (13 Dec 2026).
// When the page is full the loan moves to a new one: loans.ledger_page is the
// current page and loan_ledger_pages keeps every change ("12 → 45"), for the
// office only. Pages typed into notes/purpose before this stay there.
async function loanLedgerPage(pool) {
  const [rows] = await pool.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'loans' AND COLUMN_NAME = 'ledger_page'`
  );
  if (rows.length === 0) await pool.query('ALTER TABLE loans ADD COLUMN ledger_page VARCHAR(50) NULL DEFAULT NULL');
  await pool.query(`CREATE TABLE IF NOT EXISTS loan_ledger_pages (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    loan_id         INT          NOT NULL,
    page_from       VARCHAR(50)  NULL DEFAULT NULL,
    page_to         VARCHAR(50)  NULL DEFAULT NULL,
    changed_by      INT          NULL DEFAULT NULL,
    changed_by_name VARCHAR(255) NULL DEFAULT NULL,
    changed_at      TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_loan_ledger_pages_loan (loan_id, id),
    CONSTRAINT fk_loan_ledger_pages_loan FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// 033 — officer roles (docs/OFFICER-ROLES-REQUIREMENTS.md §8.2, release O1).
// A role is a named job (President, Treasurer…) with a set of permissions; a
// member holds a role for a term. Terms are never deleted: ending one stamps
// ended_at, so the office keeps the full history. officer_actions is the
// append-only log of everything done with officer powers (and of the role
// changes themselves). Seeded from what existed before: Society Positions of
// linked office users, and members nominated as attendance staff.
async function officerRoles(pool) {
  const { BUILTIN_ROLES } = require('../lib/permissions');
  await pool.query(`CREATE TABLE IF NOT EXISTS roles (
    id          INT PRIMARY KEY AUTO_INCREMENT,
    code        VARCHAR(40)  NOT NULL,
    name_en     VARCHAR(80)  NOT NULL,
    name_si     VARCHAR(80)  NOT NULL,
    builtin     TINYINT      NOT NULL DEFAULT 1,
    max_holders INT          NULL DEFAULT NULL,
    sort        INT          NOT NULL DEFAULT 0,
    active      TINYINT      NOT NULL DEFAULT 1,
    UNIQUE KEY uq_roles_code (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS role_permissions (
    role_id    INT         NOT NULL,
    permission VARCHAR(40) NOT NULL,
    PRIMARY KEY (role_id, permission),
    CONSTRAINT fk_role_permissions_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS member_roles (
    id                  INT PRIMARY KEY AUTO_INCREMENT,
    member_id           INT          NOT NULL,
    role_id             INT          NOT NULL,
    starts_on           DATE         NOT NULL,
    ends_on             DATE         NULL DEFAULT NULL,
    area                VARCHAR(80)  NULL DEFAULT NULL,
    note                VARCHAR(255) NULL DEFAULT NULL,
    assigned_by_user_id INT          NULL DEFAULT NULL,
    assigned_by_name    VARCHAR(255) NULL DEFAULT NULL,
    assigned_at         TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    ended_at            TIMESTAMP    NULL DEFAULT NULL,
    ended_by_name       VARCHAR(255) NULL DEFAULT NULL,
    end_reason          VARCHAR(255) NULL DEFAULT NULL,
    KEY idx_member_roles_member (member_id, ended_at),
    KEY idx_member_roles_role (role_id, ended_at),
    CONSTRAINT fk_member_roles_role FOREIGN KEY (role_id) REFERENCES roles(id),
    CONSTRAINT fk_member_roles_member FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS officer_actions (
    id          BIGINT PRIMARY KEY AUTO_INCREMENT,
    member_id   INT          NULL DEFAULT NULL,
    user_id     INT          NULL DEFAULT NULL,
    actor_name  VARCHAR(255) NULL DEFAULT NULL,
    role_codes  VARCHAR(255) NULL DEFAULT NULL,
    permission  VARCHAR(40)  NULL DEFAULT NULL,
    action      VARCHAR(40)  NOT NULL,
    ref_table   VARCHAR(40)  NULL DEFAULT NULL,
    ref_id      INT          NULL DEFAULT NULL,
    amount      BIGINT       NULL DEFAULT NULL,
    detail      VARCHAR(500) NULL DEFAULT NULL,
    client_ref  VARCHAR(64)  NULL DEFAULT NULL,
    device_id   VARCHAR(64)  NULL DEFAULT NULL,
    ip          VARCHAR(64)  NULL DEFAULT NULL,
    created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
    KEY idx_officer_actions_member (member_id, created_at),
    KEY idx_officer_actions_time (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // The nine built-in roles; their default permissions only on first seed,
  // so a society's own changes are never overwritten by a re-run
  for (const [i, r] of BUILTIN_ROLES.entries()) {
    const [res] = await pool.query(
      'INSERT IGNORE INTO roles (code, name_en, name_si, builtin, max_holders, sort) VALUES (?, ?, ?, 1, ?, ?)',
      [r.code, r.name_en, r.name_si, r.max, (i + 1) * 10]
    );
    if (res.affectedRows > 0) {
      for (const perm of r.perms) {
        await pool.query('INSERT IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)', [res.insertId, perm]);
      }
    }
  }

  // Seed terms from what existed before roles (only when no term exists yet)
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM member_roles');
  if (Number(n) === 0) {
    await pool.query(`INSERT INTO member_roles (member_id, role_id, starts_on, assigned_by_name, note)
      SELECT u.member_id, r.id,
             DATE(COALESCE((SELECT MAX(e.created_at) FROM officer_events e
                             WHERE e.user_id = u.id AND e.field = 'society_position' AND e.after_value = u.society_position), NOW())),
             'eSamithi', 'From the office user''s Society Position'
        FROM users u JOIN roles r ON r.code = u.society_position
       WHERE u.society_position IS NOT NULL AND u.member_id IS NOT NULL
         AND (u.is_active IS NULL OR u.is_active = 1)`);
    await pool.query(`INSERT INTO member_roles (member_id, role_id, starts_on, assigned_by_name, note)
      SELECT m.id, r.id, DATE(COALESCE(m.app_staff_granted_at, NOW())), 'eSamithi', 'From attendance staff'
        FROM members m JOIN roles r ON r.code = 'attendance_helper'
       WHERE m.app_staff_attendance = 1`);
  }

  // The society's Officer tools switch: off until the office turns it on
  await pool.query("INSERT IGNORE INTO settings (`key`, `value`) VALUES ('officer_app_enabled', '0')");
}

// 034 — the built-in income and expense types, and loan settings for an empty
// society. New tenants are built from 000 (schema only), so the seed rows of the
// old 001/003 SQL never reached them: loan repayments failed with "System income
// type loan_interest is missing". Coded types can never be deleted, so a missing
// code is always a gap: adopt a same-named custom type, else add it. Settings
// only go into a society with no members and no loans, so no live society's
// rates can change.
const BUILTIN_INCOME = [
  ['membership_fee', 'Membership Fee', 'Fees'], ['entrance_fee', 'Entrance Fee', 'Fees'], ['fine', 'Fine', 'Fines'],
  ['funeral_food_collection', 'Funeral Food Collection', 'Funeral'], ['bank_interest', 'Bank Interest', 'Interest'],
  ['building_income', 'Building Income', 'Building'], ['asset_income', 'Asset Income', 'Assets'],
  ['other_income', 'Other Income', 'Other'], ['loan_interest', 'Loan Interest', 'Loans'], ['loan_fine', 'Loan Fine', 'Loans']
];
const BUILTIN_EXPENSE = [
  ['funeral_benefit', 'Funeral Benefit'], ['inlaw_funeral_benefit', 'Mother-in-Law / Father-in-Law Funeral Benefit'],
  ['hospital_assistance', 'Hospital Assistance'], ['grade5_scholarship', 'Grade 5 Scholarship Benefit'],
  ['year_end_bonus', 'Year-End Bonus'], ['bills_operational', 'Bills & Operational Expenses'], ['other_expense', 'Other Expense']
];
const NEW_SOCIETY_SETTINGS = [
  ['required_guarantors', '2'], ['monthly_interest_rate', '1.0'], ['late_fine_rate', '10.0'], ['max_loan_limit', '100000'],
  ['grace_period_days', '7'], ['low_wallet_threshold', '500000'], ['dashboard_date_range', 'current_month']
];
async function builtinSeeds(pool) {
  const adopt = async (table, code, name, insert) => {
    const [[has]] = await pool.query(`SELECT id FROM ${table} WHERE code = ? LIMIT 1`, [code]);
    if (has) return;
    const [[same]] = await pool.query(`SELECT id FROM ${table} WHERE code IS NULL AND LOWER(TRIM(name)) = LOWER(?) ORDER BY id LIMIT 1`, [name]);
    if (same) await pool.query(`UPDATE ${table} SET code = ? WHERE id = ?`, [code, same.id]);
    else await insert();
  };
  for (const [code, name, group] of BUILTIN_INCOME) {
    await adopt('income_types', code, name, () => pool.query(
      'INSERT INTO income_types (name, standard_amount, category_group, code, is_active) VALUES (?, 0, ?, ?, 1)', [name, group, code]));
  }
  for (const [code, name] of BUILTIN_EXPENSE) {
    await adopt('expense_types', code, name, () => pool.query(
      'INSERT INTO expense_types (name, standard_payout, code, is_active) VALUES (?, 0, ?, 1)', [name, code]));
  }
  const [[{ members }]] = await pool.query('SELECT COUNT(*) AS members FROM members');
  const [[{ loans }]] = await pool.query('SELECT COUNT(*) AS loans FROM loans');
  if (Number(members) === 0 && Number(loans) === 0) {
    for (const [key, value] of NEW_SOCIETY_SETTINGS) {
      await pool.query('INSERT IGNORE INTO settings (`key`, `value`) VALUES (?, ?)', [key, value]);
    }
  }
}

module.exports = [
  { id: '000_base_schema', up: baseSchema },
  { id: '004_loan_payment_wallet', up: loanPaymentWallet },
  { id: '005_member_app_auth', up: memberAppAuth },
  { id: '006_announcements_requests_push', up: announcementsRequestsPush },
  { id: '007_attendance', up: attendance },
  { id: '008_puruka', up: puruka },
  { id: '009_staff_user_lifecycle', up: staffUserLifecycle },
  { id: '010_client_errors', up: clientErrors },
  { id: '011_puruka_wanted', up: purukaWanted },
  { id: '012_loan_accrual_day', up: loanAccrualDay },
  { id: '013_attendance_mode', up: attendanceMode },
  { id: '014_staff_sessions', up: staffSessions },
  { id: '015_staff_auth_events', up: staffAuthEvents },
  { id: '016_loan_payment_bill_no', up: loanPaymentBillNo },
  { id: '017_member_app_activity', up: memberAppActivity },
  { id: '018_mobile_attendance', up: mobileAttendance },
  { id: '019_announcement_show_until', up: announcementShowUntil },
  { id: '020_officers', up: officers },
  { id: '021_meeting_records', up: meetingRecords },
  { id: '022_announcement_minutes', up: announcementMinutes },
  { id: '023_member_sessions_year', up: memberSessionsYear },
  { id: '024_meeting_agendas', up: meetingAgendas },
  { id: '025_member_web_push', up: memberWebPush },
  { id: '026_loan_opening', up: loanOpening },
  { id: '027_loan_adjustments', up: loanAdjustments },
  { id: '028_loan_notes', up: loanNotes },
  { id: '029_loan_payment_split', up: loanPaymentSplit },
  { id: '030_loan_payment_fine_part', up: loanPaymentFinePart },
  { id: '031_loan_topups', up: loanTopups },
  { id: '032_loan_ledger_page', up: loanLedgerPage },
  { id: '033_officer_roles', up: officerRoles },
  { id: '034_builtin_seeds', up: builtinSeeds }
];
