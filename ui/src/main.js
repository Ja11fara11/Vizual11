import './style.css';
import { Engine } from './engine.js';
import { Capture } from './capture.js';
import { buildLogo, fromFile } from './logo.js';
import { FLOATS, audio, clock, fromFeatures, fromMessage, tempoOf } from './audio.js';
import { SCENES, byId, defs, values } from './params.js';
import { api, connect, frameChannel, native, on, role, send } from './bridge.js';
import { nearestRatio, parseRatio, pixels } from './ratio.js';
import { createBrowser, createPanel } from './ui.js';
import { Preview } from './preview.js';
import { Quality } from './quality.js';
import { Picture, blobOf, kindOf, store } from './media.js';
import { emptyText, linesOf } from './text.js';
import { EXAMPLES } from './scenes/custom.js';
import { PRESETS } from './presets.js';
import { allPresets, changeLibrary, findPreset, folders, library, presetInSlot, readLibrary } from './library.js';
import { createLooks } from './looks.js';
import { createMidi } from './midi.js';
import { createTimeline } from './timeline.js';
import { h } from './dom.js';
import THUMBS from './thumbs.jpg?inline';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view');
const isOutput = role === 'output';

/** What is saved with the project, besides host parameters. */
const emptyDoc = () => ({
  version: 1, logo: null, ink: 'auto', palette: null, mods: {}, preset: '', panel: true, tab: 'Look',
  text: emptyText(), media: null, model: null, shader: null, logoClean: true, songs: {}, cues: {}, knobs: [], marks: [], morph: 0, side: 'right',
  export: { size: 1080, ratio: '16:9', fps: 60, encoder: 'auto', framing: true },
});
const app = { doc: emptyDoc(), hello: {}, track: {}, exporting: { state: 'idle' }, autoPalette: [], outputOpen: false };

function startEngine() {
  try { return new Engine(canvas); } catch (e) {
    document.body.replaceChildren(h('p.failed', {}, 'Vizual11 cannot draw here, because this computer offers no 3D graphics (WebGL 2). Update macOS or your graphics driver, then open this window again.'));
    throw e;
  }
}
const engine = startEngine(), capture = new Capture(engine.renderer);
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

/** What the engine draws besides parameters. */
let mediaRequest = 0;
function applyExtras() {
  engine.setExtras(app.doc);
  const item = app.doc.media, key = item && `${item.kind}:${item.id}`;
  if (key === app.mediaKey) return;
  app.mediaKey = key;
  const request = ++mediaRequest;
  if (!item) { engine.photo.dispose(); return; }
  new Picture().load(item).then((loaded) => {
    if (request !== mediaRequest) { loaded.stream?.getTracks().forEach((t) => t.stop()); return; }
    engine.photo.use(loaded);
  }).catch((e) => { if (request === mediaRequest) { app.mediaKey = undefined; toast(e.message, 9000); if (item.kind === 'camera') { app.doc.media = null; engine.photo.dispose(); app.mediaKey = null; panel?.refresh(); } } });
}
engine.onProblem = (m) => toast(m, 9000);
engine.onShader = (error) => { app.shaderError = error; const out = $('shadererror'); if (out) out.textContent = error; };

