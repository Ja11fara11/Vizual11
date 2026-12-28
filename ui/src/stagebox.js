import { h } from './dom.js';
import { send } from './bridge.js';
import { byId, values } from './params.js';
import { parseRatio } from './ratio.js';
import { SCENE_INFO } from './scenes/index.js';

/** Where phone apps lay their buttons and captions over a video, in a picture of 1080 x 1920: the middle ground of what guides say. */
const SAFE = { left: 60, right: 120, top: 200, bottom: 320 };
const NEAR = 7, REST = 2500, DEG = 180 / Math.PI;
const same = (a, b) => a?.key === b?.key;

/** Takes hold of what lies on the picture: the logo, the words and extra pictures can be dragged, sized and turned where they are. */
export function createStageBox(screen, app, actions, { engine, busy }) {
  const canvas = screen.querySelector('canvas'), { looks } = actions;
  const box = h('div', { id: 'hold', tabIndex: 0, hidden: true }, h('b'), ...['nw', 'ne', 'se', 'sw'].map((c) => h(`i.${c}`, { title: 'Size' })), h('i.turn', { title: 'Turn. Shift: steps of 15°' }));
  const hover = h('div', { id: 'over', hidden: true }, h('span')), lines = ['x', 'y'].map((a) => h(`div.guide.${a}`, { hidden: true })), safe = h('div', { id: 'safe', hidden: true }, h('span', {}, 'Buttons and captions stay outside'));
  canvas.after(safe, hover, ...lines, box);
  let picked = '', over = null, drag = null, moved = -1e9, tab = null, frame = null;

  /** Something made of parameters. `ids` are x, y, size and turn. */
  function fromParams(key, name, page, ids, half, extra = 0, way = 1) {
    const all = Object.values(ids), { live } = engine.motion, line = actions.timeline;
    return {
      key, name, page, half, way,
      at: { x: live[ids.x], y: live[ids.y], size: live[ids.size], turn: live[ids.turn] + extra },
      own: () => ({ x: values[ids.x], y: values[ids.y], size: values[ids.size], turn: values[ids.turn] }),
      most: (k) => [byId[ids[k]].min, byId[ids[k]].max],
      put(next) { for (const k in next) actions.setParam(ids[k], next[k]); },
      begin(id) { looks.remember(`${name} on the picture`, { id, with: all.some((id) => line?.has(id)) || line?.writing ? ['look', 'song'] : ['look'] }); for (const id of all) { line?.hold(id, true); send('gesture', { id, down: true }); } },
      end() { for (const id of all) { line?.hold(id, false); send('gesture', { id, down: false }); } },
      home: () => Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, byId[id].default])),
    };
  }
  /** What can be taken hold of now, the topmost first. */
  function things() {
    const { live } = engine.motion, { text } = app.doc, list = [], info = SCENE_INFO[live.scene ?? values.scene], reach = engine.bare ? 0.6 : info.logo?.call ? info.logo(live) : info.logo ?? 0.6;
    if (text.lines?.trim() && live.textOpacity > 0) { const [w, high] = engine.text.extent(text), k = 0.92 * live.textSize; list.push(fromParams('words', 'Words', 'Text', { x: 'textX', y: 'textY', size: 'textSize', turn: 'textRotation' }, [w * k, high * k * 0.5])); }
    for (const m of [...(app.doc.marks ?? [])].reverse()) {
      const pick = () => ({ x: m.x, y: m.y, size: m.size, turn: m.turn });
      if (m.opacity > 0) list.push({ key: `mark:${m.id}`, name: m.name, page: 'Logo', mark: m, half: engine.marks.half(m), at: pick(), own: pick, most: (k) => ({ x: [-1, 1], y: [-1, 1], size: [0.05, 2], turn: [-180, 180] })[k],
        put: (next) => Object.assign(m, next), begin(id) { looks.remember(m.name, { id, with: ['extras'] }); }, end() { actions.extrasChanged(); actions.refresh(); }, home: () => ({ size: 0.3, turn: 0 }) });
    }
    if (live.logoOpacity > 0 && reach && engine.logo) { const k = reach * live.logoScale, [w, high] = engine.logo.half; list.push(fromParams('logo', 'Logo', 'Logo', { x: 'logoX', y: 'logoY', size: 'logoScale', turn: 'logoRotation' }, [w * k, high * k], engine.spin * DEG, info.turns)); }
    return list;
  }

  /** The picture on the screen, in CSS pixels, and `unit`: half its short side. */
  function measure() {
    const { width, height } = engine.picture, w = screen.clientWidth, high = screen.clientHeight, k = Math.min(w / width, high / height), W = width * k, H = height * k;
    frame = { left: (w - W) / 2, top: (high - H) / 2, w: W, h: H, x: w / 2, y: high / 2, unit: Math.min(W, H) / 2, tall: H / W > 1.6 };
  }
  const place = (t) => ({ x: frame.x + (t.at.x * frame.w) / 2, y: frame.y - (t.at.y * frame.h) / 2, w: t.half[0] * frame.unit, h: t.half[1] * frame.unit, turn: -t.at.turn * (t.way ?? 1) });
  /** A point of the screen, seen from the middle of a thing and turned as it is. */
  function from(t, e, turned = true) {
    const p = place(t), b = screen.getBoundingClientRect(), dx = e.clientX - b.left - p.x, dy = e.clientY - b.top - p.y, a = turned ? -p.turn / DEG : 0;
    return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a), p];
  }
  const under = (e) => { const all = things(), first = all.find((t) => t.key === picked); return [first, ...all].find((t) => { if (!t) return false; const [x, y, p] = from(t, e); return Math.abs(x) <= Math.max(12, p.w) && Math.abs(y) <= Math.max(12, p.h); }) ?? null; };
  const ready = () => !!app.doc.panel && !busy() && !!engine.motion.live;
  const lay = (el, p) => { el.style.cssText = `left:${p.x}px;top:${p.y}px;width:${2 * Math.max(8, p.w)}px;height:${2 * Math.max(8, p.h)}px;transform:translate(-50%,-50%) rotate(${p.turn}deg)`; };
  const wake = () => { moved = performance.now(); };

  /** Pulls a place to lines worth being on: the middle, other things, an even margin and what phone apps leave free. In pixels from the middle. */
  function pull(t, x, y, p) {
    const a = p.turn / DEG, hx = Math.abs(p.w * Math.cos(a)) + Math.abs(p.h * Math.sin(a)), hy = Math.abs(p.w * Math.sin(a)) + Math.abs(p.h * Math.cos(a)), W = frame.w / 2, H = frame.h / 2, m = 0.05 * 2 * frame.unit, k = frame.w / 1080;
    const others = things().filter((o) => !same(o, t)).map(place);
    const xs = [[0, 0], ...others.map((o) => [o.x - frame.x, o.x - frame.x]), [hx - W + m, m - W], [W - m - hx, W - m]], ys = [[0, 0], ...others.map((o) => [o.y - frame.y, o.y - frame.y]), [hy - H + m, m - H], [H - m - hy, H - m]];
    if (frame.tall) { xs.push([SAFE.left * k - W + hx, SAFE.left * k - W], [W - SAFE.right * k - hx, W - SAFE.right * k]); ys.push([SAFE.top * k - H + hy, SAFE.top * k - H], [H - SAFE.bottom * k - hy, H - SAFE.bottom * k]); }
    const best = (v, list) => list.reduce((b, c) => (Math.abs(c[0] - v) < Math.abs((b?.[0] ?? 1e9) - v) && Math.abs(c[0] - v) <= NEAR ? c : b), null), fx = best(x, xs), fy = best(y, ys);
    guide(0, fx?.[1]); guide(1, fy?.[1]);
    return [fx?.[0] ?? x, fy?.[0] ?? y];
  }
  function guide(axis, at) {
    const el = lines[axis];
    el.hidden = at === undefined;
    if (at !== undefined) el.style.cssText = axis ? `top:${frame.y + at}px;left:${frame.left}px;width:${frame.w}px` : `left:${frame.x + at}px;top:${frame.top}px;height:${frame.h}px`;
  }

  function pick(t, focus = true) { picked = t?.key ?? ''; wake(); draw(); if (t && focus) box.focus({ preventScroll: true }); else if (!t && document.activeElement === box) box.blur(); }
  const chosen = () => things().find((t) => t.key === picked);

  screen.addEventListener('pointermove', (e) => {
    if (!ready()) return;
    wake(); measure();
    if (!drag) { over = e.target === canvas || box.contains(e.target) ? under(e) : null; canvas.style.cursor = over ? 'move' : ''; return; }
    const { t, kind, x, y, was } = drag, dx = e.clientX - x, dy = e.clientY - y, p = place(t);
    if (!drag.on) { if (Math.hypot(dx, dy) < 3) return; drag.on = true; t.begin(); }
    if (kind === 'move') {
      let nx = (was.x * frame.w) / 2 + dx, ny = (-was.y * frame.h) / 2 + dy;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) ny = (-was.y * frame.h) / 2; else nx = (was.x * frame.w) / 2; }
      if (e.altKey) { guide(0); guide(1); } else [nx, ny] = pull(t, nx, ny, p);
      put(t, { x: nx / (frame.w / 2), y: -ny / (frame.h / 2) });
    } else {
      const [px, py] = from(t, e, false);
      if (kind === 'size') put(t, { size: (was.size * Math.hypot(px, py)) / Math.max(4, drag.far) });
      else {
        let turn = was.turn + (drag.angle - Math.atan2(py, px)) * DEG * (t.way ?? 1);
        turn = ((turn + 540) % 360) - 180;
        const near = e.shiftKey ? Math.round(turn / 15) * 15 : Math.round(turn / 45) * 45;
        put(t, { turn: e.shiftKey || (!e.altKey && Math.abs(near - turn) < 3) ? near : turn });
      }
    }
  });
  function put(t, next) { for (const k in next) { const [a, b] = t.most(k); next[k] = Math.min(b, Math.max(a, next[k])); } t.put(next); }

  screen.addEventListener('pointerdown', (e) => {
    if (e.button || !ready() || !(e.target === canvas || box.contains(e.target))) return;
    measure();
    const handle = e.target.closest('#hold i'), t = handle ? chosen() : under(e), before = picked;
    pick(t, !!t);
    if (!t) return;
    e.preventDefault();
    screen.setPointerCapture(e.pointerId);
    const [px, py] = from(t, e, false);
    drag = { t, kind: !handle ? 'move' : handle.className === 'turn' ? 'turn' : 'size', x: e.clientX, y: e.clientY, was: t.own(), far: Math.hypot(px, py), angle: Math.atan2(py, px), before, on: false };
    over = null;
  });
  const drop = () => { if (!drag) return; const { t, on, before } = drag; drag = null; guide(0); guide(1); if (on) t.end(); else if (t.key !== before && t.mark && app.doc.tab === 'Logo') actions.refresh(); wake(); };
  screen.addEventListener('pointerup', drop);
  screen.addEventListener('pointercancel', drop);
  screen.addEventListener('pointerleave', () => { over = null; });
  screen.addEventListener('dblclick', (e) => { if (!ready() || !(e.target === canvas || e.target === screen || box.contains(e.target))) return; const t = under(e); if (t) actions.openThing(t); });       // the screen itself has it while it holds the pointer

  box.onkeydown = (e) => {
    const t = chosen(), way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], grow = { '+': 1.03, '=': 1.03, '-': 1 / 1.03 }[e.key];
    if (!t || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') pick(null);
    else if ((e.key === 'Delete' || e.key === 'Backspace') && t.mark) { actions.removeMark(t.mark); pick(null); }
    else if (e.key === 'Enter') actions.openThing(t);
    else if (way || grow) {
      const was = t.own(), far = e.shiftKey ? 10 : 1;
      t.begin(`keys:${t.key}`); put(t, way ? { x: was.x + (way[0] * far) / (frame.w / 2), y: was.y + (way[1] * far) / (frame.h / 2) } : { size: was.size * grow }); t.end();
      wake();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  /** Follows the picture. Called once for each frame. */
  function draw() {
    if (tab !== app.doc.tab) { tab = app.doc.tab; if (tab === 'Logo' || tab === 'Text') { const all = ready() ? things() : []; picked = (all.find((t) => t.key === picked && t.page === tab) ?? all.find((t) => t.key === (tab === 'Text' ? 'words' : 'logo')))?.key ?? ''; wake(); } }
    const on = ready(), awake = on && (drag || performance.now() - moved < REST || document.activeElement === box);
    const guiding = on && (awake || app.doc.export.safe) && parseRatio(app.doc.export.ratio) < 0.62;
    if (!awake && !guiding) { if (!box.hidden) box.hidden = true; if (!hover.hidden) hover.hidden = true; if (!safe.hidden) safe.hidden = true; if (!on) { over = null; drag = null; } return; }
    measure();
    const t = awake && picked ? chosen() : null;
    box.hidden = !t;
    if (t) { lay(box, place(t)); box.setAttribute('aria-label', `${t.name} on the picture. Arrow keys move it, plus and minus size it, Enter opens its settings.`); }
    const o = awake && !drag && over && over.key !== picked ? things().find((x) => x.key === over.key) : null;
    hover.hidden = !o;
    if (o) { lay(hover, place(o)); hover.firstChild.textContent = o.name; }
    safe.hidden = !(guiding && (app.doc.export.safe || drag?.on));
    if (!safe.hidden) { const k = frame.w / 1080; safe.style.cssText = `left:${frame.left + SAFE.left * k}px;top:${frame.top + SAFE.top * k}px;width:${frame.w - (SAFE.left + SAFE.right) * k}px;height:${frame.h - (SAFE.top + SAFE.bottom) * k}px`; }
  }

  return { draw, get picked() { return picked; }, pick(key) { picked = key; wake(); }, clear() { if (!picked) return false; pick(null); return true; } };
}
