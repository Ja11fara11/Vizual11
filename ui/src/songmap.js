/** Finds the beat, the bars and the parts of a song in what plugin/Source/SongMap.cpp heard.
    No clock, no window, no chance: the same song always gives the same map. */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;

export function read(buffer) {
  if (buffer.byteLength < 16) return null;
  const [rate, steps, columns, width] = new Float32Array(buffer, 0, 4), bytes = new Uint8Array(buffer, 16);
  return { rate, length: steps / rate, all: bytes.subarray(0, steps), low: bytes.subarray(steps, 2 * steps), levels: bytes.subarray(2 * steps), columns, width, columnRate: rate / 8 };
}

/** What stands out from the half second around it. Low sounds count twice, because that is where the beat is. */
function beginnings({ all, low, rate }) {
  const n = all.length, out = new Float32Array(n), r = Math.round(rate * 0.25);
  for (const [curve, weight] of [[all, 0.5], [low, 1]]) {
    const part = new Float32Array(n);
    let sum = 0, power = 0;
    for (let i = 0; i < Math.min(r, n); i++) sum += curve[i];
    for (let i = 0; i < n; i++) {
      if (i + r < n) sum += curve[i + r];
      if (i - r - 1 >= 0) sum -= curve[i - r - 1];
      part[i] = Math.max(0, curve[i] - sum / (Math.min(n, i + r + 1) - Math.max(0, i - r)));
      power += part[i] ** 2;
    }
    const k = weight / Math.max(1e-6, Math.sqrt(power / n));
    for (let i = 0; i < n; i++) out[i] += part[i] * k;
  }
  return out;
}

/** How much the curve is like itself, `lag` steps later. */
function likeness(o, lag) {
  const a = Math.floor(lag), f = lag - a, n = o.length - a - 1;
  if (n < 1) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += o[i] * (o[i + a] * (1 - f) + o[i + a + 1] * f);
  return sum / n;
}

/** Steps from beat to beat, found roughly first and then over ever longer stretches. */
function beatLength(o, rate) {
  const longest = Math.ceil((rate * 60) / 62 * 8) + 2, acf = new Float32Array(longest);
  for (let lag = 8; lag < longest; lag++) acf[lag] = likeness(o, lag);
  const read1 = (x) => { const i = Math.floor(x); return acf[i] + (acf[i + 1] - acf[i]) * (x - i); };
  let best = 0, L = (rate * 60) / 120;
  for (let bpm = 64; bpm <= 192; bpm *= 1.003) {
    const lag = (rate * 60) / bpm;
    let s = 0;
    for (let k = 1; k <= 8; k++) s += read1(lag * k) / Math.sqrt(k);
    s *= Math.exp(-0.5 * (Math.log2(bpm / 126) / 0.55) ** 2);
    if (s > best) { best = s; L = lag; }
  }
  const first = likeness(o, L);
  for (const k of [2, 4, 8, 16, 32, 64, 128]) {
    if (k * L > o.length * 0.6) break;
    const centre = Math.round(k * L);
    let top = 0, where = 0;
    for (let lag = centre - 2; lag <= centre + 2; lag++) { const v = likeness(o, lag); if (v > top) { top = v; where = lag; } }
    if (top < first * 0.4) break;                                            // the tempo drifts: longer stretches no longer agree
    const a = likeness(o, where - 1), c = likeness(o, where + 1), bend = a - 2 * top + c;
    L = (where + (bend < 0 ? clamp((0.5 * (a - c)) / bend, -0.5, 0.5) : 0)) / k;
  }
  return L;
}

/** Where in the beat things begin, in steps, and how clearly. */
function phaseOf(o, L, from = 0, to = o.length) {
  const bins = 96, fold = new Float32Array(bins);
  for (let i = from; i < to; i++) { const p = ((i / L) % 1) * bins, a = Math.floor(p), f = p - a; fold[a % bins] += o[i] * (1 - f); fold[(a + 1) % bins] += o[i] * f; }
  const soft = fold.map((_, i) => { let s = 0; for (let k = -4; k <= 4; k++) s += fold[(i + k + bins) % bins] * (5 - Math.abs(k)); return s; });
  let top = 0;
  soft.forEach((v, i) => { if (v > soft[top]) top = i; });
  const a = soft[(top + bins - 1) % bins], b = soft[top], c = soft[(top + 1) % bins], bend = a - 2 * b + c;
  return { phase: ((top + (bend < 0 ? (0.5 * (a - c)) / bend : 0)) / bins) * L, clear: b / Math.max(1e-6, mean([...soft])) };
}

