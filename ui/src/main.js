import './style.css';
import { Engine } from './engine.js';
import { Capture } from './capture.js';
import { buildLogo, fromFile } from './logo.js';
import { audio, fromFeatures, fromMessage } from './audio.js';
import { byId, defs, values } from './params.js';
import { api, connect, frameChannel, native, on, role, send } from './bridge.js';
import { pixels } from './ratio.js';
import { createPanel } from './ui.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view');
const isOutput = role === 'output';

/** What is saved with the project, besides host parameters. */
const emptyDoc = () => ({
  version: 1, logo: null, ink: 'auto', palette: null, mods: {}, preset: '', panel: true, tab: 'Look',
  export: { size: 1080, ratio: '16:9', fps: 60, encoder: 'auto', framing: true },
});
const app = { doc: emptyDoc(), hello: {}, track: {}, exporting: { state: 'idle' }, autoPalette: [], outputOpen: false };

const engine = new Engine(canvas), capture = new Capture(engine.renderer);
let panel = null;

// ---------------------------------------------------------------- document
let savedText = 'null', saveTimer = 0, savedAt = -1e9;

/** Saves at once, so closing right after a click loses nothing. Only drags are batched. */
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    savedAt = performance.now();
    savedText = JSON.stringify(app.doc);
    api('document', savedText).catch(() => toast('The project could not store these changes.'));
  }, Math.max(0, savedAt + 60 - performance.now()));
}

async function loadDocument() {
  const text = await (await api('document')).text();
  if (text === savedText || saveTimer) return;        // our own edit coming back, or about to be replaced
  savedText = text;
  const stored = JSON.parse(text) ?? {}, base = emptyDoc();
  const old = JSON.stringify([app.doc.logo, app.doc.ink]);
  app.doc = { ...base, ...stored, export: { ...base.export, ...stored.export } };
  if (stored.export?.vertical) { app.doc.export.ratio = '9:16'; delete app.doc.export.vertical; }     // saved by 0.1
  if (JSON.stringify([app.doc.logo, app.doc.ink]) !== old) await applyLogo();
  applyPalette();
  layout();
  panel?.refresh();
}

let logoRequest = 0;
async function applyLogo() {
  const request = ++logoRequest;
  try {
    const logo = await buildLogo(app.doc.logo, app.doc.ink);
    if (request !== logoRequest) return logo.dispose();
    engine.setLogo(logo);
    app.autoPalette = logo.palette;
  } catch (e) {
    toast(e.message);
    if (app.doc.logo) { app.doc.logo = null; await applyLogo(); }
  }
}

/** The interface borrows its one accent from the logo: the liveliest colour that is readable on dark. */
function applyPalette() {
  const palette = app.doc.palette ?? app.autoPalette;
  engine.setPalette(palette);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const score = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? 1 : 0) + Math.max(r, g, b) - Math.min(r, g, b);
  document.documentElement.style.setProperty('--accent', palette.reduce((a, b) => (score(rgb(b)) > score(rgb(a)) ? b : a)));
}

async function loadLogo(file) {
  try {
    app.doc.logo = await fromFile(file);
    app.doc.palette = null;                            // a new logo brings its own colours
    await applyLogo();
    applyPalette();
    save();
  } catch (e) { toast(e.message); }
  panel?.refresh();
}

function setParam(id, value) {
  values[id] = Math.min(byId[id].max ?? Infinity, Math.max(byId[id].min ?? 0, value));
  send('param', { id, value: values[id] });
}

function applyPreset(p) {
  for (const d of defs) setParam(d.id, Number(p.params?.[d.id] ?? d.default));
  app.doc.mods = structuredClone(p.mods ?? {});
  app.doc.preset = p.name ?? '';
  if (Array.isArray(p.palette) && p.palette.length === 5) app.doc.palette = p.palette.map(String);
  applyPalette();
  save();
  panel?.refresh();
}

