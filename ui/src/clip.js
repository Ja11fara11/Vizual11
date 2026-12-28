/** Gives the pictures of an MP4 or MOV clip in order, each at its exact moment. A player takes 50 ms or more to find one, this a few,
    so videos made with a clip are ready several times sooner. */
const AHEAD = 4, BLOCK = 4 << 20;
const nap = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const name = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
const u64 = (v, at) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);
const hex = (n) => n.toString(16).padStart(2, '0');

/** The boxes such a file is made of: [{ type, from, to }], from behind the header. */
function boxes(v, from = 0, to = v.byteLength) {
  const out = [];
  while (from + 8 <= to) {
    let size = v.getUint32(from), head = 8;
    if (size === 1) { size = u64(v, from + 8); head = 16; } else if (size === 0) size = to - from;
    if (size < head) break;
    out.push({ type: name(v, from + 4), from: from + head, to: Math.min(to, from + size) });
    from += size;
  }
  return out;
}
const within = (v, box, ...path) => path.reduce((b, type) => b && boxes(v, b.from, b.to).find((x) => x.type === type), box);
/** The rows of a table: a count, then `wide` numbers in every row. */
function rows(v, box, wide, each) { if (box) for (let i = 0, n = v.getUint32(box.from + 4); i < n; i++) each(i, (k) => v.getInt32(box.from + 8 + (i * wide + k) * 4)); }

/** What a decoder has to know about the kind of picture, or null if it is a kind no browser reads. */
function codecOf(v, entry) {
  const inner = boxes(v, entry.from + 78, entry.to), config = (type) => inner.find((b) => b.type === type), at = (box, i) => v.getUint8(box.from + i), bytes = (box) => new Uint8Array(v.buffer, v.byteOffset + box.from, box.to - box.from).slice();
  const avc = config('avcC'), hvc = config('hvcC'), av1 = config('av1C'), vp9 = config('vpcC');
  if (/^avc[13]$/.test(entry.type) && avc) return { codec: `${entry.type}.${hex(at(avc, 1))}${hex(at(avc, 2))}${hex(at(avc, 3))}`, description: bytes(avc) };
  if (/^(hvc1|hev1)$/.test(entry.type) && hvc) {
    let compatible = 0;
    for (let i = 0; i < 32; i++) if ((at(hvc, 2 + (i >> 3)) >> (7 - (i & 7))) & 1) compatible += 2 ** i;
    const limits = [6, 7, 8, 9, 10, 11].map((i) => at(hvc, i));
    while (limits.length && !limits.at(-1)) limits.pop();
    return { codec: [`${entry.type}.${['', 'A', 'B', 'C'][at(hvc, 1) >> 6]}${at(hvc, 1) & 31}`, compatible.toString(16), `${at(hvc, 1) & 32 ? 'H' : 'L'}${at(hvc, 12)}`, ...limits.map((b) => b.toString(16))].join('.'), description: bytes(hvc) };
  }
  const two = (n) => String(n).padStart(2, '0');
  if (entry.type === 'av01' && av1) return { codec: `av01.${at(av1, 1) >> 5}.${two(at(av1, 1) & 31)}${at(av1, 2) & 128 ? 'H' : 'M'}.${at(av1, 2) & 64 ? (at(av1, 2) & 32 ? 12 : 10) : '08'}` };
  if (entry.type === 'vp09' && vp9) return { codec: `vp09.${two(at(vp9, 4))}.${two(at(vp9, 5))}.${two(at(vp9, 6) >> 4)}` };
  return null;
}

