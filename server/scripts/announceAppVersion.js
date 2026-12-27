#!/usr/bin/env node
// Announce a member-app release that is LIVE on Google Play.
//
//   node scripts/announceAppVersion.js --latest 1.7.0 [--minimum 1.6.1] [--notify] [--dry-run] [--force]
//   node scripts/announceAppVersion.js --off [--dry-run]
//
// --latest   phones below this version must update: the popup has no "Later"
//            (owner's decision, 27 Dec 2026: members skipped optional updates)
// --minimum  only to be gentler: phones from this version up to --latest get
//            a "Later" button. Leave it out and every older phone must update
// --off      stop asking anyone (e.g. Play is not offering the update to all)
// --notify   also push "Please update eSamithi" to members on an older build,
//            in every active society; once per version unless --force
// --dry-run  print what would happen, change nothing
//
// Run it only after Play shows the version as available: before that, the
// Update button would open a Play page with nothing new on it.
require('dotenv').config();
const { getTenants, getPool } = require('../db');
const release = require('../lib/appRelease');
const { sendPushToMembers } = require('../lib/push');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
const flag = (name) => process.argv.includes(`--${name}`);

async function main() {
  const dryRun = flag('dry-run');
  if (flag('off')) {
    const was = release.read();
    console.log(`update popup off (was latest ${was.latest || '—'}, minimum ${was.minimum || '—'})`);
    if (dryRun) return console.log('dry run: nothing written');
    release.write({ latest: null, minimum: null, updated_at: new Date().toISOString(), notified: was.notified });
    return console.log(`written ${release.FILE}`);
  }
  const latest = arg('latest');
  const minimum = arg('minimum') || latest;
  const dry = dryRun;
  if (!latest || !release.VERSION.test(latest)) throw new Error('--latest x.y.z is required');
  if (!release.VERSION.test(minimum)) throw new Error('--minimum must be x.y.z');
  if (release.compare(minimum, latest) > 0) throw new Error('--minimum cannot be above --latest');

  const current = release.read();
  const next = {
    latest,
    minimum,
    updated_at: new Date().toISOString(),
    notified: { ...current.notified }
  };
  console.log(`latest ${current.latest || '—'} → ${next.latest}; minimum ${current.minimum || '—'} → ${next.minimum}`);

  if (flag('notify')) {
    if (next.notified[latest] && !flag('force')) {
      console.log(`push for ${latest} already sent on ${next.notified[latest]} (use --force to send again)`);
    } else {
      for (const [slug, tenant] of Object.entries(getTenants())) {
        if (tenant.status !== 'active') continue;
        const pool = getPool(slug);
        try {
          const ids = await release.outdatedMemberIds(pool, latest);
          console.log(`${slug}: ${ids.length} member(s) on an older app`);
          if (!dry && ids.length > 0) {
            await sendPushToMembers(pool, ids, {
              title: 'eSamithi යාවත්කාලීන කරන්න · Update eSamithi',
              body: `නව සංස්කරණය ${latest} Play Store හි ඇත. · Version ${latest} is available on Play Store.`,
              data: { type: 'app_update', version: latest, sam: slug }
            });
          }
        } catch (err) {
          console.error(`${slug}: skipped — ${err.message}`);
        }
      }
      if (!dry) next.notified[latest] = next.updated_at;
    }
  }

  if (dry) console.log('dry run: nothing written');
  else {
    release.write(next);
    console.log(`written ${release.FILE}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
