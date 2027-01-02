import './style.css';
import { Engine } from './engine.js';
import { Capture } from './capture.js';
import { buildLogo, fromFile } from './logo.js';
import { audio, clock, fromMessage, tempoOf } from './audio.js';
import { KNOBS, SCENES, byId, choicesOf, defs, format, parse, values } from './params.js';
import { api, connect, frameChannel, native, on, role, send, uploadSong } from './bridge.js';
import { RATIOS, SIZES, TARGETS, nearestRatio, parseRatio } from './ratio.js';
import { createVideo } from './video.js';
import { TABS, createPanel, tabOf } from './panel.js';
import { createBrowser } from './browser.js';
import { createCommands } from './commands.js';
import { createFind, plain } from './find.js';
import { PLACES, SIZE_WORDS, TARGET_WORDS, WORDS } from './synonyms.js';
import { closeMenu } from './controls.js';
import { Preview } from './preview.js';
import { Miniature } from './miniature.js';
import { Quality } from './quality.js';
import { Picture, closeClip, kindOf, openClip, store } from './media.js';
import { createStageBox } from './stagebox.js';
import { createWelcome } from './welcome.js';
import { testBeat } from './testbeat.js';
import { MOST, makeMark } from './marks.js';
import { createStems, guess } from './stems.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { MATERIALS, MOTIONS } from './logofx.js';
import { SCENE_INFO, logoIn } from './scenes/index.js';
import { PALETTES } from './palettes.js';
import { emptyText, lineOn, linesOf } from './text.js';
import { EXAMPLES } from './scenes/custom.js';
import { PRESETS } from './presets.js';
import { allPresets, changeLibrary, findPreset, folders, isFactory, keepPreset, library, ownPreset, presetInSlot, readLibrary } from './library.js';
import { createLooks } from './looks.js';
import { createMidi } from './midi.js';
import { createTimeline } from './timeline.js';
import { createPictures } from './pictures.js';
import { createTapper } from './tapper.js';
import { mapSong, read, regrid } from './songmap.js';
import { fromFile as lyricsFrom, isTimed, lineAt, parseLines } from './lyrics.js';
import { fromLink, hasLink, toLink } from './share.js';
import { arrivals, explain, isAudio, meantAs, together, told, unusable } from './files.js';
import { readable } from './colours.js';
import { h, keepInside, keyboard, meant } from './dom.js';
import THUMBS from './thumbs.jpg?inline';

const $ = (id) => document.getElementById(id);
const stage = $('screen'), canvas = $('view');
const isOutput = role === 'output';

/** What is saved with the project, besides host parameters. */
const emptyDoc = () => ({
  version: 1, logo: null, ink: 'auto', palette: null, mods: {}, preset: '', panel: true, tab: 'Look',
  text: emptyText(), media: null, model: null, shader: null, logoClean: true, songs: {}, cues: {}, grids: {}, stems: {}, instruments: { on: true, turn: 0 }, knobs: [], marks: [], lent: {}, morph: 0, side: 'right',
  export: { size: 1080, ratio: '16:9', fps: 60, encoder: 'auto', framing: true, type: 'mp4', silent: false, bare: false, also: [], cut: 'whole' },
});
const app = { doc: emptyDoc(), hello: {}, track: {}, listening: { to: '' }, exporting: { state: 'idle' }, autoPalette: [], outputOpen: false, position: 0, map: null,
  /** Live music plays, and no song. */
  get live() { return !!this.listening.to && !this.track.playing; } };

function startEngine() {
  try { return new Engine(canvas); } catch (e) {
    document.body.replaceChildren(h('p.failed', {}, 'Vizual11 cannot draw here, because this computer offers no 3D graphics (WebGL 2). Update macOS or your graphics driver, then open this window again.'));
    throw e;
  }
}
const engine = startEngine(), capture = new Capture(engine.renderer);
let panel = null;
const stems = createStems(app, { toast, remember: (name) => looks.remember(name, { with: ['song'] }), changed() { save(); panel?.refresh(); }, free: () => video.free() });
const video = createVideo(app, { engine, capture, canvas, follow, keepUp, layout, toast, stems, output: isOutput, now: () => ({ panel, timeline }), restored() { lastSlot = values.presetSlot; applyPalette(); save(); } }), { busy } = video;

// ---------------------------------------------------------------- document
let savedText = 'null', saveTimer = 0, savedAt = -1e9, saves = 0, sending = 0, missed = false;

/** Saves at once, so closing right after a click loses nothing. Only drags are batched. */
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    savedAt = performance.now();
    savedText = JSON.stringify(app.doc);
    saves++; sending++;
    api('document', savedText).catch(() => toast('The project could not store these changes.')).finally(() => { if (!--sending && missed) { missed = false; loadDocument().catch(() => {}); } });
  }, Math.max(0, savedAt + 60 - performance.now()));
}

/** What the engine draws besides parameters. A picture that cannot be shown is said once, and not tried again at every change: only when another one comes, or the same file once more. */
let mediaRequest = 0;
function applyExtras() {
  engine.setExtras(app.doc);
  const item = app.doc.media, key = item && `${item.kind}:${item.id}`;
  if (key === app.mediaKey) return;
  app.mediaKey = key;
  const request = ++mediaRequest;
  if (!item) { engine.photo.dispose(); return; }
  new Picture().load(item).then((loaded) => {
    if (request !== mediaRequest) { loaded.stream?.getTracks().forEach((t) => t.stop()); if (item.kind === 'video') closeClip(loaded.element); return; }
    engine.photo.use(loaded);
  }).catch((e) => { if (request === mediaRequest) { toast(explain(e, item.name, item.kind === 'video' ? 'clip' : 'photo').message, 9000); if (item.kind === 'camera') { app.doc.media = null; engine.photo.dispose(); app.mediaKey = null; panel?.refresh(); } } });
}
engine.onProblem = (m) => toast(m, 9000);
engine.onShader = (error) => { app.shaderError = error; const out = $('shadererror'); if (out) out.textContent = error; };

/** Somebody has changed the project, which may have been this window. While its own changes are on their way, an older copy could come back: then this is done after them. */
async function loadDocument() {
  if (saveTimer || sending) { missed = true; return; }
  const before = saves, text = await (await api('document')).text();
  if (saveTimer || saves !== before) { missed = true; return; }
  if (text === savedText) return;
  savedText = text;
  const stored = JSON.parse(text) ?? {}, base = emptyDoc();
  const old = JSON.stringify([app.doc.logo, app.doc.ink]);
  app.dealt = undefined;
  app.doc = { ...base, ...stored, text: { ...base.text, ...stored.text }, export: { ...base.export, ...stored.export }, instruments: { ...base.instruments, ...stored.instruments } };
  if (stored.export?.vertical) { app.doc.export.ratio = '9:16'; delete app.doc.export.vertical; }     // saved by 0.1
  if (JSON.stringify([app.doc.logo, app.doc.ink]) !== old) await applyLogo();
  applyPalette();
  applyExtras();
  layout();
  // Before 2.4.1, a project closed at the end of a song stayed faded out.
  if (!stored.lent && Object.values(app.doc.songs).some((lanes) => lanes.some(({ id }) => id === 'fade'))) app.doc.lent = { fade: byId.fade.default, energy: byId.energy.default };
  timeline?.opened();
  remap();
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

/** The interface borrows its one accent from the logo: the liveliest colour that is readable on dark, a little lighter if it has to be. */
const GROUND = '#141413';                               // --ground in style.css
function applyPalette() {
  const palette = app.doc.palette ?? app.autoPalette;
  engine.setPalette(palette);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const score = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? 1 : 0) + Math.max(r, g, b) - Math.min(r, g, b);
  const own = app.song?.hasParts ? app.doc.cues[app.track.name].base ?? app.autoPalette : palette;       // parts change the picture, not the interface
  document.documentElement.style.setProperty('--accent', readable(own.reduce((a, b) => (score(rgb(b)) > score(rgb(a)) ? b : a)), GROUND));
}

