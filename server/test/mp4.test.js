// Browser recordings become ordinary, seekable MP4s (lib/mp4.js). The fixture
// is a 3-second fragmented MP4, the kind Safari and Chrome record.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { defragment } = require('../lib/mp4');
const { sniffAudio } = require('../lib/minutesMedia');

const recording = fs.readFileSync(path.join(__dirname, 'fixtures', 'browser-recording.mp4'));
const top = (buf) => {
  const out = [];
  for (let at = 0; at + 8 <= buf.length; at += buf.readUInt32BE(at)) out.push(buf.toString('latin1', at + 4, at + 8));
  return out;
};
const sound = (buf) => {
  const parts = [];
  for (let at = 0; at + 8 <= buf.length; at += buf.readUInt32BE(at)) {
    if (buf.toString('latin1', at + 4, at + 8) === 'mdat') parts.push(buf.subarray(at + 8, at + buf.readUInt32BE(at)));
  }
  return Buffer.concat(parts);
};

test('a fragmented recording gets one index, with the sound untouched', () => {
  assert.ok(top(recording).includes('moof'));
  const r = defragment(recording);
  assert.deepStrictEqual(top(r.data), ['ftyp', 'moov', 'mdat']);
  assert.ok(Math.abs(r.durationMs - 3000) < 200, `length ${r.durationMs}`);
  assert.ok(sound(r.data).equals(sound(recording)));
  // The first place in the index is where the sound starts
  const at = r.data.indexOf('stco') + 12;
  assert.strictEqual(r.data.readUInt32BE(at), r.data.indexOf('mdat') + 4);
  assert.strictEqual(defragment(r.data), null, 'an ordinary file is left alone');
});

test('a recording cut off part-way keeps its whole fragments', () => {
  const whole = defragment(recording);
  const cut = defragment(recording.subarray(0, Math.floor(recording.length * 0.7)));
  assert.ok(cut.durationMs > 500 && cut.durationMs < whole.durationMs);
});

test('damaged files throw, so the caller keeps the original', () => {
  const broken = Buffer.from(recording);
  broken.write('xxxx', broken.indexOf('mdhd'), 'latin1');
  assert.throws(() => defragment(broken));
});

test('what a recording is comes from its first bytes', () => {
  const head = (...b) => Buffer.from([...b, ...Buffer.alloc(12)]).subarray(0, 12);
  assert.strictEqual(sniffAudio(recording.subarray(0, 12)).mime, 'audio/mp4');
  assert.strictEqual(sniffAudio(head(0x1a, 0x45, 0xdf, 0xa3)).mime, 'audio/webm');
  assert.strictEqual(sniffAudio(head(0x25, 0x50, 0x44, 0x46)), null, 'a PDF is refused');
});
