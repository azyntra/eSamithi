require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const { initPool, getPool, getTenants } = require('./db');
const { tenantMiddleware } = require('./middleware/tenant');
const { corsMiddleware } = require('./lib/cors');
const API_VERSION = require('./package.json').version;

// Route imports
const authRoutes = require('./routes/auth.routes');
const usersRoutes = require('./routes/users.routes');
const membersRoutes = require('./routes/members.routes');
const walletsRoutes = require('./routes/wallets.routes');
const fixedDepositsRoutes = require('./routes/fixedDeposits.routes');
const assetsRoutes = require('./routes/assets.routes');
const settingsRoutes = require('./routes/settings.routes');
const incomeTypesRoutes = require('./routes/incomeTypes.routes');
const expenseTypesRoutes = require('./routes/expenseTypes.routes');
const incomeRoutes = require('./routes/income.routes');
const expensesRoutes = require('./routes/expenses.routes');
const loansRoutes = require('./routes/loans.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const reportsRoutes = require('./routes/reports.routes');
const officersRoutes = require('./routes/officers.routes');
const meOfficerRoutes = require('./routes/meOfficer.routes');
// Member mobile app (self-service; token type isolated from staff auth)
const memberAuthRoutes = require('./routes/memberAuth.routes');
const meRoutes = require('./routes/me.routes');
const meAttendanceRoutes = require('./routes/meAttendance.routes');
const meMeetingRecordsRoutes = require('./routes/meMeetingRecords.routes');
const meetingRecordsRoutes = require('./routes/meetingRecords.routes');
const privateFiles = require('./lib/privateFiles');
// v2: staff-authored notices + member request review queue
const announcementsRoutes = require('./routes/announcements.routes');
const memberRequestsRoutes = require('./routes/memberRequests.routes');
const eventsRoutes = require('./routes/events.routes');
const purukaRoutes = require('./routes/puruka.routes');
const purukaAdminRoutes = require('./routes/purukaAdmin.routes');
const clientErrorsRoutes = require('./routes/clientErrors.routes');
const internalRoutes = require('./routes/internal.routes');
const internalServerRoutes = require('./routes/internalServer.routes');

const app = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ────────────────────────────────────────────────
// One proxy hop (the nginx container) sets X-Forwarded-For / -Proto. Without
// this every request shares nginx's own IP, so per-IP rate limits collapse
// into one bucket and Secure cookies cannot tell they are behind HTTPS.
app.set('trust proxy', 1);
app.use(helmet());
app.use(corsMiddleware());
app.use(cookieParser());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(morgan('short'));

// Puruka listing photos (filenames are random hex, unguessable). Served under
// /api/v1 so it rides the existing nginx proxy (nginx only forwards /api/ to
// Node); helmet's default Cross-Origin-Resource-Policy would block app image
// loads, so relax it for these static assets.
const path = require('path');
app.use('/api/v1/uploads', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(path.join(__dirname, 'uploads'), { maxAge: '7d', immutable: true }));

// Private files (meeting minutes pages, PDFs, recordings) — only through a
// short-lived signed link; the token names the tenant, so this sits before
// the tenant middleware like uploads (docs/MEETING-MINUTES-REQUIREMENTS.md §6.2)
app.get('/api/v1/files/:token', privateFiles.serve);

// ── Health Check ─────────────────────────────────────────────
// Plain: process liveness. ?deep=1: pings every tenant pool so one broken
// samithi shows up without affecting the others (multi-samithi plan §3.5).
app.get('/api/v1/health', async (req, res) => {
  if (req.query.deep === undefined) {
    return res.json({ status: 'ok', api_version: API_VERSION, timestamp: new Date().toISOString() });
  }
  const tenants = {};
  for (const [slug, tenant] of Object.entries(getTenants())) {
    if (tenant.status !== 'active') {
      tenants[slug] = tenant.status;
      continue;
    }
    try {
      await getPool(slug).query('SELECT 1');
      tenants[slug] = 'ok';
    } catch {
      tenants[slug] = 'error';
    }
  }
  const degraded = Object.values(tenants).includes('error');
  res.status(degraded ? 503 : 200).json({
    status: degraded ? 'degraded' : 'ok',
    api_version: API_VERSION,
    tenants,
    timestamp: new Date().toISOString()
  });
});

// ── API Routes ───────────────────────────────────────────────
// Server-scoped internal ops (platform → this server: DB provisioning,
// registry publish) — deliberately BEFORE the tenant middleware since they
// concern the whole server, not one samithi. internalAuth-gated.
app.use('/api/v1/internal/server', internalServerRoutes);

// The member app's Play release (lib/appRelease.js): the same for every
// society, public, and read on every app open, so it sits before the tenant
// middleware and needs no sign-in.
app.get('/api/v1/app-release', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json(require('./lib/appRelease').publicView());
});