const actions = {
  save, setParam, applyPreset, applyPalette, loadLogo, layout, toast,
  async setInk(ink) { app.doc.ink = ink; await applyLogo(); applyPalette(); save(); panel.refresh(); },
  async clearLogo() { app.doc.logo = null; app.doc.palette = null; await applyLogo(); applyPalette(); save(); panel.refresh(); },
  presetJson: () => JSON.stringify({ format: 'vizual11-preset', version: 1, params: { ...values }, mods: app.doc.mods, palette: app.doc.palette ?? app.autoPalette }, null, 2),
  togglePanel() { app.doc.panel = !app.doc.panel; $('reveal').hidden = true; panel.refresh(); save(); layout(); },
  exportSize() {
    const { size, ratio, fps, encoder } = app.doc.export;
    return { ...pixels(size, ratio), fps, encoder };
  },
  drawLogo(canvas) { canvas.getContext('2d').drawImage(engine.logo.texture.image, 0, 0, canvas.width, canvas.height); },
  setRatio(ratio) { app.doc.export.ratio = ratio; save(); layout(); },
  record() {
    if (app.exporting.state === 'rendering') return;
    send('record', actions.exportSize());
  },
  render() { send('render', actions.exportSize()); },
  cancel() { send('cancel'); },
};

// ---------------------------------------------------------------- drawing
const busy = () => app.exporting.state === 'recording' || app.exporting.state === 'rendering';

function layout() {
  const k = Math.min(devicePixelRatio, 2), w = Math.max(16, Math.round(stage.clientWidth * k)), h = Math.max(16, Math.round(stage.clientHeight * k));
  if (canvas.width !== w || canvas.height !== h) engine.renderer.setSize(w, h, false);
  if (busy()) return;
  const { width, height } = actions.exportSize();
  if (app.doc.export.framing && !isOutput) {
    const s = Math.min(w / width, h / height);
    engine.setSize(Math.max(16, Math.round(width * s)), Math.max(16, Math.round(height * s)));
  } else engine.setSize(w, h);
}
new ResizeObserver(layout).observe(stage);

let last = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!busy()) {
    engine.render(dt, app.doc.mods);
    engine.present(canvas.width, canvas.height);
  }
  panel?.meters();
}

// ---------------------------------------------------------------- export
let channel = null, lastRecorded = -1, pending = 0;
async function postFrame(session, index, buffer) {
  try { return !!channel && await channel.send(session, index, buffer); } finally { capture.release(buffer); }
}

/** One call per video frame, clocked by the audio thread's sample count. */
async function recordFrame(index) {
  // Too slow for this size: skip the whole frame, or GPU work would pile up. C++ repeats the last one.
  if (pending >= 4) return;
  const { session, fps } = app.exporting;
  const dt = lastRecorded < 0 ? 1 / fps : (index - lastRecorded) / fps;
  lastRecorded = index;
  engine.render(Math.min(0.25, dt), app.doc.mods);
  engine.present(canvas.width, canvas.height);
  pending++;
  try {
    await postFrame(session, index, await capture.grab(engine.picture));
  } finally { pending--; }
}

/** Renders a whole song frame by frame, at whatever speed the machine manages. */
async function renderOffline({ session, fps, totalFrames }) {
  const active = () => app.exporting.session === session && app.exporting.state === 'rendering';
  try {
    const features = new Float32Array(await (await api('features')).arrayBuffer());
    engine.reset();
    // A few frames are in flight at once, which hides the latency of reading back and sending.
    const flight = [];
    let grabbed = Promise.resolve();
    for (let i = 0; i < totalFrames && active(); i++) {
      fromFeatures(features, i);
      engine.render(1 / fps, app.doc.mods);
      if (i % 6 === 0) engine.present(canvas.width, canvas.height);
      const buffer = capture.grab(engine.picture), before = grabbed;
      grabbed = before.then(() => buffer);             // keeps sending order equal to frame order
      flight.push(grabbed.then((b) => postFrame(session, i, b)));
      if (flight.length >= 4 && !(await flight.shift())) break;      // C++ ended the export and reports why
    }
    await Promise.all(flight);
  } catch (e) {
    toast(`Render stopped: ${e.message}`);
    send('cancel');
  }
}

on('export', (m) => {
  const was = app.exporting;
  app.exporting = m;
  if (busy() && was.state !== m.state && !isOutput) {
    engine.setSize(m.width, m.height);
    lastRecorded = -1;
    channel?.close();
    channel = frameChannel();
    if (m.state === 'rendering') renderOffline(m);
  }
  if (!busy()) { layout(); channel?.close(); channel = null; }
  if (m.state === 'idle' && was.state !== 'idle' && !isOutput) {
    if (m.output) toast(`Saved ${m.output}`, 6000);
    else if (m.error && m.error !== 'Cancelled') toast(m.error, 9000);
  }
  panel?.refreshExport();
});

