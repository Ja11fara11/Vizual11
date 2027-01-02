import { h } from './dom.js';
import { icon } from './icons.js';
import { KNOBS, MOVES, RANGES, WAVES, byId, choicesOf, defaultMod, format, fromUnit, isMoving, parse, toUnit, values } from './params.js';
import { changeLibrary, library } from './library.js';
import { send } from './bridge.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

export const button = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);
export const iconButton = (name, label, onclick, props = {}) => h('button.icon-button', { type: 'button', title: label, 'aria-label': label.replace(/ \([^)]*\)$/, ''), onclick, ...props }, icon(name));
export const link = (text, onclick, props = {}) => h('button.link', { type: 'button', onclick, ...props }, text);
export const field = (name, control) => h('div.field', {}, h('span', {}, name), control);
export const check = (name, on, set, props = {}) => h('label.field', props, h('span', {}, name), h('input', { type: 'checkbox', checked: on, onchange() { set(this.checked); } }));
/** A list to pick from. An entry whose second part is a list is a group with that name. */
export const choice = (label, options, value, set) => h('select', { 'aria-label': label, onchange() { set(this.value); } },
  ...options.map(function one([v, text]) { return Array.isArray(text) ? h('optgroup', { label: v }, ...text.map(one)) : h('option', { value: v, selected: String(v) === String(value) }, text); }));
export const segmented = (label, options, get, set) => {
  const buttons = options.map(([value, text, title]) => button(text, () => { set(value); update(); }, title ? { title } : {}));
  const update = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', options[i][0] === get()));
  update();
  return Object.assign(h('div.segmented', { role: 'group', 'aria-label': label }, ...buttons), { update });
};
/** Several things that can each be on or off. */
export const chips = (label, options, isOn, toggle) => h('div.chips', { role: 'group', 'aria-label': label }, ...options.map(([id, text, title]) => {
  const b = button(text, () => { toggle(id); b.setAttribute('aria-pressed', isOn(id)); }, { 'aria-pressed': isOn(id), ...(title && { title }) });
  return b;
}));

/** Where a pointer is inside an element, in the element's own pixels, whatever size the interface is set to.
    Older WebKit reports boxes as if nothing were scaled, which shows in the width. */
export function inside(el, e) {
  const b = el.getBoundingClientRect(), zoom = library.ui.zoom ?? 1, told = b.width / (el.offsetWidth || 1), k = zoom !== 1 && Math.abs(told - 1) < Math.abs(told - zoom) ? zoom : 1;
  return [(e.clientX - b.left * k) / zoom, (e.clientY - b.top * k) / zoom];
}