// Everything below is tenant-scoped (health and uploads above are not)
app.use('/api/v1', tenantMiddleware);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/members', membersRoutes);
app.use('/api/v1/wallets', walletsRoutes);
app.use('/api/v1/fixed-deposits', fixedDepositsRoutes);
app.use('/api/v1/assets', assetsRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/income-types', incomeTypesRoutes);
app.use('/api/v1/expense-types', expenseTypesRoutes);
app.use('/api/v1/income', incomeRoutes);
app.use('/api/v1/expenses', expensesRoutes);
app.use('/api/v1/loans', loansRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/officers', officersRoutes);
app.use('/api/v1/member-auth', memberAuthRoutes);
app.use('/api/v1/me/attendance', meAttendanceRoutes);
app.use('/api/v1/me/meeting-records', meMeetingRecordsRoutes);
app.use('/api/v1/me/officer', meOfficerRoutes);
app.use('/api/v1/me', meRoutes);
app.use('/api/v1/announcements', announcementsRoutes);
app.use('/api/v1/member-requests', memberRequestsRoutes);
app.use('/api/v1/meeting-records', meetingRecordsRoutes);
app.use('/api/v1/events', eventsRoutes);
app.use('/api/v1/puruka', purukaRoutes);
app.use('/api/v1/puruka-admin', purukaAdminRoutes);
app.use('/api/v1/client-errors', clientErrorsRoutes);
app.use('/api/v1/internal', internalRoutes);

// ── Global Error Handler ─────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[API Error]', err.message);
  const status = err.statusCode || 500;
  // `code` is only echoed for errors we raised ourselves (they carry a
  // statusCode); a driver error's code (ER_…) stays on the server.
  const body = { error: err.message || 'Internal server error' };
  if (err.statusCode && typeof err.code === 'string') body.code = err.code;
  res.status(status).json(body);
});

// ── Start Server ─────────────────────────────────────────────
async function start() {
  try {
    await initPool();
    console.log('✓ MySQL connection pool ready');
    
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`✓ eSamithi API server running on port ${PORT}`);
    });

    // Puruka pre-expiry reminders (requirement P9.2): push to owners of posts
    // expiring within 3 days, once per post; flag resets on renew.
    // Runs per tenant — one samithi's failure never blocks the others.
    const { sendPushToMembers } = require('./lib/push');
    const notifyExpiring = async () => {
      for (const [slug, tenant] of Object.entries(getTenants())) {
        if (tenant.status !== 'active') continue;
        try {
          const pool = getPool(slug);
          const [rows] = await pool.query(`
            SELECT id, member_id, title FROM puruka_posts
            WHERE status = 'Active' AND expiry_notified = 0
              AND expires_at <= DATE_ADD(CURDATE(), INTERVAL 3 DAY)
          `);
          for (const post of rows) {
            await sendPushToMembers(pool, [post.member_id], {
              title: 'පුරුක — ඔබේ දැන්වීම ළඟදීම කල් ඉකුත් වේ',
              body: post.title,
              data: { screen: 'puruka-mine' }
            });
            await pool.query('UPDATE puruka_posts SET expiry_notified = 1 WHERE id = ?', [post.id]);
          }
          if (rows.length > 0) console.log(`[puruka] ${slug}: expiry reminders sent: ${rows.length}`);
        } catch (err) {
          console.error(`[puruka] ${slug}: expiry sweep failed:`, err.message);
        }
      }
    };
    notifyExpiring();
    setInterval(notifyExpiring, 12 * 60 * 60 * 1000);

    // Meeting minutes: drop audio uploads abandoned for 48 hours
    const minutes = require('./lib/minutes');
    const sweepMinutes = async () => {
      for (const [slug, tenant] of Object.entries(getTenants())) {
        if (tenant.status !== 'active') continue;
        try {
          const n = await minutes.sweep(getPool(slug), slug);
          if (n > 0) console.log(`[minutes] ${slug}: expired audio uploads removed: ${n}`);
        } catch (err) {
          console.error(`[minutes] ${slug}: sweep failed:`, err.message);
        }
      }
    };
    sweepMinutes();
    setInterval(sweepMinutes, 12 * 60 * 60 * 1000);

    // Meeting agendas: the reminder the evening before the meeting (hourly; it
    // sends only from 6 PM Sri Lanka time, once per meeting date)
    const agendaReminders = async () => {
      const agendas = require('./lib/agendas');
      for (const [slug, tenant] of Object.entries(getTenants())) {
        if (tenant.status !== 'active') continue;
        try {
          const n = await agendas.sendReminders(getPool(slug), slug);
          if (n > 0) console.log(`[agendas] ${slug}: meeting reminders sent: ${n}`);
        } catch (err) {
          console.error(`[agendas] ${slug}: reminder run failed:`, err.message);
        }
      }
    };
    agendaReminders();
    setInterval(agendaReminders, 60 * 60 * 1000);
    if (!privateFiles.ready()) console.warn('⚠ Private file storage not set up (meeting minutes uploads will be refused)');
  } catch (err) {
    console.error('✗ Failed to start server:', err.message);
    process.exit(1);
  }
}

start();