async function loadDocument() {
  const text = await (await api('document')).text();
  if (text === savedText || saveTimer) return;        // our own edit coming back, or about to be replaced
  savedText = text;
  const stored = JSON.parse(text) ?? {}, base = emptyDoc();
  const old = JSON.stringify([app.doc.logo, app.doc.ink]);
  app.doc = { ...base, ...stored, text: { ...base.text, ...stored.text }, export: { ...base.export, ...stored.export } };
  if (stored.export?.vertical) { app.doc.export.ratio = '9:16'; delete app.doc.export.vertical; }     // saved by 0.1
  if (JSON.stringify([app.doc.logo, app.doc.ink]) !== old) await applyLogo();
  applyPalette();
  applyExtras();
  layout();
  panel?.refresh();
  timeline?.refresh();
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

/** Many controls at once, sent to the host as one message. */
function change(next, quiet = false) {
  const sent = {};
  for (const id in next) sent[id] = values[id] = Math.min(byId[id].max, Math.max(byId[id].min, next[id]));
  if (!quiet) { send('params', { values: sent }); panel?.showValues(sent); }
}
function touched() { if (!app.edited) { app.edited = true; panel?.refreshQuick(); } }
function setParam(id, value) {
  looks.stopGlide(id);
  change({ [id]: value });
  timeline?.touch(id);
  if (id === 'presetSlot') loadSlot(values.presetSlot);
  touched();
}

const looks = createLooks(app, {
  change, dissolve: (s) => engine.dissolve(s), prepare: (p, mods) => engine.prepare(p, mods),
  async logo() { await applyLogo(); applyPalette(); },
  document(quiet) { applyPalette(); applyExtras(); if (quiet) return; save(); panel?.refresh(); browser?.draw(); },
});
let timeline = null, browser = null, lastSlot = 0;
function loadSlot(n, quiet = false) {
  if (n === lastSlot) return;
  lastSlot = n;
  const preset = n > 0 && presetInSlot(n);
  if (preset) looks.apply({ ...preset, extras: preset.extras && { ...preset.extras } }, { quiet });
}
const midi = createMidi({
  setParam, toast: (...a) => toast(...a), slot: (n) => { lastSlot = 0; loadSlot(n); }, learned: () => { panel?.showBadges(); },
  run(kind, id) {
    if (kind === 'preset') { const p = findPreset(id); if (p) looks.load(p); } else if (kind === 'scene') actions.goScene(Number(id));
    else ({ shuffle: () => looks.shuffle(), diceScene: looks.diceScene, undo: looks.undo, previousScene: () => actions.goScene(values.scene - 1), nextScene: () => actions.goScene(values.scene + 1), previousLine: () => actions.stepLine(-1), nextLine: () => actions.stepLine(1) })[id]?.();
  },
});

const showsPicture = () => values.scene === 4 || values.layer === 5;
const actions = {
  save, setParam, applyPalette, loadLogo, layout, toast, touched, looks, midi, folders, factory: PRESETS,
  get timeline() { return timeline; },
  menu(e, target) { e.preventDefault(); midi.learn(target); },
  palette: () => app.doc.palette ?? app.autoPalette,
  logoPalette: () => app.autoPalette,
  setPalette(colours) { app.doc.palette = colours && [...colours]; applyPalette(); touched(); save(); panel.refresh(); },
  extrasChanged() { applyExtras(); touched(); save(); },
  async setInk(ink) { app.doc.ink = ink; await applyLogo(); applyPalette(); save(); panel.refresh(); },
  async clearLogo() { app.doc.logo = null; app.doc.palette = null; await applyLogo(); applyPalette(); save(); panel.refresh(); },

  loadPreset: (p) => looks.load(p),
  stepPreset(by) { const all = allPresets(), i = all.findIndex((p) => p.name === app.doc.preset); looks.load(all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length]); },
  revert() { const p = findPreset(app.doc.preset); if (p) looks.load(p); },
  /** The picture is taken from the view as it is now. */
  async savePreset(name, folder) {
    const small = h('canvas', { width: 256, height: 144 }), k = Math.max(256 / canvas.width, 144 / canvas.height);
    engine.present(canvas.width, canvas.height);
    small.getContext('2d').drawImage(canvas, (256 - canvas.width * k) / 2, (144 - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
    const look = looks.snapshot(), old = findPreset(name);
    if (!look.palette) look.palette = null;
    try {
      await changeLibrary((l) => { l.presets = [...l.presets.filter((p) => p.name !== name), { ...look, name, folder: folder ?? old?.folder ?? '', thumb: small.toDataURL('image/jpeg', 0.8) }].sort((a, b) => a.name.localeCompare(b.name)); l.hidden = [...new Set([...l.hidden, ...PRESETS.filter((p) => p.name === name).map((p) => p.name)])]; });
      app.doc.preset = name; app.edited = false; save(); panel.refresh(); toast(`Saved “${name}”.`);
    } catch { toast('The preset could not be saved.'); }
  },
  presetJson: () => JSON.stringify({ format: 'vizual11-preset', version: 2, ...looks.snapshot(), palette: app.doc.palette ?? app.autoPalette }, null, 2),
  goScene(i) { const next = (Math.round(i) + SCENES.length) % SCENES.length; if (next === values.scene) return; looks.remember(`Scene ${SCENES[next]}`, { big: true }); app.doc.preset = ''; setParam('scene', next); panel.refresh(); save(); },
  browse: (kind) => browser.toggle(kind),
  hasPicture: () => !!engine.photo.texture,
  get preview() { return (app.preview ??= new Preview(engine)); },
  sourceKey: (kind) => `${kind}:${kind.startsWith('picture') ? app.mediaKey : ''}:${app.doc.logo?.name}:${app.doc.logo?.data?.length}:${app.doc.ink}`,
  /** From the gallery. A new effect starts from its own best amounts, but keeps what is around it. */
  useEffect(kind, index) {
    looks.remember('Effect', { big: true });
    if (kind === 'picture2') change({ picture2: index + 1 });
    else if (kind === 'picture') { const next = { picture: index + 1 }; if (!showsPicture()) Object.assign(next, { scene: 4, logoOpacity: 0 }); if (index && values.intensity < 0.3) next.intensity = 0.7; change(next); }
    else { const next = { [kind]: index }; if (index && values.logoOpacity < 0.3) next.logoOpacity = 1; if (index && values[`${kind}Amount`] < 0.1) next[`${kind}Amount`] = byId[`${kind}Amount`].default; change(next); }
    touched(); panel.refresh(); save();
  },

  async useMedia(file) {
    const kind = kindOf(file.name);
    if (!kind) return toast('Drop a logo, photo, video, 3D model, font or song.');
    toast(`Adding ${file.name}…`, 60000);
    try {
      const item = await store(file);
      if (kind === 'font') app.doc.text.own = item;
      else if (kind === 'model') { app.doc.model = item; if (values.scene !== 13 && values.layer !== 14) change({ scene: 13, mode: 1 }); }
      else { app.doc.media = item; if (kind === 'video') await actions.startClip(item); else if (!showsPicture()) change({ scene: 4, picture: 2, logoOpacity: 0 }); }
      actions.extrasChanged(); panel.refresh(); if (kind !== 'video') toast(`${file.name} added.`);
    } catch (e) { toast(e.message); }
  },
  /** A dropped clip moves to the music at once: to the song that is there, or else to its own sound. */
  async startClip(item) {
    if (!showsPicture()) change({ scene: 4, picture: 1, logoOpacity: 0, shake: 0.35, punch: 0.45, buzz: 0.4, split: 0.3, bloom: 0.2, vignette: 0.3 });
    const video = h('video', { muted: true, src: URL.createObjectURL(await blobOf(item)) });
    const [w, high] = await new Promise((ok) => { video.onloadedmetadata = () => ok([video.videoWidth, video.videoHeight]); video.onerror = () => ok([16, 9]); });
    URL.revokeObjectURL(video.src);
    const tall = high > w, own = app.hello.standalone && !app.track.name && !app.computerAudio;
    if (tall !== (parseRatio(app.doc.export.ratio) < 1) && !busy()) actions.setRatio(tall ? '9:16' : '16:9');
    if (own) { app.playSoon = true; await actions.useClipSound(); toast(`${item.name} moves to its own sound. Pick an effect, or drop another song.`, 7000); } else toast(`${item.name} moves to the music. Pick an effect under Look.`, 7000);
  },
  /** The clip's own sound becomes the song, and the picture stays in step with it. */
  async useClipSound() {
    const m = app.doc.media;
    toast(`Loading the sound of ${m.name}…`);
    try { await api(`track?name=${encodeURIComponent(m.name)}`, await blobOf(m)); m.song = true; actions.extrasChanged(); panel.refresh(); } catch (e) { toast(e.message.startsWith('track') ? 'The sound could not be loaded.' : e.message); }
  },
  backUp() { send('savePreset', { name: 'Vizual11 backup', json: JSON.stringify({ format: 'vizual11-library', ...library }, null, 1) }); },
  async checkForUpdate() {
    toast('Asking GitHub…');
    try {
      const latest = (await (await fetch('https://api.github.com/repos/Ja11fara11/Vizual11/releases/latest')).json()).tag_name.replace(/^v/, ''), parts = (v) => v.split('.').map(Number), [a, b] = [parts(latest), parts(app.hello.version)];
      const newer = a.map((n, i) => n - (b[i] ?? 0)).find((d) => d) > 0;
      app.newVersion = newer ? latest : ''; panel.refresh(); toast(newer ? `Version ${latest} is out.` : 'You have the newest version.');
    } catch { toast('GitHub could not be reached.'); }
  },
  useClipShape() { const { photo } = engine; if (!photo.texture) return; actions.setRatio(nearestRatio(photo.aspect)); panel.refresh(); toast(`The video is now ${app.doc.export.ratio}.`, 1500); },
  clearMedia() { app.doc.media = null; actions.extrasChanged(); panel.refresh(); },
  clearModel() { app.doc.model = null; actions.extrasChanged(); panel.refresh(); },
  useCamera(on) { app.doc.media = on ? { kind: 'camera', id: '', name: 'Camera', fit: false } : null; if (on && values.scene !== 4 && values.layer !== 5) change({ scene: 4, picture: 1, logoOpacity: 0, punch: 0.3, split: 0.2 }); actions.extrasChanged(); panel.refresh(); },

  stepLine(by) {
    const t = app.doc.text, n = linesOf(t).length, from = values.textLine || t.on, next = Math.max(0, Math.min(n, from + by));
    if (timeline.writing || values.textLine) setParam('textLine', next);          // timing lyrics to the song
    else { t.on = next; actions.extrasChanged(); }
  },

  setComputerAudio(on) { app.computerAudio = on; send('computerAudio', { on }); },
  setSpout(on) { app.spout = on; send('spout', { on }); layout(); },
  togglePanel() { app.doc.panel = !app.doc.panel; $('reveal').hidden = true; panel.refresh(); save(); layout(); },
  toggleTimeline() { if (!app.track.name) return toast('Open a song first. The timeline belongs to it.'); app.doc.timeline = !app.doc.timeline; timeline.refresh(); save(); },
  toggleHelp() { $('help').hidden = !$('help').hidden; },
  toggleEditor() {
    const box = $('editor');
    box.hidden = !box.hidden;
    if (box.hidden) return;
    const code = h('textarea', { value: app.doc.shader?.code ?? EXAMPLES.Ripples, spellcheck: false, 'aria-label': 'Shader code' });
    let timer = 0;
    code.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { app.doc.shader = { ...app.doc.shader, code: code.value }; actions.extrasChanged(); if (app.doc.tab === 'Look') setTimeout(() => panel.refresh(), 100); }, 500); };
    code.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); code.oninput(); } };
    box.replaceChildren(h('header', {}, h('span', {}, 'Shader code'), h('select', { 'aria-label': 'Examples', onchange() { code.value = EXAMPLES[this.value]; this.selectedIndex = 0; code.oninput(); } }, h('option', {}, 'Examples'), ...Object.keys(EXAMPLES).map((k) => h('option', {}, k))), h('button.link', { type: 'button', onclick: actions.toggleEditor }, 'Close')), code, h('pre', { id: 'shadererror', role: 'status' }, app.shaderError ?? ''));
    code.focus();
  },
  togglePause() { app.paused = !app.paused; toast(app.paused ? 'Paused. Press K to go on.' : 'Playing.', app.paused ? 1e8 : 800); },

  /** At the export size, whatever size the window is. */
  async still() {
    if (busy()) return toast('Stop the recording first.');
    const { width, height } = actions.exportSize(), before = [engine.picture.width, engine.picture.height];
    engine.setSize(width, height);
    engine.exact = true;
    for (let i = 0; i < 12; i++) engine.render(1 / 60, app.doc.mods);             // lets trails and feedback build up again
    engine.exact = false;
    const px = new Uint8ClampedArray(width * height * 4), flipped = new Uint8ClampedArray(px.length), row = width * 4;
    engine.renderer.readRenderTargetPixels(engine.picture, 0, 0, width, height, px);
    engine.setSize(...before);
    for (let y = 0; y < height; y++) flipped.set(px.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    const c = h('canvas', { width, height });
    c.getContext('2d').putImageData(new ImageData(flipped, width, height), 0, 0);
    const blob = await new Promise((ok) => { c.toBlob(ok, 'image/png'); });
    try { toast(`Saved ${(await (await api('still', blob)).json()).file ?? 'the still'}`, 6000); } catch { toast('The still could not be saved. Check the folder under Export.'); }
  },

  exportSize() {
    const { size, ratio, fps, encoder } = app.doc.export;
    return { ...pixels(size, ratio), fps, encoder };
  },
  drawLogo(canvas) { canvas.getContext('2d').drawImage(engine.logo.texture.image, 0, 0, canvas.width, canvas.height); },
  setRatio(ratio) { app.doc.export.ratio = ratio; save(); layout(); },
  nextRatio() { const list = ['16:9', '9:16', '1:1', '4:5', '21:9']; actions.setRatio(list[(list.indexOf(app.doc.export.ratio) + 1) % list.length]); toast(app.doc.export.ratio, 900); panel.refresh(); },
  record() {
    if (app.exporting.state === 'rendering') return;
    send('record', { ...actions.exportSize(), withHost: !!app.doc.export.withHost });
  },
  render() {
    const length = app.part ?? 0;
    app.renderFrom = length ? Math.max(0, Math.min(timeline.position, app.track.length - length)) : 0;
    send('render', { ...actions.exportSize(), start: app.renderFrom, length });
  },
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
  if (sendsSpout()) engine.setSize(width, height);           // receivers get the export size, not the window's
  else {
    const { width, height } = engine.picture, s = app.doc.light === true ? Math.min(1, 720 / Math.min(width, height)) : app.doc.light === 'full' ? 1 : quality.scale;
    if (s < 1) engine.setSize(Math.round(width * s), Math.round(height * s));
  }
}
const quality = new Quality(engine.renderer, layout);
/** One window sends: the output window when it is open, otherwise this one. */
const sendsSpout = () => app.spout && (isOutput || !app.outputOpen);
let spoutChannel = null, spoutBusy = 0;
async function sendSpout() {
  if (spoutBusy > 2) return;
  spoutBusy++;
  try {
    spoutChannel ??= frameChannel();
    const { width, height } = engine.picture, buffer = await capture.grab(engine.picture);
    await spoutChannel.send(-2, width | (height << 16), buffer);
    capture.release(buffer);
  } finally { spoutBusy--; }
}
new ResizeObserver(layout).observe(stage);

