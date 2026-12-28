import MARK from '../../assets/mark.svg?raw';
import { h } from './dom.js';
import { RATIOS, SIZES } from './ratio.js';
import { RANGES, SCENES, byId, defaultMod, defs, format, fromUnit, toUnit, values } from './params.js';
import { SCENE_INFO } from './scenes/index.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { MATERIALS, MOTIONS } from './logofx.js';
import { EXAMPLES, knobsOf } from './scenes/custom.js';
import { FONTS, HANDOVERS, LOOKS, linesOf } from './text.js';
import { PALETTES } from './palettes.js';
import { allPresets, changeLibrary, library } from './library.js';
import { native, send } from './bridge.js';
import { H as PREVIEW_H, W as PREVIEW_W } from './preview.js';

const segmented = (label, options, get, set) => {
  const buttons = options.map(([value, text]) => h('button', { type: 'button', onclick: () => { set(value); update(); } }, text));
  const update = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', options[i][0] === get()));
  update();
  return Object.assign(h('div.segmented', { role: 'group', 'aria-label': label }, ...buttons), { update });
};
const choice = (label, options, value, set) => h('select', { 'aria-label': label, onchange() { set(this.value); } },
  ...options.map(([v, text]) => h('option', { value: v, selected: String(v) === String(value) }, text)));
const field = (name, control) => h('div.field', {}, h('span', {}, name), control);
const check = (name, on, set) => field(name, h('input', { type: 'checkbox', checked: on, 'aria-label': name, onchange() { set(this.checked); } }));
const heading = (text) => h('h2', {}, text);
const link = (text, onclick, props = {}) => h('button.link', { type: 'button', onclick, ...props }, text);

