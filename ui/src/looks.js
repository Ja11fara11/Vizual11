import { audio, clock } from './audio.js';
import { byId, defs, values } from './params.js';
import { PALETTES } from './palettes.js';
import { SCENE_INFO } from './scenes/index.js';
import { allPresets, library } from './library.js';

/** These describe the source or the show, not the look, so presets, dice and undo leave them alone. */
const KEEP = new Set([...defs.filter((d) => d.group === 'Listens to').map((d) => d.id), 'inputGain', 'kickSens', 'fade', 'fadeStyle', 'textLine', 'presetSlot']);
const LOGO_PLACE = ['logoX', 'logoY'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (a, b) => a + Math.random() * (b - a);

/** The picture scene has a parameter of its own, because its list outgrew Mode. */
const anyMode = (scene) => { const n = SCENE_INFO[scene].modes?.length ?? 1; return scene === 4 ? { picture: 2 + Math.floor(Math.random() * (n - 1)) } : { mode: 1 + Math.floor(Math.random() * n) }; };

export function createLooks(app, { change, document, dissolve }) {
  const history = [];
  let previous = null, glide = null, bag = [], cycle = { every: 'off', what: 'presets' }, since = 0, kicks = 0, lastKick = 0, lastBar = null;

  const snapshot = () => structuredClone({ name: app.doc.preset, params: { ...values }, mods: app.doc.mods, palette: app.doc.palette,
    extras: { text: app.doc.text, media: app.doc.media, model: app.doc.model, shader: app.doc.shader, logoClean: app.doc.logoClean } });
  /** Words, photo and model are only put back by undo if the step being undone replaced them. */
  const moment = (extras) => { const s = snapshot(); if (!extras) delete s.extras; return s; };
  const remember = (extras = false) => { previous = moment(extras); history.push(previous); if (history.length > 20) history.shift(); };

  function apply(look, { exact = false, fade = 0, quiet = false } = {}) {
    const next = {};
    for (const d of defs) {
      if (KEEP.has(d.id) || (!exact && LOGO_PLACE.includes(d.id) && look.params?.[d.id] === undefined)) continue;
      next[d.id] = Number(look.params?.[d.id] ?? d.default);
    }
    app.doc.mods = structuredClone(look.mods ?? {});
    app.doc.preset = look.name ?? '';
    if (exact) app.doc.palette = look.palette; else if (Array.isArray(look.palette) && look.palette.length === 5) app.doc.palette = look.palette.map(String);
    const extras = structuredClone(look.extras ?? {});
    if (!exact && !extras.text?.lines) delete extras.text;          // a look without words leaves yours alone
    for (const k in extras) if (exact || extras[k]) app.doc[k] = extras[k];
    const ms = app.doc.morph ?? 0;
    if (next.scene !== undefined && next.scene !== values.scene && fade) dissolve(fade);
    if (ms > 0 && !quiet) {
      const steps = Object.fromEntries(Object.entries(next).filter(([id]) => byId[id].type !== 'float'));
      glide = { from: { ...values }, to: next, t: 0, ms };
      change(steps);
    } else { glide = null; change(next, quiet); }
    app.edited = false;
    document(quiet);
  }

  const looks = {
    snapshot, apply, remember,
    get cycle() { return cycle; },
    canUndo: () => history.length > 0,
    load(preset, options) { remember(!!preset.extras); apply(preset, options); },
    undo() { const last = history.pop(); if (last) apply(last, { exact: true }); },
    swap() { if (!previous) return; const now = moment(previous.extras); apply(previous, { exact: true }); previous = now; },

    shuffle(fade = 0.6, scene) {
      remember();
      const others = SCENE_INFO.map((_, i) => i).filter((i) => i !== values.scene && i !== 14 && (i !== 4 || app.doc.media) && (i !== 13 || app.doc.model));
      const next = scene ?? pick(others);
      dissolve(fade);
      app.doc.palette = pick(PALETTES).colours;
      app.doc.preset = '';
      change({ scene: next, picture: 0, picture2: 0, ...anyMode(next) });
      document();
    },
    diceScene() {
      remember();
      const next = {}, info = SCENE_INFO[values.scene];
      Object.assign(next, anyMode(values.scene));
      if (values.scene === 4) next.picture2 = Math.random() < 0.3 ? 2 + Math.floor(Math.random() * (info.modes.length - 1)) : 0;
      for (const id of info.uses) next[id] = id === 'symmetry' ? Math.round(between(2, 16)) : id === 'speed' ? between(0.4, 1.5) : id === 'camera' ? between(0.1, 1.5) : between(0.1, 1);
      change(next); app.edited = true; document();
    },
    diceLook() {
      remember();
      const maybe = (chance, value, rest) => (Math.random() < chance ? value : rest);
      app.doc.palette = pick(PALETTES).colours;
      change({ bloom: between(0.25, 1.2), hue: 0, trails: maybe(0.45, between(0.1, 0.8), 0), chaos: maybe(0.3, between(0.1, 0.6), 0), brightness: between(0.9, 1.25), vignette: between(0.2, 0.8),
        mirror: maybe(0.33, pick([1, 2, 4, 6, 8]), 0), tiles: maybe(0.12, pick([2, 3]), 1), twist: maybe(0.2, between(-0.6, 0.6), 0), slice: maybe(0.12, between(0.2, 0.7), 0),
        lens: maybe(0.3, between(0.2, 0.8), 0), lensStyle: pick([...byId.lensStyle.options.keys()]),
        logoMaterial: maybe(0.5, 1 + Math.floor(Math.random() * (byId.logoMaterial.options.length - 1)), 0), logoMotion: maybe(0.45, 1 + Math.floor(Math.random() * (byId.logoMotion.options.length - 1)), 0), logoMaterialAmount: between(0.6, 1), logoMotionAmount: between(0.3, 0.7), logoGrain: between(0.2, 0.8),
        shake: maybe(0.25, between(0.1, 0.5), 0), punch: maybe(0.4, between(0.1, 0.5), 0), sway: maybe(0.25, between(0.2, 0.6), 0), split: maybe(0.25, between(0.2, 0.6), 0), time: maybe(0.2, 1 + Math.floor(Math.random() * 6), 0) });
      app.edited = true; document();
    },

    setCycle(next) { cycle = { ...cycle, ...next }; since = kicks = 0; lastBar = null; bag = []; },
    /** Shuffled, and nothing repeats until everything has had its turn. */
    next() {
      const { what } = cycle;
      if (what === 'scenes') {
        if (!bag.length) bag = SCENE_INFO.map((_, i) => i).filter((i) => i !== 14 && (i !== 4 || app.doc.media) && (i !== 13 || app.doc.model)).sort(() => Math.random() - 0.5);
        return looks.shuffle(1.5, bag.pop());
      }
      const from = allPresets().filter((p) => (what === 'favourites' ? library.favourites.includes(p.name) : what.startsWith('folder:') ? (p.folder || 'My presets') === what.slice(7) : true) && (p.params.scene !== 4 || app.doc.media || p.extras?.media));
      if (!from.length) return;
      if (!bag.length) bag = from.map((p) => p.name).sort(() => Math.random() - 0.5);
      const name = bag.pop(), preset = from.find((p) => p.name === name);
      // Your logo, photo, model and words stay; only the look changes.
      if (preset && preset.name !== app.doc.preset) apply({ ...preset, extras: undefined }, { fade: 1.5 });
    },

    tick(dt) {
      if (glide) {
        glide.t = Math.min(1, glide.t + (dt * 1000) / glide.ms);
        const k = glide.t * glide.t * (3 - 2 * glide.t), next = {};
        for (const id in glide.to) if (byId[id].type === 'float') next[id] = glide.from[id] + (glide.to[id] - glide.from[id]) * k;
        change(next);
        if (glide.t >= 1) glide = null;
      }
      if (cycle.every === 'off') return;
      since += dt;
      if (audio.kickCount !== lastKick) { lastKick = audio.kickCount; kicks++; }
      const [amount, unit] = cycle.every.split(' ');
      let due = since >= Number(amount);
      if (unit === 'bars') {
        if (clock.playing) {
          const group = Math.floor(clock.beat / 4 / Number(amount));
          due = lastBar !== null && group !== lastBar;
          lastBar = group;
        } else { lastBar = null; due = kicks >= 4 * amount || since >= 2 * amount + 4; }        // four kicks to the bar; two seconds without any
      }
      if (due) { since = kicks = 0; looks.next(); }
    },
    stopGlide(id) { if (glide) delete glide.to[id]; },
  };
  return looks;
}
