// Filters, effects over the whole picture, transitions, and what belongs to a look and what to a project.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { close, element, load } from './page.mjs';

const table = JSON.parse(await readFile(new URL('../../shared/params.json', import.meta.url), 'utf8'));
let ui;
before(async () => { ui = await load('params', 'looks', 'timeline', 'songmap', 'mock', 'library', 'browser', 'finish', 'wording', 'presets', 'scenes/photo', 'lively', 'director'); });
after(close);

/** The app with a song that has parts, each with a look. */
function start(list = [], doc = {}) {
  const { values, defaults, createLooks, createTimeline, mapSong, read, analysis } = ui, drawn = [], faded = [], said = [], cuts = { n: 0 };
  Object.assign(values, defaults);
  const app = { doc: { songs: {}, cues: list.length ? { 'One.wav': { colours: 'looks', base: null, list } } : {}, lent: {}, mods: {}, text: { lines: '' }, marks: [], palette: null, logoClean: true, ...doc }, track: { name: 'One.wav', length: 180, playing: false }, listening: { to: '' }, exporting: {}, position: 0, live: false };
  app.map = mapSong(read(analysis()));
  const change = (next) => Object.assign(values, next);
  let timeline, along;
  const looks = createLooks(app, { change, document() { timeline?.touched(); }, dissolve: (s) => { if (s) faded.push(s); else cuts.n++; }, logo() {}, prepare() {} });
  timeline = createTimeline(element(), app, { looks, save() {}, toast: (x) => said.push(x), refresh() {}, remap() {}, palette: () => ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#000000'], undo: () => looks.undo(), along: (t) => { along = t; }, glimpse: () => drawn.push(values.scene) }, { change, slot() {} });
  return { app, looks, timeline, values, drawn, faded, said, cuts, get along() { return along; }, to(t, quiet) { app.position = t; timeline.apply(t, quiet); }, set(id, v) { change({ [id]: v }); timeline.touch(id); } };
}

/** Undo puts things back one after the other. */
const settled = () => new Promise((ok) => setTimeout(ok));

test('the table of parameters only grew at its end, and everything new does nothing at first', () => {
  const ids = table.map((d) => d.id), fresh = table.filter((d) => d.since === 5), since = table.map((d) => d.since ?? 1);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(table.slice(-fresh.length).map((d) => d.id), fresh.map((d) => d.id), 'new ones come last');
  assert.equal(ids[ids.length - fresh.length - 1], 'flashGuard');
  assert.equal(Math.max(...since), 5);
  const { defaults } = ui;
  assert.deepEqual(['saturation', 'contrast', 'warmth', 'filmGrain', 'filter', 'whole', 'transition', 'textStyle', 'textWrap'].map((id) => defaults[id]), [1, 1, 0, 0, 0, 0, 0, 0, 0]);
  for (const d of fresh.filter((x) => x.type !== 'float')) assert.deepEqual([d.type, d.min, d.max], ['int', 0, 100], `${d.id}: a list that may grow is never a choice`);
});

test('numbers with names are read, written and typed by name', () => {
  const { byId, format, parse, reach, choicesOf, nameOf } = ui;
  assert.deepEqual([format(byId.filter, 1), format(byId.filter, 99), format(byId.transition, 0), format(byId.whole, 14), format(byId.whole, 43)], ['Noir', 'None', 'Dissolve', 'Tape', 'None']);
  assert.deepEqual([parse(byId.filter, 'sepia'), parse(byId.filter, 'teal'), parse(byId.whole, 'off'), parse(byId.filter, '3'), parse(byId.filter, '90'), parse(byId.filter, 'qq')], [5, 4, 0, 3, ui.FILTERS.length - 1, null]);
  assert.equal(choicesOf(byId.whole).length, ui.OVERALL.size + 1);
  assert.ok(reach(byId.filter) < 0.2 && reach(byId.bloom) === 1);
  assert.equal(nameOf(byId.textStyle, 4), 'Box');
});

test('a look brings its filter, and leaves the words and the transitions of the project alone', () => {
  const s = start();
  Object.assign(s.values, { filter: 3, whole: 14, transition: 2, textStyle: 4, textWrap: 2, saturation: 0.3 });
  const mine = s.looks.compact();
  assert.deepEqual([mine.params.filter, mine.params.whole, mine.params.transition, mine.params.textStyle], [3, 14, undefined, undefined]);
  s.looks.load(ui.PRESETS[0]);
  assert.deepEqual([s.values.filter, s.values.whole, s.values.saturation], [0, 0, 1], 'an old look has none');
  assert.deepEqual([s.values.transition, s.values.textStyle, s.values.textWrap], [2, 4, 2]);
  s.looks.shuffle(); s.looks.diceLook();
  assert.deepEqual([s.values.transition, s.values.textStyle, s.values.textWrap], [2, 4, 2]);
});

test('Shuffle takes a filter now and then, a name it knows, and never goes near the words', () => {
  const s = start();
  Object.assign(s.values, { transition: 2, textStyle: 4, textWrap: 2 });
  ui.library.ui = { ...ui.library.ui, keep: {} };
  const seen = { filter: 0, whole: 0 };
  for (let i = 0; i < 600; i++) { s.looks.shuffle(); for (const id in seen) if (s.values[id]) { seen[id]++; assert.ok(ui.byId[id].names[s.values[id]], `${id} ${s.values[id]}`); } }
  assert.ok(seen.filter > 50 && seen.filter < 190, `${seen.filter}`);
  assert.ok(seen.whole > 15 && seen.whole < 100, `${seen.whole}`);
  assert.deepEqual([s.values.transition, s.values.textStyle, s.values.textWrap], [2, 4, 2]);
  const kin = Array.from({ length: 300 }, (_, i) => ui.relative(ui.PRESETS[i % ui.PRESETS.length], 0.6, i).params);
  assert.ok(kin.some((p) => p.filter) && kin.every((p) => !p.transition && !p.textStyle && !p.textWrap));
  delete ui.library.ui.keep;
});

test('what a preset says no to stays off, and what it does not have it leaves', () => {
  const s = start([], { logoClean: true, marks: [{ id: 'a' }] });
  s.looks.load({ name: 'Mine', params: { scene: 2 }, extras: { logoClean: false, marks: [], media: null, text: { lines: '' } } });
  assert.deepEqual([s.app.doc.logoClean, s.app.doc.marks], [false, [{ id: 'a' }]]);
});

test('parts keep their look when its preset is hidden, renamed or deleted', async () => {
  const { library, lookNamed, wasCalled } = ui;
  Object.assign(library, { presets: [{ name: 'Mine', params: { scene: 7, filter: 1 }, mods: {}, folder: '', thumb: 'x' }], hidden: ['Slow Orbit'] });
  const s = start([{ t: 0, label: 'Intro', fade: 0, look: { name: 'Mine' } }, { t: 60, label: 'Drop', fade: 1, look: { name: 'Slow Orbit' } }, { t: 120, label: 'Outro', fade: 1, look: { name: 'Nobody' } }]), { list } = s.app.doc.cues['One.wav'];
  s.to(1); assert.equal(s.values.scene, 7);
  s.to(61); assert.equal(s.values.scene, 1, 'a hidden preset still has its look');
  s.timeline.renamed('Mine', 'Ours'); library.presets[0].name = 'Ours'; wasCalled('Mine', 'Ours');
  assert.equal(list[0].look.name, 'Ours');
  assert.equal(lookNamed('Mine').params.scene, 7, 'undo may bring the old name back');
  assert.equal(s.timeline.kept(library.presets[0]), 1); library.presets = [];
  s.to(1); assert.deepEqual([s.values.scene, s.values.filter, list[0].look.thumb], [7, 1, undefined]);
  s.to(121); s.to(1); s.to(121);
  assert.equal(s.said.filter((x) => x.includes('Nobody')).length, 1, 'says once that a look is missing');
  library.hidden = [];
});

test('a transition is where the song says, also for somebody who jumps into the middle of it', () => {
  const parts = () => [{ t: 0, label: 'Intro', fade: 0, look: { name: 'a', params: { scene: 2 } } }, { t: 60, label: 'Drop', fade: 2, look: { name: 'b', params: { scene: 7 } } }];
  const s = start(parts());
  s.to(59); s.to(60); s.faded.length = 0;
  s.to(59); s.to(61);
  assert.deepEqual([s.faded, s.drawn], [[], []], 'a dissolve is left out then, as ever');
  const z = start(parts());
  z.values.transition = 1;
  z.to(61);
  assert.deepEqual([z.faded, z.drawn, z.values.scene], [[2], [2], 7], 'the look before is drawn once more');
  assert.ok(Math.abs(z.along - 1) < 1e-9);
  z.to(59); z.to(60);
  assert.deepEqual(z.drawn, [2], 'played through, it is there already');
  const film = start(parts());
  film.values.transition = 1;
  film.to(61, true);
  assert.deepEqual([film.faded, film.drawn, film.along], [[2], [2], z.faded.length ? 1 : 0]);
});

test('a knob that was touched twice leaves the curve between alone', async () => {
  const s = start(), real = performance.now;
  let clock = 1000;
  performance.now = () => clock;
  try {
    s.app.doc.songs['One.wav'] = [{ id: 'bloom', points: [[0, 0.1], [20, 0.9], [40, 0.2], [60, 0.8]] }];
    s.app.doc.timeline = s.app.track.playing = true;
    const { made } = await import('./page.mjs'), all = made.length;
    s.timeline.refresh();
    made.slice(all).find((e) => e.attributes['aria-pressed'] === false).attributes.onclick();
    assert.ok(s.timeline.writing, 'it writes');
    const touch = (t, v) => { s.app.position = t; clock = 1000 + t * 1000; s.set('bloom', v); };
    touch(10, 1); touch(10.2, 1.2); touch(50, 0.5); touch(50.2, 0.6);
    const times = s.app.doc.songs['One.wav'][0].points.map((p) => p[0]);
    assert.deepEqual(times, [0, 10, 10.2, 20, 40, 50, 50.2, 60]);
  } finally { performance.now = real; }
});

test('presets by energy, for a logo or a photo, and as they were last used', () => {
  const { choose, allPresets, lively } = ui, all = allPresets(), names = (o) => choose(all, o).map((p) => p.name);
  const [calm, medium, much] = ['calm', 'medium', 'lively'].map((energy) => names({ energy }));
  assert.equal(calm.length + medium.length + much.length, all.length);
  for (const list of [calm, medium, much]) assert.ok(list.length > all.length / 5, `${list.length}`);
  const up = choose(all, { energy: 'up' }).map(lively);
  assert.deepEqual(up, [...up].sort((a, b) => a - b));
  assert.ok(choose(all, { where: 'photo' }).every((p) => p.params.scene === 4 || p.params.layer === 5));
  assert.ok(choose(all, { where: 'logo' }).every((p) => p.params.scene !== 4));
  assert.deepEqual(names({ where: 'used', used: ['Slow Orbit', 'Gone', 'Hyperspace'] }), ['Slow Orbit', 'Hyperspace']);
  assert.ok(names({ where: 'scene:7' }).length > 1);
});

test('every preset has a number for how lively it is, and only values that exist', () => {
  for (const p of ui.PRESETS) { assert.ok(p.name in ui.LIVELY, p.name); for (const id in p.params) { const d = ui.byId[id]; assert.ok(d && p.params[id] >= d.min && p.params[id] <= d.max, `${p.name}: ${id}`); } }
  assert.deepEqual(Object.keys(ui.LIVELY).sort(), ui.PRESETS.map((p) => p.name).sort());
});

test('cutting keeps what somebody chose for the whole picture, and leaves what a preset brought', async () => {
  const s = start(), lanes = () => Object.fromEntries((s.app.doc.songs['One.wav'] ?? []).filter((l) => l.points.length === 1).map((l) => [l.id, ui.fromUnit(ui.byId[l.id], l.points[0][1])]));
  s.looks.load(ui.PRESETS.find((p) => p.name === 'Silver Screen'));
  s.timeline.cutToSong();
  assert.deepEqual(lanes(), {}, 'the filter of a preset goes with the preset');
  s.looks.undo(); await settled();
  s.set('filter', 4); s.set('saturation', 0.5);
  s.timeline.cutToSong();
  assert.deepEqual(Object.keys(lanes()).sort(), ['filter', 'filterAmount', 'saturation']);
  assert.ok(s.said.at(-1).includes('Filter and Saturation'), s.said.at(-1));
  for (const c of s.timeline.parts) { s.to(c.t + 1); assert.deepEqual([s.values.filter, s.values.saturation], [4, 0.5]); }
  s.app.track.playing = true; s.set('filter', 6); s.to(100); s.to(150);
  assert.equal(s.values.filter, 6, 'it can be changed while the song plays');
  s.looks.undo(); await settled();
  assert.deepEqual([s.app.doc.cues['One.wav'], lanes(), s.values.filter], [undefined, {}, 4], 'one step back');
});

test('a value of one part can be given to all of them, and taken back in one step', async () => {
  const look = (scene, more) => ({ name: '', params: { scene, ...more } }), s = start([{ t: 0, label: 'A', fade: 0, look: look(1, { filter: 2 }) }, { t: 60, label: 'B', fade: 0, look: look(2) }, { t: 120, label: 'C', fade: 0, look: look(7, { filter: 9, filterAmount: 0.3 }) }]), { colour } = ui.HOLDS;
  const seen = () => [1, 61, 121].map((t) => { s.to(t); return [s.values.filter, s.values.filterAmount]; }), own = [[2, 1], [0, 1], [9, 0.3]];
  assert.deepEqual(seen(), own);
  s.to(1); s.timeline.spread(colour);
  assert.ok(s.timeline.holds(colour));
  assert.deepEqual(seen(), [[2, 1], [2, 1], [2, 1]]);
  s.timeline.gather(colour);
  assert.deepEqual([s.timeline.holds(colour), seen()], [false, own]);
  s.looks.undo(); await settled();
  assert.ok(s.timeline.holds(colour));
  s.looks.undo(); await settled();
  assert.deepEqual([s.timeline.holds(colour), seen()], [false, own]);
});

test('a video that begins with a part has nothing to come from, and a look by hand ends what still runs', () => {
  const parts = [{ t: 0, label: 'Intro', fade: 0, look: { name: 'a', params: { scene: 2 } } }, { t: 60, label: 'Drop', fade: 2, look: { name: 'b', params: { scene: 7 } } }];
  for (const transition of [0, 3]) {
    const s = start(structuredClone(parts));
    s.values.transition = transition;
    s.timeline.restart(); s.to(60, true);
    assert.deepEqual([s.faded, s.drawn, s.values.scene], [[], [], 7]);
    s.timeline.restart(); s.to(59, true); s.to(60, true);
    assert.deepEqual(s.faded, [2], 'played through, it goes over');
    const before = s.cuts.n;
    s.looks.load(ui.PRESETS[0]);
    assert.equal(s.cuts.n, before + 1);
  }
});

test('how the words are written comes only with words', () => {
  const s = start();
  Object.assign(s.values, { textStyle: 4, textWrap: 2 });
  assert.deepEqual([s.looks.snapshot().params.textStyle, s.looks.snapshot().params.textSize], [undefined, 1]);
  s.looks.load({ name: 'Mine', params: { scene: 2, textStyle: 0, textWrap: 0 }, extras: { text: { lines: '' } } });
  assert.deepEqual([s.values.textStyle, s.values.textWrap], [4, 2]);
  s.looks.load({ name: 'Title', params: { scene: 2, textStyle: 1, textWrap: 1 }, extras: { text: { lines: 'Hello' } } });
  assert.deepEqual([s.values.textStyle, s.values.textWrap], [1, 1]);
  assert.equal(s.looks.snapshot().params.textStyle, 1);
  assert.equal(ui.relative({ name: '', params: { scene: 2 } }).params.textStyle, undefined, 'a variation for a part leaves places alone');
  assert.equal(ui.relative({ name: '', params: { scene: 2 } }).params.logoX, undefined);
});

test('new colours are not hidden under an old filter, and the effects stay when they are kept', () => {
  const s = start();
  ui.library.ui = { ...ui.library.ui, keep: { logo: true, effects: true } };
  let filtered = 0;
  for (let i = 0; i < 200; i++) { Object.assign(s.values, { filter: 1, saturation: 0, whole: 14, filmGrain: 0.5 }); s.looks.shuffle(); if (s.values.filter) filtered++; assert.deepEqual([s.values.saturation, s.values.whole, s.values.filmGrain], [1, 14, 0.5]); }
  assert.ok(filtered < 70, `${filtered}`);
  ui.library.ui.keep = { colours: true, logo: true, effects: true };
  Object.assign(s.values, { filter: 1, saturation: 0 }); s.looks.shuffle();
  assert.deepEqual([s.values.filter, s.values.saturation], [1, 0]);
  delete ui.library.ui.keep;
});
