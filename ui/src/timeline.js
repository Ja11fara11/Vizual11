import { byId, defs, format, fromUnit, toUnit, values } from './params.js';
import { send } from './bridge.js';
import { h } from './dom.js';

const WAVE = 54, LANE = 58, LEFT = 150, steps = (d) => d.type !== 'float';

/** The song along the bottom of the standalone app, with a curve for every automated control. */
export function createTimeline(root, app, { change, save, slot, toast, refresh }) {
  let position = 0, view = [0, 1], held = null, drag = null, recording = false, selected = null, wrote = new Set(), size = '';
  const canvas = h('canvas'), names = h('div.lanes'), add = h('select', { 'aria-label': 'Automate a control', onchange() { timeline.addLane(this.value); this.value = ''; } });
  const rec = h('button', { type: 'button', title: 'Write slider moves into lanes while the song plays', onclick: () => { recording = !recording; rec.setAttribute('aria-pressed', recording); } }, 'Write moves');
  const undoStack = [];
  const time = h('output');
  root.append(h('div.tools', {}, h('button.play', { type: 'button', 'aria-label': 'Play or pause', onclick: () => send('play') }), time, add, rec,
    h('button.link', { type: 'button', onclick: () => { const back = undoStack.pop(); if (back) { lanes().splice(0, 99, ...JSON.parse(back)); changed(); } } }, 'Undo'),
    h('button.link', { type: 'button', onclick: () => { view = [0, 1]; } }, 'Whole song'), h('span.note', {}, 'Click to add a point, drag to move, right-click for curves, wheel to zoom')), h('div.body', {}, names, canvas));

  const lanes = () => ((app.doc.songs ??= {})[app.track.name] ??= []);
  const keepUndo = () => { undoStack.push(JSON.stringify(lanes())); if (undoStack.length > 50) undoStack.shift(); };
  const changed = () => { save(); size = ''; };
  const length = () => app.track.length || 1;
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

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

  const xOf = (t) => ((t / length() - view[0]) / (view[1] - view[0])) * canvas.clientWidth;
  const tOf = (x) => Math.max(0, Math.min(length(), (view[0] + (x / canvas.clientWidth) * (view[1] - view[0])) * length()));
  const uOf = (y, i) => Math.max(0, Math.min(1, 1 - (y - WAVE - i * LANE - 6) / (LANE - 12)));
  const yOf = (u, i) => WAVE + i * LANE + 6 + (1 - u) * (LANE - 12);
  const hit = (e) => {
    const lane = Math.floor((e.offsetY - WAVE) / LANE), l = lanes()[lane];
    return { lane: l ? lane : -1, point: l ? l.points.findIndex((p) => Math.abs(xOf(p[0]) - e.offsetX) < 8 && (steps(byId[l.id]) || Math.abs(yOf(p[1], lane) - e.offsetY) < 10)) : -1 };
  };
  /** Right-click a point, or a lane's name. */
  let menu = null, copied = null;
  function openMenu(e, items) {
    e.preventDefault(); e.stopPropagation();
    menu?.remove();
    menu = h('div.menu', { role: 'menu' }, ...items.filter(Boolean).map(([text, fn]) => h('button', { type: 'button', onclick() { menu.remove(); keepUndo(); fn(); changed(); } }, text)));
    document.body.append(menu);
    menu.style.left = `${Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)}px`;
    menu.querySelector('button').focus();
  }
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) menu.remove(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.isConnected) { e.stopPropagation(); menu.remove(); } }, true);
  canvas.oncontextmenu = (e) => {
    const { lane, point } = hit(e), l = lanes()[lane];
    if (!l || point < 0) return laneMenu(e, l);
    const p = l.points[point], shape = (n) => () => { p.length = 2; if (n) p[2] = n; };
    openMenu(e, [...(steps(byId[l.id]) ? [] : [['Straight to the next point', shape(0)], ['Ease to the next point', shape(1)], ['Hold until the next point', shape(2)]]), l.points.length > 1 && ['Delete point', () => l.points.splice(point, 1)]]);
  };
  const laneMenu = (e, l) => { if (l) openMenu(e, [['Copy curve', () => { copied = JSON.stringify(l.points); }], copied && ['Paste curve', () => { l.points = JSON.parse(copied); }], l.points.length > 1 && ['Clear curve', () => { l.points = [l.points[0]]; }]]); else e.preventDefault(); };
  canvas.onpointerdown = (e) => {
    if (e.button) return;
    const { lane, point } = hit(e);
    canvas.setPointerCapture(e.pointerId);
    if (lane < 0) { drag = { seek: true }; send('seek', { to: tOf(e.offsetX) }); return; }
    keepUndo();
    const l = lanes()[lane];
    let index = point;
    if (index < 0) { const p = [tOf(e.offsetX), uOf(e.offsetY, lane)]; l.points.push(p); l.points.sort((a, b) => a[0] - b[0]); index = l.points.indexOf(p); }
    drag = { lane, point: l.points[index] };
    selected = l.points[index];
    changed();
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    if (drag.seek) return send('seek', { to: tOf(e.offsetX) });
    drag.point[0] = tOf(e.offsetX);
    drag.point[1] = uOf(e.offsetY, drag.lane);
    lanes()[drag.lane].points.sort((a, b) => a[0] - b[0]);
  };
  canvas.onpointerup = canvas.onpointercancel = () => { if (drag && !drag.seek) changed(); drag = null; };
  canvas.ondblclick = (e) => { const { lane, point } = hit(e), l = lanes()[lane]; if (point >= 0 && l.points.length > 1) { l.points.splice(point, 1); changed(); } };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [a, b] = view, w = b - a, x = e.offsetX / canvas.clientWidth, next = e.shiftKey ? w : Math.min(1, Math.max(0.005, w * (e.deltaY > 0 ? 1.2 : 1 / 1.2)));
    const start = Math.max(0, Math.min(1 - next, e.shiftKey ? a + w * 0.1 * Math.sign(e.deltaY) : a + x * (w - next)));
    view = [start, start + next];
  }, { passive: false });

  app.song = { copy: () => app.track.name && { name: app.track.name, lanes: structuredClone(lanes()) }, restore(x) { if (x) { app.doc.songs[x.name] = structuredClone(x.lanes); size = ''; } } };
  const timeline = {
    get position() { return position; }, set position(t) { position = t; },
    get writing() { return recording && app.track.playing; },
    has: (id) => app.track.name && lanes().some((l) => l.id === id),
    addLane(id) {
      if (!byId[id] || !app.track.name) return;
      if (!timeline.has(id)) { keepUndo(); lanes().push({ id, points: [[0, toUnit(byId[id], values[id])]] }); changed(); }
      if (!app.doc.timeline) { app.doc.timeline = true; refresh(); }
    },
    /** A slider was moved by hand: write it down, or keep the lane quiet while the hand is on it. */
    touch(id) {
      if (!app.track.name) return;
      const u = toUnit(byId[id], values[id]);
      if (timeline.writing) {
        if (!wrote.size) keepUndo();
        if (!timeline.has(id)) lanes().push({ id, points: [[0, u]] });
        const lane = lanes().find((l) => l.id === id), last = wrote.has(id) ? lane.lastWrite ?? position : position;
        lane.points = lane.points.filter((p) => p[0] <= last || p[0] > position);
        put(lane, position, u);
        Object.defineProperty(lane, 'lastWrite', { value: position, writable: true, configurable: true, enumerable: false });
        wrote.add(id);
        changed();
      } else if (!app.track.playing) {
        const lane = lanes().find((l) => l.id === id);
        if (lane) { if (lane.points.length === 1) lane.points[0][1] = u; else put(lane, position, u); changed(); }
      }
    },
    hold(id, down) { held = down ? id : null; if (!down) wrote.delete(id); },
    /** Sets every automated control for this moment. */
    apply(t, quiet = false) {
      if (!app.track.name) return;
      const next = {};
      for (const lane of lanes()) {
        if (lane.id === held || !byId[lane.id]) continue;
        const v = fromUnit(byId[lane.id], at(lane, t));
        if (Math.abs(v - values[lane.id]) > 1e-4) next[lane.id] = v;
      }
      if ('presetSlot' in next) { change({ presetSlot: next.presetSlot }, quiet); slot(next.presetSlot, quiet); delete next.presetSlot; return timeline.apply(t, quiet); }
      if (Object.keys(next).length) change(next, quiet);
    },

    refresh() {
      root.hidden = !(app.doc.timeline && app.track.name);
      if (root.hidden) return;
      add.replaceChildren(h('option', { value: '' }, 'Automate…'), ...defs.filter((d) => !timeline.has(d.id)).map((d) => h('option', { value: d.id }, d.name)));
      names.replaceChildren(...lanes().map((l, i) => h('div', { title: 'Right-click to copy or paste', oncontextmenu: (e) => laneMenu(e, l) }, h('span', {}, byId[l.id]?.name ?? l.id), h('output'), h('button.link', { type: 'button', 'aria-label': `Remove the ${byId[l.id]?.name} lane`, onclick() { keepUndo(); lanes().splice(i, 1); changed(); } }, '×'))));
    },
    draw() {
      if (root.hidden) return;
      const list = lanes(), w = canvas.parentElement.clientWidth - LEFT, hgt = WAVE + Math.max(1, list.length) * LANE, k = devicePixelRatio, key = `${w} ${hgt} ${k} ${list.map((l) => l.id)}`;
      if (key !== size) { size = key; canvas.width = w * k; canvas.height = hgt * k; canvas.style.width = `${w}px`; canvas.style.height = `${hgt}px`; timeline.refresh(); }
      time.textContent = `${clock(position)} / ${clock(length())}`;
      root.querySelector('.play').textContent = app.track.playing ? 'Pause' : 'Play';
      const g = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), accent = css.getPropertyValue('--accent');
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, w, hgt);
      const peaks = app.track.peaks ?? [];
      for (let x = 0; x < w; x += 3) { const v = (peaks[Math.floor((tOf(x) / length()) * peaks.length)] ?? 0) / 100, y = Math.max(1, v * (WAVE - 14)); g.fillStyle = tOf(x) < position ? '#f2f2ee' : '#5a5a57'; g.fillRect(x, (WAVE - y) / 2, 2, y); }
      if (!list.length) { g.fillStyle = '#9b9b96'; g.font = '12.5px "Segoe UI", system-ui'; g.fillText('Pick a control under Automate to draw a curve for it.', 8, WAVE + 30); }
      list.forEach((lane, i) => {
        const d = byId[lane.id];
        if (!d) return;
        g.fillStyle = '#ffffff08'; g.fillRect(0, WAVE + i * LANE + 2, w, LANE - 4);
        g.strokeStyle = accent; g.lineWidth = 1.5; g.beginPath();
        for (let x = 0; x <= w; x += 2) { const y = yOf(at(lane, tOf(x)), i); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
        for (const p of lane.points) { const x = xOf(p[0]); if (x < -6 || x > w + 6) continue; g.fillStyle = p === selected ? '#ffffff' : accent; g.beginPath(); g.arc(x, yOf(p[1], i), 4, 0, 7); g.fill(); }
        names.children[i]?.querySelector('output')?.replaceChildren(format(d, values[d.id]));
      });
      const x = xOf(position); g.fillStyle = '#ffffff'; g.fillRect(x, 0, 1, hgt);
    },
  };
  return timeline;
}