export function createPanel(root, app, actions, audio) {
  const { looks, midi, timeline } = actions, rows = {};
  let meterBars = [], kickLight, meterNote, dock, quick, menu = null;

  /** Right-click: the same three choices everywhere. */
  function openMenu(e, target, id) {
    e.preventDefault();
    e.stopPropagation();
    menu?.remove();
    const assigned = midi.label(target), item = (text, fn) => h('button', { type: 'button', onclick() { menu.remove(); fn(); } }, text);
    menu = h('div.menu', { role: 'menu' }, item(assigned ? `Learn again (now ${assigned})` : 'Learn MIDI or controller', () => midi.learn(target)), assigned && item('Remove assignment', () => midi.clear(target)),
      id && app.track.name && item('Automate over the song', () => timeline.addLane(id)), id && item('Reset', () => { actions.setParam(id, byId[id].default); rows[id]?.show(); }));
    document.body.append(menu);
    menu.style.left = `${Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)}px`;
    menu.querySelector('button').focus();
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.isConnected) { e.stopPropagation(); menu.remove(); } }, true);
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) { menu.remove(); menu = null; } }, true);
  const action = (text, target, onclick, props = {}) => h('button', { type: 'button', onclick, oncontextmenu: (e) => openMenu(e, target), ...props }, text);

  function slider(d, name) {
    const label = h('span.name', { title: 'Right-click for MIDI' }, name ?? d.name.replace(/^(Logo|EQ|Text|Layer|Frame) /, ''));
    const tag = h('small'), out = h('output');
    const badge = () => { tag.textContent = timeline.has(d.id) ? 'auto' : midi.label(`param:${d.id}`); };
    badge();
    if (d.type === 'choice') {
      const pick = choice(d.name, d.options.map((o, i) => [i, o]), Math.round(values[d.id]), (v) => { actions.setParam(d.id, Number(v)); if (d.id === 'layer') refresh(); });
      rows[d.id] = { show() { pick.value = Math.round(values[d.id]); }, refreshMod() {}, badge };
      return h('div.field', { oncontextmenu: (e) => openMenu(e, `param:${d.id}`, d.id) }, h('span', {}, label, tag), pick);
    }
    const input = h('input', { type: 'range', min: 0, max: 1, step: d.type === 'int' ? 1 / (d.max - d.min) : 0.001, 'aria-label': name ?? d.name });
    const show = () => {
      const u = toUnit(d, values[d.id]);
      input.value = u;
      input.style.setProperty('--fill', `${u * 100}%`);
      out.textContent = format(d, values[d.id]);
      input.setAttribute('aria-valuetext', out.textContent);
    };
    // Gestures let the host record automation as one move.
    let held = false;
    const gesture = (down) => { if (held !== down) { held = down; timeline.hold(d.id, down); send('gesture', { id: d.id, down }); } };
    input.onpointerdown = (e) => { if (e.button === 0) gesture(true); };
    input.onpointerup = input.onpointercancel = input.onblur = () => gesture(false);
    input.oninput = () => { actions.setParam(d.id, fromUnit(d, Number(input.value))); show(); };
    input.ondblclick = () => { actions.setParam(d.id, d.default); show(); };

    const row = h('div.row', { oncontextmenu: (e) => openMenu(e, `param:${d.id}`, d.id) }, h('span', {}, label, tag), out);
    rows[d.id] = { show, badge, refreshMod() {} };
    if (d.mod) {
      const box = h('div.mod', { hidden: true });
      const toggle = h('button.modtoggle', { type: 'button', title: `Move ${name ?? d.name} with the music`, 'aria-label': `Move ${name ?? d.name} with the music`, 'aria-expanded': false }, '∿');
      const refreshToggle = () => toggle.classList.toggle('on', (app.doc.mods[d.id]?.source ?? 'off') !== 'off');
      toggle.onclick = () => {
        box.hidden = !box.hidden;
        toggle.setAttribute('aria-expanded', !box.hidden);
        if (!box.hidden) box.replaceChildren(...modControls(d, refreshToggle, box));
      };
      row.append(toggle, input, box);
      refreshToggle();
    } else row.append(input);
    show();
    return row;
  }

  function modControls(d, refreshToggle, box) {
    const mod = { ...defaultMod(), ...app.doc.mods[d.id] };
    const store = () => { app.doc.mods[d.id] = mod; actions.touched(); actions.save(); refreshToggle(); };
    const small = (key, name, min, max, curve, text) => {
      const out = h('output', {}, text(mod[key]));
      return h('label', {}, name, h('input', {
        type: 'range', min: 0, max: 1, step: 0.005, value: ((mod[key] - min) / (max - min)) ** (1 / curve),
        oninput() { mod[key] = min + (max - min) * Number(this.value) ** curve; out.textContent = text(mod[key]); store(); },
      }), out);
    };
    const ms = (v) => `${Math.round(v)} ms`, again = () => box.replaceChildren(...modControls(d, refreshToggle, box));
    const range = Object.entries(RANGES).find(([, [a, b]]) => a === mod.low && b === mod.high)?.[0] ?? 'Sub';
    return [
      h('span.caption', {}, 'Move with'),
      choice('Move with', [['off', 'Nothing'], ['kick', 'Kick hits'], ['level', 'Loudness'], ['range', 'Part of the sound'], ['wave', 'Steady wave']], mod.source, (v) => { mod.source = v; if (v === 'range') [mod.low, mod.high] = RANGES[range]; store(); again(); }),
      mod.source === 'range' && choice('Part of the sound', Object.keys(RANGES).map((k) => [k, k]), range, (v) => { [mod.low, mod.high] = RANGES[v]; store(); }),
      mod.source === 'wave' && choice('Wave length', [[0.5, 'Half a beat'], [1, '1 beat'], [2, '2 beats'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars'], [32, '8 bars']], mod.beats, (v) => { mod.beats = Number(v); store(); }),
      small('amount', 'Amount', -1, 1, 1, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`),
      mod.source !== 'wave' && small('attack', 'Attack', 1, 500, 2.5, ms),
      mod.source !== 'wave' && small('release', 'Release', 20, 3000, 2.5, ms),
    ].filter(Boolean);
  }

  const group = (name) => defs.filter((d) => d.group === name).map((d) => slider(d));
  const modePicker = (id, scene) => { const modes = scene !== 4 && SCENE_INFO[scene]?.modes; return modes && field('Mode', choice('Mode', modes.map((m, i) => [i + 1, m]), Math.min(values[id], modes.length), (v) => actions.setParam(id, Number(v)))); };
  const filePicker = (accept, use) => { const input = h('input', { type: 'file', accept, hidden: true, onchange() { if (this.files[0]) use(this.files[0]); this.value = ''; } }); return input; };

  /** ‹ name › with the gallery behind the name. */
  function effectPicker(kind, names, index, set, title) {
    const step = (by) => set((index + by + names.length) % names.length);
    return h('div.preset', {}, h('button', { type: 'button', 'aria-label': `Previous: ${title}`, onclick: () => step(-1) }, '‹'),
      h('button.title', { type: 'button', title: 'See them all on your own picture', 'aria-label': `${title}: ${names[index]}`, onclick: () => actions.browse(kind) }, h('small', {}, title), names[index]), h('button', { type: 'button', 'aria-label': `Next: ${title}`, onclick: () => step(1) }, '›'));
  }
  const pictureIndex = () => Math.min(PHOTO_MODES.length, Math.round(values.picture) || Math.round(values.scene === 4 ? values.mode : values.layerMode)) - 1;

  /** Things only one scene has. */
  function sceneExtras() {
    const uses = (i) => Math.round(values.scene) === i || Math.round(values.layer) === i + 1;
    const out = [];
    if (uses(4)) {
      const input = filePicker('image/*,video/mp4,video/quicktime,video/webm', actions.useMedia), m = app.doc.media;
      out.push(input, h('button.wide', { type: 'button', onclick: () => input.click() }, m?.kind === 'camera' ? 'Camera is on' : m?.name ?? 'Choose a photo or video…'),
        h('div.links', {}, link(m?.kind === 'camera' ? 'Turn camera off' : 'Use camera', () => actions.useCamera(m?.kind !== 'camera')), m?.kind === 'video' && app.hello.standalone && link('Play its sound', actions.useClipSound, { title: 'Use the sound of this clip as the song' }), m && m.kind !== 'camera' && link('Remove', actions.clearMedia), m && link('Use its shape', actions.useClipShape, { title: 'Give the video the shape of this picture' })));
      out.push(effectPicker('effects', PHOTO_MODES, pictureIndex(), (i) => actions.useEffect('picture', i), 'Effect'));
      out.push(effectPicker('effects2', ['None', ...PHOTO_MODES.slice(1)], Math.max(0, Math.round(values.picture2) - 1), (i) => actions.useEffect('picture2', i), 'And on top'));
      if (values.picture2 > 1) out.push(slider(byId.picture2Amount, 'Top effect amount'));
      if (m?.kind === 'video') out.push(field('Clip speed', segmented('Clip speed', [[0.5, '½'], [1, '1'], [1.5, '1½'], [2, '2']], () => m.speed ?? 1, (v) => { m.speed = v; actions.extrasChanged(); })), field('Jump cuts', choice('Jump cuts', [[0, 'Off'], [1, 'Every kick'], [2, 'Every 2 kicks'], [4, 'Every 4 kicks'], [8, 'Every 8 kicks'], [16, 'Every 16 kicks']], m.cut ?? 0, (v) => { m.cut = Number(v); actions.extrasChanged(); })));
      if (m) {
        out.push(check('Show the whole picture', !!m.fit, (v) => { m.fit = v; actions.extrasChanged(); }));
        const wipe = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: m.swipe ?? 1, 'aria-label': 'Before and after wipe', oninput() { m.swipe = Number(this.value); this.style.setProperty('--fill', `${this.value * 100}%`); actions.extrasChanged(); } });
        wipe.style.setProperty('--fill', `${(m.swipe ?? 1) * 100}%`);
        out.push(h('div.row', {}, h('span.name', {}, 'Before / after wipe'), h('output'), wipe));
      }
    }
    if (uses(13)) {
      const input = filePicker('.glb,.gltf,.obj,.stl,.fbx,.ply', actions.useMedia);
      out.push(input, h('button.wide', { type: 'button', onclick: () => input.click() }, app.doc.model?.name ?? 'Choose a 3D model…'), h('div.links', {}, app.doc.model && link('Remove', actions.clearModel)));
    }
    if (uses(14)) {
      out.push(h('button.wide', { type: 'button', onclick: actions.toggleEditor }, 'Edit shader code'));
      for (const k of knobsOf(app.doc.shader?.code ?? EXAMPLES.Ripples)) {
        const now = () => app.doc.shader?.knobs?.[k.id] ?? k.value, out2 = h('output', {}, now().toFixed(2));
        const input = h('input', { type: 'range', min: k.min, max: k.max, step: (k.max - k.min) / 500, value: now(), 'aria-label': k.name, oninput() { app.doc.shader = { code: EXAMPLES.Ripples, ...app.doc.shader }; (app.doc.shader.knobs ??= {})[k.id] = Number(this.value); out2.textContent = Number(this.value).toFixed(2); fill(); actions.extrasChanged(); } });
        const fill = () => input.style.setProperty('--fill', `${(100 * (input.value - k.min)) / (k.max - k.min)}%`);
        fill();
        out.push(h('div.row', {}, h('span.name', {}, k.name), out2, input));
      }
    }
    return out;
  }

  const tabs = {
    Look() {
      const scene = Math.round(values.scene), info = SCENE_INFO[scene], step = (by) => actions.goScene(scene + by);
      return [
        h('div.preset', {}, h('button', { type: 'button', 'aria-label': 'Previous preset', onclick: () => actions.stepPreset(-1) }, '‹'),
          h('button.title', { type: 'button', title: 'All presets (Shift+Q)', onclick: () => actions.browse('presets') }, app.doc.preset || 'Presets'), h('button', { type: 'button', 'aria-label': 'Next preset', onclick: () => actions.stepPreset(1) }, '›')),
        (quick = h('div.quick', {})), refreshQuick(),
        h('div.preset', {}, action('‹', 'action:previousScene', () => step(-1), { 'aria-label': 'Previous scene' }),
          h('button.title', { type: 'button', title: 'All scenes', onclick: () => actions.browse('scenes') }, SCENES[scene]), action('›', 'action:nextScene', () => step(1), { 'aria-label': 'Next scene' })),
        modePicker('mode', scene), ...sceneExtras(),
        ...info.uses.map((id) => slider(byId[id], info.names?.[id])),
        heading('Colour'), h('button.palette', { type: 'button', 'aria-label': 'All palettes', title: 'All palettes', onclick: () => actions.browse('palettes') }, ...actions.palette().map((c) => { const i = h('i'); i.style.background = c; return i; })),
        slider(byId.bloom), slider(byId.hue), slider(byId.hueDrift), slider(byId.brightness)];
    },

    Effects() {
      const layer = Math.round(values.layer);
      return [heading('Moves with the kick'), ...group('Moves'), heading('Time'), slider(byId.time), ...(values.time > 0 ? [slider(byId.timeAmount)] : []), heading('Finish'), slider(byId.trails), slider(byId.chaos), slider(byId.vignette), heading('Frame'), ...group('Frame'), heading('Lens'), ...group('Lens'),
        heading('Second scene'), slider(byId.layer), ...(layer ? [modePicker('layerMode', layer - 1), slider(byId.layerOpacity), slider(byId.layerBlend)] : []), heading('Fade from black'), ...group('Fade')];
    },

    Logo() {
      const picker = filePicker('.svg,.png,image/svg+xml,image/png', actions.loadLogo), thumb = h('canvas', { width: 256, height: 256 });
      actions.drawLogo(thumb);
      return [picker,
        h('button.card', { type: 'button', onclick: () => picker.click() }, thumb, h('span', {}, app.doc.logo?.name || 'Drop a PNG or SVG, or click')),
        h('div.swatches', {}, ...actions.palette().map((c, i) => h('input', {
          type: 'color', value: c, 'aria-label': `Palette colour ${i + 1}`,
          oninput() { app.doc.palette = [...actions.palette()]; app.doc.palette[i] = this.value; actions.applyPalette(); actions.touched(); actions.save(); },
          onchange: () => refresh(),
        }))),
        h('div.links', {}, app.doc.palette && link('Use logo colours', () => { app.doc.palette = null; actions.applyPalette(); actions.save(); refresh(); }), app.doc.logo && link('Remove logo', actions.clearLogo)),
        effectPicker('logo', MATERIALS, Math.round(values.logoMaterial), (i) => actions.useEffect('logoMaterial', i), 'Made of'), ...(values.logoMaterial > 0 ? [slider(byId.logoMaterialAmount, 'Amount')] : []),
        effectPicker('logo2', MOTIONS, Math.round(values.logoMotion), (i) => actions.useEffect('logoMotion', i), 'Moves like'), ...(values.logoMotion > 0 ? [slider(byId.logoMotionAmount, 'Amount')] : []), ...(values.logoMaterial > 0 || values.logoMotion > 0 ? [slider(byId.logoGrain, 'Effect size')] : []),
        field('Ink', segmented('Logo ink', [['auto', 'Auto'], ['original', 'Original'], ['light', 'Light']], () => app.doc.ink, actions.setInk)),
        check('Keep clear of effects', app.doc.logoClean !== false, (v) => { app.doc.logoClean = v; actions.extrasChanged(); }), ...group('Logo')];
    },

    Text() {
      const t = app.doc.text, set = (key, number) => (v) => { t[key] = number ? Number(v) : v; actions.extrasChanged(); if (key === 'look' || key === 'font') refresh(); };
      const input = filePicker('.ttf,.otf,.woff,.woff2', actions.useMedia), count = h('p.note');
      const showCount = () => { const n = linesOf(t).length; count.textContent = n ? `Showing ${t.on ? `line ${Math.min(t.on, n)}` : 'nothing'} of ${n}` : 'Your name, a track title or lyrics, one line per row.'; };
      showCount();
      return [input,
        h('textarea', { rows: 5, value: t.lines, spellcheck: false, placeholder: 'Type your words here', 'aria-label': 'Words', oninput() { t.lines = this.value; if (!t.on && t.lines.trim()) t.on = 1; showCount(); actions.extrasChanged(); } }), count,
        h('div.quick', {}, action('Previous', 'action:previousLine', () => { actions.stepLine(-1); showCount(); }), action('Next line', 'action:nextLine', () => { actions.stepLine(1); showCount(); }), h('button', { type: 'button', onclick() { t.on = 0; actions.extrasChanged(); showCount(); } }, 'Clear')),
        field('Movement', choice('Movement', LOOKS.map((x) => [x, x]), t.look, set('look'))), field('Line change', choice('Line change', HANDOVERS.map((x) => [x, x]), t.handover, set('handover'))),
        ['Spell', 'Stack'].includes(t.look) && field('Step on', choice('Step on', [[1, 'Every kick'], [2, 'Every 2 kicks'], [4, 'Every 4 kicks']], t.every, set('every', true))),
        field('Font', choice('Font', [...Object.keys(FONTS).map((x) => [x, x]), ...(t.own ? [['own', t.own.name]] : [])], t.own ? 'own' : t.font, (v) => { if (v !== 'own') { t.own = null; t.font = v; } actions.extrasChanged(); refresh(); })),
        h('div.links', {}, link('Use your own font…', () => input.click())),
        field('Weight', segmented('Weight', [[300, 'Light'], [500, 'Medium'], [800, 'Bold']], () => ([300, 500, 800].includes(t.weight) ? t.weight : 800), set('weight', true))),
        field('Colour', choice('Colour', [['light', 'White'], ...[0, 1, 2, 3, 4].map((i) => [i, `Palette ${i + 1}`])], t.colour, set('colour'))),
        check('Keep clear of effects', t.clean, (v) => { t.clean = v; actions.extrasChanged(); }),
        slider(byId.textSize), slider(byId.textX, 'Across'), slider(byId.textY, 'Up and down'), slider(byId.textOpacity), slider(byId.textLine, 'Pin to line')];
    },

    Sound: () => [app.hello.computerAudio && check('Listen to this computer', !!app.computerAudio, actions.setComputerAudio), app.hello.computerAudio && h('p.note', {}, 'Reacts to anything playing on this computer, such as Spotify or a browser. No cable needed.'),
      ...group('Response'), heading('Listens to'), ...group('Listens to')],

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
        h('div.links', {}, link('Set up for Reels and TikTok', () => { Object.assign(e, { ratio: '9:16', size: 1080, fps: 30 }); actions.save(); actions.layout(); refresh(); })),
        field('Frame rate', segmented('Frame rate', [[24, '24'], [30, '30'], [60, '60']], () => e.fps, set('fps'))),
        field('Encoder', segmented('Encoder', [['auto', 'Auto'], ['libx264', 'Software']], () => e.encoder, set('encoder'))),
        !app.hello.standalone && check('Start and stop with the DAW', !!e.withHost, set('withHost')),
        check('Show video frame', e.framing, set('framing')),
        h('button.folder', { type: 'button', title: app.hello.outputDir ?? '', onclick: () => send('chooseOutputDir') }, h('span', {}, 'Save to'), h('bdi', {}, (app.hello.outputDir ?? '').split(/[\\/]/).slice(-2).join(' / '))),
        h('div.links', {}, link('Save a still (PNG)', actions.still, { title: 'Shift+S' })),
        app.hello.spout && check('Send to OBS or Resolume (Spout)', !!app.spout, actions.setSpout), app.hello.spout && h('p.note', {}, 'Pick “Vizual11” as a Spout source there. The size above is what they get.'),
        heading('This window'),
        field('Panel side', segmented('Panel side', [['left', 'Left'], ['right', 'Right']], () => app.doc.side ?? 'right', (v) => { app.doc.side = v; actions.save(); refresh(); })),
        field('Preview', segmented('Preview quality', [['', 'Auto'], ['full', 'Full'], [true, 'Light']], () => app.doc.light || '', (v) => { app.doc.light = v; actions.save(); actions.layout(); })),
        h('div.links', {}, link('All shortcuts', actions.toggleHelp), app.newVersion ? link(`Get version ${app.newVersion}`, () => send('downloadPage')) : link('Check for updates', actions.checkForUpdate)),
      ];
    },
  };

  /** Shuffle and friends, plus Update and Revert once a preset has been changed. */
  function refreshQuick() {
    if (!quick) return null;
    const own = library.presets.some((p) => p.name === app.doc.preset);
    quick.replaceChildren(
      action('Shuffle', 'action:shuffle', () => looks.shuffle(), { title: 'New scene and colours (Shift+X)' }), action('Vary', 'action:diceScene', looks.diceScene, { title: 'New settings for this scene (Shift+N)' }),
      action('Undo', 'action:undo', looks.undo, { disabled: !looks.canUndo(), title: 'Shift+U' }), h('button', { type: 'button', onclick: looks.swap, disabled: !looks.canUndo(), title: 'Compare with the look before (Shift+B)' }, 'A/B'),
      ...(app.edited && app.doc.preset ? [h('div.changed', {}, h('span.note', {}, 'Changed'), own && link('Update', () => actions.savePreset(app.doc.preset)), link('Revert', actions.revert))] : []));
    return null;
  }

  function refreshExport() {
    if (!dock) return;
    const x = app.exporting, active = x.state !== 'idle', t = app.track, children = [];
    if (native && 'ffmpeg' in app.hello && !app.hello.ffmpeg) {
      children.push(h('p.note', {}, 'Saving video needs FFmpeg, which was not found. ', link('Locate it…', () => send('chooseFFmpeg'))));
    }
    if (app.hello.standalone && !active) {
      children.push(h('div.song', {},
        t.name && h('button.round', { type: 'button', onclick: () => send('play'), 'aria-label': t.playing ? 'Pause' : 'Play' }, h(t.playing ? 'i.pause' : 'i.play')),
        h('button.link.name', { type: 'button', onclick: () => send('openTrack'), disabled: t.loading }, t.loading ? 'Opening…' : t.name || 'Open a song…'),
        t.name && link('Timeline', actions.toggleTimeline, { title: 'Z' })));
      if (t.name) children.push(h('div.song', {}, choice('Part to render', [[0, 'Whole song'], [60, '60 s from here'], [30, '30 s from here'], [15, '15 s from here']], app.part ?? 0, (v) => { app.part = Number(v); }), link('Render video', actions.render)));
    }
    if (x.output && !active) children.push(link('Show last video', () => send('reveal')));
    if (x.totalFrames && active) {
      children.push(h('div.song', {}, h('span.name', {}, x.state === 'rendering' ? `Rendering ${Math.round(x.progress * 100)}%${app.timeLeft ?? ''}` : 'Finishing…'),
        link('Cancel', actions.cancel)), h('progress', { max: 1, value: x.progress }));
    } else {
      const waiting = x.state === 'recording' && app.doc.export.withHost && !app.hello.standalone && !app.started;
      children.push(h('div.main', {},
        h('button.rec', { type: 'button', onclick: actions.record, disabled: x.state === 'preparing' || x.state === 'finalising', 'aria-pressed': x.state === 'recording' },
          waiting ? 'Waiting for play' : { idle: 'Record', preparing: 'Preparing…', recording: 'Stop and save', finalising: 'Finishing…' }[x.state]),
        h('button', { type: 'button', onclick: () => send('toggleOutput'), 'aria-pressed': app.outputOpen, title: 'Visuals-only window (Shift+O)' }, 'Output')));
    }
    dock.replaceChildren(...children);
  }

  let shownTab = '';
  function refresh() {
    root.hidden = !app.doc.panel;
    document.body.classList.toggle('left', app.doc.side === 'left');
    const tab = tabs[app.doc.tab] ? app.doc.tab : 'Look';
    const scroll = shownTab === tab ? root.querySelector('.scroll')?.scrollTop ?? 0 : 0;
    shownTab = tab;
    for (const id in rows) delete rows[id];
    quick = null;
    meterBars = ['Sub', 'Low-mid', 'High-mid', 'Highs'].map(() => h('i'));
    kickLight = h('b');
    meterNote = h('p.note', { hidden: true });
    dock = h('footer');

    root.replaceChildren(
      h('header', {}, h('h1', {}, h('span.mark', { 'aria-hidden': true, innerHTML: MARK.replace('0 0 120 120', '20 20 80 80') }), 'Vizual11'), h('div.meters', { 'aria-hidden': true }, kickLight, ...meterBars),
        link('Hide', actions.togglePanel, { title: 'Shift+G' })),
      h('nav', { role: 'group', 'aria-label': 'Sections' }, ...Object.keys(tabs).map((name) =>
        h('button', { type: 'button', 'aria-pressed': name === tab, onclick() { app.doc.tab = name; actions.save(); refresh(); } }, name))),
      h('div.scroll', {}, meterNote, ...tabs[tab]().filter(Boolean)), dock);
    root.querySelector('.scroll').scrollTop = scroll;
    refreshExport();
  }

  // Buttons must not keep focus, or the space bar would press them again instead of reaching the host.
  root.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest('button')?.blur(); });

  let lastSound = performance.now();
  return {
    refresh, refreshExport, refreshQuick,
    showValues(changed) {
      for (const id in changed) rows[id]?.show();
      if ((('scene' in changed || 'picture' in changed || 'picture2' in changed) && shownTab === 'Look') || (('logoMaterial' in changed || 'logoMotion' in changed) && shownTab === 'Logo') || ('time' in changed && shownTab === 'Effects') || ('layer' in changed && shownTab !== 'Logo')) { if (!root.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') refresh(); }
    },
    showBadges() { for (const id in rows) rows[id].badge?.(); },
    meters() {
      if (root.hidden || !meterBars.length) return;
      audio.bands.forEach((v, i) => meterBars[i].style.setProperty('--v', v));
      kickLight.style.opacity = 0.15 + 0.85 * audio.kick;
      const now = performance.now();
      if (audio.peak > 0.001) lastSound = now;
      const quiet = now - lastSound > 3000 && app.exporting.state !== 'rendering';
      if (meterNote.hidden === quiet) {
        meterNote.hidden = !quiet;
        meterNote.textContent = !app.hello.standalone ? 'No sound yet. Press play in your DAW.' : app.computerAudio ? 'No sound yet. Play something on this computer.' : app.hello.computerAudio ? 'No sound yet. Drop a song here, or turn on “Listen to this computer” under Sound.' : 'No sound yet. Drop a song here.';
      }
    },
  };
}

/** Presets, scenes and palettes as pictures, over the visuals. */
export function createBrowser(root, app, actions, thumbs) {
  let kind = '', query = '', where = 'all';
  const names = { presets: 'Presets', scenes: 'Scenes', effects: 'Picture effects', logo: 'Logo effects', palettes: 'Palettes' };
  /** Galleries with live pictures: which parameter, its names, and what is chosen now. */
  const galleries = {
    effects: [['picture', 'First effect', PHOTO_MODES, () => (Math.round(values.picture) || (values.scene === 4 ? Math.round(values.mode) : 0)) - 1], ['picture2', 'On top of it', ['None', ...PHOTO_MODES.slice(1)], () => Math.max(0, Math.round(values.picture2) - 1)]],
    logo: [['logoMaterial', 'Made of', MATERIALS, () => Math.round(values.logoMaterial)], ['logoMotion', 'Moves like', MOTIONS, () => Math.round(values.logoMotion)]],
  };
  const parts = { effects: 0, logo: 0 }, shots = new Map();
  let filling = 0, hovering = 0;

  /** Pictures appear one by one, as their effects get ready. Those already made are kept until the photo or logo changes. */
  async function fill(cards, target) {
    const mine = ++filling, key = actions.sourceKey(target.replace('2', ''));           // both picture lists show the same effects
    if (shots.key !== key) { shots.clear(); shots.key = key; }
    const waiting = [];
    for (const { canvas, index } of cards) {
      const done = shots.get(index);
      if (done) { canvas.getContext('2d').putImageData(done, 0, 0); canvas.dataset.ready = true; } else waiting.push({ canvas, index });
    }
    // A few are built at once; the picture behind keeps moving.
    await Promise.all(Array.from({ length: 6 }, async () => { while (waiting.length && mine === filling && kind) { const { canvas, index } = waiting.shift();
      await actions.preview.prepare(target, index);
      if (mine !== filling || !kind) return;
      const image = actions.preview.draw(target, index, false);
      shots.set(index, image);
      canvas.getContext('2d').putImageData(image, 0, 0);
      canvas.dataset.ready = true;
      await new Promise((ok) => { requestAnimationFrame(ok); });
    } }));
  }
  /** Under the pointer it moves with the music. */
  function hover(canvas, target, index) {
    const mine = ++hovering;
    let last = 0;
    const step = (now) => {
      if (mine !== hovering || !kind || !canvas.isConnected) return;
      if (now - last > 32) { last = now; canvas.getContext('2d').putImageData(actions.preview.draw(target, index, true), 0, 0); }
      requestAnimationFrame(step);
    };
    if (shots.has(index)) requestAnimationFrame(step);
  }
  function gallery() {
    const [target, , list, now] = galleries[kind][parts[kind]], cards = [];
    const items = list.map((name, index) => {
      if (!name.toLowerCase().includes(query.toLowerCase())) return null;
      const canvas = h('canvas.picture', { width: PREVIEW_W, height: PREVIEW_H });
      cards.push({ canvas, index });
      return h('div.item', { 'data-on': index === now() }, h('button', { type: 'button', onclick: () => { actions.useEffect(target, index); draw(); }, onpointerenter: () => hover(canvas, target, index), onpointerleave: () => { hovering++; } }, canvas, h('span', {}, name)));
    }).filter(Boolean);
    queueMicrotask(() => fill(cards, target));
    return items;
  }
  const picture = (index) => { const i = h('i.picture'); if (index >= 0) { i.style.backgroundImage = `url(${thumbs})`; i.style.backgroundSize = '600% auto'; i.style.backgroundPosition = `${(index % 6) * 20}% ${thumbs.rows > 1 ? (Math.floor(index / 6) * 100) / (thumbs.rows - 1) : 0}%`; } return i; };

  function presetCard(p) {
    const shot = p.thumb ? h('i.picture') : picture(p.factory ?? -1);
    if (p.thumb) shot.style.backgroundImage = `url(${p.thumb})`;
    const star = library.favourites.includes(p.name), slot = Object.keys(library.slots).find((n) => library.slots[n] === p.name) ?? '';
    const pin = h('input', { type: 'number', min: 1, max: 128, value: slot, placeholder: '#', title: 'Slot 1 to 128, for automation and MIDI program changes', 'aria-label': `Slot for ${p.name}`, onchange() {
      const n = Math.round(Number(this.value));
      changeLibrary((l) => { for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; if (n >= 1 && n <= 128) l.slots[n] = p.name; }).then(draw);
    } });
    let sure = false;
    const remove = link('×', () => {
      if (!sure) { sure = true; remove.textContent = 'Sure?'; setTimeout(() => { sure = false; remove.textContent = '×'; }, 2500); return; }
      changeLibrary((l) => { if (p.factory === undefined) l.presets = l.presets.filter((x) => x.name !== p.name); else l.hidden.push(p.name); l.favourites = l.favourites.filter((x) => x !== p.name); for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; }).then(draw);
    }, { 'aria-label': `Delete ${p.name}` });
    return h('div.item', { 'data-on': p.name === app.doc.preset, oncontextmenu: (e) => actions.menu(e, `preset:${p.name}`) },
      h('button', { type: 'button', onclick: () => { actions.loadPreset(p); draw(); } }, shot, h('span', {}, p.name)),
      h('div', {}, link(star ? '★' : '☆', () => changeLibrary((l) => { l.favourites = star ? l.favourites.filter((x) => x !== p.name) : [...l.favourites, p.name]; }).then(draw), { 'aria-label': star ? `Remove ${p.name} from favourites` : `Add ${p.name} to favourites` }), pin, remove));
  }

  function draw(top = false) {
    if (!kind) return;
    hovering++;
    const scroll = top === true ? 0 : root.querySelector('.grid')?.scrollTop ?? 0, match = (s) => s.toLowerCase().includes(query.toLowerCase());
    const places = [['all', 'All'], ['favourites', 'Favourites'], ...actions.folders().map((f) => [`folder:${f}`, f]), ...SCENES.map((s, i) => [`scene:${i}`, s])];
    let items = [], bar = [];
    if (kind === 'presets') {
      items = allPresets().filter((p) => (match(p.name) || match(SCENES[p.params.scene ?? 0])) && (where === 'all' || (where === 'favourites' && library.favourites.includes(p.name)) || (where.startsWith('folder:') && p.factory === undefined && (p.folder || 'My presets') === where.slice(7)) || where === `scene:${p.params.scene ?? 0}`)).map(presetCard);
      const { cycle } = actions.looks, every = [['off', 'Off'], ['5 s', '5 seconds'], ['15 s', '15 seconds'], ['30 s', '30 seconds'], ['60 s', '1 minute'], ['300 s', '5 minutes'], ['4 bars', '4 bars'], ['8 bars', '8 bars'], ['16 bars', '16 bars'], ['32 bars', '32 bars']];
      bar = [h('label', {}, 'Change by itself', choice('Change by itself', every, cycle.every, (v) => { actions.looks.setCycle({ every: v }); draw(); })),
        cycle.every !== 'off' && h('label', {}, 'from', choice('What it plays', [['presets', 'All presets'], ['scenes', 'All scenes'], ...places.filter(([k]) => k === 'favourites' || k.startsWith('folder:'))], cycle.what, (v) => actions.looks.setCycle({ what: v }))),
        h('label', {}, 'Glide', choice('Glide between presets', [[0, 'Off'], [250, '¼ s'], [1000, '1 s'], [3000, '3 s'], [8000, '8 s']], app.doc.morph ?? 0, (v) => { app.doc.morph = Number(v); actions.save(); })),
        link('Save this look…', saveForm), link('Open file…', () => send('loadPreset')), link('Save to file…', () => send('savePreset', { name: app.doc.preset || 'My preset', json: actions.presetJson() })), library.presets.length > 0 && link('Back up all…', actions.backUp, { title: 'Your presets, favourites and MIDI assignments in one file. Open file… brings them back.' }),
        library.hidden.length > 0 && link('Bring back removed presets', () => changeLibrary((l) => { l.hidden = []; }).then(draw))];
    } else if (galleries[kind]) {
      items = gallery();
      bar = [h('div.segmented', { role: 'group', 'aria-label': 'Which effect' }, ...galleries[kind].map(([, label], i) => h('button', { type: 'button', 'aria-pressed': i === parts[kind], onclick: () => { parts[kind] = i; draw(true); } }, label))),
        h('span.note', {}, kind === 'logo' ? 'Pick one of each. They work in every scene. Point at one to see it move.' : actions.hasPicture() ? 'Pick one, or one of each. Point at one to see it move.' : 'Shown on your logo until you drop a photo or video.')];
    } else if (kind === 'scenes') {
      const first = SCENES.map((_, i) => allFactory().findIndex((p) => p.params.scene === i));
      items = SCENES.map((s, i) => match(s) && h('div.item', { 'data-on': i === Math.round(values.scene), oncontextmenu: (e) => actions.menu(e, `scene:${i}`) }, h('button', { type: 'button', onclick: () => { actions.goScene(i); draw(); } }, picture(first[i]), h('span', {}, s)))).filter(Boolean);
    } else {
      items = [{ name: 'Logo colours', colours: actions.logoPalette(), own: true }, ...PALETTES].filter((p) => match(p.name)).map((p) => {
        const strip = h('i.picture.strip', {}, ...p.colours.map((c) => { const b = h('b'); b.style.background = c; return b; }));
        return h('div.item', { 'data-on': JSON.stringify(actions.palette()) === JSON.stringify(p.colours) }, h('button', { type: 'button', onclick: () => { actions.setPalette(p.own ? null : p.colours); draw(); } }, strip, h('span', {}, p.name)));
      });
    }
    const search = h('input', { type: 'text', value: query, placeholder: 'Search', 'aria-label': 'Search', oninput() { query = this.value; draw(); const s = root.querySelector('input[type=text]'); s.focus(); s.setSelectionRange(99, 99); } });
    root.replaceChildren(h('header', {}, ...Object.entries(names).map(([k, n]) => h('button', { type: 'button', 'aria-pressed': k === kind, onclick: () => open(k) }, n)), search,
      kind === 'presets' && choice('Show', places, where, (v) => { where = v; draw(); }), h('button.link.close', { type: 'button', onclick: close }, 'Close')),
    h('div.bar', { hidden: !bar.length }, ...bar.filter(Boolean)), h('div.grid', {}, ...(items.length ? items : [h('p.note', {}, where === 'favourites' ? 'Star a preset to keep it here.' : 'Nothing found.')])));
    root.querySelector('.grid').scrollTop = scroll;
  }

  function saveForm() {
    const name = h('input', { type: 'text', value: library.presets.some((p) => p.name === app.doc.preset) ? app.doc.preset : '', placeholder: 'Name', 'aria-label': 'Preset name', maxLength: 40 }), folder = h('input', { type: 'text', placeholder: 'Folder (optional)', 'aria-label': 'Folder', maxLength: 30 });
    const save = async () => { if (!name.value.trim()) return name.focus(); await actions.savePreset(name.value.trim(), folder.value.trim()); where = 'all'; draw(); };
    const form = root.querySelector('.bar');
    form.replaceChildren(name, folder, h('button', { type: 'button', onclick: save }, 'Save'), link('Cancel', draw));
    form.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') save(); };
    name.focus();
  }

  const allFactory = () => actions.factory;
  const open = (next) => { if (next.endsWith('2')) { next = next.slice(0, -1); parts[next] = 1; } else if (next in parts && kind !== next) parts[next] = 0; if (kind !== next) query = ''; kind = next; root.hidden = false; draw(); };
  const close = () => { kind = ''; root.hidden = true; };
  return { open, close, draw, get isOpen() { return !!kind; }, toggle(next) { if (kind && kind === next.replace(/2$/, '')) close(); else open(next); } };
}