/** Beats one by one, for music that speeds up and slows down: each is as strong as possible and as regular as possible. */
function follow(o, L) {
  const n = o.length, score = new Float32Array(n), from = new Int32Array(n).fill(-1), tight = 60;
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let j = Math.max(0, Math.round(i - L * 1.7)); j <= i - L * 0.6; j++) { const s = score[j] - tight * Math.log((i - j) / L) ** 2; if (s > best) { best = s; from[i] = j; } }
    score[i] = o[i] + best;
  }
  let i = n - 1;
  for (let j = Math.max(0, Math.floor(n - L * 2)); j < n; j++) if (score[j] > score[i]) i = j;
  const out = [];
  for (; i >= 0; i = from[i]) out.push(i);
  return out.reverse();
}

/** The beat grid: { bpm, first, beatAt(t), timeAt(beat), steady }. `own` is a tempo and first beat set by hand. */
export function gridOf(raw, own) {
  const { rate, length } = raw, o = beginnings(raw);
  const steady = (bpm, first) => ({ bpm, first, steady: true, beatAt: (t) => ((t - first) * bpm) / 60, timeAt: (b) => first + (b * 60) / bpm });
  if (own) return steady(own.bpm, own.first);
  let L = beatLength(o, rate);
  // Do all parts of the song agree on where the beat is?
  const parts = 10, seen = Array.from({ length: parts }, (_, i) => ({ i, ...phaseOf(o, L, Math.floor((o.length * i) / parts), Math.floor((o.length * (i + 1)) / parts)) })), whole = phaseOf(o, L), clear = seen.filter((s) => s.clear > 1.8);
  const off = (p) => { const d = (((p - whole.phase) / L) % 1 + 1.5) % 1 - 0.5; return Math.abs(d); };
  const agree = clear.length ? clear.filter((s) => off(s.phase) < 0.12 || Math.abs(off(s.phase) - 0.5) < 0.1).length / clear.length : 0;
  if (whole.clear > 1.6 && agree > 0.7) {
    let bpm = (60 * rate) / L;
    const round = Math.round(bpm);                                             // most music made on a computer has a whole number
    if (Math.abs(bpm - round) < 0.06 && phaseOf(o, (60 * rate) / round).clear > whole.clear * 0.985) { bpm = round; L = (60 * rate) / round; }
    const first = phaseOf(o, L).phase / rate, beat = 60 / bpm;
    return steady(bpm, first % beat);
  }
  const beats = follow(o, L).map((i) => i / rate);
  if (beats.length < 8) return steady((60 * rate) / L, 0);
  while (beats[0] > L / rate) beats.unshift(beats[0] - L / rate);
  while (beats.at(-1) < length) beats.push(beats.at(-1) + L / rate);
  const beatAt = (t) => { let a = 0, b = beats.length - 1; if (t <= beats[0]) return ((t - beats[0]) * rate) / L; if (t >= beats[b]) return b + ((t - beats[b]) * rate) / L; while (b - a > 1) { const m = (a + b) >> 1; if (beats[m] <= t) a = m; else b = m; } return a + (t - beats[a]) / (beats[a + 1] - beats[a]); };
  const timeAt = (x) => { const i = Math.floor(x); return i < 0 ? beats[0] + (x * L) / rate : i >= beats.length - 1 ? beats.at(-1) + ((x - beats.length + 1) * L) / rate : beats[i] + (beats[i + 1] - beats[i]) * (x - i); };
  return { bpm: (60 * rate) / L, first: beats[0], steady: false, beatAt, timeAt };
}