const plainName = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');       // the app may have changed characters that file names cannot have
const songIsClip = () => plainName(app.track.name ?? '') === plainName(app.doc.media.name);
let last = 0, fps = 60;
const kickTimes = [];
let seenKicks = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const passed = (now - last) / 1000;
  if (app.doc.light === true && !busy() && passed < 1 / 31) return;
  const dt = Math.min(0.1, passed);
  last = now;
  fps += (1 / Math.max(0.001, passed) - fps) * 0.05;
  if (audio.kickCount !== seenKicks) {
    seenKicks = audio.kickCount;
    kickTimes.push(now / 1000);
    if (kickTimes.length > 24) kickTimes.shift();
    if (!clock.host) clock.bpm = tempoOf(kickTimes) || clock.bpm;
  }
  if (!isOutput) { midi.poll(); if (!busy()) { if (app.track.playing || app.moved) timeline.apply(timeline.position); app.moved = false; } if (app.exporting.state !== 'rendering') looks.tick(dt); }
  if (app.doc.media?.song && !isOutput && app.exporting.state !== 'rendering' && songIsClip()) engine.photo.follow(timeline.position, app.track.playing, app.doc.media, engine.hits);
  else if (app.doc.media?.kind === 'video' && app.exporting.state !== 'rendering' && !(isOutput && app.doc.media.song)) engine.photo.wander(app.doc.media, engine.hits);
  if (!busy() && !app.paused) {
    const draw = () => { engine.render(dt, app.doc.mods); engine.present(canvas.width, canvas.height); };
    if (app.doc.light || sendsSpout() || engine.waiting) draw(); else quality.frame([values.scene, values.mode, values.layer, values.time, values.logoMaterial, values.logoMotion].join(), passed * 1000, draw);
    if (sendsSpout() && native) sendSpout();
  }
  panel?.meters();
  timeline?.draw();
  if (app.debug) $('debug').textContent = `${fps.toFixed(0)} fps   ${engine.picture.width} × ${engine.picture.height}   ${clock.bpm.toFixed(1)} bpm${clock.host ? ' (DAW)' : ''}\nsub ${audio.bands[0].toFixed(2)}   low-mid ${audio.bands[1].toFixed(2)}   high-mid ${audio.bands[2].toFixed(2)}   highs ${audio.bands[3].toFixed(2)}\nkick ${audio.kick.toFixed(2)}   loudness ${audio.rms.toFixed(2)}   peak ${audio.peak.toFixed(2)}`;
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
  if (lastRecorded < 0) { app.started = true; panel?.refreshExport(); }
  lastRecorded = index;
  if (app.track.playing) timeline?.apply(timeline.position);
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
    const from = app.renderFrom ?? 0, kicks = [], began = performance.now(), before = { ...values }, doc = structuredClone({ mods: app.doc.mods, palette: app.doc.palette, preset: app.doc.preset });
    for (let i = 1; i < totalFrames; i++) if (features[i * FLOATS + 5] !== features[(i - 1) * FLOATS + 5]) kicks.push(i / fps);
    const live = { ...clock };
    Object.assign(clock, { bpm: tempoOf(kicks) || 120, playing: false });
    const usesPhoto = () => engine.photo.video && (values.scene === 4 || values.layer === 5 || values.logoMaterial === 7);
    engine.exact = true;
    engine.reset();
    // A few frames are in flight at once, which hides the latency of reading back and sending.
    const flight = [];
    let grabbed = Promise.resolve();
    for (let i = 0; i < totalFrames && active(); i++) {
      timeline.apply(from + i / fps, true);
      if (usesPhoto()) await engine.photo.seek(from + i / fps, app.doc.media, engine.hits);
      fromFeatures(features, i);
      engine.render(1 / fps, app.doc.mods);
      if (i % 30 === 29) { const left = ((performance.now() - began) / (i + 1)) * (totalFrames - i) / 1000; app.timeLeft = `, ${left > 90 ? `${Math.round(left / 60)} min` : `${Math.ceil(left)} s`} left`; }
      if (i % 6 === 0) engine.present(canvas.width, canvas.height);
      const buffer = capture.grab(engine.picture), before = grabbed;
      grabbed = before.then(() => buffer);             // keeps sending order equal to frame order
      flight.push(grabbed.then((b) => postFrame(session, i, b)));
      if (flight.length >= 4 && !(await flight.shift())) break;      // C++ ended the export and reports why
    }
    await Promise.all(flight);
    // Automation moved things while rendering; put them back.
    Object.assign(values, before);
    Object.assign(app.doc, doc);
    Object.assign(clock, live);
    lastSlot = values.presetSlot;
    app.timeLeft = '';
    engine.photo.resume();
    applyPalette();
  } catch (e) {
    toast(`Render stopped: ${e.message}`);
    send('cancel');
  } finally { engine.exact = false; }
}

