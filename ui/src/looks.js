import { audio, clock } from './audio.js';
import { byId, defaults, defs, fromUnit, toUnit, values } from './params.js';
import { PALETTES } from './palettes.js';
import { SCENE_INFO } from './scenes/index.js';
import { allPresets, library, lookNamed, noteUsed } from './library.js';
import { Listener } from './listener.js';

/** These describe the source or the show, not the look, so presets and shuffle leave them alone. */
const KEEP = new Set([...defs.filter((d) => ['Listens to', 'Knobs', 'Safety', 'Energy', 'Transition'].includes(d.group)).map((d) => d.id), 'inputGain', 'kickSens', 'fade', 'fadeStyle', 'textLine', 'presetSlot']);
/** Where you put things stays, unless a look has a place of its own for them. */
const PLACES = new Set(['logoX', 'logoY', 'textX', 'textY', 'textSize', 'textRotation', 'textOpacity', 'textStyle', 'textWrap']);
/** How the words are written belongs to the words: only a look that brings some of its own has a say in it. */
const WORDING = new Set(['textStyle', 'textWrap']);
const STEPS = 100;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.random() * (b - a);
const maybe = (chance, value, rest) => (Math.random() < chance ? value : rest);

/** The picture scene has a parameter of its own, because its list outgrew Mode. */
const anyMode = (scene) => { const n = SCENE_INFO[scene].modes?.length ?? 1; return scene === 4 ? { picture: 2 + Math.floor(Math.random() * (n - 1)) } : { mode: 1 + Math.floor(Math.random() * n) }; };
const anyColours = () => pick(PALETTES).colours;
/** Filters and effects over everything that suit almost any look. Shuffle takes one now and then, so that it stays something special. */
const GOOD_FILTERS = ['Noir', 'Silver', 'Faded', 'Teal & Orange', 'Sepia', 'Cyanotype', 'Bleach', 'Golden', 'Moonlight', 'Duotone', 'Candy'], GOOD_OVERALL = ['Prism', 'Halftone', 'Tape', 'LED Wall', 'Old Film'];
const named = (id, names) => Math.max(0, byId[id].names.indexOf(pick(names)));
const anyFilter = () => ({ filter: named('filter', GOOD_FILTERS), filterAmount: between(0.6, 1) });
/** What goes with new colours: under a filter of one colour they would hardly show. */
const anyTint = () => ({ ...maybe(0.18, anyFilter(), { filter: 0, filterAmount: 1 }), saturation: 1, contrast: 1, warmth: 0 });
const anyEffects = () => ({
  whole: maybe(0.08, named('whole', GOOD_OVERALL), 0), wholeAmount: between(0.5, 0.8), filmGrain: maybe(0.15, between(0.15, 0.4), 0),
  bloom: between(0.25, 1.2), hue: 0, trails: maybe(0.45, between(0.1, 0.8), 0), chaos: maybe(0.3, between(0.1, 0.6), 0), brightness: between(0.9, 1.25), vignette: between(0.2, 0.8),
  mirror: maybe(0.33, pick([1, 2, 4, 6, 8]), 0), tiles: maybe(0.12, pick([2, 3]), 1), twist: maybe(0.2, between(-0.6, 0.6), 0), slice: maybe(0.12, between(0.2, 0.7), 0),
  lens: maybe(0.3, between(0.2, 0.8), 0), lensStyle: pick([...byId.lensStyle.options.keys()]),
  shake: maybe(0.25, between(0.1, 0.5), 0), punch: maybe(0.4, between(0.1, 0.5), 0), sway: maybe(0.25, between(0.2, 0.6), 0), split: maybe(0.25, between(0.2, 0.6), 0), time: maybe(0.2, 1 + Math.floor(Math.random() * 6), 0),
});
const anyLogo = () => ({
  logoMaterial: maybe(0.6, 1 + Math.floor(Math.random() * (byId.logoMaterial.options.length - 1)), 0), logoMotion: maybe(0.55, 1 + Math.floor(Math.random() * (byId.logoMotion.options.length - 1)), 0),
  logoMaterialAmount: between(0.6, 1), logoMotionAmount: between(0.3, 0.7), logoGrain: between(0.2, 0.8),
});
/** Every value a look plays with, whether it lists it or not. */
export const complete = (look) => ({ ...defaults, ...look.params });

