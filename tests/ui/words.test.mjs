import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clearBefore, fromFile, isTimed, lineAt, parseLines, setTime, stamp, untimedFrom, withoutTimes } from '../../ui/src/lyrics.js';
import { rank, score } from '../../ui/src/find.js';
import { PLACES, SIZE_WORDS, TARGET_WORDS, WORDS } from '../../ui/src/synonyms.js';
import { PALETTES } from '../../ui/src/palettes.js';
import { FILTERS, TRANSITIONS } from '../../ui/src/finish.js';
import { SIZES, TARGETS } from '../../ui/src/ratio.js';
import { meant } from '../../ui/src/dom.js';
import { Listener } from '../../ui/src/listener.js';

test('reads .lrc files, with several times per line and an offset', () => {
  const text = fromFile('\uFEFF[ar:Somebody]\r\n[offset:+500]\r\n[00:10.50]First\r\n[00:20.00][00:05.00]Twice\r\n[00:30.00]\r\n[00:31.00]<00:31.10>Word <00:31.50>by word');
  assert.equal(text, '[00:04.50] Twice\n[00:10.00] First\n[00:19.50] Twice\n[00:29.50]\n[00:30.50] Word by word');
  assert.ok(isTimed(text));
  assert.deepEqual([0, 4.6, 12, 29.6, 40].map((t) => lineAt(text, t)), [0, 1, 2, 4, 5]);
});

test('reads subtitles and clears the picture between them', () => {
  const text = fromFile('1\n00:00:01,000 --> 00:00:02,000\n<i>Hello</i>\nthere\n\n2\n00:00:05,500 --> 00:00:06,000\nAgain\n');
  assert.equal(text, '[00:01.00] Hello there\n[00:02.00]\n[00:05.50] Again');
});

test('times can be set, moved and taken off', () => {
  let text = 'One\n\nTwo\nThree';
  text = setTime(text, 1, 61.239);
  assert.equal(text, 'One\n\n[01:01.24] Two\nThree');
  assert.deepEqual(parseLines(text).map((l) => l.t), [undefined, 61.24, undefined]);
  assert.equal(setTime(text, 1), 'One\n\nTwo\nThree');
  assert.equal(untimedFrom('[00:01.00] A\n[00:02.00]\n[00:03.00] B', 1), '[00:01.00] A\nB');
  assert.equal(clearBefore('[00:01.00] A\nB', 1, 2), '[00:01.00] A\n[00:02.00]\nB');
  assert.equal(withoutTimes('[00:01.00] A\n[00:02.00]\n[00:03.00] B'), 'A\nB');
  assert.equal(stamp(3599.999), '[60:00.00]');
});

test('finds things by beginnings, middles and lazy typing', () => {
  const items = ['Bloom', 'Shake', 'Logo Rotation', 'Text Rotation', 'Slow Orbit', 'Kick Zoom'].map((name) => ({ key: name, name, kind: '' })), first = (q) => rank(q, items)[0]?.name;
  assert.equal(first('blo'), 'Bloom');
  assert.equal(first('text rot'), 'Text Rotation');
  assert.equal(first('orbit'), 'Slow Orbit');
  assert.equal(first('kzoom') ?? first('zoom'), 'Kick Zoom');
  assert.equal(score('xyz', 'Bloom'), 0);
  assert.equal(rank('', items, ['Shake'])[0].name, 'Shake');
});

const source = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8'), byId = Object.fromEntries(JSON.parse(await source('shared/params.json')).map((d) => [d.id, d]));

test('knows what people call things', () => {
  const items = [...Object.entries(WORDS.control).map(([id, also]) => ({ name: byId[id].name, also })), ...PLACES.map(([name, , , also]) => ({ name, also })), ...Object.values(TARGET_WORDS).map(([name, also]) => ({ name, also }))].map((x) => ({ ...x, key: x.name }));
  const first = (q) => rank(q, items)[0]?.name;
  for (const [asked, name] of [['bigger logo', 'Logo Scale'], ['glow', 'Bloom'], ['Strobe', 'Flash'], ['epilepsy', 'Flash Guard'], ['spotify canvas', 'Export a Spotify Canvas'], ['typeface', 'Font'], ['stems', 'Instruments'], ['microphone', 'Listen to a microphone or mixer'],
    ['how do I make the logo bigger?', 'Logo Scale'], ['colour picker', 'Pick your own colours'], ['color picker', 'Pick your own colours'], ['my picture is too dark', 'Brightness'], ['fps', 'Frame rate']]) assert.equal(first(asked), name, asked);
  assert.equal(rank('qwertz', items).length, 0);
});