on('frame', (m) => {
  if (m.p) { Object.assign(values, m.p); panel?.showValues(m.p); }
  if (app.exporting.state === 'rendering' && !isOutput) return;      // features come from the file instead
  fromMessage(m);
  if (m.rec !== undefined && app.exporting.state === 'recording') recordFrame(m.rec);
});
on('hello', (m) => { app.hello = m; panel?.refresh(); });
on('track', (m) => { app.track = m.track; if (m.track.error) toast(m.track.error, 9000); panel?.refreshExport(); });
on('output', (m) => { app.outputOpen = m.open; panel?.refreshExport(); });
on('document', () => loadDocument().catch(() => {}));
on('preset', (m) => {
  try {
    const p = JSON.parse(m.json);
    if (p.format !== 'vizual11-preset') throw new Error();
    applyPreset(p);
  } catch { toast('This is not a Vizual11 preset.'); }
});

// ---------------------------------------------------------------- input
$('reveal').onclick = () => actions.togglePanel();
let pointerTimer = 0;
stage.addEventListener('pointermove', () => {          // a way back for people who do not know the shortcut
  if (isOutput || app.doc.panel) return;
  $('reveal').hidden = false;
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(() => { $('reveal').hidden = true; }, 1500);
});

let toastTimer = 0;
function toast(text, ms = 5000) {
  if (isOutput) return;                                // the output window never shows UI
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

const isAudio = (f) => /^audio\//.test(f.type) || /\.(wav|mp3|flac|aiff?|m4a|ogg)$/i.test(f.name);

addEventListener('dragover', (e) => { e.preventDefault(); $('drop').hidden = isOutput; });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', async (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  const file = e.dataTransfer.files[0];
  if (!file || isOutput) return;
  if (!isAudio(file)) return loadLogo(file);
  if (!app.hello.standalone) return toast('Songs can be dropped in the Standalone app. In a DAW, use Rec instead.');
  toast(`Loading ${file.name}…`);
  try { await api(`track?name=${encodeURIComponent(file.name)}`, file); } catch { toast('This song could not be loaded.'); }
});

const shortcuts = isOutput
  ? { KeyO: () => send('windowClose'), Escape: () => send('windowClose'), KeyF: () => send('windowFill') }
  : { KeyG: actions.togglePanel, KeyR: actions.record, KeyO: () => send('toggleOutput') };

const typing = (e) => e.target.matches?.('input[type=text], input[type=number], select');
const usesArrows = (e) => e.target.matches?.('input[type=range]') && /^(Arrow|Page|Home|End)/.test(e.key);

function key(e, down) {
  if (e.key === 'Tab' || typing(e) || usesArrows(e)) return;
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  // In a DAW bare letters play notes, so only Shift+letter is ours. The output window's Esc is always safe.
  const ours = plain && (e.shiftKey || app.hello.standalone || e.code === 'Escape') && shortcuts[e.code];
  if (ours) { e.preventDefault(); if (down && !e.repeat) ours(); return; }
  if (app.hello.standalone) {
    if (e.code === 'Space' && !isOutput && app.track.name) { e.preventDefault(); if (down && !e.repeat) send('play'); }
    return;
  }
  if (native && plain && !e.shiftKey) { e.preventDefault(); send('hostKey', { code: e.keyCode, down }); }
}
addEventListener('keydown', (e) => key(e, true));
addEventListener('keyup', (e) => key(e, false));
addEventListener('contextmenu', (e) => e.preventDefault());

if (isOutput) {
  document.body.classList.add('output');
  let dragging = null;
  const corner = (e) => e.clientX > innerWidth - 28 && e.clientY > innerHeight - 28;
  stage.addEventListener('pointerdown', (e) => { dragging = { resize: corner(e) }; stage.setPointerCapture(e.pointerId); send('windowGrab'); });
  stage.addEventListener('pointermove', (e) => {
    if (dragging) send('windowDrag', dragging);
    stage.style.cursor = corner(e) ? 'nwse-resize' : '';
    // Hide a resting pointer: it would be in the projector picture.
    clearTimeout(stage.idle);
    stage.idle = setTimeout(() => { stage.style.cursor = 'none'; }, 1200);
  });
  stage.addEventListener('pointerup', () => { dragging = null; });
  stage.addEventListener('dblclick', () => send('windowFill'));
}

// ---------------------------------------------------------------- start
if (!isOutput) panel = createPanel($('panel'), app, actions, audio);
await applyLogo();
applyPalette();
await connect();
await loadDocument().catch(() => {});
layout();
panel?.refresh();
requestAnimationFrame(tick);
if (import.meta.env.DEV) window.viz = { app, engine, actions, audio, capture };