const newest = arrivals();

async function loadLogo(file, refuse = refused) {
  const before = app.doc.logo, wanted = newest('logo');
  try {
    const logo = await fromFile(file);
    if (!wanted()) return;                             // another one was dropped meanwhile
    looks.remember('Logo', { with: ['logo', 'look'] });
    app.doc.logo = logo;
    app.doc.palette = null;                            // a new logo brings its own colours
    if (values.logoOpacity < 0.3) change({ logoOpacity: 1 });           // a photo or clip hides the logo, but whoever brings one wants to see it
    await applyLogo();
    applyPalette();
    save();
    if (!logoIn(values)) toast('This scene does not show the logo.', 8000, { text: 'Put it on top', run: actions.logoOnTop });
    else if (before && before.name !== logo.name) toast(`${file.name} is the logo now.`, 8000, { text: 'Keep both', run() { looks.undo(); actions.addMark(file); } });
  } catch (e) { if (wanted()) refuse(explain(e, file.name, 'logo')); }
  panel?.refresh();
}

/** Many controls at once, sent to the host as one message. */
function change(next, quiet = false) {
  const sent = {};
  for (const id in next) sent[id] = values[id] = Math.min(byId[id].max, Math.max(byId[id].min, next[id]));
  if (!quiet) { send('params', { values: sent }); panel?.showValues(sent); }
}
function touched() { const first = !app.edited; app.edited = true; timeline?.touched(); if (first) panel?.refreshQuick(); else panel?.refreshTools(); }
function setParam(id, value) {
  looks.stopGlide(id);
  change({ [id]: value });
  timeline?.touch(id);
  if (id === 'presetSlot') loadSlot(values.presetSlot);
  touched();
}

const looks = createLooks(app, {
  change, dissolve: (s) => engine.dissolve(s, !!timeline?.leading), prepare: (p, mods) => engine.prepare(p, mods),
  async logo() { await applyLogo(); applyPalette(); },
  document(quiet) { applyPalette(); applyExtras(); if (quiet) return; save(); if (!looks.byItself) timeline?.touched(); panel?.refresh(true); browser?.draw(); },
});
let timeline = null, browser = null, find = null, tapper = null, pictures = null, stageBox = null, welcome = null, lastSlot = 0;
let afterHelp = null, afterEditor = null;                // give the keyboard back
const taps = [], controlsOf = () => panel.controls;
function loadSlot(n, quiet = false) {
  if (n === lastSlot) return;
  lastSlot = n;
  const preset = n > 0 && presetInSlot(n);
  if (preset) looks.apply({ ...preset, extras: preset.extras && { ...preset.extras } }, { quiet });
}
const midi = createMidi({
  setParam, toast: (...a) => toast(...a), slot: (n) => { lastSlot = 0; loadSlot(n); }, learned: () => { panel?.showBadges(); },
  run(kind, id) { if (kind === 'preset') { const p = findPreset(id); if (p) looks.load(p); } else if (kind === 'scene') actions.goScene(Number(id)); else commands.run(id); },
});

