/** Half a minute of music made on the spot, to look around with when no song is at hand. Always the same, as a WAV file. */
const RATE = 44100, BPM = 124, BARS = 16;

export function testBeat() {
  const beat = 60 / BPM, n = Math.round(BARS * 4 * beat * RATE), left = new Float32Array(n), right = new Float32Array(n);
  let seed = 7;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) / 2 ** 31);
  const add = (at, length, wave, pan = 0) => {
    const from = Math.round(at * RATE), to = Math.min(n, from + Math.round(length * RATE)), l = Math.min(1, 1 - pan), r = Math.min(1, 1 + pan);
    for (let i = from; i < to; i++) { const t = (i - from) / RATE, v = wave(t) * Math.min(1, (length - t) * 200); left[i] += v * l; right[i] += v * r; }
  };
  const tone = (f) => { const w = 2 * Math.PI * f; return (t) => Math.sin(w * t); };

  const kick = (t) => Math.sin(2 * Math.PI * (47 * t + (130 / 30) * (1 - Math.exp(-30 * t)))) * Math.exp(-6.5 * t) * 0.85;
  const hiss = (decay, level) => { let a = 0, b = 0; return (t) => { const x = noise(), y = x - 2 * a + b; b = a; a = x; return y * Math.exp(-decay * t) * level; }; };
  const clap = () => { let y = 0, z = 0; return (t) => { y += 0.32 * (noise() - y); z += 0.05 * (y - z); return (y - z) * (Math.exp(-17 * t) + (t < 0.024 ? 0.6 * Math.exp(-((t * 120) % 1) * 4) : 0)) * 0.95; }; };
  const bass = (f) => { const a = tone(f), b = tone(f * 2), c = tone(f * 3); return (t) => (a(t) + 0.45 * Math.exp(-9 * t) * b(t) + 0.25 * Math.exp(-14 * t) * c(t)) * Math.min(1, t * 150) * Math.exp(-3 * t) * 0.42; };
  const chord = (notes, level, decay) => { const all = notes.flatMap((f) => [tone(f * 0.997), tone(f * 1.003), tone(f * 2)]); return (t) => all.reduce((s, w, i) => s + w(t) * (i % 3 === 2 ? 0.45 * Math.exp(-5 * t) : 0.5), 0) * Math.min(1, t * 60) * Math.exp(-decay * t) * level; };

  const roots = [55, 55, 43.65, 49], chords = [[220, 261.6, 329.6], [220, 261.6, 392], [174.6, 220, 261.6], [196, 246.9, 293.7]], groove = [2, 3, 6, 7, 10, 11, 14, 15];
  for (let bar = 0; bar < BARS; bar++) {
    const at = bar * 4 * beat, pause = bar === 8 || bar === 9, full = bar >= 10, step = beat / 4, c = bar % 4;
    for (let b = 0; b < 4; b++) {
      if (!pause) add(at + b * beat, 0.5, kick);
      if (!pause && b % 2 && bar >= 4) add(at + b * beat, 0.3, clap(), 0.1);
      if (!pause || bar === 9) add(at + (b + 0.5) * beat, 0.09, hiss(38, 0.16), -0.2);
      if (full) add(at + (b + 0.25) * beat, 0.04, hiss(90, 0.08), 0.35);
    }
    if (bar >= 4 && !pause) for (const s of groove) add(at + s * step, step * 0.95, bass(roots[c] * (s === 15 ? 2 : 1)));
    if (pause) add(at, 4 * beat, chord(chords[c], 0.17, 0.35)); else if (full) for (const s of [0, 3, 6, 11]) add(at + s * step, 0.45, chord(chords[c], 0.22, 6), s % 2 ? 0.25 : -0.25);
  }
  let rise = 0;
  add(8 * 4 * beat, 8 * beat, (t) => { const u = t / (8 * beat); rise += (0.03 + 0.5 * u * u) * (noise() - rise); return rise * u * u * 0.3; });

  const bytes = new DataView(new ArrayBuffer(44 + n * 4)), word = (i, s) => { for (let k = 0; k < s.length; k++) bytes.setUint8(i + k, s.charCodeAt(k)); };
  word(0, 'RIFF'); bytes.setUint32(4, 36 + n * 4, true); word(8, 'WAVEfmt '); bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 2, true);
  bytes.setUint32(24, RATE, true); bytes.setUint32(28, RATE * 4, true); bytes.setUint16(32, 4, true); bytes.setUint16(34, 16, true); word(36, 'data'); bytes.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { bytes.setInt16(44 + i * 4, Math.tanh(left[i]) * 32000, true); bytes.setInt16(46 + i * 4, Math.tanh(right[i]) * 32000, true); }
  return bytes.buffer;
}
