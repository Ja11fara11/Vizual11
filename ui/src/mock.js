// Stand-in for the C++ side: a synthetic song, used by `npm run dev` and by the website.
const BPM = 126, LENGTH = 180, BAR = 240 / BPM;
/** [bars, how loud, kick, highs]: the parts of the made-up song. */
const PARTS = [[8, 0.35, 0, 0.2], [8, 0.5, 0.4, 0.45], [16, 0.95, 1, 0.9], [8, 0.4, 0, 0.35], [8, 0.6, 0.5, 0.6], [24, 1, 1, 1], [8, 0.75, 1, 0.5], [15, 0.4, 0, 0.2]];
const partAt = (t) => { let bar = t / BAR; for (const p of PARTS) { if (bar < p[0]) return p; bar -= p[0]; } return PARTS.at(-1); };

/** What SongMap.cpp would hear in it. The tests listen to it as well. */
export function analysis() {
  const rate = 44100 / 512, steps = Math.floor(LENGTH * rate), columns = Math.floor(steps / 8), out = new ArrayBuffer(16 + 2 * steps + columns * 33), bytes = new Uint8Array(out, 16);
  new Float32Array(out, 0, 4).set([rate, steps, columns, 33]);
  for (let i = 0; i < steps; i++) {
    const t = i / rate, [, , kick, high] = partAt(t), beat = (t * BPM) / 60, near = (x) => Math.max(0, 1 - Math.abs(x - Math.round(x)) * 25);
    bytes[i] = 255 * Math.min(1, near(beat) * kick + 0.5 * near(beat * 2) * high + 0.05); bytes[steps + i] = 255 * near(beat) * kick;
  }
  for (let c = 0; c < columns; c++) { const [, loud, kick, high] = partAt((c * 8) / rate); for (let k = 0; k < 33; k++) bytes[2 * steps + c * 33 + k] = 255 * (k === 32 ? loud : k < 8 ? 0.2 + 0.7 * kick : k > 20 ? high * 0.8 : 0.3 + 0.4 * loud); }
  return out;
}

export function createMock(dispatch) {
  const saved = {}, song = typeof location !== 'undefined' && new URLSearchParams(location.search).has('song');
  let doc = 'null', count = 0, lastBeat = -1, playing = true, from = 0, since = performance.now();
  const at = () => (from + (playing ? (performance.now() - since) / 1000 : 0)) % LENGTH;
  const tellTrack = () => dispatch('track', { track: { name: song ? 'Demo song.wav' : '', length: LENGTH, playing, peaks: Array.from({ length: 1200 }, (_, i) => partAt((i / 1200) * LENGTH)[1] * (70 + 30 * (((i * 7919) % 13) / 13))) } });
  setInterval(() => {
    const t = at(), beat = (t * BPM) / 60, phase = beat % 1, on = playing ? 1 : 0;
    if (Math.floor(beat) !== lastBeat) { lastBeat = Math.floor(beat); count += on; }
    const k = Math.exp(-phase * 6) * on, hat = Math.exp(-((beat * 2) % 1) * 9) * on, pad = (0.5 + 0.3 * Math.sin(t * 0.7)) * on;
    dispatch('frame', {
      t,
      a: [k * 0.9, pad, (0.4 + 0.3 * Math.sin(t * 1.9)) * on, hat * 0.8, k, count, (0.55 + 0.35 * k) * on, (0.6 + 0.4 * k) * on, 0.8, 0.3],
      s: Array.from({ length: 64 }, (_, i) => 255 * Math.max(0, (i < 14 ? k : pad) * (0.9 - i / 90) * (0.6 + 0.4 * Math.sin(i * 1.7 + t * 5)))),
      d: Array.from({ length: 128 }, (_, i) => 127 + 60 * pad * Math.sin(i * 0.31 + t * 13) * Math.cos(i * 0.05)),
      w: Array.from({ length: 128 }, (_, i) => 127 + 90 * k * Math.sin(i * 0.2 + t * 20) + 25 * on * Math.sin(i * 0.9 + t * 9)),
    });
  }, 16);
  return {
    receive(type, data) {
      if (type === 'ready') {
        dispatch('hello', { standalone: true, computerAudio: true, spout: true, version: 'dev', ffmpeg: '', outputDir: '(browser preview)' });
        tellTrack();
      } else if (type === 'seek') { from = Math.max(0, Math.min(LENGTH - 0.1, data.to)); since = performance.now(); } else if (type === 'play') { from = at(); since = performance.now(); playing = !playing; tellTrack(); }
    },
    async api(path, body) {
      if (path === 'library') { if (body) saved.library = body; const text = saved.library ?? 'null'; return { text: async () => text, json: async () => JSON.parse(text) }; }
      if (path === 'analysis') return { arrayBuffer: async () => (song ? analysis() : new ArrayBuffer(0)) };
      if (path === 'document' && body !== undefined) doc = body;
      return { json: async () => JSON.parse(doc), text: async () => doc, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  };
}