/** Where every picture lies, when it shows and which ones stand alone. Null for files that are built in a way this does not know for sure. */
export function describe(v) {
  const moov = { from: 0, to: v.byteLength };
  if (within(v, moov, 'mvex')) return null;                                   // in fragments
  const track = boxes(v).filter((b) => b.type === 'trak').find((t) => { const kind = within(v, t, 'mdia', 'hdlr'); return kind && name(v, kind.from + 8) === 'vide'; });
  const table = track && within(v, track, 'mdia', 'minf', 'stbl'), get = (type) => within(v, table, type), mdhd = track && within(v, track, 'mdia', 'mdhd'), stsd = table && get('stsd'), stsz = table && get('stsz');
  if (!stsd || !stsz || !mdhd || v.getUint32(stsd.from + 4) !== 1) return null;
  const [entry] = boxes(v, stsd.from + 8, stsd.to), codec = codecOf(v, entry);
  if (!codec) return null;

  const count = v.getUint32(stsz.from + 8), same = v.getUint32(stsz.from + 4), scale = v.getUint32(mdhd.from + (v.getUint8(mdhd.from) ? 20 : 12));
  const size = new Uint32Array(count), offset = new Float64Array(count), time = new Float64Array(count), key = new Uint8Array(count);
  for (let i = 0; i < count; i++) size[i] = same || v.getUint32(stsz.from + 12 + i * 4);

  // An edit list may cut off the beginning. Anything cleverer is left to the player.
  let skip = 0, edits = 0;
  const elst = within(v, track, 'edts', 'elst');
  if (elst) for (let i = 0, long = v.getUint8(elst.from) === 1, n = v.getUint32(elst.from + 4); i < n; i++) { skip = long ? Number(v.getBigInt64(elst.from + 8 + i * 20 + 8)) : v.getInt32(elst.from + 8 + i * 12 + 4); edits++; }
  if (edits > 1 || skip < 0) return null;

  let i = 0, at = -skip;
  rows(v, get('stts'), 2, (_, k) => { for (let n = k(0); n > 0 && i < count; n--) { time[i++] = at; at += k(1); } });
  if (i < count) return null;
  i = 0;
  rows(v, get('ctts'), 2, (_, k) => { for (let n = k(0); n > 0 && i < count; n--) time[i++] += k(1); });
  const alone = get('stss');
  if (alone) rows(v, alone, 1, (_, k) => { key[k(0) - 1] = 1; }); else key.fill(1);

  const chunks = [], long = get('co64'), runs = [];
  rows(v, get('stco'), 1, (_, k) => chunks.push(k(0) >>> 0));
  if (long) for (let c = 0, n = v.getUint32(long.from + 4); c < n; c++) chunks.push(u64(v, long.from + 8 + c * 8));
  rows(v, get('stsc'), 3, (_, k) => runs.push([k(0) - 1, k(1)]));
  i = 0;
  runs.forEach(([first, each], r) => { for (let c = first, end = runs[r + 1]?.[0] ?? chunks.length; c < end; c++) { let place = chunks[c]; for (let n = 0; n < each && i < count; n++) { offset[i] = place; place += size[i++]; } } });
  if (!count || i < count || !key[0]) return null;

  const micro = Array.from(time, (t) => Math.round((t / scale) * 1e6)), order = [...micro.keys()].sort((a, b) => micro[a] - micro[b]);
  // Phones film upright pictures lying down, and note how to turn them.
  const tkhd = within(v, track, 'tkhd'), m = tkhd.from + (v.getUint8(tkhd.from) ? 52 : 40), [a, b, c, d] = [0, 4, 12, 16].map((k) => v.getInt32(m + k) / 65536), turn = { '1,0,0,1': 0, '0,1,-1,0': 90, '-1,0,0,-1': 180, '0,-1,1,0': 270 }[[a, b, c, d].join()];
  if (turn === undefined) return null;
  return { codec: { ...codec, codedWidth: v.getUint16(entry.from + 24), codedHeight: v.getUint16(entry.from + 26) }, turn, count, size, offset, key, micro, order };
}

