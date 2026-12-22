// The live demo at the top of the page. The page itself reads fine without it.
import { PRESETS } from '../src/presets.js';
import { RATIOS, parseRatio } from '../src/ratio.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('view');
const app = { preset: 0, ratio: '', paused: matchMedia('(prefers-reduced-motion: reduce)').matches, visible: true, song: null };

const presetButtons = PRESETS.map((p, i) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: p.name });
  b.onclick = () => { usePreset(i); showStage(); };
  document.querySelector(`[data-scene="${p.params.scene}"]`).append(b);
  return b;
});
const shapeButtons = RATIOS.map(([id, use]) => {
  const r = parseRatio(id), side = 92, b = Object.assign(document.createElement('button'), { type: 'button' });
  const box = document.createElement('i'), label = document.createElement('span');
  box.style.cssText = `width:${Math.round(side * Math.sqrt(r))}px;height:${Math.round(side / Math.sqrt(r))}px`;       // equal areas
  label.append(Object.assign(document.createElement('b'), { textContent: id }), Object.assign(document.createElement('small'), { textContent: use }));
  b.append(box, label);
  b.onclick = () => { useShape(id); showStage(); };
  $('shapes').append(b);
  $('shape').append(new Option(id, id));
  return b;
});
document.querySelectorAll('.presets').forEach((box, scene) => {
  const names = document.querySelectorAll('.scenes h3');
  const group = Object.assign(document.createElement('optgroup'), { label: names[scene].textContent });
  PRESETS.forEach((p, i) => { if (p.params.scene === scene) group.append(new Option(p.name, i)); });
  $('preset').append(group);
});

const showStage = () => stage.scrollIntoView({ block: 'start' });
const say = (text) => { $('status').textContent = text; };

let demo = null;                                       // everything that needs WebGL, once it is loaded
function usePreset(i) {
  app.preset = (i + PRESETS.length) % PRESETS.length;
  $('preset').value = app.preset;
  presetButtons.forEach((b, k) => b.setAttribute('aria-pressed', k === app.preset));
  demo?.preset(PRESETS[app.preset]);
}
function useShape(ratio) {
  app.ratio = ratio;
  $('shape').value = ratio;
  shapeButtons.forEach((b, k) => b.setAttribute('aria-pressed', RATIOS[k][0] === ratio));
  demo?.layout();
}
usePreset(0);
useShape('');

async function start() {
  const [{ Engine }, { buildLogo, fromFile }, { fromMessage }, { defs, values }, { createMock }, { Song }] = await Promise.all([
    import('../src/engine.js'), import('../src/logo.js'), import('../src/audio.js'), import('../src/params.js'), import('../src/mock.js'), import('./song.js'),
  ]);
  const engine = new Engine(canvas);
  let quality = 1, mods = {};

  async function useLogo(source) {
    const logo = await buildLogo(source);
    engine.setLogo(logo);
    engine.setPalette(logo.palette);
    // The page takes the logo's most prominent real colour, with whichever text reads best on it.
    const parts = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    const luminance = (hex) => parts(hex).reduce((sum, c, k) => sum + [0.2126, 0.7152, 0.0722][k] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), 0);
    const vivid = (hex) => Math.max(...parts(hex)) - Math.min(...parts(hex)) > 0.3 && luminance(hex) > 0.03;
    const accent = logo.palette.find(vivid) ?? '#ff5a36', root = document.documentElement.style;
    root.setProperty('--accent', accent);
    root.setProperty('--on', luminance(accent) > 0.19 ? '#0f0f10' : '#ffffff');
  }

  const draw = (dt) => { engine.render(dt, mods); engine.present(canvas.width, canvas.height); };
  const settle = () => { for (let i = 0; i < 20; i++) engine.render(1 / 30, mods); draw(1 / 30); };        // a still needs some history behind it

  demo = {
    preset(p) {
      for (const d of defs) values[d.id] = Number(p.params[d.id] ?? d.default);
      mods = p.mods;
      if (app.paused) settle();
    },
    layout() {
      const k = Math.min(devicePixelRatio, 1.5, 1920 / stage.clientWidth) * quality;
      const w = Math.max(16, Math.round(stage.clientWidth * k)), h = Math.max(16, Math.round(stage.clientHeight * k));
      if (canvas.width !== w || canvas.height !== h) engine.renderer.setSize(w, h, false);
      const r = app.ratio ? parseRatio(app.ratio) : w / h;
      engine.setSize(Math.round(Math.min(w, h * r)), Math.round(Math.min(h, w / r)));
      if (app.paused) settle();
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
        say(`Showing ${file.name}. The page took its colour from it too.`);
      }
    } catch (e) { say(e.message); }
  }

  createMock((type, data) => { if (type === 'frame' && !app.song) fromMessage(data); });
  await useLogo(null);
  demo.preset(PRESETS[app.preset]);
  demo.layout();

  $('prev').onclick = () => usePreset(app.preset - 1);
  $('next').onclick = () => usePreset(app.preset + 1);
  $('preset').onchange = (e) => usePreset(Number(e.target.value));
  $('shape').onchange = (e) => useShape(e.target.value);
  $('pause').onclick = () => setPaused(!app.paused);
  for (const name of ['logo', 'song']) {
    $(name).onclick = () => $(`${name}file`).click();
    $(`${name}file`).onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
  }
  addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); $('drop').hidden = false; } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
  addEventListener('drop', (e) => { e.preventDefault(); $('drop').hidden = true; showStage(); open(e.dataTransfer.files[0]); });

  new ResizeObserver(demo.layout).observe(stage);
  new IntersectionObserver(([e]) => { app.visible = e.isIntersecting; }).observe(stage);
  canvas.addEventListener('webglcontextlost', () => { app.paused = true; });

  let last = 0, slow = 0;
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    const gap = (now - last) / 1000, dt = Math.min(0.1, gap);
    last = now;
    if (app.paused || !app.visible) return;
    app.song?.update(dt);
    draw(dt);
    // Weak graphics: draw fewer pixels rather than fewer frames.
    if (gap < 0.5) slow = Math.max(0, slow + (gap > 0.026 ? 1 : -1));
    if (slow > 45 && quality > 0.4) { slow = 0; quality *= 0.75; demo.layout(); }
  });
  setPaused(app.paused);
  stage.classList.add('on');
  $('controls').hidden = false;
  if (import.meta.env.DEV) window.viz = { app, engine, open, usePreset, useShape };
}

start().catch((e) => {                                 // no WebGL: the still picture stays
  console.warn(e);
  demo = null;
  canvas.hidden = true;
  presetButtons.concat(shapeButtons).forEach((b) => { b.disabled = true; });
});
