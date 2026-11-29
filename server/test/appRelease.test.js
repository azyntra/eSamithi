// Member app release record (lib/appRelease.js): version comparison and the
// JSON file the public /app-release endpoint reads.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.PRIVATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'esm-release-'));
const release = require('../lib/appRelease');

test('compare orders x.y.z numerically', () => {
  assert.strictEqual(release.compare('1.6.1', '1.7.0'), -1);
  assert.strictEqual(release.compare('1.10.0', '1.9.9'), 1);
  assert.strictEqual(release.compare('1.7.0', '1.7.0'), 0);
});

test('a missing or odd version counts as oldest', () => {
  assert.strictEqual(release.compare(null, '1.0.0'), -1);
  assert.strictEqual(release.compare('', '1.0.0'), -1);
  assert.strictEqual(release.compare('1.7', '1.0.0'), -1);
  assert.strictEqual(release.compare('1.0.0', undefined), 1);
});

test('no file means nothing announced', () => {
  const v = release.publicView();
  assert.strictEqual(v.latest, null);
  assert.strictEqual(v.minimum, null);
  assert.match(v.store_url, /id=lk\.esamithi\.member$/);
});

test('written record is served, without the notified log', () => {
  release.write({ latest: '1.7.0', minimum: '1.6.1', updated_at: 'now', notified: { '1.7.0': 'now' } });
  const v = release.publicView();
  assert.deepStrictEqual(Object.keys(v).sort(), ['latest', 'minimum', 'store_url']);
  assert.strictEqual(v.latest, '1.7.0');
  assert.strictEqual(v.minimum, '1.6.1');
  assert.strictEqual(release.read().notified['1.7.0'], 'now');
});

test('a malformed file is ignored', () => {
  fs.writeFileSync(release.FILE, '{ not json');
  assert.strictEqual(release.publicView().latest, null);
});