on('export', (m) => {
  const was = app.exporting;
  app.exporting = m;
  if (busy() && was.state !== m.state && !isOutput) {
    engine.setSize(m.width, m.height);
    lastRecorded = -1;
    app.started = false;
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
  if (m.p && (app.exporting.state !== 'rendering' || isOutput)) {
    Object.assign(values, m.p);
    panel?.showValues(m.p);
    if (!isOutput && m.p.presetSlot !== undefined) loadSlot(m.p.presetSlot);
  }
  if (m.c) Object.assign(clock, { bpm: m.c[0], beat: m.c[1], playing: m.c[2], host: true });
  if (isOutput && m.t !== undefined && app.doc.media?.song) { engine.photo.follow(m.t, m.t !== app.lastT, app.doc.media, engine.hits); app.lastT = m.t; }
  if (m.t !== undefined && timeline) { if (Math.abs(m.t - timeline.position) > 0.2) app.moved = true; timeline.position = m.t; }
  if (m.m && !isOutput) m.m.forEach(midi.receive);
  if (app.exporting.state === 'rendering' && !isOutput) return;      // features come from the file instead
  fromMessage(m);
  if (m.rec !== undefined && app.exporting.state === 'recording') recordFrame(m.rec);
});
on('recovered', (m) => toast(`The last recording was cut off. It was saved as ${m.file}`, 20000));
on('spout', (m) => { app.spout = m.on; layout(); });
on('hello', (m) => { app.hello = m; app.computerAudio = m.computerAudioOn; panel?.refresh(); });
on('track', (m) => { app.track = m.track; timeline?.refresh(); if (m.track.error) toast(app.playSoon ? 'This clip has no sound that can be read. Drop a song to go with it.' : m.track.error, 9000);
  if (app.playSoon && !m.track.loading) { app.playSoon = false; if (!m.track.error && m.track.name && !m.track.playing) send('play'); }
  panel?.refreshExport(); });
on('output', (m) => { app.outputOpen = m.open; layout(); panel?.refreshExport(); });
on('document', () => loadDocument().catch(() => {}));
on('preset', (m) => {
  try {
    const p = JSON.parse(m.json);
    if (p.format === 'vizual11-library') {               // a backup: adds to what is here, and wins where names clash
      const names = new Set(p.presets.map((x) => x.name));
      changeLibrary((l) => { l.presets = [...l.presets.filter((x) => !names.has(x.name)), ...p.presets].sort((a, b) => a.name.localeCompare(b.name)); l.favourites = [...new Set([...l.favourites, ...p.favourites])]; Object.assign(l.slots, p.slots); Object.assign(l.midi, p.midi); })
        .then(() => { browser.draw(); panel.refresh(); toast(`Restored ${p.presets.length} presets.`); });
      return;
    }
    if (p.format !== 'vizual11-preset') throw new Error();
    looks.load(p);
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
  if (!isAudio(file)) {
    // A PNG or SVG is a logo. Everything else is a picture, clip, model or font.
    const logo = /\.(svg|png)$/i.test(file.name) && !(values.scene === 4 && /png$/i.test(file.name));
    return logo ? loadLogo(file) : actions.useMedia(file);
  }
  if (!app.hello.standalone) return toast('Songs can be dropped in the Standalone app. In a DAW, use Rec instead.');
  toast(`Loading ${file.name}…`);
  try { await api(`track?name=${encodeURIComponent(file.name)}`, file); } catch { toast('This song could not be loaded.'); }
});

const scenes = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`Digit${(i + 1) % 10}`, () => actions.goScene(i)]));
const shortcuts = isOutput
  ? { KeyO: () => send('windowClose'), Escape: () => send('windowClose'), KeyF: () => send('windowFill') }
  : {
    ...scenes, KeyG: actions.togglePanel, KeyR: actions.record, KeyO: () => send('toggleOutput'), KeyQ: () => browser.toggle('presets'), KeyP: () => browser.toggle('palettes'), KeyV: () => browser.toggle('effects'), KeyM: () => browser.toggle('logo'), KeyX: () => looks.shuffle(), KeyN: looks.diceScene, KeyL: looks.diceLook,
    KeyU: looks.undo, KeyB: looks.swap, KeyK: actions.togglePause, KeyS: actions.still, KeyA: actions.nextRatio, KeyC: () => actions.useCamera(app.doc.media?.kind !== 'camera'), KeyZ: actions.toggleTimeline, KeyH: actions.toggleHelp,
    KeyD: () => { app.debug = !app.debug; $('debug').hidden = !app.debug; }, KeyE: () => { if (values.scene !== 14) actions.goScene(14); actions.toggleEditor(); }, KeyF: () => send('fullscreen'),
    ArrowLeft: () => actions.goScene(values.scene - 1), ArrowRight: () => actions.goScene(values.scene + 1), BracketLeft: () => actions.stepLine(-1), BracketRight: () => actions.stepLine(1),
    Escape: () => { if (midi.cancel()) toast('Cancelled.', 900); else if (browser.isOpen) browser.close(); else if (!$('help').hidden) $('help').hidden = true; else if (!$('editor').hidden) $('editor').hidden = true; },
  };

