// The live demo at the top of the page. The page itself reads fine without it.
import { PRESETS } from '../src/presets.js';
import { RATIOS, parseRatio } from '../src/ratio.js';
import { SCENES, defs } from '../src/params.js';
import { arrivals, explain, isAudio, meantAs } from '../src/files.js';
import { fromLink } from '../src/share.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view'), frame = $('frame');
const FIRST = PRESETS.findIndex((p) => p.name === 'Slow Orbit'), FADERS = ['intensity', 'bloom'];
const app = { preset: FIRST, ratio: '16:9', paused: matchMedia('(prefers-reduced-motion: reduce)').matches, calm: true, visible: true, song: null, lost: false };
/** Files that are fine, only not for this preview: what they are, and what the app takes. */
const IN_THE_APP = [[/^video\/|\.(mp4|mov|webm|m4v|mkv|avi|gif)$/i, 'a clip', 'clips'], [/\.(glb|gltf|obj|stl|fbx|ply)$/i, 'a 3D model', '3D models'], [/\.(ttf|otf|woff2?)$/i, 'a font', 'fonts'], [/\.(lrc|srt|vtt|txt)$/i, 'a text', 'lyrics']];
const newest = arrivals(), root = document.documentElement;

const shapeButtons = RATIOS.map(([id, use]) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: id, title: use, onclick: () => useShape(id) });
  $('shapes').append(b);
  return b;
});
SCENES.forEach((label, scene) => {
  const group = Object.assign(document.createElement('optgroup'), { label });
  PRESETS.forEach((p, i) => { if (p.params.scene === scene) group.append(new Option(p.name, i)); });
  if (group.children.length) $('preset').append(group);
});
const sceneButtons = [...document.querySelectorAll('[data-preset]')];
sceneButtons.forEach((b) => {
  b.onclick = () => { usePreset(Number(b.dataset.preset)); toStage(); };
});
const toStage = () => stage.scrollIntoView({ block: 'nearest' });
/** What the demo does right now, as it is. */
function stateOf() {
  if (app.lost) return 'The graphics driver has stopped the picture. It goes on as soon as the driver does.';
  if (app.paused) return app.song ? `Paused. Press Play to hear ${app.song.name}.` : app.calm ? 'A still picture, because your system asks for less movement. Press Play to see it move.' : 'Paused. Press Play to see it move.';
  if (app.song?.beat) return 'Playing a test beat.';
  return app.song ? `Playing ${app.song.name}. The app listens more closely than this preview does.` : 'Moving to a silent test beat. Files you open stay on this device.';
}
const STILL = 'This is a still picture: the live demo needs WebGL 2, which this browser doesn’t offer. The app works without the browser.';
const LINKED = 'This link shows a look in the live demo, which needs WebGL 2. This browser doesn’t offer it. Paste the link into the app to use it.';
const say = (text = stateOf()) => { $('status').textContent = text; };

/** Fits the picture into the stage, with the logo's corner brackets around it. */
function layout() {
  const gap = 14, w = stage.clientWidth - gap * 2, h = stage.clientHeight - gap * 2, r = parseRatio(app.ratio);
  const pw = Math.round(Math.min(w, h * r)), ph = Math.round(Math.min(h, w / r)), x = (stage.clientWidth - pw) >> 1, y = (stage.clientHeight - ph) >> 1;
  const place = (el, m) => Object.assign(el.style, { left: `${x - m}px`, top: `${y - m}px`, width: `${pw + m * 2}px`, height: `${ph + m * 2}px` });
  place(canvas, 0);
  place(frame, gap);
  demo?.resize(pw, ph);
}