/** A relative of a look. `far` runs from 0.1, hardly different, to 1. `turn` makes sure that a whole family differs in different ways. */
export function relative(look, far = 0.4, turn = Math.floor(Math.random() * 99)) {
  const p = complete(look), info = SCENE_INFO[p.scene];
  const nudge = (id, spread = 1) => { const d = byId[id]; p[id] = fromUnit(d, toUnit(d, p[id]) + (Math.random() * 2 - 1) * far * 0.6 * spread); };
  for (const id of info.uses) nudge(id, id === 'speed' ? 0.5 : 1);
  nudge('bloom', 0.4);
  if (p.logoOpacity > 0) nudge('logoScale', 0.2);
  let { palette } = look;
  // The first eight are seen at once. The others are better in company.
  const strong = [
    () => { palette = anyColours(); p.filter = 0; },
    () => { p.mirror = p.mirror ? maybe(0.4, 0, pick([1, 2, 4, 6, 8])) : pick([1, 2, 3, 4, 6]); },
    () => { if (info.modes) Object.assign(p, anyMode(p.scene)); else palette = palette ? [...palette.slice(1, 4), palette[0], palette[4]] : anyColours(); },
    () => { p.lens = p.lens ? 0 : between(0.35, 0.8); p.lensStyle = pick([...byId.lensStyle.options.keys()]); },
    () => { p.layer = p.layer ? 0 : pick([4, 6, 8, 12].filter((x) => x !== p.scene + 1)); p.layerMode = 1; p.layerOpacity = between(0.4, 0.8); },
    () => { Object.assign(p, anyLogo()); p.logoMaterial ||= 1 + Math.floor(Math.random() * (byId.logoMaterial.options.length - 1)); },
    () => { p.twist = p.twist ? 0 : pick([-1, 1]) * between(0.35, 0.8); },
    () => { p.tiles = p.tiles > 1 ? 1 : pick([2, 3]); },
  ], weak = [
    () => { p.trails = p.trails ? 0 : between(0.3, 0.7); },
    () => { p.punch = between(0.2, 0.5); p.sway = maybe(0.4, between(0.2, 0.6), 0); p.split = maybe(0.5, between(0.3, 0.6), 0); },
    () => { p.time = p.time ? 0 : 1 + Math.floor(Math.random() * 6); },
    () => { p.vignette = between(0, 0.9); p.bloom = between(0.2, 1.4); },
    () => { if (p.filter) p.filter = 0; else Object.assign(p, anyFilter()); },
    () => { if (p.whole) p.whole = 0; else { p.whole = named('whole', GOOD_OVERALL); p.wholeAmount = between(0.4, 0.7); } },
  ];
  if (far >= 0.25) strong[turn % strong.length]();
  if (far >= 0.25 && Math.random() < far) pick(weak)();
  if (far >= 0.6) { strong[(turn + 3) % strong.length](); if (Math.random() < 0.5) strong[(turn + 5) % strong.length](); }
  for (const id of PLACES) if (look.params?.[id] === undefined) delete p[id];          // it says nothing about places that the look leaves open
  return { name: '', params: p, mods: structuredClone(look.mods ?? {}), palette };
}

