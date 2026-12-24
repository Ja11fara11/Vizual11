// Stand-in for the C++ side: a synthetic beat, used by `npm run dev` and by the website.
export function createMock(dispatch) {
  const saved = {};
  let doc = 'null', count = 0, lastBeat = -1;
  const t0 = performance.now();
  setInterval(() => {
    const t = (performance.now() - t0) / 1000, beat = t * 2.1, phase = beat % 1;
    if (Math.floor(beat) !== lastBeat) { lastBeat = Math.floor(beat); count++; }
    const k = Math.exp(-phase * 6), hat = Math.exp(-((beat * 2) % 1) * 9), pad = 0.5 + 0.3 * Math.sin(t * 0.7);
    dispatch('frame', {
      t: t % 180,
      a: [k * 0.9, pad, 0.4 + 0.3 * Math.sin(t * 1.9), hat * 0.8, k, count, 0.55 + 0.35 * k, 0.6 + 0.4 * k, 0.8, 0.3],
      s: Array.from({ length: 64 }, (_, i) => 255 * Math.max(0, (i < 14 ? k : pad) * (0.9 - i / 90) * (0.6 + 0.4 * Math.sin(i * 1.7 + t * 5)))),
      d: Array.from({ length: 128 }, (_, i) => 127 + 60 * pad * Math.sin(i * 0.31 + t * 13) * Math.cos(i * 0.05)),
      w: Array.from({ length: 128 }, (_, i) => 127 + 90 * k * Math.sin(i * 0.2 + t * 20) + 25 * Math.sin(i * 0.9 + t * 9)),
    });
  }, 16);
  return {
    receive(type) {
      if (type === 'ready') {
        dispatch('hello', { standalone: true, computerAudio: true, spout: true, version: 'dev', ffmpeg: '', outputDir: '(browser preview)' });
        dispatch('track', { track: { name: new URLSearchParams(location.search).has('song') ? 'Demo song.wav' : '', length: 180, playing: true, peaks: Array.from({ length: 1200 }, (_, i) => 40 + 40 * Math.sin(i / 40) ** 2 + 20 * ((i * 7919) % 13) / 13) } });
      }
    },
    async api(path, body) {
      if (path === 'library') { if (body) saved.library = body; const text = saved.library ?? 'null'; return { text: async () => text, json: async () => JSON.parse(text) }; }
      if (path === 'document' && body !== undefined) doc = body;
      return { json: async () => JSON.parse(doc), text: async () => doc, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  };
}
