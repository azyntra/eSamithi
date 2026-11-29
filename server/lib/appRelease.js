const fs = require('fs');
const path = require('path');

// The member app's Play Store release, as announced by the operator once Play
// shows the new version live (deploy/prod/announce-app-version.sh). One record
// for the whole server: every society uses the same app.
//
//   latest   phones below it see "A new version is available" (Later allowed)
//   minimum  phones below it see a dialog they can't dismiss
//   notified versions a push has already gone out for, so a rerun never
//            sends the same reminder twice
//
// Kept as a JSON file on the private volume (backed up, survives rebuilds);
// no tenant database is involved.

const ROOT = process.env.PRIVATE_DIR || path.join(__dirname, '..', 'private');
const FILE = path.join(ROOT, 'app-release.json');
const STORE_URL = 'https://play.google.com/store/apps/details?id=lk.esamithi.member';
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

let cache = null;
let cacheMtime = 0;

function parse(v) {
  return String(v).split('.').map((n) => Number(n));
}

// -1, 0, 1 like a comparator. Anything that isn't x.y.z counts as oldest, so a
// build that sends no version (the oldest ones) is always behind.
function compare(a, b) {
  const okA = VERSION.test(String(a || ''));
  const okB = VERSION.test(String(b || ''));
  if (!okA || !okB) return okA === okB ? 0 : okA ? 1 : -1;
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

function read() {
  try {
    const st = fs.statSync(FILE);
    if (cache && st.mtimeMs === cacheMtime) return cache;
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = {
      latest: VERSION.test(data.latest || '') ? data.latest : null,
      minimum: VERSION.test(data.minimum || '') ? data.minimum : null,
      updated_at: data.updated_at || null,
      notified: data.notified && typeof data.notified === 'object' ? data.notified : {}
    };
    cacheMtime = st.mtimeMs;
    return cache;
  } catch {
    return { latest: null, minimum: null, updated_at: null, notified: {} };
  }
}

function write(next) {
  fs.mkdirSync(ROOT, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
  cache = null;
}

// What GET /api/v1/app-release returns: no secrets, the same for everyone
function publicView() {
  const r = read();
  return { latest: r.latest, minimum: r.minimum, store_url: STORE_URL };
}

// Members whose last app open came from a build older than `latest`, or from
// a build too old to say its version. Only members with a push token matter.
async function outdatedMemberIds(pool, latest) {
  const [rows] = await pool.query(
    `SELECT DISTINCT t.member_id, a.app_version
       FROM member_push_tokens t
       LEFT JOIN member_app_activity a ON a.member_id = t.member_id`
  );
  return rows.filter((r) => compare(r.app_version, latest) < 0).map((r) => r.member_id);
}

module.exports = { FILE, STORE_URL, VERSION, compare, read, write, publicView, outdatedMemberIds };