/** Effects by number for the whole picture, and how much of each there is. */
const NUMBERED = { filter: 'filterAmount', whole: 'wholeAmount' };
const showsPicture = () => values.scene === 4 || values.layer === 5;
const actions = {
  save, setParam, applyPalette, loadLogo, layout, toast, touched, looks, midi, folders, engine, factory: PRESETS,
  get video() { return video; }, stems,
  get timeline() { return timeline; },
  get find() { return find; },
  /** For transitions: how far the song is into the part, and a look at the part before. */
  along(t) { engine.along = t; },
  glimpse() { engine.glimpse(stems.mods()); },
  /** Plays the transition once in the preview: from the part beside this one, or from any other look. */
  async showTransition() {
    const stop = () => app.exporting.state !== 'idle' || video.going;
    if (stop()) return toast('Not while a video is being made.', 2500);
    const other = timeline?.beside() ?? PRESETS.find((p) => p.name === (values.scene === 1 ? 'Stained Glass' : 'Slow Orbit'));
    await looks.rehearse(other, () => actions.glimpse(), stop);
  },
  refresh: (gently) => panel?.refresh(gently),
  goPage: (page) => panel.goPage(page),
  menu: (e, target) => panel.controls.targetMenu(e, target),
  reveal: (id) => panel.reveal(id),
  undo() { const name = looks.undo(); toast(name ? `Undid: ${name}` : 'Nothing to undo.', 1600); },
  redo() { const name = looks.redo(); toast(name ? `Did again: ${name}` : 'Nothing to redo.', 1600); },
  /** Changes something saved with the project that is no parameter, as one step that can be undone. */
  edit(name, change) { looks.remember(name, { id: `own:${name}`, with: ['extras'] }); change(); actions.extrasChanged(); },
  /** Another picture beside the logo. */
  async addMark(file, refuse = refused) {
    const marks = app.doc.marks ?? [];
    if (marks.length >= MOST) return refuse(told(`Up to ${MOST} extra pictures. Remove one first.`));
    try {
      const mark = await makeMark(file, marks);
      if (marks.some((m) => m.id === mark.id)) return toast('This picture is already there.');
      actions.edit(mark.name, () => { app.doc.marks = [...(app.doc.marks ?? []), mark]; });
      app.doc.tab = 'Logo';
      stageBox?.pick(`mark:${mark.id}`);
      panel.refresh();
      toast(`${mark.name} is on the picture. Drag it where you want it.`, 6000);
    } catch (e) { refuse(explain(e, file.name, 'picture')); }
  },
  removeMark(mark) { actions.edit(mark.name, () => { app.doc.marks = app.doc.marks.filter((m) => m.id !== mark.id); }); panel.refresh(); toast(`${mark.name} removed.`, 5000, { text: 'Undo', run: actions.undo }); },
  get stageBox() { return stageBox; },
  chooseMark: () => panel.addPicture(),
  toggleSafe() {
    const e = app.doc.export;
    if (parseRatio(e.ratio) >= 0.62) return toast('This is for upright videos, such as 9:16.', 3000);
    e.safe = !e.safe; save(); panel.refresh();
  },
  /** To the settings of something on the picture. */
  openThing({ key, page }) { app.doc.tab = page; panel.refresh(); stageBox.pick(key); save(); if (page === 'Text') $('panel').querySelector('textarea')?.focus(); },
  /** How strongly a knob turns a control, from -1 to 1. Zero takes it off. */
  linkKnob(i, id, amount, quiet) {
    looks.remember(controlsOf().knobName(i), { id: `knob:${i}:${id}`, with: ['knobs'] });
    const knobs = Array.from({ length: KNOBS.length }, (_, n) => ({ name: '', links: {}, ...app.doc.knobs?.[n] })), links = { ...knobs[i].links };
    if (amount || quiet) links[id] = amount; else delete links[id];
    knobs[i] = { ...knobs[i], links };
    app.doc.knobs = knobs;
    applyExtras(); save();
    if (!quiet) { panel.refresh(); if (amount) toast(`${controlsOf().plain(byId[id])} is on ${controlsOf().knobName(i)}. You find the knobs under Look.`, 4000); }
  },
  nameKnob(i, name) { looks.remember('Knob name', { with: ['knobs'] }); const knobs = Array.from({ length: KNOBS.length }, (_, n) => ({ name: '', links: {}, ...app.doc.knobs?.[n] })); knobs[i] = { ...knobs[i], name }; app.doc.knobs = knobs; applyExtras(); save(); panel.refresh(); },
  /** The beat by hand, for music whose kicks are hard to hear. */
  tap() {
    const inSong = app.map && app.track.playing, now = inSong ? app.position : performance.now() / 1000, last = taps.at(-1) ?? -9;
    if (now - last > 2 || now < last) taps.length = 0;
    taps.push(now);
    if (taps.length > 8) taps.shift();
    if (taps.length < 4) return toast('Keep tapping…', 1500);
    const tapped = (60 * (taps.length - 1)) / (now - taps[0]), { map } = app;
    if (!inSong) return actions.setTempo(tapped, true);
    // The computer hears the exact tempo and a finger knows which beat is meant, so each decides one thing.
    const bpm = [1, 2, 0.5, 1.5, 2 / 3, 4 / 3, 0.75].map((k) => map.bpm * k).find((b) => Math.abs(b / tapped - 1) < 0.04) ?? tapped, beat = 60 / bpm, one = map.timeAt(map.downbeat);
    const turns = taps.map((t) => ((t - one) / beat) * 2 * Math.PI), late = (Math.atan2(turns.reduce((s, a) => s + Math.sin(a), 0), turns.reduce((s, a) => s + Math.cos(a), 0)) / (2 * Math.PI)) * beat;
    actions.setGrid(regrid(bpm, one + (Math.abs(late) < 0.09 ? 0 : late)));
    toast(`${bpm.toFixed(1)} BPM`, 1500);
  },
  setTempo(bpm, quiet) {
    if (app.map && !app.live) { actions.setGrid(bpm && regrid(Math.min(300, Math.max(30, bpm)), app.map.timeAt(app.map.downbeat))); return toast(`${app.map.bpm.toFixed(1)} BPM`, 1500); }
    if (clock.host) return toast('The tempo comes from your DAW.', 2500);
    app.tempo = bpm ? Math.min(300, Math.max(30, bpm)) : 0;
    if (app.tempo) clock.bpm = app.tempo;
    toast(app.tempo ? `${app.tempo.toFixed(1)} BPM` : 'The tempo follows the music.', 1500);
    if (!quiet) panel.refresh();
  },
  /** Corrects the beat grid of this song, or goes back to what was heard. */
  setGrid(own) { looks.remember('Tempo', { id: 'tempo', with: ['song'] }); app.doc.grids ??= {}; if (own) app.doc.grids[app.track.name] = own; else delete app.doc.grids[app.track.name]; remap(); save(); },
  remap: () => remap(),
  get pictures() { return (pictures ??= createPictures(app, actions)); },
  /** A small picture of a look, or null while a video is being made. */
  pictureOf(look) { const all = actions.pictures, key = all.keyOf(look), have = all.ready(key); return have ? Promise.resolve(have) : all.make(look, key, () => !busy()); },
  zoom() { for (const id of ['panel', 'browser', 'timeline', 'find', 'help', 'welcome', 'tapper', 'toast']) $(id).style.zoom = library.ui.zoom ?? 1; layout(); },
  saveLook: () => browser.save(),
  palette: () => app.doc.palette ?? app.autoPalette,
  logoPalette: () => app.autoPalette,
  setPalette(colours) { looks.remember('Colours', { big: true }); app.doc.palette = colours && [...colours]; applyPalette(); touched(); save(); panel.refresh(); },
  extrasChanged() { app.moved = true; applyExtras(); touched(); save(); },
  async setInk(ink) { looks.remember('Ink', { with: ['logo'] }); app.doc.ink = ink; await applyLogo(); applyPalette(); save(); panel.refresh(); },
  async clearLogo() { looks.remember('Logo', { with: ['logo', 'look'] }); app.doc.logo = null; app.doc.palette = null; await applyLogo(); applyPalette(); save(); panel.refresh(); },

  loadPreset: (p) => looks.load(p),
  stepPreset(by) { const all = allPresets(), i = all.findIndex((p) => p.name === app.doc.preset); looks.load(all[i < 0 ? (by > 0 ? 0 : all.length - 1) : (i + by + all.length) % all.length]); },
  revert() { const p = findPreset(app.doc.preset); if (p) looks.load(p); },
  /** The picture is taken from the view as it is now. Without a `folder` it stays in the one it has. Comes back with false if nothing was saved. */
  async savePreset(name, folder) {
    if (isFactory(name)) { toast(`“${name}” comes with Vizual11. Choose another name.`); return false; }
    const small = h('canvas', { width: 256, height: 144 }), k = Math.max(256 / canvas.width, 144 / canvas.height);
    engine.present(canvas.width, canvas.height);
    small.getContext('2d').drawImage(canvas, (256 - canvas.width * k) / 2, (144 - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
    const look = looks.snapshot();
    if (!look.palette) look.palette = null;
    try {
      const old = await keepPreset({ ...look, name, folder: folder ?? ownPreset(name)?.folder ?? '', thumb: small.toDataURL('image/jpeg', 0.8) });
      app.doc.preset = name; app.edited = false; save(); panel.refresh();
      byKeys = false;                                  // the keyboard lands on the new card, but nobody went there
      if (old) toast(`Replaced “${name}”.`, 9000, { text: 'Bring it back', async run() { await keepPreset(old); app.edited ||= app.doc.preset === name; browser.draw(); panel.refresh(); toast(`“${name}” is back as it was.`, 4000); } });
      else toast(`Saved “${name}”.`);
      return true;
    } catch { toast('The preset could not be saved.'); return false; }
  },
  presetFile: () => send('savePreset', { name: app.doc.preset || 'My preset', json: JSON.stringify({ format: 'vizual11-preset', version: 2, ...looks.snapshot(), palette: app.doc.palette ?? app.autoPalette }, null, 2) }),
  /** A link to this look, or to a preset, in the clipboard. */
  async share(preset) {
    const look = preset ?? looks.compact(), link = await toLink({ ...look, palette: look.palette ?? actions.palette() });
    try { await navigator.clipboard.writeText(link); } catch {           // not every web view has it
      const box = h('textarea', { value: link, style: 'position:fixed;opacity:0' });
      document.body.append(box); box.select(); document.execCommand('copy'); box.remove();
    }
    toast('The link is copied. It shows this look, moving, in any browser. Your logo and words stay here.', 7000);
  },
  async useLink(text) {
    const look = await fromLink(text, defs);
    if (!look) return toast('This link holds no look.');
    if (video.going) toast('This look comes in as soon as the video is done.', 6000);
    await video.free();
    looks.load({ ...look, name: '' });
    touched(); save(); panel.refresh();
    toast(look.name ? `Here is “${look.name}” from the link.` : 'Here is the look from the link.', 9000, { text: 'Save it', run: actions.saveLook });
  },
  goScene(i) { const next = (Math.round(i) + SCENES.length) % SCENES.length; if (next === values.scene) return; looks.remember(`Scene ${SCENES[next]}`, { big: true }); app.doc.preset = ''; setParam('scene', next); panel.refresh(); save(); },
  browse: (kind) => browser.toggle(kind),
  hasPicture: () => !!engine.photo.texture,
  get preview() { return (app.preview ??= new Preview(engine)); },
  get miniature() { return (app.miniature ??= new Miniature(engine)); },
  sourceKey: (kind) => `${kind}:${kind.startsWith('picture') ? app.mediaKey : ''}:${app.doc.logo?.name}:${app.doc.logo?.data?.length}:${app.doc.ink}`,
  /** From the gallery. A new effect starts from its own best amounts, but keeps what is around it. */
  /** For scenes without a logo in them: a second scene brings it. */
  logoOnTop() { looks.remember('Logo on top', { big: true }); change({ layer: SCENES.indexOf('Minimal Emblem') + 1, layerMode: 1, layerOpacity: 1, layerBlend: 1 }); app.edited = true; panel.refresh(); },
  /** The next or the previous one of a list with names. */
  stepNamed(id, by) { const all = choicesOf(byId[id]).map(([n]) => n), at = Math.max(0, all.indexOf(Math.round(values[id]))); actions.useEffect(id, all[(at + by + all.length) % all.length]); browser?.draw(); toast(format(byId[id], values[id]), 1200); },
  showsPicture,
  useEffect(kind, index) {
    looks.remember(NUMBERED[kind] ? byId[kind].name : 'Effect', { big: true, with: timeline?.has(kind) || timeline?.writing ? ['look', 'song'] : ['look'] });
    if (kind === 'picture2') change({ picture2: index + 1 });
    else if (NUMBERED[kind]) { const next = { [kind]: index }, much = NUMBERED[kind]; if (index && values[much] < 0.1) next[much] = byId[much].default; change(next); for (const id in next) timeline?.touch(id); }
    else if (kind === 'picture') { const next = { picture: index + 1 }; if (!showsPicture()) Object.assign(next, { scene: 4, logoOpacity: 0 }); if (index && values.intensity < 0.3) next.intensity = 0.7; change(next); }
    else { const next = { [kind]: index }; if (index && values.logoOpacity < 0.3) next.logoOpacity = 1; if (index && values[`${kind}Amount`] < 0.1) next[`${kind}Amount`] = byId[`${kind}Amount`].default; change(next); }
    touched(); panel.refresh(); save();
  },

  async useMedia(file, refuse = refused) {
    const kind = kindOf(file.name);
    if (!kind) return refuse(unusable(file.name, meantAs(file.name)));
    const wanted = newest(kind === 'image' ? 'video' : kind);
    try {
      const item = await store(file, arriving('Adding', file, wanted));
      await video.free();
      if (!wanted()) return;                                    // another one was dropped meanwhile
      if (/image|video/.test(kind) && engine.photo.item?.id !== item.id) app.mediaKey = undefined;          // the same file once more, after it could not be shown
      looks.remember(file.name, { with: ['extras', 'look'], big: true });
      if (kind === 'font') app.doc.text.own = item;
      else if (kind === 'model') { app.doc.model = item; if (values.scene !== 13 && values.layer !== 14) change({ scene: 13, mode: 1 }); }
      else { app.doc.media = item; if (kind === 'video') await actions.startClip(item); else if (!showsPicture()) change({ scene: 4, picture: 2, logoOpacity: 0 }); }
      actions.extrasChanged(); panel.refresh(); if (kind !== 'video') toast(`${file.name} added.`);
    } catch (e) { if (wanted()) refuse(explain(e, file.name, { image: 'photo', video: 'clip' }[kind] ?? kind)); }
  },
  /** A dropped clip moves to the music at once: to the song that is there, or else to its own sound. */
  async startClip(item) {
    if (!showsPicture()) change({ scene: 4, picture: 1, logoOpacity: 0, shake: 0.35, punch: 0.45, buzz: 0.4, split: 0.3, bloom: 0.2, vignette: 0.3 });
    const clip = await openClip(item), tall = clip.videoHeight > clip.videoWidth;
    closeClip(clip);
    const own = app.hello.standalone && !app.track.name && !app.track.loading && !app.songComing && !app.listening.to;
    if (tall !== (parseRatio(app.doc.export.ratio) < 1) && !busy()) actions.setRatio(tall ? '9:16' : '16:9');
    if (own) { app.playSoon = 'clip'; await actions.useClipSound(); } else toast(`${item.name} moves to the music. Pick an effect under Look.`, 7000);
  },
  /** The clip's own sound becomes the song, and the picture stays in step with it. */
  async useClipSound() {
    const m = app.doc.media;
    toast(`Loading the sound of ${m.name}…`);
    try { await api(`track?media=${encodeURIComponent(m.id)}&name=${encodeURIComponent(m.name)}`, ''); m.song = true; actions.extrasChanged(); panel.refresh(); } catch (e) { toast(e.message.startsWith('track') ? 'The sound could not be loaded.' : e.message); }
  },
  /** For looking around without a song at hand. */
  async playTestBeat() { app.playSoon = 'beat'; if (!await openSong(new File([testBeat()], 'Test beat.wav', { type: 'audio/wav' }))) app.playSoon = false; },
  welcome: () => welcome.again(),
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
  clearMedia() { actions.edit('Picture', () => { app.doc.media = null; }); panel.refresh(); },
  clearModel() { actions.edit('Model', () => { app.doc.model = null; }); panel.refresh(); },
  useCamera(on) { looks.remember('Camera', { with: ['extras', 'look'] }); app.doc.media = on ? { kind: 'camera', id: '', name: 'Camera', fit: false } : null; if (on && values.scene !== 4 && values.layer !== 5) change({ scene: 4, picture: 1, logoOpacity: 0, punch: 0.3, split: 0.2 }); actions.extrasChanged(); panel.refresh(); },

  /** Words with times, from a file. */
  async useLyrics(file, refuse = refused) {
    const lines = lyricsFrom(await file.text());
    if (!lines) return refuse(unusable(file.name, 'lyrics', 'has no words in it'));
    actions.edit(file.name, () => { Object.assign(app.doc.text, { lines, on: 1 }); });
    app.doc.tab = 'Text';
    panel.refresh();
    toast(isTimed(lines) ? `${file.name}: ${parseLines(lines).filter((l) => l.text).length} lines, in time with the song.` : `${file.name}: ${parseLines(lines).length} lines. “Tap along” puts them in time.`, 7000);
  },
  tapLyrics: () => tapper.open(),
  /** Is there a song whose position is known, here or in the DAW? */
  hasSong: () => !!app.track.name || clock.seconds !== undefined,

  stepLine(by) {
    if (actions.hasSong() && isTimed(app.doc.text.lines) && !values.textLine) {       // the words follow the song, so the song goes to the words
      if (timeline.rests) return toast('These lines belong to your song and come when it plays.', 3000);
      const timed = parseLines(app.doc.text.lines).filter((l) => l.t !== undefined && l.text).sort((a, b) => a.t - b.t), to = by > 0 ? timed.find((l) => l.t > app.position + 0.05) : timed.filter((l) => l.t < app.position - 1).at(-1);
      if (to && app.track.name) send('seek', { to: to.t + 0.01 });
      return;
    }
    const t = app.doc.text, n = linesOf(t).length, from = values.textLine || lineOn(t), next = Math.max(0, Math.min(n, from + by));
    if (timeline.writing || values.textLine) setParam('textLine', next);          // timing lyrics to the song
    else { t.on = next; actions.extrasChanged(); }
  },

  /** To this computer ('computer'), to a microphone or mixer ('input', by its name), or only to songs. */
  listenTo(to, name = '') { app.listening = { ...app.listening, to, name }; send('listenTo', { to, name }); panel.refresh(); },
  setSpout(on) { app.spout = on; send('spout', { on }); layout(); },
  togglePanel() { app.doc.panel = !app.doc.panel; $('reveal').hidden = true; panel.refresh(); save(); layout(); },
  toggleTimeline() { if (!app.track.name) return toast('Open a song first. The timeline belongs to it.'); app.doc.timeline = !app.doc.timeline; timeline.refresh(); save(); },
  toggleHelp() {
    const box = $('help');
    if (!box.hidden) { box.hidden = true; afterHelp?.(); showToast(); return; }
    afterHelp = keyboard();
    clearTimeout(toastTimer);                          // a message waits behind it, and has all its time afterwards
    const rows = commands.list.filter((c) => Array.isArray(c) || (commands.can(c) && !c.quiet && commands.shows(c)));
    box.replaceChildren(h('header', {}, h('h2', {}, 'Keyboard shortcuts'), h('button.link', { type: 'button', onclick: actions.toggleHelp }, 'Close')), h('div.keys', {}, ...rows.flatMap((c) => (Array.isArray(c) ? [h('h3', {}, c[0])] : [h('p', {}, h('span', {}, c.name), h('kbd', {}, commands.shows(c)))])), h('p', {}, h('span', {}, 'First ten scenes'), h('kbd', {}, app.hello.standalone ? '1 to 0' : 'Shift+1 to 0'))),
      h('p.note', {}, 'On a slider: Shift moves it finely, Enter types a value, double-click puts the default back. Any action can also be put on a MIDI pad: right-click it in Find.'));
    box.hidden = false;
    box.querySelector('button').focus();
  },
  toggleEditor() {
    const box = $('editor');
    box.hidden = !box.hidden;
    if (box.hidden) return afterEditor?.();
    afterEditor = keyboard();
    const code = h('textarea', { value: app.doc.shader?.code ?? EXAMPLES.Ripples, spellcheck: false, 'aria-label': 'Shader code' });
    let timer = 0;
    code.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { app.doc.shader = { ...app.doc.shader, code: code.value }; actions.extrasChanged(); if (app.doc.tab === 'Look') setTimeout(() => panel.refresh(), 100); }, 500); };
    // Tab indents here, so Escape is the way out of the code, to Close.
    code.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.querySelector('header button').focus(); } if (e.key === 'Tab') { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); code.oninput(); } };
    box.replaceChildren(h('header', {}, h('span', {}, 'Shader code'), h('select', { 'aria-label': 'Examples', onchange() { code.value = EXAMPLES[this.value]; this.selectedIndex = 0; code.oninput(); } }, h('option', {}, 'Examples'), ...Object.keys(EXAMPLES).map((k) => h('option', {}, k))), h('button.link', { type: 'button', onclick: actions.toggleEditor }, 'Close')), code, h('pre', { id: 'shadererror', role: 'status' }, app.shaderError ?? ''));
    code.focus();
  },
  togglePause() { app.paused = !app.paused; toast(app.paused ? 'Paused. Press K to go on.' : 'Playing.', app.paused ? 1e8 : 800); },

  drawLogo(canvas) { canvas.getContext('2d').drawImage(engine.logo.texture.image, 0, 0, canvas.width, canvas.height); },
  setRatio(ratio) { app.doc.export.ratio = ratio; save(); layout(); },
  nextRatio() { const list = ['16:9', '9:16', '1:1', '4:5', '21:9']; actions.setRatio(list[(list.indexOf(app.doc.export.ratio) + 1) % list.length]); toast(app.doc.export.ratio, 900); panel.refresh(); },
  still: () => video.still(), record: () => video.record(), render: () => video.render(), cancel: () => video.cancel(),
};