test('every word for Find belongs to something that is there', async () => {
  const list = async (path, name) => [...(await source(`ui/src/${path}`)).match(new RegExp(`const ${name} = \\[([^\\]]*)`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const there = {
    control: Object.keys(byId), scene: byId.scene.options, palette: PALETTES.map((p) => p.name), do: [...(await source('ui/src/commands.js')).matchAll(/\{ id: '(\w+)'/g)].map((m) => m[1]),
    picture: [...await list('scenes/photo.js', 'PHOTO_MODES'), ...await list('scenes/photofx.js', 'MORE_MODES')], made: await list('logofx.js', 'MATERIALS'), moves: await list('logofx.js', 'MOTIONS'), filter: FILTERS, transition: TRANSITIONS,
  };
  for (const [kind, words] of Object.entries(WORDS)) for (const [name, said] of Object.entries(words)) { assert.ok(there[kind].includes(name), `${kind}: ${name}`); assert.ok(said.split(', ').every((p) => p && p === p.trim() && p === p.toLowerCase()), `${kind}: ${name}: ${said}`); }
  assert.deepEqual([Object.keys(TARGET_WORDS), Object.keys(SIZE_WORDS)], [TARGETS.map((t) => t.id), SIZES.map(([v]) => String(v))]);
});

test('hears where the music turns', () => {
  const l = new Listener(), audio = { spectrum: new Float32Array(64), rms: 0, kickCount: 0 }, out = [];
  for (let t = 0, i = 0; t < 140; t += 1 / 60, i++) {          // pads, the beat from 20, a break from 60, the drop at 80, hats from 100
    const beat = t * 2.1, k = Math.exp(-(beat % 1) * 6), full = (t > 20 && t < 60) || t > 80, wob = 0.05 * Math.sin(i * 1.3);
    if (full && Math.floor(beat) !== Math.floor(beat - 2.1 / 60)) audio.kickCount++;
    for (let b = 0; b < 64; b++) audio.spectrum[b] = Math.max(0, (b < 14 ? (full ? 0.35 + 0.5 * k : 0.05) : b < 40 ? 0.45 + (full ? 0.1 : 0) : t > 100 ? 0.5 : full ? 0.3 : 0.15) + wob);
    audio.rms = full ? 0.6 + 0.2 * k : 0.35;
    if (l.hear(audio, 1 / 60)) out.push(t);
  }
  for (const [at, late] of [[20, 4], [60, 5], [80, 2]]) assert.ok(out.some((t) => t >= at && t < at + late), `nothing at ${at}: ${out.map((t) => t.toFixed(1))}`);
  assert.ok(out.length < 8, `too often: ${out.map((t) => t.toFixed(1))}`);
});

test('takes keys as they are printed, and by their place where other letters are', () => {
  const as = (key, code) => meant({ key, code });
  assert.deepEqual([as('z', 'KeyY'), as('Y', 'KeyZ'), as('a', 'KeyQ')], ['KeyZ', 'KeyY', 'KeyA']);                   // German, French
  assert.deepEqual([as('/', 'Digit7'), as('/', 'NumpadDivide'), as('/', 'Slash')], ['Slash', 'Slash', 'Slash']);      // German, number pad, American
  assert.deepEqual([as('\u10d6', 'KeyZ'), as('\u044f', 'KeyZ'), as('&', 'Digit1'), as('1', 'Digit1'), as('4', 'Numpad4')], ['KeyZ', 'KeyZ', 'Digit1', 'Digit1', 'Digit4']);
  assert.deepEqual([as(' ', 'Space'), as('Escape', 'Escape'), as('Dead', 'BracketLeft')], ['Space', 'Escape', 'BracketLeft']);
});
