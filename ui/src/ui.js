import MARK from '../../assets/mark.svg?raw';
import { PRESETS } from './presets.js';
import { RATIOS, SIZES } from './ratio.js';
import { SCENES, defaultMod, defs, format, fromUnit, toUnit, values } from './params.js';
import { native, send } from './bridge.js';

/** Tiny element builder: h('button.big', { onclick }, 'text', child…) */
function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.'), el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) k in el ? (el[k] = v) : el.setAttribute(k, v);
  el.append(...children.filter((c) => c != null));
  return el;
}
const segmented = (label, options, get, set) => {
  const buttons = options.map(([value, text]) => h('button', { type: 'button', onclick: () => { set(value); update(); } }, text));
  const update = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', options[i][0] === get()));
  update();
  return Object.assign(h('div.segmented', { role: 'group', 'aria-label': label }, ...buttons), { update });
};

export function createPanel(root, app, actions, audio) {
  const rows = {};
  let meterBars = [], kickLight, meterNote, dock, sceneButtons;

  function slider(d) {
    const input = h('input', { type: 'range', min: 0, max: 1, step: d.type === 'int' ? 1 / (d.max - d.min) : 0.001, 'aria-label': d.name });
    const out = h('output');
    const show = () => {
      const u = toUnit(d, values[d.id]);
      input.value = u;
      input.style.setProperty('--fill', `${u * 100}%`);
      out.textContent = format(d, values[d.id]);
      input.setAttribute('aria-valuetext', out.textContent);
    };
    // Gestures let the host record automation as one move.
    let held = false;
    const gesture = (down) => { if (held !== down) { held = down; send('gesture', { id: d.id, down }); } };
    input.onpointerdown = () => gesture(true);
    input.onpointerup = input.onpointercancel = input.onblur = () => gesture(false);
    input.oninput = () => { actions.setParam(d.id, fromUnit(d, Number(input.value))); show(); };
    input.ondblclick = () => { actions.setParam(d.id, d.default); show(); };

    const row = h('div.row', {}, h('span.name', {}, d.name.replace(/^(Logo|EQ) /, '')), out);
    if (d.mod) {
      const box = h('div.mod', { hidden: true });
      const toggle = h('button.modtoggle', { type: 'button', title: `Move ${d.name} with the music`, 'aria-label': `Modulate ${d.name}`, 'aria-expanded': false }, '∿');
      const refresh = () => toggle.classList.toggle('on', (app.doc.mods[d.id]?.source ?? 'off') !== 'off');
      toggle.onclick = () => {
        box.hidden = !box.hidden;
        toggle.setAttribute('aria-expanded', !box.hidden);
        if (!box.hidden) box.replaceChildren(...modControls(d, refresh));
      };
      row.append(toggle, input, box);
      rows[d.id] = { show, refreshMod() { refresh(); if (!box.hidden) box.replaceChildren(...modControls(d, refresh)); } };
      refresh();
    } else {
      row.append(input);
      rows[d.id] = { show, refreshMod() {} };
    }
    show();
    return row;
  }

  function modControls(d, refresh) {
    const mod = { ...defaultMod(), ...app.doc.mods[d.id] };
    const store = () => { app.doc.mods[d.id] = mod; actions.save(); refresh(); };
    const small = (key, name, min, max, curve, text) => {
      const out = h('output', {}, text(mod[key]));
      return h('label', {}, name, h('input', {
        type: 'range', min: 0, max: 1, step: 0.005, value: ((mod[key] - min) / (max - min)) ** (1 / curve),
        oninput() { mod[key] = min + (max - min) * Number(this.value) ** curve; out.textContent = text(mod[key]); store(); },
      }), out);
    };
    const ms = (v) => `${Math.round(v)} ms`;
    return [
      h('span.caption', {}, 'Move with'),
      segmented('Move with', [['off', 'Off'], ['kick', 'Kick hit'], ['level', 'Loudness']], () => mod.source, (v) => { mod.source = v; store(); }),
      small('amount', 'Amount', -1, 1, 1, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`),
      small('attack', 'Attack', 1, 500, 2.5, ms),
      small('release', 'Release', 20, 3000, 2.5, ms),
    ];
  }

  const group = (name) => defs.filter((d) => d.group === name).map(slider);
  const heading = (text) => h('h2', {}, text);

  function presetPicker() {
    const index = PRESETS.findIndex((p) => p.name === app.doc.preset);
    const step = (by) => actions.applyPreset(PRESETS[(index < 0 ? (by > 0 ? 0 : PRESETS.length - 1) : index + by + PRESETS.length) % PRESETS.length]);
    const select = h('select', { 'aria-label': 'Preset', onchange() { actions.applyPreset(PRESETS[this.value]); } },
      h('option', { value: '', hidden: true, selected: index < 0 }, app.doc.preset || 'Choose a preset'),
      ...SCENES.map((scene, s) => h('optgroup', { label: scene },
        ...PRESETS.map((p, i) => (p.params.scene === s ? h('option', { value: i, selected: i === index }, p.name) : null)))));
    return h('div.preset', {},
      h('button', { type: 'button', onclick: () => step(-1), 'aria-label': 'Previous preset' }, '‹'), select,
      h('button', { type: 'button', onclick: () => step(1), 'aria-label': 'Next preset' }, '›'));
  }

  const tabs = {
    Look() {
      sceneButtons = SCENES.map((name, i) => h('button', { type: 'button', onclick: () => { actions.setParam('scene', i); showValues({ scene: i }); } }, name));
      return [presetPicker(), h('div.scenes', { role: 'group', 'aria-label': 'Scene' }, ...sceneButtons), ...group('Look'),
        h('div.links', {},
          h('button.link', { type: 'button', onclick: () => send('loadPreset') }, 'Load preset…'),
          h('button.link', { type: 'button', onclick: () => send('savePreset', { json: actions.presetJson() }) }, 'Save preset…'))];
    },

    Logo() {
      const picker = h('input', { type: 'file', accept: '.svg,.png,image/svg+xml,image/png', hidden: true, id: 'logofile', onchange() { if (this.files[0]) actions.loadLogo(this.files[0]); this.value = ''; } });
      const thumb = h('canvas', { width: 256, height: 256 });
      actions.drawLogo(thumb);
      const colours = app.doc.palette ?? app.autoPalette;
      return [picker,
        h('button.card', { type: 'button', onclick: () => picker.click() }, thumb, h('span', {}, app.doc.logo?.name || 'Drop a PNG or SVG, or click')),
        h('div.swatches', {}, ...colours.map((c, i) => h('input', {
          type: 'color', value: c, 'aria-label': `Palette colour ${i + 1}`,
          oninput() { app.doc.palette = [...(app.doc.palette ?? app.autoPalette)]; app.doc.palette[i] = this.value; actions.applyPalette(); actions.save(); },
          onchange: () => refresh(),
        }))),
        h('div.links', {},
          app.doc.palette && h('button.link', { type: 'button', onclick() { app.doc.palette = null; actions.applyPalette(); actions.save(); refresh(); } }, 'Use logo colours'),
          app.doc.logo && h('button.link', { type: 'button', onclick: actions.clearLogo }, 'Remove logo')),
        field('Ink', segmented('Logo ink', [['auto', 'Auto'], ['original', 'Original'], ['light', 'Light']], () => app.doc.ink, actions.setInk)),
        ...group('Logo')];
    },

    Sound: () => [...group('Response'), heading('Listens to'), ...group('Listens to')],

    Export() {
      const e = app.doc.export, set = (key) => (v) => { e[key] = v; actions.save(); actions.layout(); showSize(); };
      const size = h('p.note'), custom = !RATIOS.some(([r]) => r === e.ratio);
      const showSize = () => { const { width, height } = actions.exportSize(); size.textContent = `${width} × ${height}`; };
      const pick = (ratio) => { actions.setRatio(ratio); refresh(); };
      const [cw, ch] = e.ratio.split(':');
      const number = (value, label) => h('input', { type: 'number', min: 1, max: 9999, value, 'aria-label': label, onchange: () => pick(`${Math.max(1, +wide.value || 16)}:${Math.max(1, +high.value || 9)}`) });
      const wide = number(cw, 'Ratio width'), high = number(ch, 'Ratio height');
      showSize();
      return [
        h('div.ratios', { role: 'group', 'aria-label': 'Video shape' }, ...RATIOS.map(([r, use]) => {
          const [w, hh] = r.split(':').map(Number), shape = h('i');
          shape.style.cssText = `width:${(24 * w) / Math.max(w, hh)}px;height:${(24 * hh) / Math.max(w, hh)}px`;
          return h('button', { type: 'button', title: use, 'aria-pressed': r === e.ratio, onclick: () => pick(r) }, h('span', {}, shape), r);
        })),
        field('Custom ratio', h('div.custom', { 'data-on': custom }, wide, ':', high)),
        field('Resolution', segmented('Resolution', SIZES, () => e.size, set('size'))),
        size,
        field('Frame rate', segmented('Frame rate', [[24, '24'], [30, '30'], [60, '60']], () => e.fps, set('fps'))),
        field('Encoder', segmented('Encoder', [['auto', 'Auto'], ['libx264', 'Software']], () => e.encoder, set('encoder'))),
        field('Show video frame', h('input', { type: 'checkbox', checked: e.framing, 'aria-label': 'Show video frame', onchange() { set('framing')(this.checked); } })),
        h('button.folder', { type: 'button', title: app.hello.outputDir ?? '', onclick: () => send('chooseOutputDir') }, h('span', {}, 'Save to'), h('bdi', {}, (app.hello.outputDir ?? '').split(/[\\/]/).slice(-2).join(' / '))),
      ];
    },
  };

  const field = (name, control) => h('div.field', {}, h('span', {}, name), control);

  function refreshExport() {
    if (!dock) return;
    const x = app.exporting, active = x.state !== 'idle', t = app.track, children = [];
    if (native && 'ffmpeg' in app.hello && !app.hello.ffmpeg) {
      children.push(h('p.note', {}, 'Saving video needs FFmpeg, which was not found. ', h('button.link', { type: 'button', onclick: () => send('chooseFFmpeg') }, 'Locate it…')));
    }
    if (app.hello.standalone && !active) {
      children.push(h('div.song', {},
        t.name && h('button.round', { type: 'button', onclick: () => send('play'), 'aria-label': t.playing ? 'Pause' : 'Play' }, h(t.playing ? 'i.pause' : 'i.play')),
        h('button.link.name', { type: 'button', onclick: () => send('openTrack'), disabled: t.loading }, t.loading ? 'Opening…' : t.name || 'Open a song…'),
        t.name && h('button.link', { type: 'button', onclick: actions.render }, 'Render song')));
    }
    if (x.output && !active) children.push(h('button.link', { type: 'button', onclick: () => send('reveal') }, 'Show last video'));
    if (x.totalFrames && active) {
      children.push(h('div.song', {}, h('span.name', {}, x.state === 'rendering' ? `Rendering ${Math.round(x.progress * 100)}%` : 'Finishing…'),
        h('button.link', { type: 'button', onclick: actions.cancel }, 'Cancel')), h('progress', { max: 1, value: x.progress }));
    } else {
      children.push(h('div.main', {},
        h('button.rec', { type: 'button', onclick: actions.record, disabled: x.state === 'preparing' || x.state === 'finalising', 'aria-pressed': x.state === 'recording' },
          { idle: 'Record', preparing: 'Preparing…', recording: 'Stop and save', finalising: 'Finishing…' }[x.state]),
        h('button', { type: 'button', onclick: () => send('toggleOutput'), 'aria-pressed': app.outputOpen, title: 'Visuals-only window (Shift+O)' }, 'Output')));
    }
    dock.replaceChildren(...children);
  }

  let shownTab = '';
  function refresh() {
    root.hidden = !app.doc.panel;
    const tab = tabs[app.doc.tab] ? app.doc.tab : 'Look';
    const scroll = shownTab === tab ? root.querySelector('.scroll')?.scrollTop ?? 0 : 0;
    shownTab = tab;
    for (const id in rows) delete rows[id];
    sceneButtons = null;
    meterBars = ['Sub', 'Low-mid', 'High-mid', 'Highs'].map(() => h('i'));
    kickLight = h('b');
    meterNote = h('p.note', { hidden: true });
    dock = h('footer');

    root.replaceChildren(
      h('header', {}, h('h1', {}, h('span.mark', { 'aria-hidden': true, innerHTML: MARK.replace('0 0 120 120', '20 20 80 80') }), 'Vizual11'), h('div.meters', { 'aria-hidden': true }, kickLight, ...meterBars),
        h('button.link', { type: 'button', onclick: actions.togglePanel, title: 'Shift+G' }, 'Hide')),
      h('nav', { role: 'group', 'aria-label': 'Sections' }, ...Object.keys(tabs).map((name) =>
        h('button', { type: 'button', 'aria-pressed': name === tab, onclick() { app.doc.tab = name; actions.save(); refresh(); } }, name))),
      h('div.scroll', {}, meterNote, ...tabs[tab]().filter(Boolean)), dock);
    root.querySelector('.scroll').scrollTop = scroll;
    showValues({ scene: values.scene });
    refreshExport();
  }

  function showValues(changed) {
    for (const id in changed) rows[id]?.show();
    if ('scene' in changed) sceneButtons?.forEach((b, i) => b.setAttribute('aria-pressed', i === Math.round(changed.scene)));
  }

  // Buttons must not keep focus, or the space bar would press them again instead of reaching the host.
  root.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest('button')?.blur(); });

  let lastSound = performance.now();
  return {
    refresh, refreshExport, showValues,
    meters() {
      if (root.hidden || !meterBars.length) return;
      audio.bands.forEach((v, i) => meterBars[i].style.setProperty('--v', v));
      kickLight.style.opacity = 0.15 + 0.85 * audio.kick;
      const now = performance.now();
      if (audio.peak > 0.001) lastSound = now;
      const quiet = now - lastSound > 3000 && app.exporting.state !== 'rendering';
      if (meterNote.hidden === quiet) {
        meterNote.hidden = !quiet;
        meterNote.textContent = app.hello.standalone ? 'No sound yet. Drop a song here, or turn on audio input under Options.' : 'No sound yet. Press play in your DAW.';
      }
    },
  };
}