// ---------------------------------------------------------------- the song
let mapping = 0;
/** Hears the whole song at once, to know its beats, bars and parts before they come. */
async function listen() {
  const { name, loading, error } = app.track;
  if (loading || !name) { app.mapped = ''; mapping++; if (!loading) app.map = app.raw = null; return; }
  if (app.mapped === name) return;
  app.mapped = name;
  if (error && app.raw && app.heard === name) return;           // another file could not be opened, so this song is still there and known
  app.map = app.raw = null;
  const mine = ++mapping;
  try {
    const raw = read(await (await api('analysis')).arrayBuffer());
    if (mine !== mapping || !raw) return;
    app.raw = raw;
    app.heard = name;
    remap();
    if (!isOutput && !app.song.hasParts && !app.playSoon) later(`${name}: ${app.map.bpm.toFixed(app.map.bpm % 1 ? 1 : 0)} BPM.`, 10000, { text: 'Cut the video to the song', run: () => timeline.cutToSong() });
  } catch { /* the app goes on without knowing what comes */ }
}
function remap() { if (app.raw) app.map = mapSong(app.raw, app.doc.grids?.[app.track.name]); app.moved = true; timeline?.refresh(); panel?.refreshExport(); }

/** Everything that depends on where the song is: its beat, its words, its parts and its curves. */
function follow(t, quiet = false) {
  timeline?.apply(t, quiet);
  const { lines } = app.doc.text;
  engine.line = !actions.hasSong() || !isTimed(lines) ? undefined : !quiet && songRests() ? 0 : lineAt(lines, t);
  if (app.map && !clock.host) Object.assign(clock, app.live && !quiet ? { bpm: app.tempo || clock.bpm, playing: false } : { bpm: app.map.bpm, beat: app.map.beatAt(t) - app.map.downbeat, playing: quiet || !!app.track.playing });
}
/** For every picture that is drawn live: the words and curves of this moment, if the song runs or was moved. */
function keepUp() { if (app.track.playing || app.moved || (clock.host && clock.playing)) follow(app.position); app.moved = false; }