// ------------------------------------------------------------ menus
let menu = null;
export const closeMenu = () => { const was = !!menu?.isConnected; menu?.remove(); menu = null; return was; };
/** Items are [text, action, { on, hint }]. Anything falsy is left out. */
export function openMenu(e, items, title) {
  e.preventDefault();
  e.stopPropagation();
  closeMenu();
  const from = document.activeElement, back = () => { closeMenu(); if (from?.isConnected) from.focus?.({ preventScroll: true }); };
  menu = h('div.menu', { role: 'menu' }, title && h('p.note', {}, title), ...items.filter(Boolean).map(([text, fn, { on, hint } = {}]) => h('button', { type: 'button', role: on === undefined ? 'menuitem' : 'menuitemcheckbox', ...(on !== undefined && { 'aria-checked': !!on }), onclick() { back(); fn(); } }, h('span', {}, text), hint && h('kbd', {}, hint))));
  menu.onkeydown = (k) => {
    const all = [...menu.querySelectorAll('button')], i = all.indexOf(document.activeElement);
    if (k.key === 'ArrowDown' || k.key === 'ArrowUp') all[(i + (k.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    else if (k.key === 'Escape') back(); else if (k.key !== 'Enter' && k.key !== ' ' && k.key !== 'Tab') return;
    k.stopPropagation();
    if (k.key !== 'Enter' && k.key !== ' ') k.preventDefault();
  };
  show(e);
  menu.querySelector('button')?.focus({ preventScroll: true });
}
/** Puts the menu where it was asked for: at the pointer, or at the button. */
function show(e) {
  const zoom = library.ui.zoom ?? 1, by = e.currentTarget?.matches?.('button') ? e.currentTarget.getBoundingClientRect() : null;
  menu.style.zoom = zoom;
  document.body.append(menu);
  const wide = menu.offsetWidth * zoom, high = menu.offsetHeight * zoom, at = by ? [by.left, by.bottom + 6 + high > innerHeight && by.top > high ? by.top - high - 6 : by.bottom + 6] : e.clientX || e.clientY ? [e.clientX, e.clientY] : (({ left, bottom }) => [left, bottom])(e.target.getBoundingClientRect());
  menu.style.left = `${Math.max(4, Math.min(at[0], innerWidth - wide - 8)) / zoom}px`;
  menu.style.top = `${Math.max(4, Math.min(at[1], innerHeight - high - 8)) / zoom}px`;
}
/** A few controls near what they belong to. Stays until you click elsewhere or press Escape. Returns what closes it. */
export function openPanel(e, children, title) {
  e.preventDefault();
  e.stopPropagation();
  closeMenu();
  const from = document.activeElement, close = () => { closeMenu(); if (from?.isConnected) from.focus?.({ preventScroll: true }); };
  menu = h('div.menu.sheet', { role: 'dialog', 'aria-label': title }, h('h3', {}, title), ...children.filter(Boolean));
  menu.onkeydown = (k) => { if (k.key !== 'Escape') return; close(); k.stopPropagation(); k.preventDefault(); };
  show(e);
  return close;
}
addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);

// ------------------------------------------------------------ sliders
/** Drag, click, type or nudge. Shift makes every move ten times finer, a double-click puts the default back.
    `get` and `set` work with real values, `toU` and `fromU` with positions from 0 to 1. */
export function slide({ name, label = name, get, set, reset, toU, fromU, text, read, zero = 0, home, step = 0.01, begin, end, extra = [], menu: onMenu }) {
  const track = h('div.track', { role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i.reach'), h('i.fill'), h('i.live'), h('i.thumb'));
  const out = button('', () => type(), { className: 'value', title: 'Click to type a value', tabIndex: -1 });
  const row = h('div.row', onMenu ? { oncontextmenu: onMenu } : {}, h('span.name', { title: onMenu ? 'Right-click for more' : '' }, name), ...extra, out, track);
  if (home !== undefined) track.append(h('i.home', { style: `left:${home * 100}%` }));
  let drag = null;

  function show() {
    const v = get(), u = clamp(toU(v));
    track.style.setProperty('--u', u);
    track.style.setProperty('--a', Math.min(u, zero));
    track.style.setProperty('--b', Math.max(u, zero));
    out.textContent = text(v);
    track.setAttribute('aria-valuenow', Math.round(u * 100));
    track.setAttribute('aria-valuetext', out.textContent);
    row.classList.toggle('changed-value', home !== undefined && Math.abs(u - home) > 1e-4);
  }
  const put = (u) => { set(fromU(clamp(u))); show(); };
  const nudge = (by) => { begin?.(); put(toU(get()) + by); end?.(); };
  const back = () => { if (!reset) return; begin?.(); reset(); show(); end?.(); };
  function type() {
    const input = h('input.value', { type: 'text', value: text(get()).replace('−', '-'), 'aria-label': `${label}, value` });
    let open = true;
    const close = (keep, focus) => {
      if (!open) return;
      open = false;
      const v = keep ? read(input.value) : null;
      if (v !== null && v !== undefined) { begin?.(); set(v); end?.(); }
      input.replaceWith(out);
      show();
      if (focus) track.focus({ preventScroll: true });
    };
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') close(true, true); else if (e.key === 'Escape') close(false, true); };
    input.onblur = () => close(true);
    out.replaceWith(input);
    input.focus();
    input.select();
  }

  track.onpointerdown = (e) => {
    if (e.button) return;
    track.setPointerCapture(e.pointerId);
    const wide = track.offsetWidth, [x] = inside(track, e), at = x / wide, now = toU(get());
    begin?.();
    drag = { x: e.clientX, u: e.shiftKey || Math.abs(at - now) * wide < 9 ? now : at, width: wide * (library.ui.zoom ?? 1) };
    if (drag.u !== now) put(drag.u);
    row.classList.add('held');
  };
  track.onpointermove = (e) => {
    if (!drag) return;
    drag.u += ((e.clientX - drag.x) / drag.width) * (e.shiftKey ? 0.1 : 1);
    if (e.clientX !== drag.x) put(drag.u);
    drag.x = e.clientX;
  };
  track.onpointerup = track.onpointercancel = () => { if (!drag) return; drag = null; row.classList.remove('held'); end?.(); };
  track.ondblclick = back;
  track.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const by = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: step * 10, PageDown: -step * 10 }[e.key];
    if (by !== undefined) nudge(by * (e.shiftKey ? 0.1 : 1));
    else if (e.key === 'Home') nudge(-2); else if (e.key === 'End') nudge(2);
    else if (e.key === 'Enter') type(); else if (e.key === 'Delete' || e.key === 'Backspace') back(); else return;
    e.preventDefault();
    e.stopPropagation();
  };
  show();
  return Object.assign(row, { show, type, track });
}
/** For numbers that are no parameters: a plain range, curved if it spans decades. */
export function number({ min, max, curve = 1, ...rest }) {
  const toU = (v) => clamp((v - min) / (max - min)) ** (1 / curve), fromU = (u) => min + (max - min) * u ** curve;
  return slide({ toU, fromU, zero: min < 0 && max > 0 ? toU(0) : 0, read: (t) => { const n = parseFloat(t.replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? clamp(n, min, max) : null; }, ...rest });
}

/** The sliders of the parameter table, with what the music does to them. */
export function createControls(app, actions, audio) {
  const { looks, midi } = actions, rows = {}, open = new Set(), ticking = new Set();
  const timeline = () => actions.timeline;
  const plain = (d) => d.name.replace(/^(Logo|EQ|Text|Layer|Frame) /, '');
  const knobName = (i) => app.doc.knobs?.[i]?.name || `Knob ${i + 1}`;
  const linked = (id) => (app.doc.knobs ?? []).some((k) => k?.links?.[id]);
  const keep = (d) => looks.remember(d.name, { id: d.id, with: timeline()?.has(d.id) || timeline()?.writing ? ['look', 'song'] : ['look'] });

  /** Right-click: the same choices everywhere. */
  function targetMenu(e, target, d) {
    const assigned = midi.label(target), mod = d && app.doc.mods[d.id];
    openMenu(e, [
      d && d.type !== 'choice' && !d.names && ['Type a value', () => rows[d.id]?.type?.(), { hint: 'Enter' }],
      d && ['Put the default back', () => { keep(d); actions.setParam(d.id, d.default); rows[d.id]?.show(); }, { hint: 'Double-click' }],
      d?.mod && isMoving(mod) && ['Stop its movement', () => { looks.remember(`Movement of ${plain(d)}`); delete app.doc.mods[d.id]; actions.touched(); actions.save(); actions.refresh(); }],
      d && app.track.name && !timeline()?.has(d.id) && ['Automate over the song', () => timeline().addLane(d.id)],
      d?.mod && !KNOBS.includes(d.id) && ['Put on a knob…', () => openMenu(e, KNOBS.map((_, i) => { const has = !!app.doc.knobs?.[i]?.links?.[d.id]; return [knobName(i), () => actions.linkKnob(i, d.id, has ? 0 : 0.5), { on: has }]; }), `Which knob turns ${plain(d)}?`)],
      [assigned ? `Learn again (now ${assigned})` : 'Learn MIDI or controller', () => midi.learn(target)],
      assigned && ['Remove assignment', () => midi.clear(target)],
    ], d ? plain(d) : undefined);
  }
  const action = (text, target, onclick, props = {}) => button(text, onclick, { oncontextmenu: (e) => targetMenu(e, target), ...props });

  function slider(d, name = plain(d)) {
    const tag = h('small'), badge = () => { tag.textContent = timeline()?.has(d.id) ? 'song' : midi.label(`param:${d.id}`); };
    const context = (e) => targetMenu(e, `param:${d.id}`, d);
    if (d.type === 'choice' && String(d.options) === 'Off,On') {
      const row = check(name, values[d.id] > 0, (v) => { keep(d); actions.setParam(d.id, v ? 1 : 0); }, { oncontextmenu: context, 'data-param': d.id }), box = row.querySelector('input');
      row.firstChild.append(tag);
      rows[d.id] = { show() { box.checked = values[d.id] > 0; }, badge, track: box };
      badge();
      return row;
    }
    if (d.type === 'choice' || d.names) {
      const pick = choice(d.name, d.names ? choicesOf(d) : d.options.map((o, i) => [i, o]), Math.round(values[d.id]), (v) => { keep(d); actions.setParam(d.id, Number(v)); if (['layer', 'time', 'textWrap'].includes(d.id)) actions.refresh(); });
      rows[d.id] = { show() { pick.value = Math.round(values[d.id]); }, badge };
      badge();
      return h('div.field', { oncontextmenu: context, 'data-param': d.id }, h('span', { title: 'Right-click for more' }, name, tag), pick);
    }
    // Gestures let the host record automation as one move.
    let held = false;
    const gesture = (down) => { if (held !== down) { held = down; timeline()?.hold(d.id, down); send('gesture', { id: d.id, down }); } };
    const toggle = d.mod && iconButton('wave', `Move ${name} with the music`, () => { open.has(d.id) ? open.delete(d.id) : open.add(d.id); unfold(); }, { 'aria-expanded': open.has(d.id) });
    toggle?.classList.add('modtoggle');
    const row = slide({
      name: h('span', {}, name, tag), label: name, get: () => values[d.id], set: (v) => actions.setParam(d.id, v), reset: () => actions.setParam(d.id, d.default),
      toU: (v) => toUnit(d, v), fromU: (u) => fromUnit(d, u), text: (v) => format(d, v), read: (t) => parse(d, t), home: toUnit(d, d.default), zero: d.min < 0 ? toUnit(d, 0) : 0,
      step: d.type === 'int' ? 1 / (d.max - d.min) : 0.01, begin: () => { keep(d); gesture(true); }, end: () => gesture(false), menu: context, extra: toggle ? [toggle] : [],
    });
    row.dataset.param = d.id;
    let box = null;
    function unfold() {
      box?.remove();
      box = null;
      toggle.setAttribute('aria-expanded', open.has(d.id));
      if (open.has(d.id)) row.append((box = h('div.mod', {}, ...movement(d, unfold, moved))));
    }
    /** How far the sound may push this control, and where it is now. */
    function moved() {
      const mod = app.doc.mods[d.id] ?? actions.stems.given()[d.id], on = d.mod && isMoving(mod);
      toggle?.classList.toggle('on', on);
      const u = toUnit(d, values[d.id]), to = on ? clamp(toUnit(d, clamp(values[d.id] + mod.amount * (d.max - d.min), d.min, d.max))) : u;
      row.track.style.setProperty('--from', Math.min(u, to));
      row.track.style.setProperty('--to', Math.max(u, to));
      row.classList.toggle('moves', on || linked(d.id));
    }
    rows[d.id] = { show() { row.show(); moved(); }, badge, type: row.type, track: row.track, live(live) { if (row.classList.contains('moves')) row.track.style.setProperty('--live', clamp(toUnit(d, live[d.id]))); } };
    badge();
    moved();
    if (toggle && open.has(d.id)) unfold();
    return row;
  }

  /** What moves one control, with the sound it listens to drawn live. */
  function movement(d, redraw, moved) {
    const mod = { ...defaultMod(), ...(app.doc.mods[d.id] ?? actions.stems.given()[d.id]) };
    const put = (next, again) => { looks.remember(`Movement of ${plain(d)}`, { id: `mod:${d.id}` }); Object.assign(mod, next); app.doc.mods[d.id] = { ...mod }; actions.touched(); actions.save(); moved(); if (again) redraw(); };
    const small = (key, name, min, max, curve, text) => number({ name, min, max, curve, get: () => mod[key], set: (v) => put({ [key]: v }), reset: () => put({ [key]: defaultMod()[key] }), text, ...(key === 'amount' && { read: (t) => { const n = parseFloat(t.replace('−', '-')); return Number.isFinite(n) ? clamp(n / 100, -1, 1) : null; } }) });
    const ms = (v) => `${Math.round(v)} ms`, out = [segmented('Move with', [['off', 'Off'], ['kick', 'Kick'], ['level', 'Volume'], ['range', 'Part'], ['wave', 'Wave']], () => (mod.source === 'part' ? 'range' : mod.source), (v) => put({ source: v, ...(v === 'range' && MOVES.includes(d.id) && !mod.by && { by: 'hits' }) }, true))];
    if (mod.source === 'off') return [...out, h('p.note', {}, 'Pick what should move it.')];
    if (mod.source === 'range' || mod.source === 'part') {
      const own = actions.stems.names(mod.source === 'part' ? mod.part : -1), alone = mod.source === 'part';
      if (own.length) out.push(h('p.note', {}, 'One instrument by itself'), h('div.chips', {}, ...own.map(([i, name]) => button(name, () => put({ source: 'part', part: i }, true), { 'aria-pressed': alone && mod.part === i }))), h('p.note', {}, 'Or a range of the whole mix'));
      if (!alone) out.push(bandPicker(mod, put));
      out.push(h('div.chips', {}, ...Object.entries(RANGES).map(([name, [low, high]]) => button(name, () => put({ source: 'range', low, high }, true), { 'aria-pressed': !alone && low === mod.low && high === mod.high, title: 'This part of the whole sound' }))),
        field('Follow', segmented('Follow', [['level', 'Its level', 'Louder pushes further'], ['hits', 'Its hits', 'Every hit pushes once']], () => mod.by ?? 'level', (v) => put({ by: v }))));
    }
    if (mod.source === 'wave') {
      out.push(field('Shape', choice('Shape', Object.entries(WAVES), mod.shape ?? 'sine', (v) => put({ shape: v }))), field('Length', choice('Length', [[0.25, '¼ beat'], [0.5, '½ beat'], [1, '1 beat'], [2, '2 beats'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars'], [32, '8 bars']], mod.beats, (v) => put({ beats: Number(v) }))));
    }
    out.push(strip(d.id), small('amount', 'Amount', -1, 1, 1, (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`));
    if (mod.source !== 'wave') out.push(small('attack', 'Attack', 1, 500, 2.5, ms), small('release', 'Release', 20, 3000, 2.5, ms));
    return out;
  }

  const canvas = (name, high, label) => h(`canvas.${name}`, { width: 472, height: high * 2, style: `height:${high}px`, 'aria-label': label });
  /** The spectrum with a window on it: drag its edges, or the window itself. */
  function bandPicker(mod, put) {
    const c = canvas('band', 48, 'Which part of the sound'), g = c.getContext('2d'), css = getComputedStyle(document.documentElement);
    let drag = null;
    const at = (e) => clamp(inside(c, e)[0] / c.offsetWidth) * 64;
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); const x = at(e), low = mod.low, high = mod.high + 1; drag = Math.abs(x - low) < 2.5 ? { edge: 'low' } : Math.abs(x - high) < 2.5 ? { edge: 'high' } : x > low && x < high ? { move: x - low, size: high - low } : { edge: 'high' }; if (drag.edge === 'high' && x < low) put({ low: Math.floor(x), high: Math.floor(x) }); };
    c.onpointermove = (e) => {
      const x = at(e);
      if (!drag) { c.style.cursor = Math.abs(x - mod.low) < 2.5 || Math.abs(x - mod.high - 1) < 2.5 ? 'ew-resize' : 'grab'; return; }
      if (drag.edge === 'low') put({ low: clamp(Math.round(x), 0, mod.high) });
      else if (drag.edge) put({ high: clamp(Math.round(x) - 1, mod.low, 63) });
      else { const low = clamp(Math.round(x - drag.move), 0, 64 - drag.size); put({ low, high: low + drag.size - 1 }); }
    };
    c.onpointerup = c.onpointercancel = () => { drag = null; };
    ticking.add(() => {
      const w = c.width / 64;
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = '#ffffff14'; g.fillRect(mod.low * w, 0, (mod.high + 1 - mod.low) * w, c.height);
      for (let i = 0; i < 64; i++) { const v = Math.max(0.03, audio.spectrum[i]) * c.height; g.fillStyle = i >= mod.low && i <= mod.high ? css.getPropertyValue('--accent') : '#6a6a66'; g.fillRect(i * w + 1, c.height - v, w - 2, v); }
      g.fillStyle = '#f2f2ee'; for (const x of [mod.low, mod.high + 1]) g.fillRect(clamp(x * w - 1.5, 0, c.width - 3), 0, 3, c.height);
    });
    return c;
  }
  /** The last three seconds: what is heard, and what the control makes of it. */
  function strip(id) {
    const c = canvas('strip', 26, 'Movement now'), g = c.getContext('2d'), css = getComputedStyle(document.documentElement), heard = [], made = [];
    ticking.add(() => {
      const e = actions.engine.motion.envelopes[id];
      heard.push(e?.now ?? 0); made.push(e?.v ?? 0);
      if (heard.length > 180) { heard.shift(); made.shift(); }
      g.clearRect(0, 0, c.width, c.height);
      const y = (v) => c.height - 2 - clamp(v) * (c.height - 4), line = (list, colour, wide) => { g.strokeStyle = colour; g.lineWidth = wide; g.beginPath(); list.forEach((v, i) => g.lineTo(((i + 180 - list.length) / 179) * c.width, y(v))); g.stroke(); };
      line(heard, '#5a5a57', 2);
      line(made, css.getPropertyValue('--accent'), 3);
    });
    return c;
  }

  return {
    rows, slider, action, targetMenu, plain, knobName,
    clear() { for (const id in rows) delete rows[id]; ticking.clear(); },
    unfold: (id) => open.add(id),
    tick() { const { live } = actions.engine.motion; for (const id in rows) rows[id].live?.(live); for (const fn of ticking) fn(); },
    /** Is this control away from its default, or moving? */
    busy: (d) => Math.abs(values[d.id] - d.default) > 1e-4 || isMoving(app.doc.mods[d.id]),
  };
}

/** A group that folds away and then says what is active in it. What is folded is remembered for the person, not the project. */
export function section(id, title, children, { summary, folded = false, tools } = {}) {
  const list = library.ui.folds ?? {}, shut = list[id] ?? folded;
  const note = h('small'), body = h('div.inside', { hidden: shut }, ...children.filter(Boolean));
  const head = h('button.head', { type: 'button', 'aria-expanded': !shut, onclick() {
    const now = !body.hidden;
    body.hidden = now; head.setAttribute('aria-expanded', !now); tell();
    changeLibrary((l) => { (l.ui.folds ??= {})[id] = now; }).catch(() => {});
  } }, h('span', {}, title), note, icon('down'));
  const tell = () => { note.textContent = body.hidden ? summary?.() ?? '' : ''; };
  tell();
  return Object.assign(h('section.group', { 'data-group': id }, h('div.top', {}, h('h2', {}, head), tools), body), { tell, open() { if (body.hidden) head.click(); } });
}
/** "Zoom Hit 45%, Shake 30%" */
export const activeOf = (controls, list) => () => list.filter((d) => controls.busy(d)).map((d) => `${controls.plain(d)} ${format(d, values[d.id])}`).slice(0, 2).join(', ');
export { byId };