export function createLooks(app, { change, document, dissolve, logo, prepare }) {
  const past = [], future = [], ears = new Listener();
  let previous = null, glide = null, bag = [], cycle = { every: 'off', what: 'presets' }, since = 0, kicks = 0, lastKick = 0, lastBar = null, byItself = false;

  // ------------------------------------------------------------ one step back
  /** What can be put back, by part. Large things are kept by reference, because they are replaced and never changed. */
  const parts = {
    look: { get: () => ({ name: app.doc.preset, edited: !!app.edited, params: { ...values }, lent: { ...app.doc.lent }, dealt: app.dealt, mods: structuredClone(app.doc.mods), palette: app.doc.palette }) },
    extras: { get: () => ({ text: structuredClone(app.doc.text), media: structuredClone(app.doc.media), model: app.doc.model, shader: structuredClone(app.doc.shader), logoClean: app.doc.logoClean, marks: structuredClone(app.doc.marks ?? []), instruments: { ...app.doc.instruments } }), put: (x) => Object.assign(app.doc, structuredClone(x)) },
    knobs: { get: () => structuredClone(app.doc.knobs), put: (x) => { app.doc.knobs = structuredClone(x); } },
    logo: { get: () => ({ logo: app.doc.logo, ink: app.doc.ink }), put: (x) => { Object.assign(app.doc, x); return logo(); } },
    song: { get: () => app.song?.copy(), put: (x) => app.song?.restore(x) },
  };
  const grab = (names) => Object.fromEntries(names.map((n) => [n, parts[n].get()]));
  async function put(state, own) {
    for (const n in state) if (n !== 'look') await parts[n].put(state[n]);
    if (state.look) apply(state.look, { exact: true, own }); else document();
    if (state.song || Object.keys(app.doc.lent ?? {}).length) app.song?.enter();       // the curves lead on from here
  }
  /** Call before something changes. `id` joins small steps of one control into a single one. */
  function remember(name, { id, with: names = ['look'], big = false } = {}) {
    const now = performance.now(), last = past.at(-1);
    if (app.song?.leads && names.includes('look') && !names.includes('song')) names = [...names, 'song'];       // a look belongs to the part of the song it was changed in
    if (id && last?.id === id && now - last.at < 900) { last.at = now; return; }
    const state = grab(names);
    if (big) previous = state;
    past.push({ name, id, at: now, state });
    if (past.length > STEPS) past.shift();
    future.length = 0;
  }
  function step(from, to) {
    const last = from.pop();
    if (!last) return '';
    to.push({ name: last.name, id: last.id, at: 0, state: grab(Object.keys(last.state)) });
    put(last.state, last.id);
    return last.name;
  }

  // ------------------------------------------------------------ changing the look
  /** A new look also says where a control goes back to that a curve moves now. */
  const settle = (next, before) => { for (const id in app.doc.lent) if (id in next) app.doc.lent[id] = before?.[id] ?? next[id]; };
  /** `base` is the palette for looks without one of their own; without it, the colours stay. `always` fades even between two looks of the same scene. */
  function apply(look, { exact = false, own, fade = 0, quiet = false, glides = true, always = false, base } = {}) {
    const next = {};
    for (const d of defs) {
      if ((KEEP.has(d.id) && d.id !== own) || (!exact && PLACES.has(d.id) && (look.params?.[d.id] === undefined || (WORDING.has(d.id) && !look.extras?.text?.lines)))) continue;
      next[d.id] = Number(look.params?.[d.id] ?? d.default);
    }
    if (!quiet) { settle(next, look.lent); app.dealt = exact ? look.dealt : { ...next }; }
    app.doc.mods = structuredClone(look.mods ?? {});
    app.doc.preset = look.name ?? '';
    if (exact) app.doc.palette = look.palette; else if (Array.isArray(look.palette) && look.palette.length === 5) app.doc.palette = look.palette.map(String); else if (base !== undefined) app.doc.palette = base;
    const extras = structuredClone(look.extras ?? {});
    if (!extras.text?.lines) delete extras.text;                    // a look without words leaves yours alone
    for (const k in extras) if ((extras[k] || extras[k] === false) && !(Array.isArray(extras[k]) && !extras[k].length)) app.doc[k] = extras[k];          // what a look does not have, it leaves as it is
    const ms = app.doc.morph ?? 0;
    if (fade && (always || (next.scene !== undefined && next.scene !== values.scene))) dissolve(fade); else dissolve(0);          // a look that comes at once also ends a transition that still runs
    if (ms > 0 && !quiet && glides && !exact) {
      const steps = Object.fromEntries(Object.entries(next).filter(([id]) => byId[id].type !== 'float'));
      glide = { from: { ...values }, to: next, t: 0, ms };
      change(steps);
    } else { glide = null; change(next, quiet); }
    app.edited = exact ? !!look.edited : false;
    document(quiet);
  }
  const usable = (i) => i !== 14 && (i !== 4 || app.doc.media) && (i !== 13 || app.doc.model);

  const looks = {
    apply, remember,
    /** The whole look, with the words, picture and model that belong to it. */
    snapshot() {
      const params = { ...values };
      if (!app.doc.text.lines?.trim()) for (const id of WORDING) delete params[id];
      return structuredClone({ name: app.doc.preset, params, mods: app.doc.mods, palette: app.doc.palette, extras: { text: app.doc.text, media: app.doc.media, model: app.doc.model, shader: app.doc.shader, logoClean: app.doc.logoClean, marks: app.doc.marks } });
    },
    /** Only what makes this look differ from the plainest one. */
    compact(all = false) {
      const params = {};
      for (const d of defs) if (!KEEP.has(d.id) && (all || !PLACES.has(d.id)) && Math.abs(values[d.id] - d.default) > 1e-6) params[d.id] = Math.round(values[d.id] * 1e4) / 1e4;
      const mods = Object.fromEntries(Object.entries(app.doc.mods).filter(([, m]) => m.source !== 'off'));
      return structuredClone({ name: app.doc.preset, params, mods, palette: app.doc.palette });
    },
    /** Did somebody choose this value, or did it come with the look? What a look brought is known since the app was started, and before that from the preset. */
    byHand(id) { const { preset } = app.doc, from = app.dealt ?? (preset && lookNamed(preset)?.params) ?? {}, v = values[id]; return Math.abs(v - (from[id] ?? byId[id].default)) > 1e-4 && Math.abs(v - byId[id].default) > 1e-4; },
    /** Goes over once from another look to this one, as things are set, and leaves everything as it is. */
    async rehearse(other, glimpse, stop) {
      await prepare(complete(other), other.mods ?? {});
      if (stop()) return;
      const now = parts.look.get(), gliding = glide, { dealt } = app;
      apply({ ...other, extras: undefined }, { quiet: true, glides: false });
      glimpse();
      apply(now, { exact: true, quiet: true });
      glide = gliding; app.dealt = dealt;
      dissolve(1.2);
    },
    /** Has a look's shaders built before anyone asks for it. */
    prepare: (look) => prepare(complete(look), look.mods ?? {}),
    get cycle() { return cycle; },
    /** Is it auto-change that changes the look, and not a hand? */
    get byItself() { return byItself; },
    get undoName() { return past.at(-1)?.name; },
    get redoName() { return future.at(-1)?.name; },
    undo: () => step(past, future),
    redo: () => step(future, past),
    swap() { if (!previous) return; const now = grab(Object.keys(previous)); put(previous); previous = now; },
    canSwap: () => !!previous,
    load(preset, options) { noteUsed(preset.name); remember(preset.name || 'Look', { with: preset.extras ? ['look', 'extras'] : ['look'], big: true }); apply(preset, options); },

    /** A new look. What the person keeps stays: scene, colours, logo or effects. */
    shuffle(fade = 0.6, scene) {
      remember('Shuffle', { big: true });
      const keep = library.ui.keep ?? { logo: true, effects: true }, next = {};
      if (!keep.scene || scene !== undefined) {
        const to = scene ?? pick(SCENE_INFO.map((_, i) => i).filter((i) => i !== values.scene && usable(i)));
        Object.assign(next, { scene: to, picture: 0, picture2: 0 }, anyMode(to));
      } else Object.assign(next, anyMode(values.scene));
      if (!keep.effects) Object.assign(next, anyEffects());
      if (!keep.logo) Object.assign(next, anyLogo());
      if (!keep.colours) { app.doc.palette = anyColours(); Object.assign(next, anyTint()); }
      dissolve(fade);
      app.doc.preset = '';
      app.dealt = { ...app.dealt, ...next };
      settle(next);
      change(next);
      document();
    },
    diceScene() {
      remember('Vary scene', { big: true });
      const next = anyMode(values.scene), info = SCENE_INFO[values.scene];
      if (values.scene === 4) next.picture2 = Math.random() < 0.3 ? 2 + Math.floor(Math.random() * (info.modes.length - 1)) : 0;
      for (const id of info.uses) next[id] = id === 'symmetry' ? Math.round(between(2, 16)) : id === 'speed' ? between(0.4, 1.5) : id === 'camera' ? between(0.1, 1.5) : between(0.1, 1);
      settle(next); change(next); app.edited = true; document();
    },
    diceLook() {
      remember('Vary effects', { big: true });
      app.doc.palette = anyColours();
      const next = { ...anyEffects(), ...anyTint(), ...anyLogo() };
      app.dealt = { ...app.dealt, ...next };
      settle(next); change(next); app.edited = true; document();
    },
    /** Relatives of the look as it is now. */
    relatives: (count, far) => { const from = { ...looks.compact(), params: { ...values }, palette: app.doc.palette ?? app.autoPalette }; const start = Math.floor(Math.random() * 8); return Array.from({ length: count }, (_, i) => relative(from, far, start + i)); },

    setCycle(next) { cycle = { ...cycle, ...next }; since = kicks = 0; lastBar = null; bag = []; ears.reset(); },
    /** Shuffled, and nothing repeats until everything has had its turn. */
    next() {
      const { what } = cycle;
      if (what === 'scenes') {
        if (!bag.length) bag = SCENE_INFO.map((_, i) => i).filter(usable).sort(() => Math.random() - 0.5);
        return looks.shuffle(1.5, bag.pop());
      }
      const from = pool(what);
      if (!from.length) return;
      if (!bag.length) bag = from.map((p) => p.name).sort(() => Math.random() - 0.5);
      const name = bag.pop(), preset = from.find((p) => p.name === name);
      // Your logo, photo, model and words stay; only the look changes.
      if (preset && preset.name !== app.doc.preset) apply({ ...preset, extras: undefined }, { fade: 1.5 });
      const after = from.find((p) => p.name === bag.at(-1));
      if (after) setTimeout(() => looks.prepare(after), 2000);
    },
    pool,

    /** `hold` keeps the look that is there, while somebody gives it a name. */
    tick(dt, hold = false) {
      if (glide) {
        glide.t = Math.min(1, glide.t + (dt * 1000) / glide.ms);
        const k = glide.t * glide.t * (3 - 2 * glide.t), next = {};
        for (const id in glide.to) if (byId[id].type === 'float') next[id] = glide.from[id] + (glide.to[id] - glide.from[id]) * k;
        change(next);
        if (glide.t >= 1) glide = null;
      }
      if (cycle.every === 'off' || hold) return;
      since += dt;
      if (audio.kickCount !== lastKick) { lastKick = audio.kickCount; kicks++; }
      const [amount, unit] = cycle.every.split(' ');
      let due = since >= Number(amount);
      if (cycle.every === 'music') due = ears.hear(audio, dt) && since > 7;
      else if (unit === 'bars') {
        if (clock.playing) {
          const group = Math.floor(clock.beat / 4 / Number(amount));
          due = lastBar !== null && group !== lastBar;
          lastBar = group;
        } else { lastBar = null; due = kicks >= 4 * amount || since >= 2 * amount + 4; }        // four kicks to the bar; two seconds without any
      }
      if (due) { since = kicks = 0; byItself = true; try { looks.next(); } finally { byItself = false; } }
    },
    stopGlide(id) { if (glide) delete glide.to[id]; },
  };
  /** The presets that auto-change and the Director may use. */
  function pool(what) {
    return allPresets().filter((p) => (what === 'favourites' ? library.favourites.includes(p.name) : what.startsWith('folder:') ? (p.folder || 'My presets') === what.slice(7) : what === 'picture' ? p.params.scene === 4 || p.params.layer === 5 : p.params.scene !== 14)
      && (p.params.scene !== 4 || app.doc.media || p.extras?.media) && (p.params.scene !== 13 || app.doc.model || p.factory !== undefined));
  }
  return looks;
}