const commands = createCommands(app, actions, { browser: () => browser, find: () => find, toggleDebug() { app.debug = !app.debug; $('debug').hidden = !app.debug; } });
/** Everything Find knows. */
function findable() {
  const at = (scene) => SCENE_INFO[scene].modes ?? [], { hello, doc: { export: e } } = app, has = { alone: hello.standalone, daw: !hello.standalone, computerAudio: hello.computerAudio, spout: hello.spout };
  const toExport = (change, label) => () => { change(); save(); layout(); panel.show('Export', label); }, plainVideo = () => { if (e.type === 'gif') Object.assign(e, { type: 'mp4', size: 1080, fps: 30, silent: false }); };
  return [
    ...TABS.map((name) => ({ key: `page:${name}`, name, kind: 'Page', lift: 3, run: () => panel.show(name) })),
    ...PLACES.filter(([, , , , when]) => !when || has[when]).map(([name, where, label, also]) => ({ key: `place:${name}`, name, also, kind: where === 'settings' ? 'Settings' : where, lift: 1, run: () => panel.show(where, label) })),
    ...TARGETS.filter((t) => hello.standalone || !t.song).map((t) => ({ key: `target:${t.id}`, name: TARGET_WORDS[t.id][0], also: TARGET_WORDS[t.id][1], kind: 'Export', lift: 1, run: toExport(() => video.use(t), t.name) })),
    ...SIZES.map(([v, name]) => ({ key: `size:${v}`, name: `Resolution ${name}`, also: SIZE_WORDS[v], kind: 'Export', run: toExport(() => { plainVideo(); e.size = v; }, 'Resolution') })),
    ...[24, 30, 60].map((n) => ({ key: `fps:${n}`, name: `${n} frames a second`, also: `fps, ${n} fps, ${n}fps, frame rate`, kind: 'Export', run: toExport(() => { plainVideo(); e.fps = n; }, 'Frame rate') })),
    ...commands.all.filter((c) => commands.can(c) && !c.quiet && c.id !== 'find').map((c) => ({ key: `do:${c.id}`, name: c.name, also: WORDS.do[c.id], kind: 'Action', hint: commands.shows(c), target: `action:${c.id}`, lift: 1, first: ['presets', 'shuffle', 'variations', 'render', 'record', 'timeline'].includes(c.id), run: c.run })),
    ...allPresets().map((p) => ({ key: `preset:${p.name}`, name: p.name, words: SCENES[p.params.scene ?? 0], kind: 'Preset', target: `preset:${p.name}`, run: () => looks.load(p) })),
    ...SCENES.flatMap((name, i) => [{ key: `scene:${i}`, name, also: WORDS.scene[name], kind: 'Scene', target: `scene:${i}`, lift: 2, run: () => actions.goScene(i) }, ...(i === 4 ? [] : at(i).map((mode, m) => ({ key: `mode:${i}:${m}`, name: `${name}: ${mode}`, kind: 'Scene', run: () => { looks.remember(`${name}: ${mode}`, { big: true }); change({ scene: i, mode: m + 1 }); touched(); panel.refresh(); save(); } })))]),
    ...PHOTO_MODES.map((name, i) => ({ key: `picture:${i}`, name, also: WORDS.picture[name], kind: 'Picture effect', run: () => actions.useEffect('picture', i) })),
    ...choicesOf(byId.whole).slice(1).map(([n, name]) => ({ key: `whole:${n}`, name: `${name} over everything`, also: `${WORDS.picture[name]}, over the whole picture, over the logo`, kind: 'Whole picture', run: () => actions.useEffect('whole', n) })),
    ...choicesOf(byId.filter).slice(1).map(([n, name]) => ({ key: `filter:${n}`, name: `${name} filter`, lift: 1, also: `${name}, ${WORDS.filter[name]}`, kind: 'Filter', run: () => actions.useEffect('filter', n) })),
    ...choicesOf(byId.transition).slice(1).map(([n, name]) => ({ key: `transition:${n}`, name: `${name} transition`, also: WORDS.transition[name], kind: 'Transition', run: () => { looks.remember('Transition'); setParam('transition', n); panel.refresh(); toast(`Looks go over with: ${name}.`, 4000); } })),
    ...MATERIALS.map((name, i) => i && { key: `made:${i}`, name: `Logo made of ${name.toLowerCase()}`, also: `${name}, ${WORDS.made[name]}`, kind: 'Logo effect', run: () => actions.useEffect('logoMaterial', i) }), ...MOTIONS.map((name, i) => i && { key: `moves:${i}`, name: `Logo: ${name}`, also: `${name}, ${WORDS.moves[name]}`, kind: 'Logo effect', run: () => actions.useEffect('logoMotion', i) }),
    ...PALETTES.map((p) => ({ key: `palette:${p.name}`, name: p.name, also: WORDS.palette[p.name], kind: 'Palette', words: 'colours palette', run: () => actions.setPalette(p.colours) })),
    ...defs.filter((d) => !['scene', 'picture', 'presetSlot'].includes(d.id)).map((d) => ({ key: `control:${d.id}`, name: d.name, also: WORDS.control[d.id], kind: `Control, ${tabOf(d)}`, target: `param:${d.id}`, lift: 1, run: () => panel.reveal(d.id) })),
    ...RATIOS.map(([r, use]) => ({ key: `shape:${r}`, name: `Video shape ${r}`, words: use, kind: 'Export', run: () => { actions.setRatio(r); panel.refresh(); } })),
  ].filter(Boolean);
}
/** "bloom 80", "logo size 50" or "lens style melt": sets a control without going there. */
function setBySaying(text) {
  const words = plain(text).trim().split(/\s+/), out = [];
  for (let n = words.length - 1; n > 0; n--) {
    const name = words.slice(0, n), rest = words.slice(n).join(' ');
    for (const d of defs) {
      const own = plain(d.name).split(' '), called = name.every((w) => own.some((x) => x.startsWith(w))) || WORDS.control[d.id]?.split(', ').includes(name.join(' '));
      if (['scene', 'picture', 'presetSlot'].includes(d.id) || !called) continue;
      if (d.type !== 'choice' && !(d.names && /^[a-z]/.test(rest)) && !/^[-−]?[\d.,]+ ?(%|°|k|khz|hz|ms|db)?$|^off$/.test(rest)) continue;
      const v = parse(d, rest);
      if (v !== null && !out.some((x) => x.key === `control:${d.id}`)) out.push({ key: `control:${d.id}`, name: `${d.name} → ${format(d, v)}`, kind: 'Set', run: () => { looks.remember(d.name, { id: d.id }); setParam(d.id, v); panel.refresh(); toast(`${d.name} is ${format(d, v)}.`, 1800); } });
    }
  }
  return out.slice(0, 6);
}

