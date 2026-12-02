// Browser recordings (docs/MEMBER-PWA-REQUIREMENTS.md §6, WEB-SEC-3). Safari and
// Chrome write a "fragmented" MP4: the list of samples is spread through the
// file instead of sitting in one index. Android's player can't jump to a time
// in such a file, and browsers report its length as unknown — so "12:34" in a
// comment would not work. This rewrites it as an ordinary MP4 with one index at
// the front. The sound itself is copied byte for byte, never re-encoded.
// Anything unexpected throws; the caller then keeps the file as it arrived.

function* boxes(buf, start, end) {
  let at = start;
  while (at + 8 <= end) {
    let size = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    let head = 8;
    if (size === 1) {
      if (at + 16 > end) return;
      size = Number(buf.readBigUInt64BE(at + 8));
      head = 16;
    } else if (size === 0) size = end - at;
    if (size < head || at + size > end) return; // cut short: keep what is whole
    yield { type, start: at, body: at + head, end: at + size };
    at += size;
  }
}
const find = (buf, box, type) => {
  for (const b of boxes(buf, box.body, box.end)) if (b.type === type) return b;
  return null;
};
const need = (v, what) => {
  if (!v) throw new Error(`mp4: no ${what}`);
  return v;
};
const raw = (buf, b) => Buffer.from(buf.subarray(b.start, b.end));
const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const u32s = (...values) => {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4));
  return b;
};

// mvhd / mdhd / tkhd keep their duration at a version-dependent place
function withDuration(copy, at0, at1, duration) {
  if (copy[8] === 1) copy.writeBigUInt64BE(BigInt(duration), 8 + at1);
  else copy.writeUInt32BE(duration >>> 0, 8 + at0);
  return copy;
}
const timescaleOf = (buf, b) => buf.readUInt32BE(b.body + (buf[b.body] === 1 ? 20 : 12));

function readFragments(buf, top, trackId, trex) {
  const runs = [];
  for (const moof of top.filter((b) => b.type === 'moof')) {
    for (const traf of boxes(buf, moof.body, moof.end)) {
      if (traf.type !== 'traf') continue;
      const tfhd = need(find(buf, traf, 'tfhd'), 'tfhd');
      const flags = buf.readUInt32BE(tfhd.body) & 0xffffff;
      let p = tfhd.body + 4;
      if (buf.readUInt32BE(p) !== trackId) continue;
      p += 4;
      let base = moof.start;
      if (flags & 0x1) { base = Number(buf.readBigUInt64BE(p)); p += 8; }
      if (flags & 0x2) p += 4;
      let duration = trex.duration;
      let size = trex.size;
      if (flags & 0x8) { duration = buf.readUInt32BE(p); p += 4; }
      if (flags & 0x10) { size = buf.readUInt32BE(p); p += 4; }
      let nextOffset = null;
      for (const trun of boxes(buf, traf.body, traf.end)) {
        if (trun.type !== 'trun') continue;
        const f = buf.readUInt32BE(trun.body) & 0xffffff;
        const count = buf.readUInt32BE(trun.body + 4);
        let q = trun.body + 8;
        let offset = nextOffset;
        if (f & 0x1) { offset = base + buf.readInt32BE(q); q += 4; }
        if (offset === null) throw new Error('mp4: run without a place');
        if (f & 0x4) q += 4;
        const samples = [];
        let bytes = 0;
        for (let i = 0; i < count; i++) {
          const s = { duration, size };
          if (f & 0x100) { s.duration = buf.readUInt32BE(q); q += 4; }
          if (f & 0x200) { s.size = buf.readUInt32BE(q); q += 4; }
          if (f & 0x400) q += 4;
          if (f & 0x800) q += 4;
          samples.push(s);
          bytes += s.size;
        }
        if (q > trun.end) throw new Error('mp4: bad run');
        nextOffset = offset + bytes;
        // The last fragment of an interrupted recording may be incomplete
        if (offset + bytes > buf.length) return runs;
        if (samples.length) runs.push({ offset, bytes, samples });
      }
    }
  }
  return runs;
}

