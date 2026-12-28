// The live demo at the top of the page. The page itself reads fine without it.
import { PRESETS } from '../src/presets.js';
import { RATIOS, parseRatio } from '../src/ratio.js';
import { SCENES, defs } from '../src/params.js';
import { fromLink } from '../src/share.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view'), frame = $('frame');
const FIRST = PRESETS.findIndex((p) => p.name === 'Slow Orbit'), FADERS = ['intensity', 'bloom'];
const app = { preset: FIRST, ratio: '16:9', paused: matchMedia('(prefers-reduced-motion: reduce)').matches, visible: true, song: null };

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
  b.onclick = () => { usePreset(Number(b.dataset.preset)); scrollTo({ top: 0 }); };
});
const say = (text) => { $('status').textContent = text; };

/** Fits the picture into the stage, with the logo's corner brackets around it. */
function layout() {
  const gap = 14, w = stage.clientWidth - gap * 2, h = stage.clientHeight - gap * 2, r = parseRatio(app.ratio);
  const pw = Math.round(Math.min(w, h * r)), ph = Math.round(Math.min(h, w / r)), x = (stage.clientWidth - pw) >> 1, y = (stage.clientHeight - ph) >> 1;
  const place = (el, m) => Object.assign(el.style, { left: `${x - m}px`, top: `${y - m}px`, width: `${pw + m * 2}px`, height: `${ph + m * 2}px` });
  place(canvas, 0);
  place(frame, gap);
  demo?.resize(pw, ph);
}

let demo = null;                                       // everything that needs WebGL, once it is loaded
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
  if (!look) return;
  let option = $('preset').querySelector('[value=shared]');
  if (!option) $('preset').prepend((option = new Option('', 'shared')));
  option.textContent = look.name ? `${look.name}, from the link` : 'A look from a link';
  app.shared = look;
  usePreset('shared');
  $('status').textContent = 'This look came with the link. To use it in the app, copy the link and paste it there.';
  scrollTo({ top: 0 });
}
usePreset(FIRST);
useShared();
addEventListener('hashchange', useShared);
useShape(app.ratio);
new ResizeObserver(layout).observe(stage);

async function start() {
  const [{ Engine }, { Quality }, { buildLogo, fromFile }, { fromMessage }, { values }, { createMock }, { Song }] = await Promise.all([
    import('../src/engine.js'), import('../src/quality.js'), import('../src/logo.js'), import('../src/audio.js'), import('../src/params.js'), import('../src/mock.js'), import('./song.js'),
  ]);
  const engine = new Engine(canvas), quality = new Quality(engine.renderer, layout);
  let mods = {}, ownColours = [], colours = null;

  async function useLogo(source) {
    const logo = await buildLogo(source);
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
    $('pause').textContent = paused ? 'Play' : 'Pause';
    if (paused) app.song?.pause();
    else app.song?.play().catch(() => say('Your browser stopped the song. Press Pause, then Play.'));
  }

  async function open(file) {
    if (!file) return;
    try {
      if (/^audio\//.test(file.type) || /\.(wav|mp3|flac|aiff?|m4a|ogg)$/i.test(file.name)) {
        app.song ??= new Song();
        await app.song.load(file).catch(() => { app.song.pause(); app.song = null; throw new Error('This browser can’t play that file. Try an MP3 or WAV.'); });
        setPaused(false);
        say(`Playing ${file.name}. The app listens more closely than this preview does.`);
      } else {
        await useLogo(await fromFile(file));
        canvas.setAttribute('aria-label', 'Your logo in a moving scene made from its colours');
        if (app.paused) settle();
        say(`Showing ${file.name}. The scene takes its colours from it.`);
      }
    } catch (e) { say(e.message); }
  }

  createMock((type, data) => { if (type === 'frame' && !app.song) fromMessage(data); });
  await useLogo(null);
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
    $(`${name}file`).onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
  }
  addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); $('drop').hidden = false; } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
  addEventListener('drop', (e) => { e.preventDefault(); $('drop').hidden = true; scrollTo({ top: 0 }); open(e.dataTransfer.files[0]); });

  new IntersectionObserver(([e]) => { app.visible = e.isIntersecting; }).observe(stage);
  canvas.addEventListener('webglcontextlost', () => { app.paused = true; });

  let last = 0;
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    const gap = (now - last) / 1000, dt = Math.min(0.1, gap);
    last = now;
    if (app.paused || !app.visible) return;
    app.song?.update(dt);
    if (engine.waiting) draw(dt); else quality.frame(app.preset, gap * 1000, () => draw(dt));
  });
  setPaused(app.paused);
  $('controls').hidden = $('faders').hidden = false;
  layout();
  if (import.meta.env.DEV) window.viz = { app, engine, quality, open, usePreset, useShape, values };
}

start().catch((e) => {                                 // no WebGL: the still picture stays
  console.warn(e);
  demo = null;
  sceneButtons.forEach((b) => { b.disabled = true; });
});

// The visitor's own system comes first.
if (/Mac/.test(navigator.platform)) for (const row of document.querySelectorAll('.get')) row.prepend(row.querySelector('[data-os=mac]'));