/** A grid with another tempo, as a correction by hand. `one` is a moment that begins a bar. */
export function regrid(bpm, one) {
  const beat = 60 / bpm, first = one - Math.floor(one / beat) * beat;
  return { bpm, first, bar: Math.round((one - first) / beat) % 4 };
}

/** How the song sounds from one beat to the next: every band, the loudness, and whether there is a kick. */
function beatsOf(raw, grid) {
  const { levels, columns, width, columnRate, low, rate, length } = raw, count = Math.max(1, Math.floor(grid.beatAt(length))), out = [];
  for (let b = 0; b < count; b++) {
    const t = grid.timeAt(b), a = clamp(Math.round(t * columnRate), 0, columns - 1), z = clamp(Math.round(grid.timeAt(b + 1) * columnRate), a + 1, columns), v = new Float32Array(width + 1);
    for (let c = a; c < z; c++) for (let k = 0; k < width; k++) v[k] += levels[c * width + k] / 255;
    for (let k = 0; k < width; k++) v[k] /= Math.max(1, z - a);
    let hit = 0;
    for (let i = Math.max(0, Math.round(t * rate) - 3); i <= Math.min(low.length - 1, Math.round(t * rate) + 3); i++) hit = Math.max(hit, low[i]);
    v[width] = hit / 255;
    out.push(v);
  }
  return out;
}
const average = (list, a, b) => { const out = new Float32Array(list[0].length); a = Math.max(0, a); b = Math.min(list.length, b); for (let i = a; i < b; i++) for (let k = 0; k < out.length; k++) out[k] += list[i][k]; for (let k = 0; k < out.length; k++) out[k] /= Math.max(1, b - a); return out; };
const apart = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += (a[k] - b[k]) ** 2; return Math.sqrt(s / a.length); };
/** How different the `r` before are from the `r` after, everywhere. */
const changes = (list, r) => list.map((_, i) => (i < 1 || i >= list.length - 1 ? 0 : apart(average(list, i - r, i), average(list, i, i + r)) * Math.sqrt(Math.min(i, list.length - i, r) / r)));
/** Which of `m` positions the big changes like best. */
function favourite(list, m, start = 0, bonus = 0) {
  const s = new Array(m).fill(0);
  list.forEach((v, i) => { if (v >= (list[i - 1] ?? 0) && v >= (list[i + 1] ?? 0)) s[(i + m) % m] += v * v; });
  s[start % m] += bonus * Math.max(...s);
  return s.indexOf(Math.max(...s));
}

export const PACES = { fast: { least: 4, most: 8, cost: 1.1 }, balanced: { least: 8, most: 16, cost: 2.2 }, calm: { least: 16, most: 32, cost: 4 } };

/** Everything that is known about the song. */
export function mapSong(raw, own) {
  const grid = gridOf(raw, own), beats = beatsOf(raw, grid);
  // The first beat that can be heard is usually a one.
  const loud = beats.map((v) => v[raw.width - 1]), start = Math.max(0, loud.findIndex((v) => v > 0.35 * Math.max(...loud)));
  const downbeat = own?.bar ?? favourite(changes(beats, 8), 4, start, 0.5), bars = [];
  for (let b = downbeat; b + 4 <= beats.length; b += 4) bars.push(average(beats, b, b + 4));
  if (!bars.length) bars.push(average(beats, 0, beats.length));
  const width = bars[0].length, spread = Array.from({ length: width }, (_, k) => { const m = mean(bars.map((b) => b[k])); return { m, d: Math.sqrt(mean(bars.map((b) => (b[k] - m) ** 2))) }; }), even = mean(spread.map((s) => s.d));
  const plain = bars.map((b) => b.map((v, k) => ((v - spread[k].m) / (0.6 * spread[k].d + 0.6 * even + 1e-4)) * (k >= width - 2 ? 2.2 : 1)));      // loudness and kick say more than any one band
  const news = changes(plain, 4), phrase = favourite(news, 4, 0, 0.35);
  // Energy: how loud, how bright, how much of a kick, against the rest of the song.
  const scale = (f) => { const v = bars.map(f), s = [...v].sort((a, b) => a - b), lo = at(s, 0.04), hi = at(s, 0.92); return v.map((x) => clamp((x - lo) / Math.max(0.04, hi - lo))); };
  const level = scale((b) => b[width - 2]), bright = scale((b) => mean([...b.subarray(20, 32)])), kick = scale((b) => b[width - 1]), energy = level.map((v, i) => 0.4 * v + 0.25 * bright[i] + 0.35 * kick[i]);
  const barTime = (i) => (i <= 0 ? 0 : Math.min(raw.length, grid.timeAt(downbeat + i * 4)));
  return { length: raw.length, bpm: grid.bpm, first: grid.first, steady: grid.steady, beatAt: grid.beatAt, timeAt: grid.timeAt, downbeat, phrase, bars: plain, energy, kick, level, news, barTime };
}