// → { data, durationMs } for a fragmented audio MP4; null when the file is
// already an ordinary MP4 (nothing to do)
function defragment(buf) {
  const top = [...boxes(buf, 0, buf.length)];
  if (!top.some((b) => b.type === 'moof')) return null;
  const ftyp = need(top.find((b) => b.type === 'ftyp'), 'ftyp');
  const moov = need(top.find((b) => b.type === 'moov'), 'moov');
  const mvhd = need(find(buf, moov, 'mvhd'), 'mvhd');

  let trak = null;
  let mdia = null;
  for (const b of boxes(buf, moov.body, moov.end)) {
    if (b.type !== 'trak') continue;
    const m = find(buf, b, 'mdia');
    const hdlr = m && find(buf, m, 'hdlr');
    if (hdlr && buf.toString('latin1', hdlr.body + 8, hdlr.body + 12) === 'soun') { trak = b; mdia = m; break; }
  }
  need(trak, 'sound track');
  const tkhd = need(find(buf, trak, 'tkhd'), 'tkhd');
  const trackId = buf.readUInt32BE(tkhd.body + (buf[tkhd.body] === 1 ? 20 : 12));
  const mdhd = need(find(buf, mdia, 'mdhd'), 'mdhd');
  const hdlr = need(find(buf, mdia, 'hdlr'), 'hdlr');
  const minf = need(find(buf, mdia, 'minf'), 'minf');
  const stsd = need(find(buf, need(find(buf, minf, 'stbl'), 'stbl'), 'stsd'), 'stsd');
  const keep = [...boxes(buf, minf.body, minf.end)].filter((b) => b.type !== 'stbl').map((b) => raw(buf, b));

  const trex = { duration: 0, size: 0 };
  const mvex = find(buf, moov, 'mvex');
  if (mvex) {
    for (const b of boxes(buf, mvex.body, mvex.end)) {
      if (b.type === 'trex' && buf.readUInt32BE(b.body + 4) === trackId) {
        trex.duration = buf.readUInt32BE(b.body + 12);
        trex.size = buf.readUInt32BE(b.body + 16);
      }
    }
  }
  const runs = readFragments(buf, top, trackId, trex);
  if (!runs.length) throw new Error('mp4: no sound');

  const scale = timescaleOf(buf, mdhd);
  const movieScale = timescaleOf(buf, mvhd);
  if (!scale || !movieScale) throw new Error('mp4: no timescale');
  const samples = runs.flatMap((r) => r.samples);
  const total = samples.reduce((n, s) => n + s.duration, 0);
  if (!total) throw new Error('mp4: no length');
  const movieTotal = Math.round((total / scale) * movieScale);

  const stts = [];
  for (const s of samples) {
    const last = stts[stts.length - 1];
    if (last && last[1] === s.duration) last[0]++;
    else stts.push([1, s.duration]);
  }
  const stsc = [];
  runs.forEach((r, i) => {
    if (!stsc.length || stsc[stsc.length - 1][1] !== r.samples.length) stsc.push([i + 1, r.samples.length, 1]);
  });

  const build = (chunkOffsets) => box('moov',
    withDuration(raw(buf, mvhd), 16, 24, movieTotal),
    box('trak',
      withDuration(raw(buf, tkhd), 20, 28, movieTotal),
      box('mdia',
        withDuration(raw(buf, mdhd), 16, 24, total),
        raw(buf, hdlr),
        box('minf', ...keep, box('stbl',
          raw(buf, stsd),
          box('stts', u32s(0, stts.length, ...stts.flat())),
          box('stsc', u32s(0, stsc.length, ...stsc.flat())),
          box('stsz', u32s(0, 0, samples.length), ...samples.map((s) => u32s(s.size))),
          box('stco', u32s(0, chunkOffsets.length), ...chunkOffsets.map((o) => u32s(o)))
        ))
      )
    )
  );
  const head = raw(buf, ftyp);
  const size = build(runs.map(() => 0)).length;
  let at = head.length + size + 8;
  const offsets = runs.map((r) => { const o = at; at += r.bytes; return o; });
  const data = Buffer.concat([head, build(offsets), box('mdat', ...runs.map((r) => buf.subarray(r.offset, r.offset + r.bytes)))]);
  return { data, durationMs: Math.round((total / scale) * 1000) };
}

module.exports = { defragment };