export class ClipReader {
  /** A reader for what this player plays, or null if the file or the browser is not up to it. */
  static async open(video) {
    try {
      if (typeof VideoDecoder === 'undefined') return null;
      const url = video.src;
      const read = async (from, to) => { const r = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` } }); if (r.status !== 206) throw new Error('no ranges'); return r; };
      const first = await read(0, 16), all = Number(first.headers.get('content-range').split('/')[1]);
      let clip = null;
      for (let at = 0, next = first; at + 16 <= all; next = at + 16 <= all && await read(at, at + 16)) {
        const v = new DataView(await next.arrayBuffer()), type = name(v, 4);
        let size = v.getUint32(0);
        if (size === 1) size = u64(v, 8); else if (size === 0) size = all - at;
        if (type === 'moov') { clip = describe(new DataView(await (await read(at + 8, at + size)).arrayBuffer())); break; }
        if (size < 8) return null;
        at += size;
      }
      if (!clip || !(await VideoDecoder.isConfigSupported(clip.codec)).supported) return null;
      // Files that do not say how their colours are meant are taken in different ways. The player's way counts.
      for (const matrix of ['', 'smpte170m', 'bt709']) {
        const codec = matrix ? { ...clip.codec, colorSpace: { primaries: matrix, transfer: matrix, matrix, fullRange: false } } : clip.codec, reader = new ClipReader({ ...clip, codec }, async (from, to) => new Uint8Array(await (await read(from, Math.min(all, to))).arrayBuffer()));
        if (await reader.agrees(video).catch(() => false)) return reader;
        reader.close();
      }
      return null;
    } catch { return null; }
  }
  /** Does it show the same picture as the player, somewhere in the middle? */
  async agrees(video) {
    const { key, micro, order } = this.clip, middle = order.length >> 1, sample = order.slice(middle).find((i) => key[i]) ?? order.slice(0, middle).findLast((i) => key[i]), t = Math.max(0, micro[sample] / 1e6);
    const g = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true }), small = (x) => { g.drawImage(x, 0, 0, 64, 36); return g.getImageData(0, 0, 64, 36).data; };
    const mine = small(await this.at(t));
    await Promise.race([new Promise((ok) => { video.addEventListener('seeked', ok, { once: true }); video.currentTime = t + 0.0005; }), nap(3000)]);
    const theirs = small(video);
    return mine.reduce((sum, v, i) => sum + Math.abs(v - theirs[i]), 0) / mine.length < 2;
  }
  constructor(clip, read) { Object.assign(this, { clip, read, out: [], frame: null, shown: -1, past: -Infinity, next: 0, wake() {} }); }

  /** The picture that shows at `t` seconds, as something to draw. It is good until the next call. */
  async at(t) {
    const { micro, order } = this.clip;
    let low = 0, high = order.length - 1;
    while (low < high) { const mid = (low + high + 1) >> 1; if (micro[order[mid]] <= t * 1e6 + 500) low = mid; else high = mid - 1; }
    if (low === this.shown) return this.picture;
    const sample = order[low], when = micro[sample];
    let key = sample;
    while (key > 0 && !(this.clip.key[key] && micro[key] <= when)) key--;
    if (!this.decoder || when <= this.past || key > this.next) this.begin(key);

    let near = null, found = null;
    for (const since = performance.now(); !found;) {
      if (this.failed) throw this.failed;
      while (this.out.length && this.out[0].timestamp < when) { near?.close(); near = this.out.shift(); }
      if (this.out[0]?.timestamp === when) found = this.out.shift();
      else if (this.out.length || this.ended) found = near ?? this.out.shift();              // it never came: the one before has to do
      if (found) break;
      if (this.ended || performance.now() - since > 5000) throw new Error('This clip could not be read.');
      this.pump();
      await Promise.race([new Promise((ok) => { this.wake = ok; }), nap(6)]);
    }
    if (near !== found) near?.close();
    this.past = found.timestamp;
    this.frame?.close();
    this.frame = found;
    this.shown = low;
    this.pump();
    return (this.picture = this.upright(found));
  }

  begin(key) {
    this.run = {};
    this.out.splice(0).forEach((f) => f.close());
    this.past = -Infinity;
    this.next = key;
    this.ended = this.ending = false;
    if (this.decoder) this.decoder.reset();
    else this.decoder = new VideoDecoder({ output: (f) => { this.out.push(f); this.wake(); }, error: (e) => { this.failed = e; this.wake(); } });
    this.decoder.configure(this.clip.codec);
  }
  /** Keeps a few pictures ahead. */
  async pump() {
    if (this.pumping || this.failed) return;
    const { run, clip } = this;
    this.pumping = true;
    try {
      while (run === this.run && this.next < clip.count && this.out.length < AHEAD && this.decoder.decodeQueueSize < AHEAD) {
        const i = this.next, data = await this.bytes(clip.offset[i], clip.size[i]);
        if (run !== this.run) return;
        this.next = i + 1;
        this.decoder.decode(new EncodedVideoChunk({ type: clip.key[i] ? 'key' : 'delta', timestamp: clip.micro[i], data }));
      }
      if (run === this.run && this.next >= clip.count && !this.ending) {
        this.ending = true;
        this.decoder.flush().then(() => { if (run === this.run) { this.ended = true; this.wake(); } }, () => {});
      }
    } catch (e) { this.failed = e; this.wake(); } finally { this.pumping = false; }
  }
  /** A piece of the file, read in large blocks, with the next one already on its way. */
  async bytes(from, size) {
    const has = (b) => b && from >= b.from && from + size <= b.from + b.data.length, load = async (at, long) => ({ from: at, data: await this.read(at, at + long) });
    if (!has(this.block)) {
      const coming = await this.coming;
      this.coming = null;
      this.block = has(coming) ? coming : await load(from, Math.max(size, BLOCK));
      const next = this.block.from + this.block.data.length - BLOCK / 8;                        // a little of it twice, for what lies across the edge
      this.coming = load(Math.max(0, next), BLOCK).catch(() => null);
    }
    return this.block.data.subarray(from - this.block.from, from - this.block.from + size);
  }

  upright(frame) {
    const { turn } = this.clip;
    if (!turn) return frame;
    const w = frame.displayWidth, h = frame.displayHeight, across = turn % 180 !== 0;
    this.canvas ??= Object.assign(document.createElement('canvas'), { width: across ? h : w, height: across ? w : h });
    const g = this.canvas.getContext('2d');
    g.setTransform(1, 0, 0, 1, this.canvas.width / 2, this.canvas.height / 2);
    g.rotate((turn * Math.PI) / 180);
    g.drawImage(frame, -w / 2, -h / 2);
    return this.canvas;
  }
  close() {
    this.run = null;
    this.out.splice(0).forEach((f) => f.close());
    this.frame?.close();
    this.frame = null;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
  }
}