/** Cuts the song where it changes: whole phrases if they fit, never shorter than the pace allows. */
export function partsOf(map, pace = 'balanced') {
  const { bars, phrase, energy, kick, barTime, news } = map, n = bars.length, { least, most, cost } = PACES[pace], dims = bars[0].length;
  const sums = [new Float64Array(dims)], squares = [0];
  for (const b of bars) { const s = sums.at(-1).slice(); let q = squares.at(-1); for (let k = 0; k < dims; k++) { s[k] += b[k]; q += b[k] ** 2; } sums.push(s); squares.push(q); }
  const uneven = (a, b) => { let s = squares[b] - squares[a]; for (let k = 0; k < dims; k++) s -= (sums[b][k] - sums[a][k]) ** 2 / (b - a); return Math.max(0, s); };
  const usual = uneven(0, n) / n, top = Math.max(1e-6, ...news), price = (i) => { const off = ((i - phrase) % 4 + 4) % 4; return usual * cost * ((off === 0 ? 1 : off === 2 ? 2.2 : 3.4) - 0.9 * (news[i] ?? 0) / top + (((i - phrase) % 8 + 8) % 8 === 4 ? 0.3 : 0)); };
  const best = new Float64Array(n + 1).fill(Infinity), from = new Int32Array(n + 1);
  best[0] = 0;
  for (let b = 1; b <= n; b++) for (let a = Math.max(0, b - most * 2); a < b; a++) {
    const size = b - a, edge = a === 0 || b === n;
    if (size < (edge ? Math.min(2, least) : least)) continue;
    const s = best[a] + uneven(a, b) + (a ? price(a) : 0) + (size > most ? usual * cost * 1.4 * ((size - most) / most) : 0);
    if (s < best[b]) { best[b] = s; from[b] = a; }
  }
  let cuts = [];
  if (Number.isFinite(best[n])) for (let b = n; b > 0; b = from[b]) cuts.unshift([from[b], b]); else cuts = [[0, n]];

  const middle = cuts.map(([a, b]) => average(bars, a, b)), kinds = [];
  const parts = cuts.map(([a, b], i) => {
    // Parts that sound alike belong together.
    let kind = -1, near = 0.62;
    kinds.forEach((k, j) => { const d = apart(k, middle[i]); if (d < near) { near = d; kind = j; } });
    if (kind < 0) { kind = kinds.length; kinds.push(middle[i]); }
    return { from: a, to: b, t: barTime(a), end: b === n ? map.length : barTime(b), kind, energy: mean(energy.slice(a, b)), kick: mean(kick.slice(a, b)), rise: b - a > 3 ? mean(energy.slice(b - 2, b)) - mean(energy.slice(a, a + 2)) : 0 };
  });
  parts.forEach((p, i) => {
    const before = parts[i - 1], after = parts[i + 1], high = 0.62;
    p.jump = before ? p.energy - before.energy : 0;
    p.label = before && p.energy > high && p.jump > 0.16 ? 'Drop'
      : after && after.energy > high && after.energy - p.energy > 0.16 && (p.rise > 0.06 || p.energy < 0.45) && before ? 'Build'
        : !before && (p.energy < 0.6 || p.kick < 0.5) ? 'Intro' : !after && p.energy < 0.62 ? 'Outro'
          : before && p.energy < 0.45 ? 'Break' : 'Groove';
  });
  return parts;
}
