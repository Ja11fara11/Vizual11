/** Which stretch of the song a video shows. No clock and no window, so the tests can run it. */
import { partsOf } from './songmap.js';

const best = new WeakMap(), clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** Where a song is at its best: its strongest drop, or else its fullest part. */
export function highlight(map) {
  if (!best.has(map)) {
    const parts = partsOf(map), drops = parts.filter((p) => p.label === 'Drop'), score = (p) => p.energy + 0.6 * Math.max(0, p.jump) + 0.15 * Math.min(1, (p.end - p.t) / 20);
    best.set(map, (drops.length ? drops : parts).reduce((a, b) => (score(b) > score(a) + 1e-6 ? b : a)));
  }
  return best.get(map);
}

/** What can be made of a song: [value, text]. "s30" is 30 seconds, "b4" a loop of 4 bars, and all loops come last. `loop` says how long a loop may be, for places that take nothing else. */
export function cutsFor({ length, map, part, loop }) {
  const bars = map ? [1, 2, 4, 8, 16].map((n) => [n, (n * 240) / map.bpm]).filter(([, s]) => s < length && (!loop || (s > loop.least - 0.02 && s < loop.most + 0.02))) : [];
  const loops = bars.map(([n, s]) => [`b${n}`, `${n === 1 ? '1 bar' : `${n} bars`}, ${s.toFixed(1)} s`]);
  if (loop) return loops.length ? loops : [['s6', '6 seconds']];                      // no beat was heard
  return [['whole', `Whole song (${clock(length)})`], ...[60, 30, 15].filter((s) => s < length).map((s) => [`s${s}`, `${s} seconds`]), ...(part ? [['part', `This part (${clock(part.end - part.t)})`]] : []), ...loops];
}
/** The one that was asked for, or else the closest to what fits here. */
export function cutOf(wanted, cuts, { map, loop }) {
  if (cuts.some(([v]) => v === wanted)) return wanted;
  if (!loop || !map) return cuts[0][0];
  const off = ([v]) => Math.abs(Math.log((Number(v.slice(1)) * 240) / map.bpm / loop.want));
  return cuts.reduce((a, b) => (off(b) < off(a) ? b : a))[0];
}

/** The stretch itself, in seconds: { start, length, frames, loop, lead }. `lead` is drawn before the start and not kept, so that trails and echoes are there already.
    Loops begin with a bar and last whole bars. `from` is 'here', at the playhead, or 'drop'. */
export function spanOf(cut, from, { length, map, part, position = 0, fps, loops = false }) {
  const whole = { start: 0, length: 0, frames: Math.round(length * fps), loop: false, lead: 0 }, clamp = (v) => Math.min(Math.max(0, length - seconds), Math.max(0, v));
  let seconds = 0, start = 0;
  if (cut === 'part' && part) {
    seconds = Math.min(length, part.end) - part.t;
    return { start: part.t, length: seconds, frames: Math.round(seconds * fps), loop: false, lead: Math.min(1, part.t) };
  }
  const n = Number(String(cut).slice(1)), bars = cut[0] === 'b';
  if (!(n > 0) || (bars && !map)) return whole;
  const barAt = (t, round) => map.downbeat + 4 * Math.max(0, round((map.beatAt(t) - map.downbeat) / 4)), top = from === 'drop' && map ? highlight(map).t : null;
  if (bars) {
    let beat = barAt(top ?? position, (x) => Math.floor(x + 0.03));
    while (beat - 4 >= map.downbeat && map.timeAt(beat + 4 * n) > length + 0.01) beat -= 4;
    start = Math.max(0, map.timeAt(beat)); seconds = Math.min(length, map.timeAt(beat + 4 * n)) - start;
  } else {
    seconds = Math.min(n, length);
    start = clamp(top === null ? position : map.timeAt(barAt(top - 0.25 * n, Math.round)));          // the drop comes when a quarter is over
  }
  const frames = Math.max(1, Math.round(seconds * fps)), loop = bars || loops;
  seconds = frames / fps;
  start = clamp(start);
  return { start, length: seconds, frames, loop, lead: loop ? 2 : Math.min(1, start) };
}
