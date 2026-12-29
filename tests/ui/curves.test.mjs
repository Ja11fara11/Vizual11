// The timeline and the looks as they are in the app, without a page: a curve borrows a control and has to give it back.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

let server, ui;
const made = [];                                                        // every element, so that buttons can be pressed
const element = () => {
  const el = { attributes: {}, style: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append(...c) { el.children.push(...c); }, replaceChildren(...c) { el.children = c; }, setAttribute(k, v) { el.attributes[k] = v; }, addEventListener() {}, getContext: () => null, querySelector: () => element() };
  made.push(el);
  return el;
};

before(async () => {
  Object.assign(globalThis, { window: globalThis, location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, document: { createElement: element, createElementNS: element, addEventListener() {}, body: element(), documentElement: element() } });
  const { createServer } = await import(pathToFileURL(createRequire(new URL('../../ui/package.json', import.meta.url)).resolve('vite')));
  server = await createServer({ root: fileURLToPath(new URL('../../ui/', import.meta.url)), logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const load = (name) => server.ssrLoadModule(`/src/${name}.js`);
  ui = Object.assign({}, ...await Promise.all(['params', 'looks', 'timeline', 'songmap', 'mock', 'library'].map(load)));
});
after(() => server?.close());
/** Undo is done a moment later. */
const soon = () => new Promise((ok) => { setImmediate(ok); });

/** The app, as far as the timeline knows it. */
function start(doc = {}) {
  const { values, defaults, createLooks, createTimeline, mapSong, read, analysis } = ui;
  Object.assign(values, defaults);
  const app = { doc: { songs: {}, cues: {}, lent: {}, mods: {}, text: { lines: '' }, marks: [], palette: null, ...doc }, track: { name: 'One.wav', length: 180, playing: false }, listening: { to: '' }, exporting: {}, position: 0, get live() { return !!this.listening.to && !this.track.playing; } };
  app.map = mapSong(read(analysis()));
  const change = (next) => Object.assign(values, next);
  let timeline;
  const looks = createLooks(app, { change, document() { if (!looks.byItself) timeline?.touched(); }, dissolve() {}, logo() {}, prepare() {} });
  timeline = createTimeline(element(), app, { looks, save() {}, toast() {}, refresh() {}, remap() {}, palette: () => ['#ffffff', '#ffffff', '#ffffff', '#ffffff', '#000000'], undo: () => looks.undo() }, { change, slot() {} });
  const now = () => timeline.apply(app.position);
  return {
    app, looks, timeline, values, now,
    to(t) { app.position = t; now(); },
    open(name) { app.track = { ...app.track, name, playing: false }; app.position = 0; now(); },
    listen(to) { app.listening = { to }; now(); },
    play(on) { app.track = { ...app.track, playing: on }; now(); },
    set(id, v) { change({ [id]: v }); timeline.touch(id); },
    unlane(name) { const all = made.length; timeline.refresh(); made.slice(all).find((e) => e.attributes['aria-label'] === `Remove the ${name} lane`)?.attributes.onclick(); },
  };
}

test('after a song has faded out, the next one is not black', () => {
  const s = start();
  s.set('fade', 0.7);
  s.set('energy', 0.9);
  s.timeline.cutToSong();
  s.to(179.95);
  assert.ok(s.values.fade < 0.01);
  s.open('Two.wav');
  assert.deepEqual([s.values.fade, s.values.energy], [0.7, 0.9]);
});

test('an app that was closed at the end of a song does not open black', () => {
  const s = start();
  s.timeline.cutToSong();
  s.to(179.95);
  const { doc } = s.app, again = start(structuredClone(doc));           // the project comes back, and with it the values as they were
  again.values.fade = 0;
  again.app.track.name = '';
  again.timeline.opened();
  assert.deepEqual([again.values.fade, again.values.energy, again.app.doc.lent], [1, 0.5, {}]);
});

test('taking a cut back brings every value back, and forward again', async () => {
  const s = start();
  s.set('fade', 0.6);
  const first = { ...s.values };
  s.timeline.cutToSong();
  s.to(1);
  const cut = { ...s.values };
  s.looks.undo();
  await soon();
  assert.deepEqual({ ...s.values }, first);
  s.looks.redo();
  await soon();
  assert.deepEqual({ ...s.values }, cut);
});

test('whatever happens, a control that no curve moves is where the hand left it', async () => {
  let seed = 7;
  const random = Math.random, rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, pick = (a) => a[Math.floor(rnd() * a.length)];
  Math.random = rnd;
  try {
    const s = start(), home = { fade: 1, energy: 0.5 }, free = (id) => s.timeline.rests || !s.timeline.has(id), steps = [];
    const act = {
      open: () => s.open(pick(['One.wav', 'Two.wav', 'Three.wav'])), cut: () => s.timeline.cutToSong(), to: () => s.to(pick([0, 179.95, rnd() * 180])), play: () => s.play(!s.app.track.playing), listen: () => s.listen(pick(['', '', 'input'])),
      hand() { const id = pick(['fade', 'energy']), v = rnd(); if (free(id)) home[id] = v; s.set(id, v); }, unlane: () => s.unlane(pick(['Fade In', 'Energy'])), lane: () => s.timeline.addLane(pick(['fade', 'energy', 'bloom'])),
      look: () => s.looks.load(pick(ui.allPresets())), shuffle: () => s.looks.shuffle(), undo: () => s.looks.undo(), redo: () => s.looks.redo(), swap: () => s.looks.swap(),
    };
    for (let i = 0; i < 1500; i++) {
      const name = pick(Object.keys(act));
      steps.push(name);
      act[name]();
      await soon();
      s.now();
      for (const id in home) if (free(id)) assert.ok(Math.abs(s.values[id] - home[id]) < 1e-9, `${id} is ${s.values[id]} and not ${home[id]} after ${steps.slice(-8).join(', ')}`);
    }
  } finally { Math.random = random; }
});
