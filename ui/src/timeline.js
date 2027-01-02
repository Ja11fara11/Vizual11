import { byId, choicesOf, defs, format, fromUnit, parse, reach, toUnit, values } from './params.js';
import { send } from './bridge.js';
import { h } from './dom.js';
import { button, choice, field, iconButton, inside, link, openMenu, openPanel, segmented } from './controls.js';
import { direct, energyCurve } from './director.js';
import { partsOf, regrid } from './songmap.js';
import { isTimed, parseLines, setTime } from './lyrics.js';
import { lookNamed } from './library.js';
import { relative } from './looks.js';

const RULER = 20, PARTS = 58, WAVE = 40, WORDS = 26, LANE = 54, GAP = 7;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const steps = (d) => d.type !== 'float';
const FADES = [[0, 'Cut'], [0.4, 'Short fade'], [1, '1 second'], [2, '2 seconds'], [4, '4 seconds']];

/** What may be the same in every part, as one value over the whole song: the first of each group always, the others once they were changed. */
export const HOLDS = { colour: ['filter', 'filterAmount', 'saturation', 'contrast', 'warmth'], grain: ['filmGrain'], whole: ['whole', 'wholeAmount'] };
const GOES_WITH = { filterAmount: 'filter', wholeAmount: 'whole' };