let demo = null, still = false, waiting = [];         // everything that needs WebGL, once it is loaded; whether it turned out that there is none
const current = () => (app.preset === 'shared' ? app.shared : PRESETS[app.preset]);
function usePreset(i) {
  app.preset = i === 'shared' ? i : (i + PRESETS.length) % PRESETS.length;
  $('preset').value = app.preset;
  sceneButtons.forEach((b) => b.setAttribute('aria-pressed', current().params.scene === Number(b.dataset.scene)));
  demo?.preset(current());
}
function useShape(ratio) {
  app.ratio = ratio;
  shapeButtons.forEach((b, k) => b.setAttribute('aria-pressed', RATIOS[k][0] === ratio));
  layout();
}
/** Somebody sent a link to a look. */
async function useShared() {
  const look = await fromLink(location.hash, defs);
  if (!look) { if (/[#&]look=/.test(location.hash)) note('The link to this look is damaged, perhaps cut short. Copy the whole link and open it once more.'); return; }
  let option = $('preset').querySelector('[value=shared]');
  if (!option) $('preset').prepend((option = new Option('', 'shared')));
  option.textContent = look.name ? `${look.name}, from the link` : 'A look from a link';
  app.shared = look;
  usePreset('shared');
  note(still ? LINKED : 'This look came with the link. To use it in the app, copy the link and paste it there.');
  toStage();
}
/** About the link. It is said again once the demo is there, which would otherwise talk over it. */
function note(text) { app.note = text; say(text); }
usePreset(FIRST);
useShared();
addEventListener('hashchange', useShared);
useShape(app.ratio);
new ResizeObserver(layout).observe(stage);

async function start() {
  const [{ Engine }, { Quality }, { buildLogo, fromFile }, { fromMessage }, { values }, { createMock }, { testBeat }, { Song }] = await Promise.all([
    import('../src/engine.js'), import('../src/quality.js'), import('../src/logo.js'), import('../src/audio.js'), import('../src/params.js'), import('../src/mock.js'), import('../src/testbeat.js'), import('./song.js'),
  ]);
  const engine = new Engine(canvas), quality = new Quality(engine.renderer, layout);
  let mods = {}, ownColours = [], colours = null;

  function useLogo(logo) {
    engine.setLogo(logo);
    ownColours = logo.palette;
    engine.setPalette(colours ?? ownColours);
  }

  const draw = (dt) => { engine.render(dt, mods); engine.present(canvas.width, canvas.height); };
  const settle = () => { engine.exact = true; for (let i = 0; i < 20; i++) engine.render(1 / 30, mods); draw(1 / 30); engine.exact = false; };        // a still needs some history behind it

  demo = {
    preset(p) {
      for (const d of defs) values[d.id] = Number(p.params[d.id] ?? d.default);
      mods = p.mods;
      colours = p.palette ?? null;
      if (ownColours.length) engine.setPalette(colours ?? ownColours);
      for (const id of FADERS) $(id).value = values[id];
      if (app.paused) settle();
    },
    resize(width, height) {
      const k = Math.min(devicePixelRatio, 2, 1920 / width) * quality.scale, w = Math.max(16, Math.round(width * k)), h = Math.max(16, Math.round(height * k));
      if (canvas.width === w && canvas.height === h) return;
      engine.renderer.setSize(w, h, false);
      engine.setSize(w, h);
      if (!engine.logo) return;
      if (app.paused) settle(); else draw(0);
    },
  };

  function setPaused(paused) {
    app.paused = paused;
    app.calm = false;
    $('pause').textContent = paused ? 'Play' : 'Pause';
    if (paused) player?.pause();
    else if (app.song) player.play().catch(() => { setPaused(true); say(`Your browser holds ${app.song.name} back. Press Play once more.`); });
    say();
  }

  let player = null, logoSource = null;
  async function openLogo(file) {
    const wanted = newest('logo');
    try {
      const source = await fromFile(file, 'picture'), logo = await buildLogo(source);
      if (!wanted()) return '';
      logoSource = source;
      useLogo(logo);
      canvas.setAttribute('aria-label', 'Your logo in a moving scene made from its colours');
      if (app.paused) settle();
      return `Showing ${file.name}. The scene takes its colours from it.`;
    } catch (e) { return wanted() ? explain(e, file.name, 'picture').message : ''; }
  }
  async function openSong(file, beat = false) {
    const wanted = newest('song');
    try {
      player ??= new Song();
      if (!await player.load(file, wanted)) return '';
      app.song = { name: beat ? 'the test beat' : file.name, beat };
      $('beat').textContent = beat ? 'Stop the beat' : 'Play a beat';
      setPaused(player.waits);                            // a browser that wants a click first gets it with Play
      return stateOf();
    } catch (e) { return wanted() ? explain(e, file.name, 'song', 'can’t be played in this browser').message : ''; }
  }
  function silence() {
    newest('song');                                       // one that is still on its way is not wanted any more
    player?.stop();
    app.song = null;
    $('beat').textContent = 'Play a beat';
    say();
  }
  /** One logo and one song at a time. Dropped together, each finds its place, and the last of each kind counts. */
  async function take(...files) {
    const sound = (f) => isAudio(f) || meantAs(f.name) === 'song', song = files.findLast(sound), rest = files.filter((f) => !sound(f)), elsewhere = (f) => IN_THE_APP.find(([test]) => test.test(f.name) || test.test(f.type)), logo = rest.findLast((f) => !elsewhere(f));
    const said = await Promise.all([logo && openLogo(logo), song && openSong(song), !logo && rest.length && `${rest.at(-1).name} is ${elsewhere(rest.at(-1))[1]}. This preview takes a logo and a song. The app takes ${elsewhere(rest.at(-1))[2]} too.`]);
    if (said.some(Boolean)) say(said.filter(Boolean).join(' '));
  }

  createMock((type, data) => { if (type === 'frame' && !app.song) fromMessage(data); });
  useLogo(await buildLogo(null));
  demo.preset(current());
  layout();

  const step = (by) => usePreset(app.preset === 'shared' ? (by > 0 ? 0 : -1) : app.preset + by);
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('preset').onchange = (e) => usePreset(e.target.value === 'shared' ? 'shared' : Number(e.target.value));
  for (const id of FADERS) $(id).oninput = (e) => { values[id] = Number(e.target.value); if (app.paused) settle(); };
  $('pause').onclick = () => setPaused(!app.paused);
  for (const name of ['logo', 'song']) {
    $(name).onclick = () => $(`${name}file`).click();
    $(`${name}file`).onchange = (e) => { const [file] = e.target.files; if (file) take(file); e.target.value = ''; };
  }
  $('beat').onclick = () => { if (app.song?.beat) silence(); else openSong(new File([testBeat()], 'The test beat.wav', { type: 'audio/wav' }), true).then((text) => text && say(text)); };

  new IntersectionObserver(([e]) => { app.visible = e.isIntersecting; }).observe(stage);
  // Three.js sets the context up again by itself. Whatever was drawn once and kept is made anew.
  canvas.addEventListener('webglcontextlost', () => { app.lost = true; say(); });
  canvas.addEventListener('webglcontextrestored', async () => {
    useLogo(await buildLogo(logoSource));
    demo.preset(current());
    app.lost = false;
    say();
  });

  let last = 0;
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    const gap = (now - last) / 1000, dt = Math.min(0.1, gap);
    last = now;
    if (app.paused || app.lost || !app.visible) return;
    if (app.song) player.update(dt);
    if (engine.waiting) draw(dt); else quality.frame(app.preset, gap * 1000, () => draw(dt));
  });
  $('pause').textContent = app.paused ? 'Play' : 'Pause';
  sceneButtons.forEach((b) => { b.disabled = false; });
  root.classList.add('ready');
  layout();
  say(app.note);
  demo.take = take;
  if (waiting.length) take(...waiting);
  if (import.meta.env.DEV) window.viz = { app, engine, quality, open: take, usePreset, useShape, values };
}

/** Files can be dropped anywhere on the page, also before the demo is there. */
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files') && !still) $('drop').hidden = false; });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
addEventListener('drop', (e) => {
  $('drop').hidden = true;
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  toStage();
  if (demo?.take) demo.take(...files); else if (still) say(STILL); else waiting.push(...files);
});

start().catch((e) => {                                 // no WebGL: the still picture stays
  console.warn(e);
  demo = null;
  still = true;
  root.classList.remove('ready');
  root.classList.add('still');
  say(app.shared ? LINKED : app.note ?? STILL);
});

// The visitor's own system comes first. On a phone it is the way to a computer.
for (const row of document.querySelectorAll('.get')) {
  if (/Mac/.test(navigator.platform)) row.querySelector('[data-os=win]').before(row.querySelector('[data-os=mac]'));
  const sent = Object.assign(document.createElement('p'), { className: 'small sent' });
  sent.setAttribute('role', 'status');
  row.append(sent);
  row.querySelector('.send').onclick = async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) { await navigator.share({ title: document.title, url }); sent.textContent = 'Open the link on your computer to get Vizual11.'; return; }
    } catch (e) { if (e.name === 'AbortError') return; }        // closed without sending
    try { await navigator.clipboard.writeText(url); sent.textContent = 'Link copied. Paste it into a message to yourself.'; } catch { sent.textContent = `Open this address on your computer: ${url}`; }
  };
}
