// The parts of the interface that need no window: node --test tests/ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { analysis } from '../../ui/src/mock.js';
import { mapSong, partsOf, read, regrid } from '../../ui/src/songmap.js';
import { cutOf, cutsFor, highlight, spanOf } from '../../ui/src/cuts.js';
import { direct, energyCurve } from '../../ui/src/director.js';
import { GIF, TARGETS, nearestRatio, parseRatio, pixels, targetOf } from '../../ui/src/ratio.js';

const BAR = 240 / 126, raw = read(analysis()), map = mapSong(raw), near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not ${b}`);

test('hears the tempo, the first beat and the bars', () => {
  near(map.bpm, 126, 0.01, 'tempo');
  near(map.timeAt(map.downbeat) % BAR, 0, 0.03, 'first bar');
  near(map.timeAt(map.beatAt(77.7)), 77.7, 1e-6, 'there and back');
});

test('finds the parts, without gaps, and the drops', () => {
  for (const pace of ['calm', 'balanced', 'fast']) {
    const parts = partsOf(map, pace);
    assert.equal(parts[0].t, 0);
    assert.equal(parts.at(-1).end, map.length);
    parts.slice(1).forEach((p, i) => assert.equal(p.t, parts[i].end));
  }
  const drops = partsOf(map).filter((p) => p.label === 'Drop').map((p) => Math.round(p.t / BAR));
  assert.ok(drops.includes(16) && drops.includes(48), `drops at bars ${drops}`);
  near(highlight(map).t, 48 * BAR, 0.1, 'the best part');
});

test('a tempo set by hand stays put', () => {
  const grid = regrid(100, 3.3), own = mapSong(raw, grid);
  assert.equal(own.bpm, 100);
  near(((own.timeAt(own.downbeat) - 3.3) / 2.4) % 1, 0, 1e-6, 'a bar at the chosen place');
});

test('loops are whole bars and whole frames, and lie inside the song', () => {
  for (const fps of [20, 24, 25, 30, 60]) for (const n of [1, 2, 4, 8, 16]) for (const from of ['here', 'drop']) for (const position of [0, 12.3, 91.5, 179]) {
    const s = spanOf(`b${n}`, from, { length: map.length, map, position, fps });
    assert.ok(s.loop && s.lead > 0);
    near(s.length, n * BAR, 0.5 / fps + 1e-6, `${n} bars at ${fps}`);
    near(s.length * fps, s.frames, 1e-6, 'whole frames');
    assert.ok(s.start >= 0 && s.start + s.length <= map.length + 0.001);
    near(((s.start / BAR + 0.5) % 1) - 0.5, 0, 0.02, 'starts with a bar');
  }
});

test('clips put the drop a quarter in, or start at the playhead', () => {
  const at = { length: map.length, map, position: 40, fps: 30 }, drop = highlight(map).t;
  for (const n of [15, 30, 60]) { const s = spanOf(`s${n}`, 'drop', at); near(s.start + n / 4, drop, BAR, 'the drop'); assert.equal(s.length, n); }
  assert.equal(spanOf('s30', 'here', at).start, 40);
  assert.equal(spanOf('s30', 'here', { ...at, position: 170 }).start, map.length - 30);
  assert.deepEqual(spanOf('whole', 'drop', at), { start: 0, length: 0, frames: Math.round(map.length * 30), loop: false, lead: 0 });
  assert.equal(spanOf('part', 'here', { ...at, part: { t: 20, end: 35 } }).length, 15);
});

test('places that take only loops get loops that fit', () => {
  const canvas = TARGETS.find((t) => t.id === 'canvas').loop;
  for (const bpm of [60, 74, 90, 126, 140, 174, 200]) {
    const own = mapSong(raw, regrid(bpm, 0)), cuts = cutsFor({ length: own.length, map: own, loop: canvas }), cut = cutOf('whole', cuts, { map: own, loop: canvas }), { length } = spanOf(cut, 'drop', { length: own.length, map: own, fps: 30 });
    assert.ok(length > 2.95 && length < 8.05, `${bpm} BPM: ${length} s`);
  }
  assert.equal(cutOf('s60', cutsFor({ length: 180, map, loop: GIF.loop }), { map, loop: GIF.loop }), 'b2');
  assert.deepEqual(cutsFor({ length: 180, map: null, loop: canvas }).map(([v]) => v), ['s6']);        // no beat heard
  assert.equal(spanOf('s6', 'here', { length: 180, map: null, position: 5, fps: 30, loops: true }).loop, true);
});

test('every shape has a size the encoders take', () => {
  for (const size of [320, 480, 608, 720, 1080, 1440, 2160]) for (const ratio of ['16:9', '9:16', '1:1', '4:5', '21:9', '2:1', '4:3', '3:4', '237:100', '1:9']) {
    const { width, height } = pixels(size, ratio);
    assert.equal(width % 4, 0); assert.equal(height % 2, 0);
    assert.ok(width <= 4096 && height <= 4096);
    near(width / height / parseRatio(ratio), 1, 0.02, `${ratio} at ${size}`);
  }
  assert.deepEqual(pixels(608, '9:16'), { width: 608, height: 1080 });
  assert.equal(nearestRatio(1.78), '16:9');
  for (const t of TARGETS) assert.equal(targetOf({ framing: true, ...t.set }), t);
});

test('the director gives every part a look and never the same one twice in a row', () => {
  const pool = Array.from({ length: 12 }, (_, i) => ({ name: `Look ${i}`, params: { scene: i % 5, intensity: i / 12, speed: 0.5 + i / 12 } })), parts = partsOf(map, 'fast');
  for (let seed = 1; seed < 20; seed++) {
    const cues = direct(parts, pool, { seed, relative: (l) => ({ ...l, name: `${l.name} again` }) });
    assert.equal(cues.length, parts.length);
    cues.slice(1).forEach((c, i) => assert.notEqual(c.look.name, cues[i].look.name));
    assert.deepEqual(cues, direct(parts, pool, { seed, relative: (l) => ({ ...l, name: `${l.name} again` }) }));      // the same dice, the same film
    const curve = energyCurve(cues);
    curve.slice(1).forEach(([t], i) => assert.ok(t >= curve[i][0]));
  }
});