// ---------------------------------------------------------------- drawing
function layout() {
  const k = Math.min(devicePixelRatio, 2), w = Math.max(16, Math.round(stage.clientWidth * k)), h = Math.max(16, Math.round(stage.clientHeight * k));
  if (canvas.width !== w || canvas.height !== h) engine.renderer.setSize(w, h, false);
  if (busy()) return;
  video.dress();
  const { width, height } = video.size();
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

/** The first time the flash guard softens a good part of the picture, it says so, and never again. */
let askedGuard = 6000, heldGuard = 0;
async function tellGuard(at) {
  if (busy()) askedGuard = at + 4000;
  if (library.ui.toldFlash || at - askedGuard < 700 || !values.flashGuard || app.paused || audio.peak < 0.01) return;
  askedGuard = at;
  heldGuard = await engine.guard.holding() > 0.15 ? heldGuard + 1 : 0;
  if (heldGuard < 4 || library.ui.toldFlash) return;
  library.ui.toldFlash = true;
  changeLibrary((l) => { l.ui.toldFlash = true; }).catch(() => {});
  toast('Flash Guard is softening very fast flashes here.', 9000, { text: 'What is this?', run: () => panel.reveal('flashGuard') });
}

const plainName = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');       // the app may have changed characters that file names cannot have
const songIsClip = () => plainName(app.track.name ?? '') === plainName(app.doc.media.name);
/** The output window has no timeline to ask. */
const songRests = () => (timeline ? timeline.rests : app.live);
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
    if (!clock.host && !app.tempo && (!app.map || app.live)) clock.bpm = tempoOf(kickTimes) || clock.bpm;
  }
  if (!busy()) keepUp();
  if (!isOutput && !video.going) { midi.poll(); looks.tick(dt, browser?.asking); }
  if (app.doc.media?.song && !isOutput && app.exporting.state !== 'rendering' && songIsClip() && !songRests()) engine.photo.follow(app.position, app.track.playing, app.doc.media, engine.hits);
  else if (app.doc.media?.kind === 'video' && app.exporting.state !== 'rendering' && !(isOutput && app.doc.media.song && !songRests())) engine.photo.wander(app.doc.media, engine.hits);
  engine.rests = !app.track.playing || songRests();
  engine.poster = !isOutput && !busy() && !app.track.playing && !(clock.host && clock.playing) && !!timeline?.waits();
  if (!busy() && !app.paused) {
    const draw = () => { engine.render(dt, stems.mods()); engine.present(canvas.width, canvas.height); };
    if (app.doc.light || sendsSpout() || engine.waiting) draw(); else quality.frame([values.scene, values.mode, values.layer, values.time, values.logoMaterial, values.logoMotion, values.whole].join(), passed * 1000, draw);
    if (sendsSpout() && native) sendSpout();
  }
  panel?.meters();
  stageBox?.draw();
  welcome?.tick();
  timeline?.draw();
  tapper?.draw();
  if (!isOutput) tellGuard(now);
  if (app.debug) $('debug').textContent = `${fps.toFixed(0)} fps   ${engine.picture.width} × ${engine.picture.height}   ${clock.bpm.toFixed(1)} bpm${clock.host ? ' (DAW)' : ''}\nsub ${audio.bands[0].toFixed(2)}   low-mid ${audio.bands[1].toFixed(2)}   high-mid ${audio.bands[2].toFixed(2)}   highs ${audio.bands[3].toFixed(2)}\nkick ${audio.kick.toFixed(2)}   loudness ${audio.rms.toFixed(2)}   peak ${audio.peak.toFixed(2)}`;
}