/** The song along the bottom of the app: its bars, its parts with a look for each, timed words, and a curve for every automated control. */
export function createTimeline(root, app, actions, { change, slot }) {
  const { looks, save, toast } = actions;
  let view = [0, 1], drag = null, recording = false, wrote = new Map(), current = -1, chosen = -1, picked = new Set(), hover = null, seen = '', revision = 0, box = null, copied = null, ready = -1, built = '', whole = null;
  let entry = null, entering = false, keeping = 0;                         // the part that shows: its cue, and what its look was when it came
  let known = '', live = false, apart = null;                             // `apart`: where the song stood when live music took over, until somebody goes back to it
  const held = new Map();                                                 // the controls under the hand, and where each was when it was taken
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => held.clear(), true);       // even if the slider is gone by then
  const canvas = h('canvas', { tabIndex: 0, 'aria-label': 'Timeline. Arrow keys move what is selected, Delete removes it.' }), names = h('div.names'), bar = h('div.tools'), over = h('div.overview', { 'aria-hidden': true }, h('i')), time = h('output'), tip = h('p.tip', { hidden: true });
  root.append(bar, over, h('div.body', {}, names, h('div.lanesview', {}, canvas, tip)));

  // ------------------------------------------------------------ what is kept
  const song = () => app.track.name, lanes = () => ((app.doc.songs ??= {})[song()] ??= []), parts = () => app.doc.cues?.[song()], list = () => parts()?.list ?? [];
  const remember = (name, id) => looks.remember(name, { id, with: ['look', 'song'] });
  const changed = (again = false) => { save(); revision++; if (again) timeline.refresh(); };
  const length = () => app.track.length || 1;
  app.song = {
    copy() { keepNow(); return song() && { name: song(), lanes: structuredClone(lanes()), cues: structuredClone(app.doc.cues?.[song()]), grid: structuredClone(app.doc.grids?.[song()]), stems: structuredClone(app.doc.stems?.[song()]) }; },
    restore(x) {
      if (!x) return;
      const put = (key, value) => { const all = (app.doc[key] ??= {}), same = JSON.stringify(all[x.name]) === JSON.stringify(value); if (value) all[x.name] = structuredClone(value); else delete all[x.name]; return !same; };
      put('songs', x.lanes); put('cues', x.cues); put('stems', x.stems);
      if (put('grids', x.grid)) actions.remap();
      forget(); picked.clear(); chosen = -1;
      timeline.refresh();
    },
    get hasParts() { return list().length > 0; },
    /** Is the look on the screen the one of a part? */
    get leads() { return list().length > 0 && apart === null; },
    /** The part at the playhead, once more. */
    enter() { apart = null; forget(); timeline.apply(app.position); },
  };

  // ------------------------------------------------------------ parts
  /** The look of a part as the engine needs it. Your colours stay unless the looks were asked for theirs. */
  function lookOf(cue) {
    const set = parts(), look = cue.look.params ? cue.look : lookNamed(cue.look.name);
    if (!look) return null;
    const palette = cue.own ? cue.look.palette : set.colours === 'looks' ? look.palette ?? set.base : set.base;
    return { ...look, palette: palette ?? undefined, extras: undefined };
  }
  const told = new WeakSet();                                             // parts whose missing look was mentioned
  /** Every part of every song that goes by this name. */
  const called = (name) => Object.values(app.doc.cues ?? {}).flatMap((set) => set?.list ?? []).filter((c) => c.look?.name === name && !c.look.params);
  /** Its picture, once there is one. */
  const shots = new WeakMap();
  function shotOf(cue) {
    const set = parts(), stays = heldNow(), from = [actions.sourceKey('picture'), set.colours, set.base, actions.logoPalette(), JSON.stringify(stays)].join(), known = shots.get(cue.look);
    if (known?.from === from) return known.canvas;
    const look = lookOf(cue), shot = { from, canvas: known?.canvas };
    if (!look) return null;
    shots.set(cue.look, shot);
    actions.pictureOf({ ...look, params: { ...look.params, ...stays }, palette: look.palette ?? set.base ?? actions.logoPalette() }).then((canvas) => { if (canvas) shot.canvas = canvas; else shots.delete(cue.look); revision++; });
    return shot.canvas;
  }
  const indexAt = (t) => { const l = list(); let i = l.length ? 0 : -1; while (i + 1 < l.length && l[i + 1].t <= t + 0.004) i++; return i; };
  function enter(i, t, quiet) {
    keepNow();
    const was = current;
    current = i;
    const cue = list()[i], look = cue && lookOf(cue), turns = values.transition > 0, late = cue ? t - cue.t : 0, base = (c) => (c.own ? null : parts().base ?? null);
    if (cue && !look && !quiet && !told.has(cue)) { told.add(cue); toast(`${cue.label}: its look “${cue.look.name}” is no longer here. Right-click the part to choose another.`, 9000); }
    if (!look) return;
    entering = true;
    // A dissolve that somebody jumps into is left out. Other transitions show where things come from and go to, so the look before is drawn once more, as if it had been there.
    const before = turns && i > 0 && late > 0.1 && late < cue.fade && was !== i - 1 && lookOf(list()[i - 1]);
    if (before) { looks.apply(before, { quiet: true, glides: false, base: base(list()[i - 1]) }); const then = curves(cue.t - 0.01); delete then.presetSlot; change(then, true); actions.glimpse?.(); }
    const alone = quiet && was < 0 && !before;                            // a video that begins here has nothing to come from
    looks.apply(look, { quiet, fade: alone ? 0 : turns ? (late < cue.fade ? cue.fade : 0) : late > 0.4 ? 0 : cue.fade, always: true, glides: false, base: base(cue) });
    entering = false;
    const now = looks.compact();
    entry = quiet ? null : { cue, text: JSON.stringify(now.params) + JSON.stringify([now.mods, now.palette]), look: cue.look, own: cue.own };
    revision++;
  }
  /** The next look at the song sets its part from the start. */
  function forget() { clearTimeout(keeping); keeping = 0; entry = null; current = ready = -1; revision++; }
  /** A curve borrows a control and gives it back when it goes: after another song, live music, undo, or a new start of the app. A fade above all, or the picture would stay black.
      Where each control was before is kept with the project, because the app may be closed at the end of a song. */
  const lent = () => (app.doc.lent ??= {});
  function lend(id) { if (id in lent() || id === 'presetSlot') return; lent()[id] = held.get(id) ?? values[id]; save(); }
  function letGo(stays = () => false) {
    const back = {};
    for (const [id, value] of Object.entries(lent())) if (!stays(id)) { delete lent()[id]; if (byId[id]) back[id] = Number(value); }
    if (Object.keys(back).length) { change(back); save(); }
  }
  /** Where the curves stand at a moment, if that is not where the controls are. */
  function curves(t) {
    const next = {};
    for (const lane of lanes()) {
      if (!byId[lane.id] || held.has(lane.id)) continue;
      const v = fromUnit(byId[lane.id], at(lane, t));
      if (Math.abs(v - values[lane.id]) > 1e-4) next[lane.id] = v;
    }
    return next;
  }
  // One point holds a value over the whole song. No part changes it, and every part keeps its own for when it is taken off.
  const holdOf = (id) => lanes().find((l) => l.id === id && l.points.length === 1);
  const heldNow = () => Object.fromEntries(Object.values(HOLDS).flat().filter(holdOf).map((id) => [id, fromUnit(byId[id], holdOf(id).points[0][1])]));
  function hold(ids, wanted) {
    const now = ids.filter((id) => (GOES_WITH[id] ? values[GOES_WITH[id]] > 0 && wanted(GOES_WITH[id]) : wanted(id))).filter((id) => holdOf(id) || !timeline.has(id));
    for (const id of now) { const u = toUnit(byId[id], values[id]), lane = holdOf(id); if (lane) lane.points[0][1] = u; else lanes().push({ id, points: [[0, u]] }); }
    return now.filter((id) => !GOES_WITH[id]).map((id) => byId[id].name);
  }
  const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
  /** While live music plays, the song rests: it moves nothing and nothing changes it, until it is played, moved or worked on. */
  function rests(t) {
    const was = live;
    live = app.live;
    if (live && !was) {
      keepNow();
      letGo();
      forget();
      apart = t;
      actions.refresh(true);
    } else if (!live || Math.abs(t - apart) > 0.25) apart = null;
    return apart !== null;
  }
  /** What was changed by hand belongs to the part it was changed in. Back as it came, it counts as unchanged. */
  function keepNow() {
    if (!keeping) return;
    clearTimeout(keeping);
    keeping = 0;
    const now = looks.compact(), { cue, text, look, own } = entry ?? {};
    if (!list().includes(cue)) return;
    const before = lookOf(cue)?.params ?? {};
    for (const { id } of lanes()) if (id in now.params || id in before) { if (id in before) now.params[id] = before[id]; else delete now.params[id]; }      // where a curve has put a control says nothing about the look
    if (JSON.stringify(now.params) + JSON.stringify([now.mods, now.palette]) === text) Object.assign(cue, { look, own }); else Object.assign(cue, { look: now, own: true });
    changed();
  }

  /** Cuts the video to the music: parts, looks, energy and fades, all of it open to change afterwards. */
  function cutToSong(change = {}) {
    if (!app.map) return toast(app.track.error ? 'This song could not be read.' : 'Still listening to the song. One moment.', 2500);
    const old = parts(), set = { pace: 'balanced', from: app.doc.media ? 'picture' : 'presets', colours: app.doc.logo || app.doc.palette ? 'mine' : 'looks', ...old, ...change, seed: (old?.seed ?? 0) + 1, base: old ? old.base : app.doc.palette ?? null };
    let pool = looks.pool(set.from);
    if (pool.length < 2) { set.from = 'presets'; pool = looks.pool('presets'); }
    remember('Cut to the song');
    const mine = (old?.list ?? []).filter((c) => c.own), vary = (look) => { const full = look.params ? look : lookNamed(look.name) ?? { name: look.name, params: {} }, next = relative({ ...full, palette: full.palette ?? actions.palette() }, 0.4); return { ...next, name: full.name, palette: set.colours === 'looks' && full.palette ? next.palette : undefined }; };
    const cues = direct(partsOf(app.map, set.pace), pool, { seed: set.seed * 7919 + Math.round(length() * 10), relative: vary });
    set.list = cues.map((c) => {
      const own = mine.find((m) => Math.abs(m.t - c.t) < 2.2 * (240 / app.map.bpm) && !m.used);
      if (own) { own.used = true; return { t: c.t, label: c.label, fade: own.fade, look: own.look, own: true }; }
      return { t: c.t, label: c.label, fade: c.fade, look: c.varied ? { name: c.look.name, params: c.look.params, mods: c.look.mods, palette: c.look.palette } : { name: c.look.name } };
    });
    // The looks of the parts would take away what somebody chose for the whole picture. What only came with a preset goes with it.
    const stays = old ? [] : Object.values(HOLDS).flatMap((ids) => hold(ids, looks.byHand));
    (app.doc.cues ??= {})[song()] = set;
    const write = (id, points) => { const all = lanes(), at = all.findIndex((l) => l.id === id); if (at >= 0 && all[at].by !== 'song') return; const lane = { id, by: 'song', points }; if (at >= 0) all[at] = lane; else all.push(lane); };
    write('energy', energyCurve(cues));
    write('fade', [[0, 0, 1], [1.2, 1, 2], [Math.max(1.3, length() - 2.6), 1, 1], [Math.max(1.4, length() - 0.15), 0, 2]]);
    looks.setCycle({ every: 'off' });
    chosen = -1;
    app.doc.timeline = true;
    changed(true);
    app.song.enter();
    toast(old ? `Cut again: ${set.list.length} parts.` : stays.length ? `${set.list.length} parts. Your ${listed(stays)} ${stays.length > 1 ? 'stay' : 'stays'} in all of them.` : `${set.list.length} parts. Go to one and change anything: the part remembers it.`, 6000, { text: 'Undo', run: actions.undo });
  }
  function clearParts() {
    remember('Remove all parts');
    delete app.doc.cues[song()];
    const all = lanes();
    // Without parts, what was held for all of them is simply how the control stands.
    const stay = heldNow();
    for (let i = all.length - 1; i >= 0; i--) if (all[i].by === 'song' || all[i].id in stay) all.splice(i, 1);
    letGo(timeline.has);
    change(stay);
    chosen = -1;
    forget();
    changed(true);
  }
  /** A new part begins at `t`, with the look that is there now. */
  function splitAt(t) {
    const at = nearest(t);
    if (at > length() - 0.2 || list().some((c) => Math.abs(c.t - at) < 0.2)) return;
    remember('New part');
    const set = ((app.doc.cues ??= {})[song()] ??= { pace: 'balanced', from: 'presets', colours: 'looks', seed: 0, base: app.doc.palette ?? null, list: [] });
    if (!set.list.length) set.list.push({ t: 0, label: 'Part', fade: 0, look: looks.compact(), own: true });
    const i = indexAt(at), before = set.list[i];
    if (at > 0.2) set.list.splice(i + 1, 0, { t: at, label: 'Part', fade: 0, look: structuredClone(before.look), own: true });
    forget(); chosen = i + 1;
    changed(true);
  }
  function anotherLook(i) {
    const cue = list()[i], set = parts(), pool = looks.pool(set.from), others = pool.filter((p) => p.name !== cue.look.name && p.params.scene !== (lookOf(cue)?.params.scene));
    if (!others.length) return;
    remember('Another look');
    cue.look = { name: others[Math.floor(Math.random() * others.length)].name }; cue.own = false;
    changed();
    if (current === i) app.song.enter();
  }
  function partMenu(e, i) {
    const cue = list()[i];
    if (!cue) return;
    openMenu(e, [
      ['Choose a look…', () => { goTo(i); actions.browse('presets'); }], ['Another look', () => anotherLook(i)], i > 0 && ['Same look as the part before', () => { remember('Same look'); cue.look = structuredClone(list()[i - 1].look); cue.own = list()[i - 1].own; changed(); if (current === i) app.song.enter(); }],
      i > 0 && ['Transition…', () => openMenu(e, choicesOf(byId.transition).map(([n, name]) => [name, () => { looks.remember('Transition', { with: ['look', 'song'] }); if (!(cue.fade > 0)) cue.fade = 1; actions.setParam('transition', n); changed(); actions.refresh(); }, { on: Math.round(values.transition) === n }]), 'How looks go over, in every part')],
      ['Begins with…', () => openMenu(e, FADES.map(([s, name]) => [name, () => { remember('Fade'); cue.fade = s; changed(); }, { on: Math.abs(cue.fade - s) < 0.01 }]), 'How this part begins')],
      ['Split at the playhead', () => splitAt(app.position)], i > 0 && ['Join with the part before', () => removePart(i), { hint: 'Delete' }]], cue.label);
  }
  const removePart = (i) => { if (i < 1) return; remember('Join parts'); list().splice(i, 1); chosen = -1; changed(true); app.song.enter(); };
  function goTo(i) { chosen = i; const cue = list()[i]; if (indexAt(app.position) !== i) send('seek', { to: cue.t + 0.01 }); else if (apart !== null) app.song.enter(); canvas.focus({ preventScroll: true }); revision++; }

  function options(e) {
    const set = parts(), again = (next) => { cutToSong(next); };
    openPanel(e, [
      field('Pace', segmented('Pace', [['calm', 'Calm'], ['balanced', 'Balanced'], ['fast', 'Fast']], () => parts()?.pace, (v) => again({ pace: v }))),
      field('Looks from', choice('Looks from', [['presets', 'All presets'], app.doc.media && ['picture', 'Looks for my picture'], ['favourites', 'Favourites'], ...actions.folders().map((f) => [`folder:${f}`, f])].filter(Boolean), set.from, (v) => again({ from: v }))),
      field('Transition', choice('Transition', choicesOf(byId.transition), Math.round(values.transition), (v) => { looks.remember('Transition', { id: 'transition' }); actions.setParam('transition', Number(v)); })),
      h('div.links', {}, link('Show it once', actions.showTransition, { title: 'Plays it in the picture above' })),
      field('Colours', segmented('Colours', [['mine', 'Mine'], ['looks', 'From the looks']], () => parts()?.colours, (v) => { remember('Colours of the parts'); parts().colours = v; changed(); app.song.enter(); })),
      h('div.links', {}, link('Cut again', () => again()), link('Remove all parts', () => { clearParts(); })),
      h('p.note', {}, 'Parts you changed yourself keep their look. Right-click a part to choose how long its transition takes.')], 'Cut to the song');
  }

  // ------------------------------------------------------------ the beat
  function beat(e) {
    const m = app.map;
    if (!m) return toast('Still listening to the song. One moment.', 2000);
    const input = h('input', { type: 'number', min: 30, max: 300, step: 0.01, 'aria-label': 'Beats per minute', onchange() { put(Number(this.value) || app.map.bpm); } }), show = () => { input.value = app.map.bpm.toFixed(2); };
    const put = (bpm, one) => { actions.setGrid(bpm && regrid(clamp(bpm, 30, 300), one ?? app.map.timeAt(app.map.downbeat))); show(); };
    show();
    openPanel(e, [field('Tempo', h('div.custom', {}, input, 'BPM')), h('div.links', {}, link('Half', () => put(app.map.bpm / 2)), link('Double', () => put(app.map.bpm * 2)), link('A bar begins here', () => put(app.map.bpm, app.position), { title: 'Puts the first beat of a bar at the playhead' }), link('As heard', () => put(0))),
      h('p.note', {}, m.steady ? 'Found in the song. Correct it here if the lines miss the beat.' : 'This song speeds up and slows down, and the lines follow it.')], 'Beat');
  }
  /** How high the song stands between two moments. Close up, single hits show. */
  function loudness(a, b) {
    const peaks = app.track.peaks ?? [], { raw } = app, now = (peaks[Math.floor((a / length()) * peaks.length)] ?? 0) / 100;
    if (!raw || b - a > (length() / peaks.length) * 0.7) return now;
    let hit = 0;
    for (let i = Math.floor(a * raw.rate); i <= b * raw.rate; i++) hit = Math.max(hit, raw.all[i] ?? 0, raw.low[i] ?? 0);
    return now * (0.4 + 0.6 * Math.min(1, hit / 160));
  }
  /** Lines to snap to: from sixteenths to 32 bars, whatever has room. */
  function gridStep(room) {
    if (!app.map) return null;
    const across = ((view[1] - view[0]) * length() * app.map.bpm) / 60, wide = canvas.clientWidth / across;
    return [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128].find((s) => s * wide >= room) ?? 256;
  }
  const lineNear = (t, step) => { const m = app.map, b = Math.round((m.beatAt(t) - m.downbeat) / step) * step + m.downbeat; return clamp(m.timeAt(b), 0, length()); };
  const nearest = (t) => (app.map ? lineNear(t, 4) : t);
  /** Pulls a time to the closest line, if one is close. Alt lets go. */
  const snap = (t, e) => { const step = gridStep(9); if (!step || e?.altKey) return t; const to = lineNear(t, step); return Math.abs(xOf(to) - xOf(t)) < GAP ? to : t; };

  // ------------------------------------------------------------ curves
  function at(lane, t) {
    const p = lane.points, d = byId[lane.id];
    let i = 0;
    while (i < p.length && p[i][0] <= t) i++;
    if (i === 0) return p[0][1];
    if (i === p.length || steps(d)) return p[i - 1][1];
    const [t0, a] = p[i - 1], [t1, b] = p[i];
    const k = (t - t0) / Math.max(1e-6, t1 - t0), bend = p[i - 1][2];       // 1 eases, 2 waits for the next point
    return bend === 2 ? a : a + (b - a) * (bend === 1 ? k * k * (3 - 2 * k) : k);
  }
  function put(lane, t, u) {
    const near = lane.points.findIndex((p) => Math.abs(p[0] - t) < 0.01);
    if (near >= 0) lane.points[near][1] = u;
    else { lane.points.push([t, u]); lane.points.sort((a, b) => a[0] - b[0]); }
  }
  const mine = (lane) => { delete lane.by; };                              // once touched, "Cut again" leaves it alone

  const xOf = (t) => ((t / length() - view[0]) / (view[1] - view[0])) * canvas.clientWidth;
  const tOf = (x) => clamp((view[0] + (x / canvas.clientWidth) * (view[1] - view[0])) * length(), 0, length());
  const words = () => (isTimed(app.doc.text.lines) ? parseLines(app.doc.text.lines).map((l, i) => ({ ...l, i })).filter((l) => l.t !== undefined).sort((a, b) => a.t - b.t) : []);
  function rows() { let y = RULER; const r = {}; r.parts = y; if (list().length) y += PARTS; r.wave = y; y += WAVE; r.words = y; if (words().length) y += WORDS; r.lanes = y; r.end = y + lanes().length * LANE; return r; }
  /** A lane shows the numbers that mean something, from its floor to its ceiling. */
  const full = (i) => reach(byId[lanes()[i]?.id] ?? {}), uOf = (y, i) => clamp(1 - (y - rows().lanes - i * LANE - 6) / (LANE - 12)) * full(i), yOf = (u, i, r = rows()) => r.lanes + i * LANE + 6 + (1 - Math.min(1, u / full(i))) * (LANE - 12);
  /** What is under the pointer. */
  function hit(x, y) {
    const r = rows();
    if (y < r.parts) return { row: 'ruler' };
    if (y < r.wave) { const l = list(), edge = l.findIndex((c, i) => i && Math.abs(xOf(c.t) - x) < 6); return { row: 'parts', edge, part: indexAt(tOf(x)) }; }
    if (y < r.words || (y < r.lanes && !words().length)) return { row: 'wave' };
    if (y < r.lanes) { const w = words(); return { row: 'words', word: w.find((l) => Math.abs(xOf(l.t) - x) < 7) ?? null, inside: [...w].reverse().find((l) => l.t <= tOf(x)) }; }
    const lane = Math.floor((y - r.lanes) / LANE), l = lanes()[lane];
    return l ? { row: 'lane', lane, point: l.points.findIndex((p) => Math.abs(xOf(p[0]) - x) < 8 && (steps(byId[l.id]) || Math.abs(yOf(p[1], lane, r) - y) < 10)) } : { row: '' };
  }

  function pointMenu(e, l, p) {
    const d = byId[l.id], shape = (n) => () => { remember('Curve'); mine(l); for (const q of picked.has(p) ? picked : [p]) { q.length = 2; if (n) q[2] = n; } changed(); };
    openMenu(e, [['Type a value…', () => typeValue(e, l, p)], ...(steps(d) ? [] : [['Straight to the next point', shape(0), { on: !p[2] }], ['Ease to the next point', shape(1), { on: p[2] === 1 }], ['Hold until the next point', shape(2), { on: p[2] === 2 }]]), l.points.length > 1 && ['Delete', () => { picked = picked.has(p) ? picked : new Set([p]); removePicked(); }, { hint: 'Delete' }]], d.name);
  }
  function typeValue(e, l, p) {
    const d = byId[l.id], input = h('input', { type: 'text', value: format(d, fromUnit(d, p[1])), 'aria-label': `${d.name} here` });
    const close = openPanel(e, [h('div.custom', {}, input, button('OK', () => done()))], `${d.name} at ${clock(p[0])}`);
    const done = () => { const v = parse(d, input.value); if (v !== null) { remember('Curve'); mine(l); p[1] = toUnit(d, v); changed(); } close(); };
    input.onkeydown = (k) => { k.stopPropagation(); if (k.key === 'Enter') done(); else if (k.key === 'Escape') close(); };
    input.select(); input.focus();
  }
  function removePicked() { remember('Delete points'); for (const l of lanes()) { const rest = l.points.filter((p) => !picked.has(p)); if (rest.length !== l.points.length) { mine(l); l.points = rest.length ? rest : [l.points[0]]; } } picked.clear(); changed(); }
  const laneMenu = (e, l) => { if (l) openMenu(e, [['Copy curve', () => { copied = JSON.stringify(l.points); }], copied && ['Paste curve', () => { remember('Paste curve'); mine(l); l.points = JSON.parse(copied); changed(); }], l.points.length > 1 && ['Select all points', () => { picked = new Set(l.points); revision++; }], l.points.length > 1 && ['Clear curve', () => { remember('Clear curve'); mine(l); l.points = [l.points[0]]; changed(); }], ['Remove lane', () => removeLane(l)]], byId[l.id]?.name); else e.preventDefault(); };
  function removeLane(l) { remember(`Lane ${byId[l.id]?.name}`); lanes().splice(lanes().indexOf(l), 1); letGo(timeline.has); changed(true); }

  // ------------------------------------------------------------ pointer and keys
  const place = (e) => inside(canvas, e);
  canvas.oncontextmenu = (e) => {
    const [x, y] = place(e), on = hit(x, y);
    if (on.row === 'parts') return partMenu(e, on.part);
    if (on.row === 'words' && on.inside) return openMenu(e, [['Begin at the playhead', () => { actions.edit('Lyrics', () => { app.doc.text.lines = setTime(app.doc.text.lines, on.inside.i, app.position); }); revision++; actions.refresh(); }], ['Take its time off', () => { actions.edit('Lyrics', () => { app.doc.text.lines = setTime(app.doc.text.lines, on.inside.i); }); revision++; actions.refresh(); }]], on.inside.text || 'Nothing shown');
    const l = lanes()[on.lane];
    if (on.row === 'lane' && on.point >= 0) return pointMenu(e, l, l.points[on.point]);
    if (on.row === 'lane') return laneMenu(e, l);
    openMenu(e, [['New part here', () => splitAt(tOf(x))]]);
  };
  canvas.onpointerdown = (e) => {
    if (e.button) return;
    const [x, y] = place(e), on = hit(x, y);
    canvas.setPointerCapture(e.pointerId);
    if (on.row !== 'lane') picked.clear();
    if (on.row === 'parts' && on.edge > 0) { remember('Move a cut'); drag = { edge: on.edge }; chosen = on.edge; revision++; return; }
    if (on.row === 'parts') { drag = { part: on.part, x }; return; }
    if (on.row === 'words' && on.word) { looks.remember('Lyrics', { with: ['extras'] }); drag = { word: on.word.i }; return; }
    if (on.row !== 'lane') { drag = { seek: true }; send('seek', { to: tOf(x) }); return; }
    if (on.point < 0 && e.shiftKey) { drag = { box: [x, y, x, y] }; return; }
    remember('Curve');
    const l = lanes()[on.lane];
    mine(l);
    let p = l.points[on.point];
    if (!p) { p = [snap(tOf(x), e), uOf(y, on.lane)]; l.points.push(p); l.points.sort((a, b) => a[0] - b[0]); }
    if (e.shiftKey) { if (picked.has(p)) picked.delete(p); else picked.add(p); } else if (!picked.has(p)) picked = new Set([p]);
    drag = { lane: on.lane, point: p, from: [...picked].map((q) => [q, q[0], q[1]]), start: [p[0], p[1]] };
    changed();
  };
  canvas.onpointermove = (e) => {
    const [x, y] = place(e);
    hover = { x, y };
    if (!drag) { const on = hit(x, y); canvas.style.cursor = on.edge > 0 || on.word ? 'ew-resize' : on.row === 'lane' && on.point >= 0 ? 'grab' : 'default'; revision++; return; }
    if (drag.seek) return send('seek', { to: tOf(x) });
    if (drag.part !== undefined) return;
    if (drag.box) { drag.box[2] = x; drag.box[3] = y; revision++; return; }
    if (drag.edge) { const l = list(), t = snap(tOf(x), e); l[drag.edge].t = clamp(t, l[drag.edge - 1].t + 0.2, (l[drag.edge + 1]?.t ?? length()) - 0.2); l[drag.edge].own ??= false; revision++; return; }
    if (drag.word !== undefined) { app.doc.text.lines = setTime(app.doc.text.lines, drag.word, snap(tOf(x), e)); actions.extrasChanged(); revision++; return; }
    const t = snap(tOf(x), e), dt = t - drag.start[0], du = uOf(y, drag.lane) - drag.start[1];
    for (const [q, t0, u0] of drag.from) { q[0] = clamp(t0 + dt, 0, length()); q[1] = clamp(u0 + du); }
    for (const l of lanes()) l.points.sort((a, b) => a[0] - b[0]);
    revision++;
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (drag?.box) { const [a, b, c, d] = drag.box, r = rows(); lanes().forEach((l, i) => l.points.forEach((p) => { const px = xOf(p[0]), py = yOf(p[1], i, r); if (px > Math.min(a, c) && px < Math.max(a, c) && py > Math.min(b, d) && py < Math.max(b, d)) picked.add(p); })); revision++; }
    else if (drag?.part !== undefined && e.type === 'pointerup') goTo(drag.part); else if (drag && !drag.seek) { changed(); if (drag.edge) app.song.enter(); if (drag.word !== undefined) actions.refresh(); }
    drag = null;
  };
  canvas.onpointerleave = () => { hover = null; revision++; };
  canvas.ondblclick = (e) => { const [x, y] = place(e), on = hit(x, y), l = lanes()[on.lane]; if (on.row === 'lane' && on.point >= 0) typeValue(e, l, l.points[on.point]); else if (on.row === 'parts' && on.edge < 1) { goTo(on.part); actions.browse('presets'); } };
  canvas.onkeydown = (e) => {
    const chord = e.ctrlKey || e.metaKey, all = [...picked];
    if ((e.key === 'Delete' || e.key === 'Backspace') && (all.length || chosen > 0)) { if (all.length) removePicked(); else removePart(chosen); } else if (chord && e.key === 'c' && all.length) { const t0 = Math.min(...all.map((p) => p[0])); copied = JSON.stringify(all.map((p) => [p[0] - t0, ...p.slice(1)])); toast(`${all.length} points copied.`, 1200); }
    else if (chord && e.key === 'v' && copied) { const l = lanes().find((x) => x.points.some((p) => picked.has(p))) ?? lanes()[0]; if (!l) return; remember('Paste points'); mine(l); const from = snap(app.position); picked.clear(); for (const [t, ...rest] of JSON.parse(copied)) { if (from + t > length()) continue; const p = [from + t, ...rest]; l.points = l.points.filter((q) => Math.abs(q[0] - p[0]) > 0.01); l.points.push(p); picked.add(p); } l.points.sort((a, b) => a[0] - b[0]); changed(); }
    else if (/^Arrow/.test(e.key) && all.length) { remember('Curve', 'points'); const by = e.shiftKey ? 0.001 : 0.01, step = app.map ? ((gridStep(9) ?? 1) * 60) / app.map.bpm : 0.1; for (const p of all) { if (e.key === 'ArrowUp') p[1] = clamp(p[1] + by); if (e.key === 'ArrowDown') p[1] = clamp(p[1] - by); if (e.key === 'ArrowLeft') p[0] = clamp(p[0] - step, 0, length()); if (e.key === 'ArrowRight') p[0] = clamp(p[0] + step, 0, length()); } for (const l of lanes()) l.points.sort((a, b) => a[0] - b[0]); changed(); }
    else if (/^Arrow(Left|Right)/.test(e.key) && list().length) goTo(clamp((chosen < 0 ? indexAt(app.position) : chosen) + (e.key === 'ArrowRight' ? 1 : -1), 0, list().length - 1)); else return;
    e.preventDefault(); e.stopPropagation();
  };
  function zoom(k, x = canvas.clientWidth / 2) { const [a, b] = view, w = b - a, f = x / canvas.clientWidth, next = clamp(w * k, Math.min(1, 4 / length()), 1), start = clamp(a + f * (w - next), 0, 1 - next); view = [start, start + next]; revision++; }
  const pan = (by) => { const w = view[1] - view[0], start = clamp(view[0] + by * w, 0, 1 - w); view = [start, start + w]; revision++; };
  canvas.addEventListener('wheel', (e) => {
    const body = canvas.closest('.body'), over = hit(...place(e)).row === 'lane' && body.scrollHeight > body.clientHeight;
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) pan((e.deltaX || e.deltaY) / 900); else if (over && !e.ctrlKey) return; else zoom(e.deltaY > 0 ? 1.18 : 1 / 1.18, place(e)[0]);
    e.preventDefault();
  }, { passive: false });
  over.onpointerdown = (e) => { over.setPointerCapture(e.pointerId); over.onpointermove(e); };
  over.onpointermove = (e) => { if (!over.hasPointerCapture(e.pointerId)) return; const w = view[1] - view[0], start = clamp(inside(over, e)[0] / over.offsetWidth - w / 2, 0, 1 - w); view = [start, start + w]; revision++; };

  // ------------------------------------------------------------ what the app uses
  const timeline = {
    get writing() { return recording && app.track.playing; },
    get parts() { return list(); }, get part() { return list()[current < 0 ? indexAt(app.position) : current]; }, get rests() { return apart !== null; },
    cutToSong, splitAt, options,
    /** Is it a part of the song that brings a look now, and not a hand? */
    get leading() { return entering; },
    has: (id) => !!song() && lanes().some((l) => l.id === id),
    /** A video that fades in and out is black at both ends. While the song rests there, the picture shows the look instead. */
    waits: () => !live && (app.position < 0.05 || app.position > length() - 0.2) && !held.has('fade') && timeline.has('fade'),
    addLane(id) {
      if (!byId[id] || !song()) return;
      if (!timeline.has(id)) { remember(`Lane ${byId[id].name}`); lanes().push({ id, points: [[0, toUnit(byId[id], values[id])]] }); if (apart === null) lend(id); changed(); }
      app.doc.timeline = true;
      timeline.refresh();
    },
    /** A slider was moved by hand: write it down, or keep the lane quiet while the hand is on it. */
    touch(id) {
      if (!song() || apart !== null || (live && id === 'fade')) return;
      const u = toUnit(byId[id], values[id]);
      if (timeline.writing) {
        if (!timeline.has(id)) { lend(id); lanes().push({ id, points: [[0, u]] }); timeline.refresh(); }
        // One pass of the hand ends when it lets go, or after half a second without a move: a MIDI knob never says that it was let go. What was there before the next move then stays.
        const lane = lanes().find((l) => l.id === id), now = performance.now(), last = held.has(id) || now - (wrote.get(id) ?? -1e9) < 500 ? lane.lastWrite ?? app.position : app.position;
        mine(lane);
        lane.points = lane.points.filter((p) => p[0] <= last || p[0] > app.position);
        put(lane, app.position, u);
        Object.defineProperty(lane, 'lastWrite', { value: app.position, writable: true, configurable: true, enumerable: false });
        wrote.set(id, now);
        changed();
      } else {
        const lane = lanes().find((l) => l.id === id), one = lane?.points.length === 1;          // a value that holds over the whole song can be changed at any time
        if (lane && (one || !app.track.playing)) { mine(lane); if (one) lane.points[0][1] = u; else put(lane, app.position, u); changed(); }
      }
    },
    /** Does one value of this group hold over the whole song? */
    holds: (ids) => !!song() && ids.some(holdOf),
    /** Uses these values, as they are now, in every part, or gives every part its own back. */
    spread(ids) {
      remember('The same in the whole song');
      const names = hold(ids, (id) => id === ids[0] || Math.abs(values[id] - byId[id].default) > 1e-4);
      changed(true); actions.refresh();
      toast(names.length ? `${listed(names)} now ${names.length > 1 ? 'hold' : 'holds'} in the whole song.` : 'A curve already leads this over the song.', 5000, names.length ? { text: 'Undo', run: actions.undo } : undefined);
    },
    gather(ids) {
      remember('Every part its own');
      const all = lanes();
      for (const lane of ids.map(holdOf).filter(Boolean)) all.splice(all.indexOf(lane), 1);
      letGo(timeline.has);
      app.song.enter();
      changed(true); actions.refresh();
    },
    /** The look beside the one that shows, as it is in the song. */
    beside() {
      const l = list(), i = l.length ? indexAt(app.position) : -1, cue = l[i - 1] ?? l[i + 1], look = cue && lookOf(cue);
      return look && { ...look, params: { ...look.params, ...Object.fromEntries(lanes().filter((x) => byId[x.id]).map((x) => [x.id, values[x.id]])) } };
    },
    /** Something about the look was changed by hand. */
    touched() {
      if (entering || !entry || app.exporting.state === 'rendering') return;
      clearTimeout(keeping);
      keeping = setTimeout(keepNow, 400);
    },
    hold(id, down) { if (down) held.set(id, values[id]); else { held.delete(id); wrote.delete(id); } },
    /** A preset got another name: its parts go along. */
    renamed(from, to) { const mine = called(from); for (const c of mine) c.look = { ...c.look, name: to }; if (mine.length) changed(); },
    /** A preset goes away: the parts that use it keep its look as their own. */
    kept(p) { const mine = called(p.name), { name, params, mods, palette } = structuredClone({ ...p, thumb: undefined }); for (const c of mine) c.look = { name, params: { ...params }, mods: { ...mods }, palette }; if (mine.length) changed(); return mine.length; },
    /** The next apply() starts from nothing, as at the beginning of a video. */
    restart() { keepNow(); forget(); live = false; },
    /** A project was opened. No curve leads yet, whatever one was doing when it was closed. */
    opened() { timeline.restart(); letGo(); },
    /** Sets the part and every automated control for this moment. */
    apply(t, quiet = false) {
      if (!song()) return;
      if (song() !== known) { known = song(); forget(); live = false; }
      if (!quiet) { if (rests(t)) return; letGo(timeline.has); }
      const i = indexAt(t);
      if (i !== current && i >= 0) enter(i, t, quiet);
      actions.along?.(i > 0 && list()[i].fade > 0 ? t - list()[i].t : list().length ? Infinity : undefined);          // how far a transition is, by the song
      const soon = list()[i + 1];
      if (!quiet && soon && soon.t - t < 4 && ready !== i + 1) { ready = i + 1; const look = lookOf(soon); if (look) looks.prepare(look); }
      if (!quiet) for (const { id } of lanes()) if (byId[id]) lend(id);
      const next = curves(t);
      if (live && !quiet && timeline.has('fade') && !held.has('fade')) { if (values.fade < 1) next.fade = 1; else delete next.fade; }
      if ('presetSlot' in next) { change({ presetSlot: next.presetSlot }, quiet); slot(next.presetSlot, quiet); delete next.presetSlot; return timeline.apply(t, quiet); }
      if (Object.keys(next).length) change(next, quiet);
    },

    refresh() {
      root.hidden = !(app.doc.timeline && song());
      revision++;
      if (root.hidden) return;
      const has = list().length > 0, cut = button(has ? 'Cut again' : 'Cut to the song', () => cutToSong(), { className: has ? '' : 'rec', title: 'Finds the parts of the song and gives each one a look' });
      const add = h('select', { 'aria-label': 'Automate a control', onchange() { timeline.addLane(this.value); this.value = ''; } }, h('option', { value: '' }, 'Automate…'), ...[...new Set(defs.map((d) => d.group ?? 'Scene'))].map((g) => h('optgroup', { label: g }, ...defs.filter((d) => (d.group ?? 'Scene') === g && !timeline.has(d.id)).map((d) => h('option', { value: d.id }, d.name)))));
      bar.replaceChildren(h('button.round', { type: 'button', 'aria-label': 'Play or pause', title: 'Space', onclick: () => send('play') }, h('i')), time,
        cut, ...(has ? [button('Options', options)] : []), button('New part', () => splitAt(app.position), { title: 'Begins a part at the playhead' }), add,
        button('Write moves', () => { recording = !recording; timeline.refresh(); if (recording) toast('Play the song and move any slider. The moves are written down.', 4000); }, { 'aria-pressed': recording }),
        h('div.view', {}, button(app.map ? `${app.map.bpm.toFixed(app.map.bpm % 1 ? 1 : 0)} BPM` : 'Listening…', beat, { className: 'link', title: 'Tempo and first beat' }), link('−', () => zoom(1.5), { 'aria-label': 'Zoom out' }), link('+', () => zoom(1 / 1.5, xOf(app.position)), { 'aria-label': 'Zoom in' })), iconButton('close', 'Close (Z)', actions.toggleTimeline, { className: 'icon-button shut' }));
      bar.querySelector('.round i').className = app.track.playing ? 'pause' : 'play';
      const r = rows();
      whole = link('Whole song', () => { view = [0, 1]; revision++; }, { hidden: view[1] - view[0] > 0.999 });
      names.replaceChildren(h('div', { style: `height:${RULER}px` }, whole), ...(has ? [h('div', { style: `height:${PARTS}px` }, h('span', {}, 'Parts'), h('output', {}, String(list().length)))] : []), h('div', { style: `height:${WAVE}px` }), ...(r.lanes > r.words ? [h('div', { style: `height:${WORDS}px` }, h('span', {}, 'Lyrics'))] : []),
        ...lanes().map((l) => h('div.lane', { style: `height:${LANE}px`, oncontextmenu: (e) => laneMenu(e, l) }, h('span', { title: 'Right-click for more' }, byId[l.id]?.name ?? l.id), h('output'), iconButton('close', `Remove the ${byId[l.id]?.name} lane`, () => removeLane(l)))));
      box = null;
      built = [list().length, words().length > 0].join();
    },
    draw() {
      if (root.hidden) return;
      if (built !== [list().length, words().length > 0].join()) timeline.refresh();
      const w = canvas.parentElement.clientWidth, r = rows(), hgt = Math.max(r.end, r.lanes + 8), k = devicePixelRatio * (Number(root.style.zoom) || 1);
      if (app.track.playing && !drag) { const p = app.position / length(), size = view[1] - view[0]; if (size < 0.999 && p > view[1] - size * 0.04 && p < view[1] + size) { const start = clamp(p - size * 0.08, 0, 1 - size); view = [start, start + size]; } }
      const key = `${Math.round(xOf(app.position) * 2)} ${view} ${w} ${hgt} ${k} ${revision} ${app.position.toFixed(app.track.playing ? 0 : 1)}`;
      if (key === seen) return;
      seen = key;
      if (box !== `${w} ${hgt} ${k}`) { box = `${w} ${hgt} ${k}`; canvas.width = Math.round(w * k); canvas.height = Math.round(hgt * k); canvas.style.width = `${w}px`; canvas.style.height = `${hgt}px`; }
      time.textContent = `${clock(app.position)} / ${clock(length())}`;
      over.hidden = whole.hidden = view[1] - view[0] > 0.999; over.firstChild.style.cssText = `left:${view[0] * 100}%;width:${(view[1] - view[0]) * 100}%`;
      const g = canvas.getContext('2d'), accent = getComputedStyle(document.documentElement).getPropertyValue('--accent'), font = '11.5px "Segoe UI Variable Text", "Segoe UI", -apple-system, system-ui, sans-serif';
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, hgt);
      g.font = font; g.textBaseline = 'middle';
      // Bars, and beats when there is room.
      const m = app.map, fine = gridStep(9), label = gridStep(46);
      if (m) {
        const from = Math.floor((m.beatAt(tOf(0)) - m.downbeat) / fine) * fine, to = m.beatAt(tOf(w)) - m.downbeat;
        for (let b = from; b <= to; b += fine) { const x = xOf(m.timeAt(b + m.downbeat)), big = Math.abs(b / label - Math.round(b / label)) < 1e-6; if (x < 0) continue; g.fillStyle = big ? '#ffffff1c' : '#ffffff0c'; g.fillRect(Math.round(x), big ? 4 : RULER - 5, 1, hgt); if (big && b >= 0) { g.fillStyle = '#9f9f99'; g.fillText(label >= 4 ? String(b / 4 + 1) : `${Math.floor(b / 4) + 1}.${(Math.floor(b) % 4) + 1}`, x + 4, 10); } }
      } else for (let s = 0, by = [1, 2, 5, 10, 30, 60].find((x) => xOf(x) - xOf(0) > 50) ?? 120; s < length(); s += by) { g.fillStyle = '#9f9f99'; g.fillText(clock(s), xOf(s) + 4, 10); }

      list().forEach((c, i) => {
        const x0 = Math.max(-4, xOf(c.t)), x1 = Math.min(w + 4, xOf(list()[i + 1]?.t ?? length())) - 2, wide = x1 - x0, y = r.parts, high = PARTS - 6;
        if (wide < 1 || x1 < 0 || x0 > w) return;
        g.save();
        g.beginPath(); g.roundRect(x0, y, wide, high, 5); g.clip();
        g.fillStyle = '#2a2a28'; g.fillRect(x0, y, wide, high);
        const shot = shotOf(c);
        if (shot) for (let x = x0; x < x1; x += high * 16 / 9) g.drawImage(shot, x, y, high * 16 / 9, high);
        const shade = g.createLinearGradient(0, y, 0, y + high); shade.addColorStop(0, '#0000'); shade.addColorStop(1, '#000c'); g.fillStyle = shade; g.fillRect(x0, y, wide, high);
        if (wide > 34) { g.fillStyle = '#fff'; g.font = `600 ${font}`; g.fillText(c.look.params || lookNamed(c.look.name) ? c.label : `${c.label}: look is missing`, x0 + 7, y + high - 10, wide - 12); g.font = font; if (c.own && wide > 60) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x1 - 8, y + high - 10, 2.5, 0, 7); g.fill(); } }
        g.restore();
        if (i === chosen || i === current) { g.strokeStyle = i === chosen ? '#f2f2ee' : accent; g.lineWidth = 2; g.beginPath(); g.roundRect(x0 + 1, y + 1, wide - 2, high - 2, 4); g.stroke(); }
      });

      for (let x = 0; x < w; x += 3) { const t = tOf(x), y = Math.max(1, loudness(t, tOf(x + 3)) * (WAVE - 8)); g.fillStyle = t < app.position ? '#f2f2ee' : '#5a5a55'; g.fillRect(x, r.wave + (WAVE - y) / 2, 2, y); }

      const lines = words();
      lines.forEach((l, i) => { const x0 = xOf(l.t), x1 = xOf(lines[i + 1]?.t ?? length()) - 2; if (x1 < 0 || x0 > w || x1 - x0 < 2 || !l.text) return; g.save(); g.beginPath(); g.roundRect(x0, r.words + 2, x1 - x0, WORDS - 6, 4); g.clip(); g.fillStyle = '#2f2f2c'; g.fillRect(x0, r.words, x1 - x0, WORDS); g.fillStyle = '#f2f2ee'; g.fillText(l.text, Math.max(x0, 0) + 6, r.words + WORDS / 2 - 1); g.restore(); });

      lanes().forEach((lane, i) => {
        const d = byId[lane.id];
        if (!d) return;
        g.fillStyle = '#ffffff08'; g.fillRect(0, r.lanes + i * LANE + 2, w, LANE - 4);
        g.strokeStyle = accent; g.lineWidth = 1.5; g.beginPath();
        for (let x = 0; x <= w; x += 2) { const y = yOf(at(lane, tOf(x)), i, r); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
        for (const p of lane.points) { const x = xOf(p[0]); if (x < -6 || x > w + 6) continue; g.fillStyle = picked.has(p) ? '#ffffff' : accent; g.beginPath(); g.arc(x, yOf(p[1], i, r), picked.has(p) ? 4.5 : 3.5, 0, 7); g.fill(); }
        names.querySelectorAll('.lane')[i]?.querySelector('output')?.replaceChildren(format(d, values[d.id]));
      });
      if (drag?.box) { const [a, b, c, d] = drag.box; g.fillStyle = '#ffffff18'; g.fillRect(a, b, c - a, d - b); }
      const x = xOf(app.position); g.fillStyle = '#ffffff'; g.fillRect(x - 0.5, 0, 1.5, hgt);
      tip.hidden = !hover;
      if (hover) { const t = snap(tOf(hover.x)), on = drag?.point, l = lanes()[drag?.lane]; tip.textContent = on ? `${format(byId[l.id], fromUnit(byId[l.id], on[1]))}  ${clock(on[0])}` : `${clock(t)}${m ? `, bar ${Math.max(1, Math.floor((m.beatAt(t + 0.01) - m.downbeat) / 4) + 1)}` : ''}`; tip.style.transform = `translate(${clamp(hover.x + 10, 0, w - 90)}px, ${Math.max(0, hover.y - 24)}px)`; }
    },
  };
  return timeline;
}