const typing = (e) => e.target.matches?.('input[type=text], input[type=number], select, textarea');
const usesArrows = (e) => e.target.matches?.('input[type=range]') && /^(Arrow|Page|Home|End)/.test(e.key);

function key(e, down) {
  if (e.key === 'Escape' && e.target.matches?.('textarea, input')) e.target.blur();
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
if (!isOutput) {
  timeline = createTimeline($('timeline'), app, { change, save, slot: loadSlot, toast, refresh: () => timeline.refresh() });
  panel = createPanel($('panel'), app, actions, audio);
  browser = createBrowser($('browser'), app, actions, Object.assign(new String(THUMBS), { rows: Math.ceil(PRESETS.length / 6) }));
  $('help').replaceChildren(h('h2', {}, 'Shortcuts'), h('p.note', {}, 'In a DAW, hold Shift with every letter and number.'), h('dl', {}, ...[
    ['Q', 'Presets, scenes, palettes'], ['X', 'Shuffle scene and colours'], ['N', 'Vary this scene'], ['L', 'Vary effects and colours'], ['U', 'Undo'], ['B', 'Compare with the look before'], ['← →  1–0', 'Change scene'], ['P', 'Palettes'], ['V', 'Picture effects'], ['M', 'Logo effects'],
    ['R', 'Record'], ['S', 'Save a still'], ['A', 'Next video shape'], ['O', 'Output window'], ['F', 'Fill the screen (app and output window)'], ['K', 'Pause the picture'], ['C', 'Camera'], ['E', 'Shader code'], ['[  ]', 'Previous, next text line'],
    ['Space', 'Play the song (app)'], ['Z', 'Timeline (app)'], ['G', 'Show or hide the panel'], ['D', 'Speed and levels'], ['H', 'This list'],
  ].flatMap(([k, what]) => [h('dt', {}, k), h('dd', {}, what)])), h('button.link', { type: 'button', onclick: actions.toggleHelp }, 'Close'));
  await readLibrary();
}
await applyLogo();
applyPalette();
await connect();
await loadDocument().catch(() => {});
layout();
panel?.refresh();
requestAnimationFrame(tick);
setTimeout(() => (window.requestIdleCallback ?? setTimeout)(() => engine.warmUp()), 1500);
if (import.meta.env.DEV) window.viz = { app, engine, actions, audio, capture, looks, midi, timeline, browser, panel, quality, change, clock, values, defs, byId };