on('export', video.receive);

on('frame', (m) => {
  if (m.p && (app.exporting.state !== 'rendering' || isOutput)) {
    Object.assign(values, m.p);
    panel?.showValues(m.p);
    if (!isOutput && m.p.presetSlot !== undefined) loadSlot(m.p.presetSlot);
  }
  if (m.c) Object.assign(clock, { bpm: m.c[0], beat: m.c[1], playing: m.c[2], seconds: m.c[3], host: true });
  if (isOutput && m.t !== undefined && app.doc.media?.song && !songRests()) { engine.photo.follow(m.t, m.t !== app.lastT, app.doc.media, engine.hits); app.lastT = m.t; }
  const where = m.t ?? m.c?.[3];
  if (where !== undefined) { if (!app.track.playing && !(clock.host && clock.playing) ? where !== app.position : Math.abs(where - app.position) > 0.2) app.moved = true; app.position = where; }
  if (m.m && !isOutput && !video.going) m.m.forEach(midi.receive);
  if (app.exporting.state === 'rendering' && !isOutput) return;      // features come from the file instead
  const { heard } = audio;
  fromMessage(m);
  if (stems.list().length) stems.hear(app.position, { silent: !app.track.playing });
  if (audio.heard !== heard && !isOutput) panel?.showHeard();
  if (m.rec !== undefined && app.exporting.state === 'recording') video.frame(m.rec);
});
on('recovered', (m) => toast(`The last recording was cut off. It was saved as ${m.file}`, 20000));
on('spout', (m) => { app.spout = m.on; layout(); });
on('hello', (m) => { app.hello = m; app.listening = m.listening; panel?.refresh(); });
on('listening', (m) => { app.listening = m.listening; app.moved = true; if (m.listening.problem && !isOutput) toast(m.listening.problem, 9000); panel?.refresh(true); });
on('track', (m) => { const { name, loading, error } = app.track; app.track = m.track; if (!m.track.loading) app.songComing = false; app.moved ||= app.live || m.track.name !== name; stemsFor(m.track); listen(); timeline?.refresh(); if (isOutput) return; if (m.track.error && (loading || error !== m.track.error)) later(app.playSoon === 'clip' ? 'This clip has no sound that can be read. Drop a song to go with it.' : `${m.track.error}${/(read|opened)\.$/.test(m.track.error) ? ' Use WAV, MP3 or FLAC.' : ''}`, 9000);
  if (app.playSoon && !m.track.loading) { const why = app.playSoon; app.playSoon = false; if (!m.track.error && m.track.name) { if (why === 'clip') later(`${m.track.name} moves to its own sound. Pick an effect, or drop another song.`, 7000); if (!m.track.playing) send('play'); } }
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
  } catch { toast('This file is not a Vizual11 preset. Use a JSON file that Vizual11 saved.', 9000); }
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

let toastTimer = 0, toastTime = 0, laterTimer = 0, unread = 0;
/** A short message. `offer` is one thing to do about it: { text, run }. */
function toast(text, ms = 5000, offer) {
  if (isOutput) return;                                // the output window never shows UI
  const box = $('toast');
  box.replaceChildren(h('span', {}, text), ...(offer ? [h('button.link', { type: 'button', onclick() { box.hidden = true; offer.run(); } }, offer.text)] : []));
  box.hidden = false;
  box.classList.toggle('high', !$('welcome').hidden);   // where the first steps are not
  toastTime = ms;
  showToast();
}
function showToast() {
  clearTimeout(toastTimer);
  if ($('help').hidden) toastTimer = setTimeout(() => { $('toast').hidden = true; }, toastTime);
}
/** A file that is of no use. What the song has to say in the seconds after that can wait until it was read. */
function refused(...errors) { toast(together(errors), 9000); unread = performance.now() + 5000; }
function later(...message) {
  clearTimeout(laterTimer);
  laterTimer = setTimeout(() => toast(...message), Math.max(0, unread - performance.now()));
}

addEventListener('dragover', (e) => { e.preventDefault(); $('drop').hidden = isOutput; });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  if (isOutput) return;
  const link = e.dataTransfer.files.length ? '' : e.dataTransfer.getData('text/plain');
  if (hasLink(link)) return actions.useLink(link);
  receive([...e.dataTransfer.files], e.target);
});
/** Pictures and links can also be pasted. */
addEventListener('paste', (e) => {
  if (isOutput || typing(e)) return;
  const text = e.clipboardData.getData('text/plain'), files = [...e.clipboardData.files];
  if (hasLink(text)) actions.useLink(text); else if (files.length) receive(files, e.target); else return;
  e.preventDefault();
});
/** Files that were dropped or pasted. They can come together, and each finds its place: a song, its words, a photo and a logo. */
async function receive(files, target) {
  const no = [], refuse = (e) => no.push(e);               // said together at the end, when nothing else talks over it
  if (video.going && files.length) toast(`${files.length > 1 ? 'These files come' : `${files[0].name} comes`} in as soon as the video is done.`, 6000);
  await video.free();
  const take = (test) => { const found = files.filter(test); files = files.filter((f) => !found.includes(f)); return found; };
  const marks = target.closest?.('[data-group=marks]') ? take((f) => /^image\//.test(f.type)) : [], songs = take(isAudio), [words] = take((f) => /\.(lrc|srt|vtt|txt)$/i.test(f.name));
  // A PNG or SVG is a logo. Everything else is a picture, clip, model or font.
  const photo = files.some((f) => !/\.png$/i.test(f.name) && /image|video/.test(kindOf(f.name))), logos = take((f) => /\.svg$/i.test(f.name) || (/\.png$/i.test(f.name) && (values.scene !== 4 || photo)));
  const known = files.filter((f, i) => !kindOf(f.name) || files.findIndex((x) => kindOf(x.name) === kindOf(f.name)) === i);        // useMedia says what it does not know
  if (songs.length) {
    if (!app.hello.standalone) toast('Songs can be dropped in the Standalone app. In a DAW, use Rec instead.');
    else if (songs.length > 1) useAudio(songs);
    else if (app.track.name && app.doc.tab === 'Sound' && target.closest?.('#panel')) stems.add(songs);
    else openSong(songs[0]);
  }
  if (words) await actions.useLyrics(words, refuse);
  for (const file of known) await actions.useMedia(file, refuse);
  for (const [i, file] of logos.entries()) await (i ? actions.addMark(file, refuse) : loadLogo(file, refuse));                  // after the photo, which would hide it
  for (const file of marks) await actions.addMark(file, refuse);
  if (no.length) refused(...no);
}
async function openSong(file) {
  const wanted = newest('song');
  app.songComing = true;
  try { return await uploadSong(file, arriving('Loading', file, wanted), async () => { await video.free(); return wanted(); }); } catch { if (wanted()) { app.songComing = false; later(`${file.name} could not be loaded.`); } return false; }
}
/** Says that a file is on its way, and for large ones how far it has come, for as long as it is wanted. */
function arriving(what, file, wanted) {
  let shown = '';
  const say = (done = 0, now = what) => { if (!wanted() || performance.now() < unread) return; const text = `${now} ${file.name}…${(file.size > 100e6 || now !== what) && done < 1 ? ` ${Math.floor(done * 100)}%` : ''}`; if (text !== shown) toast((shown = text), 600000); };
  say();
  return say;
}
/** Several recordings at once: the song and its stems, or only stems for the song that is open. */
let waitingStems = null;
function useAudio(files) {
  const named = files.filter((f) => /\b(master|mix(down)?|full|song)\b/i.test(f.name.replace(/[_\-.]+/g, ' '))), unknown = files.filter((f) => guess(f.name) < 0), song = named.length === 1 ? named[0] : app.track.name ? null : [...unknown].sort((a, b) => b.size - a.size)[0];
  if (!song && !app.track.name) return toast('Drop the song as well. Its stems are only listened to, never played.', 7000);
  if (!song) return stems.add(files);
  waitingStems = { song: plainName(song.name), files: files.filter((f) => f !== song) };
  openSong(song);
}
/** Once the song is there, its stems can follow. */
function stemsFor({ name, loading, error }) {
  if (!waitingStems || loading || (!error && plainName(name ?? '') !== waitingStems.song)) return;
  const { files } = waitingStems;
  waitingStems = null;
  if (!error) stems.add(files);
}

const rests = () => toast('A video is being made. Everything else rests until it is done.', 3000);
const outputKeys = { KeyO: () => send('windowClose'), Escape: () => send('windowClose'), KeyF: () => send('windowFill') };
/** Escape closes whatever lies on top. */
function escape() {
  if (midi.cancel()) return toast('Cancelled.', 900);
  if (closeMenu()) return;
  if (tapper.isOpen) tapper.close(); else if (find.isOpen) find.close(); else if (!$('help').hidden) actions.toggleHelp(); else if (!$('editor').hidden) actions.toggleEditor(); else if (stageBox.clear()) return; else if (browser.isOpen) browser.close(); else if (panel.page) panel.goPage('');
}

const typing = (e) => e.target.matches?.('input[type=text], input[type=number], select, textarea');
const usesArrows = (e) => e.target.matches?.('[role=slider]') && /^(Arrow|Page|Home|End|Enter|Delete|Backspace)/.test(e.key);
/** The space bar presses a button or switch that somebody went to with the keyboard. After a click it is free for the song, although the button still has the keyboard for the arrows. */
let byKeys = true;
const presses = (e) => byKeys && e.code === 'Space' && e.target.matches?.('button:focus-visible, input:focus-visible');
addEventListener('pointerdown', () => { byKeys = false; }, true);
addEventListener('keydown', (e) => { if (e.key === 'Tab' || (/^(Enter|Arrow)/.test(e.key) && (!typing(e) || e.target.closest('#find')))) byKeys = true; }, true);       // in a field the others belong to the text, but Enter in Find goes to a control

function key(e, down) {
  if (e.key === 'Escape' && e.target.matches?.('textarea, input')) e.target.blur();
  const alone = app.hello.standalone, helping = !isOutput && !$('help').hidden, code = !alone && /^Digit/.test(e.code) ? e.code : meant(e), chord = (e.ctrlKey || e.metaKey) && !e.altKey;        // in a DAW it is Shift and a digit, which prints something else
  if (chord && !isOutput) {
    const run = { KeyK: () => find.toggle(), KeyF: () => find.toggle(), KeyS: () => browser.save(), ...(!typing(e) && { KeyZ: () => (e.shiftKey ? actions.redo() : actions.undo()), KeyY: actions.redo }) }[code];
    if (run && helping) { e.preventDefault(); if (!down || !/Key[KF]/.test(code)) return; actions.toggleHelp(); }        // Help says what Find can do, so it makes room for it
    if (run) { e.preventDefault(); if (down && (!e.repeat || /Key[ZY]/.test(code))) (video.going ? rests : run)(); return; }
  }
  if (e.key === 'Tab' && helping && down && !$('help').contains(document.activeElement)) { e.preventDefault(); $('help').querySelector('button').focus(); return; }
  if (e.key === 'Tab' || typing(e) || usesArrows(e) || presses(e)) return;
  if (e.code === 'Space' && e.target.matches?.('button')) e.preventDefault();         // in every case, or the browser presses it when the key comes up
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey, printed = alone && e.altKey && ['[', ']', '/'].includes(e.key);        // some keyboards have these under AltGr
  // In a DAW bare letters play notes, so only Shift+letter is ours. The output window's Esc is always safe.
  if (plain && e.code === 'Escape') { e.preventDefault(); if (down && !e.repeat) (isOutput ? outputKeys.Escape : escape)(); return; }
  const ours = ((plain && (e.shiftKey || alone)) || printed) && (isOutput ? outputKeys[code] && { run: outputKeys[code] } : commands.forKey(code));
  if (ours && helping && !['help', 'find'].includes(ours.id)) return;              // nothing changes behind the list of shortcuts, and the arrows scroll it
  if (ours?.id === 'find' && helping && down) actions.toggleHelp();
  if (ours && !(ours.bare && !alone)) { e.preventDefault(); if (down && !e.repeat) (video.going && !ours.always ? rests : ours.run)(); return; }
  if (!alone && native && plain && !e.shiftKey) { e.preventDefault(); send('hostKey', { code: e.keyCode, down }); }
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
  timeline = createTimeline($('timeline'), app, actions, { change, slot: loadSlot });
  tapper = createTapper($('tapper'), app, actions);
  stageBox = createStageBox(stage, app, actions, { engine, busy: () => busy() || video.going });
  for (const id of ['help', 'editor', 'tapper']) keepInside($(id));
  welcome = createWelcome($('welcome'), app, actions, audio, { covered: () => ['browser', 'timeline', 'tapper', 'help', 'editor'].some((id) => !$(id).hidden), toast: $('toast') });
  panel = createPanel($('panel'), app, actions, audio);
  browser = createBrowser($('browser'), app, actions, { url: URL.createObjectURL(new Blob([Uint8Array.from(atob(THUMBS.split(',')[1]), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })), rows: Math.ceil(PRESETS.length / 6) });
  find = createFind($('find'), { items: findable, answer: setBySaying, recent: () => library.ui.recent ?? [], menu: actions.menu,
    used(key) { const recent = [key, ...(library.ui.recent ?? []).filter((x) => x !== key)].slice(0, 8); library.ui.recent = recent; changeLibrary((l) => { l.ui.recent = recent; }).catch(() => {}); } });
  await readLibrary();
  actions.zoom();
}
await applyLogo();
applyPalette();
await connect();
await loadDocument().catch(() => {});
app.ready = true;
layout();
panel?.refresh();
requestAnimationFrame(tick);
setTimeout(() => (window.requestIdleCallback ?? setTimeout)(() => engine.warmUp()), 1500);
if (import.meta.env.DEV) window.viz = { send, commands, find, tapper, follow, app, engine, actions, audio, capture, looks, midi, timeline, browser, panel, quality, change, clock, values, defs, byId, get stageBox() { return stageBox; } };
