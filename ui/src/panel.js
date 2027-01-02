import MARK from '../../assets/mark.svg?raw';
import { CTRL, h } from './dom.js';
import { icon } from './icons.js';
import { activeOf, button, check, chips, choice, createControls, field, iconButton, inside, link, number as ranged, openMenu, section, segmented, slide } from './controls.js';
import { GIF, RATIOS, SIZES, TARGETS, parseRatio } from './ratio.js';
import { KNOBS, SCENES, byId, choicesOf, defs, nameOf, values } from './params.js';
import { SCENE_INFO, logoIn, slidersOf } from './scenes/index.js';
import { FILLS, PHOTO_MODES } from './scenes/photo.js';
import { MATERIALS, MOTIONS } from './logofx.js';
import { EXAMPLES, knobsOf } from './scenes/custom.js';
import { FONTS, HANDOVERS, LOOKS, ROUND, linesOf } from './text.js';
import { tooLong } from './wording.js';
import { HOLDS } from './timeline.js';
import { isTimed, parseLines, withoutTimes } from './lyrics.js';
import { changeLibrary, library } from './library.js';
import { PARTS, clock } from './audio.js';
import { api, native, send, streamUrl } from './bridge.js';
import { MOST } from './marks.js';

export const TABS = ['Look', 'Effects', 'Logo', 'Text', 'Sound', 'Export'];
/** Where each control is, for Find. */
const HOME = { Response: 'Sound', 'Listens to': 'Sound', Logo: 'Logo', 'Logo effect': 'Logo', Text: 'Text', Moves: 'Effects', Time: 'Effects', Frame: 'Effects', Lens: 'Effects', Fade: 'Effects', Layer: 'Effects', 'Whole picture': 'Effects', Transition: 'Effects', Safety: 'Export' };
export const tabOf = (d) => (['trails', 'chaos', 'vignette', 'filmGrain'].includes(d.id) ? 'Effects' : HOME[d.group] ?? 'Look');
const time = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function createPanel(root, app, actions, audio) {
  const { looks } = actions, controls = createControls(app, actions, audio), { slider, action, rows } = controls;
  let meterBars = [], kickLight, meterNote, dock, quick, changed, tempo, tools, seekBar = null, page = '', groups = {}, ears = [], sceneList = '', fonts = null, addPicture = null;

  const group = (name) => defs.filter((d) => d.group === name);
  const sliders = (list) => list.map((d) => slider(d));
  const fold = (id, title, list, options = {}) => (groups[id] = section(id, title, list, options));
  const listOf = (sliders) => [...sliders.keys()].join();
  const modePicker = (id, scene) => { const modes = scene !== 4 && SCENE_INFO[scene]?.modes; return modes && field('Mode', choice('Mode', modes.map((m, i) => [i + 1, m]), Math.min(values[id], modes.length), (v) => { looks.remember('Mode', { id }); actions.setParam(id, Number(v)); })); };
  const filePicker = (accept, use) => h('input', { type: 'file', accept, hidden: true, onchange() { if (this.files[0]) use(this.files[0]); this.value = ''; } });

  /** ‹ name › with everything there is behind the name. */
  function stepper({ title, name, what, open, previous, next, after }) {
    return h('div.stepper', {}, h('button', { type: 'button', 'aria-label': `Previous ${what}`, title: `Previous ${what}`, ...previous }, icon('back')),
      h('button.title', { type: 'button', title: `See every ${what}`, 'aria-label': `${title ?? what}: ${name}`, onclick: open }, title && h('small', {}, title), h('span', {}, name)), after, h('button', { type: 'button', 'aria-label': `Next ${what}`, title: `Next ${what}`, ...next }, icon('next')));
  }
  function effectPicker(kind, names, index, set, title) {
    const step = (by) => () => set((index + by + names.length) % names.length);
    return stepper({ title, name: names[index], what: 'effect', open: () => actions.browse(kind), previous: { onclick: step(-1) }, next: { onclick: step(1) } });
  }
  /** One of a list with names that lies over the whole picture, with its gallery, and how much of it there is. */
  function wholePicker(d, kind, title) {
    const all = choicesOf(d).map(([n]) => n), at = Math.max(0, all.indexOf(Math.round(values[d.id]))), step = (by) => () => { actions.useEffect(d.id, all[(at + by + all.length) % all.length]); };
    const row = stepper({ title, name: nameOf(d, values[d.id]), what: title.toLowerCase(), open: () => actions.browse(kind), previous: { onclick: step(-1) }, next: { onclick: step(1) } }), tag = document.createTextNode(''), target = `param:${d.id}`;
    row.querySelector('.title small').append(tag);
    const badge = () => { const said = actions.timeline?.has(d.id) ? 'song' : actions.midi.label(target); tag.textContent = said ? `, ${said}` : ''; };
    row.dataset.param = d.id;
    row.oncontextmenu = (e) => controls.targetMenu(e, target, d);
    rows[d.id] = { show() {}, badge, track: row.querySelector('.title') };
    badge();
    return [row, at > 0 && slider(byId[`${d.id}Amount`], `${title} amount`)];
  }
  /** With parts, a value belongs to the part it was chosen in. This gives it to all of them, and takes it back. */
  function wholeSong(ids, what) {
    const { timeline } = actions;
    if (!app.song?.hasParts || timeline.rests) return null;
    return h('div.links', {}, link('Use in the whole song', () => timeline.spread(ids), { title: `${what} of this part, in every part` }), timeline.holds(ids) && link('Each part its own', () => timeline.gather(ids), { title: 'Every part gets its own back' }));
  }
  const pictureIndex = () => Math.min(PHOTO_MODES.length, Math.round(values.picture) || Math.round(values.scene === 4 ? values.mode : values.layerMode)) - 1;

  /** Things only one scene has. */
  function sceneExtras() {
    const uses = (i) => Math.round(values.scene) === i || Math.round(values.layer) === i + 1, out = [];
    if (uses(4)) {
      const input = filePicker('image/*,video/*,.mkv,.avi,.mts,.m2ts,.mxf', actions.useMedia), m = app.doc.media, edit = (name, fn) => actions.edit(name, () => fn(app.doc.media));
      out.push(input, h('button.wide', { type: 'button', onclick: () => input.click() }, m?.kind === 'camera' ? 'Camera is on' : m?.name ?? 'Choose a photo or video…'),
        h('div.links', {}, link(m?.kind === 'camera' ? 'Turn camera off' : 'Use camera', () => actions.useCamera(m?.kind !== 'camera')), m?.kind === 'video' && app.hello.standalone && link('Play its sound', actions.useClipSound, { title: 'Use the sound of this clip as the song' }), m && m.kind !== 'camera' && link('Remove', actions.clearMedia), m && link('Use its shape', actions.useClipShape, { title: 'Give the video the shape of this picture' })));
      out.push(effectPicker('effects', PHOTO_MODES, pictureIndex(), (i) => actions.useEffect('picture', i), 'Effect'));
      out.push(effectPicker('effects2', ['None', ...PHOTO_MODES.slice(1)], Math.max(0, Math.round(values.picture2) - 1), (i) => actions.useEffect('picture2', i), 'And on top'));
      if (values.picture2 > 1) out.push(slider(byId.picture2Amount, 'Top effect amount'));
      if (m?.kind === 'video') out.push(field('Clip speed', segmented('Clip speed', [[0.5, '½'], [1, '1'], [1.5, '1½'], [2, '2']], () => m.speed ?? 1, (v) => edit('Clip speed', (x) => { x.speed = v; }))), field('Jump cuts', choice('Jump cuts', [[0, 'Off'], [1, 'Every kick'], [2, 'Every 2 kicks'], [4, 'Every 4 kicks'], [8, 'Every 8 kicks'], [16, 'Every 16 kicks']], m.cut ?? 0, (v) => edit('Jump cuts', (x) => { x.cut = Number(v); }))));
      if (m) {
        out.push(check('Show the whole picture', !!m.fit, (v) => edit('Whole picture', (x) => { x.fit = v; })));
        out.push(percent('Before / after wipe', () => app.doc.media?.swipe ?? 1, (v) => { app.doc.media.swipe = v; actions.extrasChanged(); }, 1, 'Wipe'));
      }
    }
    if (uses(13)) {
      const input = filePicker('.glb,.gltf,.obj,.stl,.fbx,.ply', actions.useMedia);
      out.push(input, h('button.wide', { type: 'button', onclick: () => input.click() }, app.doc.model?.name ?? 'Choose a 3D model…'), h('div.links', {}, app.doc.model && link('Remove', actions.clearModel)));
    }
    if (uses(14)) {
      out.push(h('button.wide', { type: 'button', onclick: actions.toggleEditor }, 'Edit shader code'));
      for (const k of knobsOf(app.doc.shader?.code ?? EXAMPLES.Ripples)) {
        out.push(slide({ name: k.name, get: () => app.doc.shader?.knobs?.[k.id] ?? k.value, set: (v) => { app.doc.shader = { code: EXAMPLES.Ripples, ...app.doc.shader, knobs: { ...app.doc.shader?.knobs, [k.id]: v } }; actions.extrasChanged(); }, reset: () => { delete app.doc.shader?.knobs?.[k.id]; actions.extrasChanged(); }, begin: () => looks.remember(k.name, { id: `shader:${k.id}`, with: ['extras'] }),
          toU: (v) => (v - k.min) / (k.max - k.min), fromU: (u) => k.min + (k.max - k.min) * u, home: (k.value - k.min) / (k.max - k.min), text: (v) => v.toFixed(2), read: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.min(k.max, Math.max(k.min, n)) : null; } }));
      }
    }
    return out;
  }
  /** A slider for something saved with the project that is no parameter. */
  const percent = (name, get, set, home, undoName = name) => slide({ name, get, set, reset: () => set(home), home, begin: () => looks.remember(undoName, { id: `own:${undoName}`, with: ['extras'] }), toU: (v) => v, fromU: (u) => u, text: (v) => `${Math.round(v * 100)}%`, read: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : null; } });

  // ---------------------------------------------------------- pictures beside the logo
  function extraPictures() {
    const marks = app.doc.marks ?? [], box = actions.stageBox, input = filePicker('.svg,image/svg+xml,image/png,image/jpeg,image/webp', actions.addMark);
    addPicture = () => input.click();
    const card = (m) => {
      const key = `mark:${m.id}`, open = box?.picked === key, put = (k) => (v) => { m[k] = v; };
      const own = (k, name, min, max, home, text, read = (v) => v) => ranged({ name, min, max, text, home: (home - min) / (max - min), get: () => m[k], set: put(k), reset: () => put(k)(home), begin: () => looks.remember(m.name, { id: key, with: ['extras'] }), end: actions.extrasChanged, read: (t) => { const n = parseFloat(t.replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? Math.min(max, Math.max(min, read(n))) : null; } });
      const percent = (k, name, min, max, home) => own(k, name, min, max, home, (v) => `${Math.round(v * 100)}%`, (v) => v / 100), flag = (k, name, on) => check(name, on, (v) => { actions.edit(m.name, () => { m[k] = v; }); refresh(); });
      return h('div.extra', {}, h('button', { type: 'button', 'aria-expanded': open, onclick() { box.pick(open ? '' : key); refresh(); } }, h(m.light ? 'img.light' : 'img', { src: streamUrl(m.id), alt: '' }), h('span', {}, m.name)), iconButton('close', `Remove ${m.name}`, () => actions.removeMark(m)),
        open && h('div', {}, percent('size', 'Size', 0.05, 2, 0.3), own('turn', 'Turn', -180, 180, 0, (v) => `${Math.round(v)}°`), percent('opacity', 'Opacity', 0, 1, 1), percent('beat', 'Moves with the kick', 0, 1, 0.3), flag('light', 'Make it white', !!m.light), flag('clean', 'Keep clear of effects', m.clean !== false)));
    };
    return fold('marks', 'More pictures', [input, ...marks.map(card), !marks.length && h('p.note', {}, 'A label, a guest or a QR code beside the logo. Drag them on the picture.'),
      marks.length < MOST && h('div.quick', {}, button('Add a picture…', () => input.click(), { title: 'PNG, JPG or SVG. You can also drop it here.' }))], { summary: () => marks.map((m) => m.name).join(', ') });
  }

  // ---------------------------------------------------------- live sound
  /** What the app reacts to when no song plays: the computer, or a microphone or mixer. Either is only listened to. */
  function liveSound() {
    const { listening: { to, name, names = [] }, hello } = app, turn = (what) => (on) => actions.listenTo(on ? what : '');
    if (!hello.standalone) return [];
    return [
      hello.computerAudio && check('Listen to this computer', to === 'computer', turn('computer')), hello.computerAudio && h('p.note', {}, 'Reacts to anything playing on this computer, such as Spotify or a browser. No cable needed.'),
      check('Listen to a microphone or mixer', to === 'input', turn('input')), to === 'input' && names.length > 0 && field('Input', choice('Input', names.map((n) => [n, n]), name, (v) => actions.listenTo('input', v))),
      h('p.note', {}, 'For live music, a DJ mixer or an instrument. It is only listened to, never played back.'),
    ];
  }

  // ---------------------------------------------------------- instruments
  /** Who can be heard alone, and what each one moves. */
  function instruments() {
    const alone = app.hello.standalone, song = alone && !!app.track.name, { stems } = actions, playing = stems.playing(), { on } = app.doc.instruments, tells = app.hello.tells ?? -1;
    const input = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.flac,.aif,.aiff,.m4a,.ogg', multiple: true, hidden: true, onchange() { if (this.files.length) stems.add([...this.files]); this.value = ''; } });
    const change = (next) => { actions.edit('Instruments', () => Object.assign(app.doc.instruments, next)); refresh(); }, names = (part) => stems.moves(part).map((id) => link(byId[id].name, () => actions.reveal(id), { title: 'Go to this control' }));
    const row = ({ part, stem, i }) => {
      const light = h('b'), moves = names(part);
      ears.push([part, light]);
      return h('div.ear', {}, light, stem ? choice(`What ${stem.name} is`, PARTS.map((name, p) => [p, name]), part, (v) => stems.set(i, Number(v))) : h('span', {}, PARTS[part]), h('span.note', { title: stem?.name ?? '' }, stem ? stem.name : 'from your DAW'),
        stem && iconButton('close', `Remove ${stem.name}`, () => stems.remove(i)), h('p.note', {}, ...(moves.length ? ['moves ', ...moves] : ['moves nothing yet'])));
    };
    const hint = song ? 'Add the separate tracks of this song (its stems), and each one moves something of its own. They are only listened to, never played.' : alone ? 'With a song open you can add its separate tracks here. Vizual11 on single tracks of a DAW is heard here too.'
      : tells >= 0 ? `Every other Vizual11 on this computer now hears the ${PARTS[tells].toLowerCase()} by itself.` : 'Put another Vizual11 on a single track and choose there what it is on. Here, that instrument then moves something of its own.';
    return fold('instruments', 'Instruments', [
      !alone && field('This plugin is on', choice('This plugin is on', [[-1, 'The whole mix'], ...PARTS.map((name, i) => [i, name])], tells, (v) => { app.hello.tells = Number(v); send('tells', { part: Number(v) }); refresh(); })),
      input, ...playing.map(row), !playing.length && h('p.note', {}, hint), !!playing.length && tells >= 0 && h('p.note', {}, hint),
      song && h('div.quick', {}, button('Add stems…', () => input.click(), { title: 'WAV, FLAC or MP3, from the start of the song. You can also drop them here.' })),
      !!playing.length && check('Each one moves something', on, (v) => change({ on: v })), !!playing.length && on && h('div.links', {}, link('Share it out differently', () => change({ turn: (app.doc.instruments.turn + 1) % 6 }))),
    ], { summary: () => [...new Set(playing.map((p) => PARTS[p.part]))].join(', ') });
  }
  /** The fonts of this computer are asked for once, when somebody looks at the words. */
  function fontPicker(t) {
    fonts ??= api('fonts').then((r) => r.json()).then((list) => { fonts = list.filter((f) => !/^[.@]/.test(f)); if (shownTab === 'Text') refresh(true); }, () => { fonts = null; });
    const option = (value, text, now) => h('option', { value, selected: value === now }, text), now = t.own ? 'own' : t.system ? `here:${t.system}` : t.font, there = Array.isArray(fonts) ? fonts : [];
    return h('select', { 'aria-label': 'Font', onchange() { const v = this.value; actions.edit('Font', () => { if (v !== 'own') { t.own = null; t.system = v.startsWith('here:') ? v.slice(5) : ''; if (!t.system) t.font = v; } }); refresh(); } },
      t.own && option('own', t.own.name, now), ...Object.keys(FONTS).map((x) => option(x, x, now)), t.system && !there.includes(t.system) && option(now, there.length ? `${t.system} (not on this computer)` : t.system, now), there.length > 0 && h('optgroup', { label: 'On this computer' }, ...there.map((f) => option(`here:${f}`, f, now))));
  }

  const tabs = {
    Look() {
      const scene = Math.round(values.scene), sceneSliders = slidersOf(values), keep = library.ui.keep ?? { logo: true, effects: true };
      const colour = ['brightness', 'saturation', 'contrast', 'warmth', 'bloom', 'hue', 'hueDrift'].map((id) => byId[id]), said = activeOf(controls, colour);
      sceneList = listOf(sceneSliders);
      return [
        stepper({ name: app.doc.preset || 'Choose a preset', what: 'preset', open: () => actions.browse('presets'), previous: { onclick: () => actions.stepPreset(-1) }, next: { onclick: () => actions.stepPreset(1) } }),
        (quick = h('div.quick', {})),
        h('div.field.keep', {}, h('span', {}, 'Shuffle changes'), chips('Shuffle changes', [['scene', 'Scene'], ['colours', 'Colours'], ['logo', 'Logo'], ['effects', 'Effects']], (id) => !(library.ui.keep ?? keep)[id],
          (id) => { library.ui.keep = { ...(library.ui.keep ?? keep), [id]: !(library.ui.keep ?? keep)[id] }; const now = library.ui.keep; changeLibrary((l) => { l.ui.keep = now; }).catch(() => {}); })),
        (changed = h('div.changed', {})), refreshQuick(), partNote(),
        slider(byId.energy),
        fold('scene', 'Scene', [
          stepper({ name: SCENES[scene], what: 'scene', open: () => actions.browse('scenes'), previous: { onclick: () => actions.goScene(scene - 1), oncontextmenu: (e) => controls.targetMenu(e, 'action:previousScene') }, next: { onclick: () => actions.goScene(scene + 1), oncontextmenu: (e) => controls.targetMenu(e, 'action:nextScene') } }),
          modePicker('mode', scene), ...sceneExtras(), ...[...sceneSliders].map(([id, name]) => slider(byId[id], name))], { summary: () => SCENES[scene] }),
        fold('colour', 'Colour', [h('button.palette', { type: 'button', 'aria-label': 'All palettes', title: 'All palettes', onclick: () => actions.browse('palettes') }, ...actions.palette().map((c) => h('i', { style: `background:${c}` }))), ...wholePicker(byId.filter, 'filters', 'Filter'), wholeSong(HOLDS.colour, 'The filter, saturation, contrast and warmth'), ...sliders(colour)], { summary: () => [choicesOf(byId.filter).some(([n]) => n && n === Math.round(values.filter)) && nameOf(byId.filter, values.filter), said()].filter(Boolean).join(', ') }),
        fold('knobs', 'Knobs', [h('p.note', {}, 'One knob can turn many controls. Right-click any slider and put it on a knob. Your DAW can automate them, and right-click a knob for MIDI.'), ...KNOBS.map((id, i) => knobRow(id, i))], { folded: true, summary: () => (app.doc.knobs ?? []).map((k, i) => Object.keys(k?.links ?? {}).length && controls.knobName(i)).filter(Boolean).join(', ') }),
      ];
    },

    Effects() {
      const layer = Math.round(values.layer), part = (id, title, list, folded, more = list) => fold(id, title, more.filter(Boolean).map((d) => (d.nodeType ? d : slider(d))), { folded, summary: activeOf(controls, list) });
      const finish = ['trails', 'chaos', 'vignette', 'filmGrain'].map((id) => byId[id]), lapse = [byId.time, ...(values.time > 0 ? [byId.timeAmount] : [])];
      const e = app.doc.export, over = Math.round(values.whole);
      return [part('moves', 'Moves with the kick', group('Moves')),
        fold('whole', 'Over the whole picture', [...wholePicker(byId.whole, 'effects3', 'Effect'), wholeSong(HOLDS.whole, 'The effect'), !over && h('p.note', {}, 'Tape, Halftone, Water Drops and more, over any scene and the logo.'), e.type === 'overlay' && FILLS.has(over - 1) && h('p.note', {}, 'This one would cover everything behind a see-through video, so that is made without it.')], { summary: () => (over > 1 ? nameOf(byId.whole, over) : '') }), part('time', 'Time', lapse), part('finish', 'Finish', finish, false, [...finish, wholeSong(HOLDS.grain, 'The film grain')]), part('frame', 'Frame', group('Frame'), true), part('lens', 'Lens', group('Lens'), true),
        part('layer', 'Second scene', [byId.layer], true, [byId.layer, ...(layer ? [modePicker('layerMode', layer - 1), byId.layerOpacity, byId.layerBlend].filter(Boolean) : [])]), fold('transition', 'Between looks', [slider(byId.transition), h('div.links', {}, link('Show it once', actions.showTransition, { title: 'Plays it in the picture' })), h('p.note', {}, app.hello.standalone ? 'For parts of a song that begin with a fade, and for looks that change by themselves.' : 'For looks that change by themselves.')], { folded: true, summary: () => (values.transition > 0 ? nameOf(byId.transition, values.transition) : '') }), part('fade', 'Fade from black', group('Fade'), true)];
    },

    Logo() {
      const picker = filePicker('.svg,.png,image/svg+xml,image/png', actions.loadLogo), thumb = h('canvas', { width: 256, height: 256 }), place = group('Logo');
      actions.drawLogo(thumb);
      return [picker,
        h('button.card', { type: 'button', onclick: () => picker.click() }, thumb, h('span', {}, app.doc.logo?.name || 'Drop a PNG or SVG, or click')),
        h('div.swatches', {}, ...actions.palette().map((c, i) => h('input', {
          type: 'color', value: c, 'aria-label': `Palette colour ${i + 1}`,
          oninput() { looks.remember('Colours', { id: 'swatch' }); app.doc.palette = [...actions.palette()]; app.doc.palette[i] = this.value; actions.applyPalette(); actions.touched(); actions.save(); },
          onchange: () => refresh(),
        }))),
        h('div.links', {}, link('Palettes', () => actions.browse('palettes')), app.doc.palette && link('Use logo colours', () => actions.setPalette(null)), app.doc.logo && link('Remove logo', actions.clearLogo)),
        !logoIn(values) && h('p.note', {}, 'This scene does not show the logo. ', link('Put it on top', actions.logoOnTop)),
        field('Ink', segmented('Logo ink', [['auto', 'Auto'], ['original', 'Original'], ['light', 'Light']], () => app.doc.ink, actions.setInk)),
        fold('logoeffects', 'Effects', [
          effectPicker('logo', MATERIALS, Math.round(values.logoMaterial), (i) => actions.useEffect('logoMaterial', i), 'Made of'), values.logoMaterial > 0 && slider(byId.logoMaterialAmount, 'Amount'),
          effectPicker('logo2', MOTIONS, Math.round(values.logoMotion), (i) => actions.useEffect('logoMotion', i), 'Moves like'), values.logoMotion > 0 && slider(byId.logoMotionAmount, 'Amount'), (values.logoMaterial > 0 || values.logoMotion > 0) && slider(byId.logoGrain, 'Effect size'),
          check('Keep clear of effects', app.doc.logoClean !== false, (v) => actions.edit('Keep clear of effects', () => { app.doc.logoClean = v; }))], { summary: () => [values.logoMaterial && MATERIALS[values.logoMaterial], values.logoMotion && MOTIONS[values.logoMotion]].filter(Boolean).join(', ') }),
        fold('logoplace', 'Place and size', sliders(place), { summary: activeOf(controls, place) }), extraPictures()];
    },

    Text() {
      const t = app.doc.text, set = (key, name, number) => (v) => { actions.edit(name, () => { t[key] = number ? Number(v) : v; }); if (key === 'look' || key === 'font') refresh(); };
      const input = filePicker('.ttf,.otf,.woff,.woff2', actions.useMedia), lyrics = filePicker('.lrc,.srt,.vtt,.txt', actions.useLyrics), count = h('p.note'), long = h('p.note'), timing = () => { const said = parseLines(t.lines).filter((l) => l.text); return [said.filter((l) => l.t !== undefined).length, said.length]; };
      // What a row cannot show is missing in the video, so it is said where the words are typed.
      const showLong = () => {
        const one = ROUND.has(t.look), cut = linesOf(t).filter((l) => tooLong(l, one || !values.textWrap ? 1 : 2)).length;
        long.hidden = !cut;
        long.replaceChildren(cut > 1 ? `${cut} lines are longer than what fits. ` : 'One line is longer than what fits. ', ...(one ? [`${t.look} shows its beginning.`] : values.textWrap ? [] : [link('Long lines…', () => actions.reveal('textWrap'), { title: 'Show them in several rows' })]));
      };
      const showCount = () => { const n = linesOf(t).length, [done, all] = timing(); count.textContent = !n ? 'Your name, a track title or lyrics, one line per row.' : done && actions.hasSong() ? `${done} of ${all} lines come with the song.` : `Showing ${values.textLine > n ? 'nothing' : values.textLine || t.on ? `line ${values.textLine || Math.min(t.on, n)}` : 'nothing'} of ${n}`; groups.lyrics?.tell(); showLong(); };
      const place = ['textSize', 'textX', 'textY', 'textRotation', 'textOpacity', 'textLine'].map((id) => byId[id]);
      showCount();
      return [input, lyrics,
        h('textarea', { rows: 5, value: t.lines, spellcheck: false, placeholder: 'Type your words here', 'aria-label': 'Words', oninput() { looks.remember('Words', { id: 'words', with: ['extras'] }); t.lines = this.value; if (!t.on && t.lines.trim()) t.on = 1; showCount(); actions.extrasChanged(); } }), count, long,
        h('div.quick', {}, action('Previous', 'action:previousLine', () => { actions.stepLine(-1); showCount(); }), action('Next line', 'action:nextLine', () => { actions.stepLine(1); showCount(); }), button('Clear', () => { t.on = 0; actions.extrasChanged(); showCount(); })),
        fold('lyrics', 'In time with the song', [h('div.quick', {}, button('Tap along', actions.tapLyrics, { title: 'Play the song and press Space when a line begins' }), button('Open lyrics…', () => lyrics.click(), { title: 'LRC, SRT, VTT or plain text' })),
          h('p.note', {}, isTimed(t.lines) ? 'Each time stands before its line, like [01:23.45]. Drag the words in the timeline to move them.' : 'Give every line its moment, and the words come with the song, also in the finished video.'),
          isTimed(t.lines) && h('div.links', {}, link('Take all times off', () => { actions.edit('Lyrics', () => { t.lines = withoutTimes(t.lines); t.on = 1; }); refresh(); }))], { summary: () => { const [done, all] = timing(); return done ? `${done} of ${all} lines` : ''; } }),
        fold('textstyle', 'Style', [
          field('Movement', choice('Movement', LOOKS.map((x) => [x, x]), t.look, set('look', 'Movement'))), field('Line change', choice('Line change', HANDOVERS.map((x) => [x, x]), t.handover, set('handover', 'Line change'))),
          ['Spell', 'Stack'].includes(t.look) && field('Step on', choice('Step on', [[1, 'Every kick'], [2, 'Every 2 kicks'], [4, 'Every 4 kicks']], t.every, set('every', 'Step on', true))),
          field('Font', fontPicker(t)), h('div.links', {}, link('Use a font file…', () => input.click())),
          field('Weight', segmented('Weight', [[300, 'Light'], [500, 'Medium'], [800, 'Bold']], () => ([300, 500, 800].includes(t.weight) ? t.weight : 800), set('weight', 'Weight', true))),
          slider(byId.textStyle, 'Letters'), slider(byId.textWrap, 'Long lines'),
          field('Colour', choice('Colour', [['light', 'White'], ...[0, 1, 2, 3, 4].map((i) => [i, `Palette ${i + 1}`])], t.colour, set('colour', 'Text colour'))),
          check('Keep clear of effects', t.clean, (v) => set('clean', 'Keep clear of effects')(v))], { summary: () => `${t.look}, ${t.own ? t.own.name : t.system || t.font}` }),
        fold('textplace', 'Place and size', [slider(byId.textSize), slider(byId.textX, 'Across'), slider(byId.textY, 'Up and down'), slider(byId.textRotation), slider(byId.textOpacity), slider(byId.textLine, 'Pin to line')], { summary: activeOf(controls, place) })];
    },

    Sound: () => [...liveSound(), instruments(), fold('response', 'Response', sliders(group('Response')), { summary: activeOf(controls, group('Response')) }), fold('listens', 'Listens to', sliders(group('Listens to')), { summary: activeOf(controls, group('Listens to')) })],

    Export() {
      const e = app.doc.export, alone = app.hello.standalone, { video } = actions, plan = video.plan(), again = () => { actions.save(); actions.layout(); refresh(); }, set = (key) => (v) => { e[key] = v; again(); };
      const outline = (ratio) => { const r = parseRatio(ratio); return h('i', { style: `width:${24 * Math.min(1, r)}px;height:${24 * Math.min(1, 1 / r)}px` }); };
      const card = (name, title, on, onclick, ratio, extra) => h('button', { type: 'button', title, 'aria-pressed': on, onclick }, h('span', {}, outline(ratio), extra), name);
      const custom = !RATIOS.some(([r]) => r === e.ratio), pick = (ratio) => { actions.setRatio(ratio); refresh(); }, [cw, ch] = e.ratio.split(':');
      const number = (value, label) => h('input', { type: 'number', min: 1, max: 9999, value, 'aria-label': label, onchange: () => pick(`${Math.max(1, +wide.value || 16)}:${Math.max(1, +high.value || 9)}`) });
      const wide = number(cw, 'Ratio width'), high = number(ch, 'Ratio height'), gif = e.type === 'gif', others = ['16:9', '9:16', '1:1', '4:5'].filter((r) => r !== e.ratio);
      const setType = (v) => { const was = e.type; e.type = v; if (v === 'gif') Object.assign(e, { size: Math.min(480, e.size), fps: 25, silent: true }); else if (was === 'gif') Object.assign(e, { size: 1080, fps: 30, silent: false }); again(); };
      return [
        h('div.targets', { role: 'group', 'aria-label': 'Made for' }, ...TARGETS.filter((t) => alone || !t.song).map((t) => card(t.name, t.hint, t === plan.target, () => { video.use(t); again(); }, t.set.ratio, t.loop ? icon('loop') : t.set.type === 'overlay' && h('b')))),
        h('p.note.size', {}, video.describe()),
        plan.target?.song && !video.hasSong() && h('p.note', {}, 'Open a song below to make it. Record makes a plain MP4 of what you see.'),
        alone && e.type === 'mp4' && !plan.limits && h('div.field', {}, h('span', { title: 'One click on Render makes them all, one after another' }, 'Also make'), chips('Also make', others.map((r) => [r, r]), (r) => !!e.also?.includes(r), (r) => { e.also = others.filter((x) => (x === r ? !e.also?.includes(r) : e.also?.includes(x))); actions.save(); refreshExport(); })),
        e.type === 'overlay' && alone && check('Only the logo and words', !!e.bare, set('bare')), e.type === 'overlay' && alone && h('p.note', {}, 'Everything black becomes see-through. Put the file on a track above your own video. A minute of it takes 1 to 2 GB.'),
        fold('shape', 'Shape and quality', [
          h('div.ratios', { role: 'group', 'aria-label': 'Video shape' }, ...RATIOS.map(([r, use]) => card(r, use, r === e.ratio, () => pick(r), r))),
          field('Custom ratio', h('div.custom', { 'data-on': custom }, wide, ':', high)),
          field('Resolution', segmented('Resolution', gif ? GIF.sizes : SIZES, () => e.size, set('size'))),
          field('Frame rate', segmented('Frame rate', gif ? GIF.rates : [[24, '24'], [30, '30'], [60, '60']], () => e.fps, set('fps'))),
          alone && field('File', segmented('File', [['mp4', 'MP4'], ['gif', 'GIF'], ['overlay', 'See-through', 'A ProRes 4444 film with transparency']], () => e.type, setType)),
          alone && !gif && check('With the sound', !e.silent, (v) => set('silent')(!v)),
          e.type === 'mp4' && field('Encoder', segmented('Encoder', [['auto', 'Auto', 'The graphics card, if it can'], ['libx264', 'Software', 'Slower, the same on every computer']], () => e.encoder, set('encoder')))],
        { folded: true, summary: () => `${e.ratio}, ${SIZES.find(([v]) => v === e.size)?.[1] ?? e.size}, ${e.fps} fps` }),
        slider(byId.flashGuard), h('p.note', {}, 'Softens large flashes that come faster than three a second, which can trigger seizures in some people. An aid, not a guarantee.'),
        check('Show video frame', e.framing, set('framing')),
        parseRatio(e.ratio) < 0.62 && check('Show what phone apps leave free', !!e.safe, set('safe'), { title: 'TikTok, Reels and Shorts lay buttons and captions over the edges of a video. Each does it a little differently and they change it now and then.' }),
        !alone && check('Start and stop with the DAW', !!e.withHost, set('withHost')),
        h('button.folder', { type: 'button', title: app.hello.outputDir ?? '', onclick: () => send('chooseOutputDir') }, h('span', {}, 'Save to'), h('bdi', {}, (app.hello.outputDir ?? '').split(/[\\/]/).slice(-2).join(' / '))),
        h('div.links', {}, link('Save a still (PNG)', actions.still, { title: 'Shift+S' })),
        app.hello.spout && check('Send to OBS or Resolume (Spout)', !!app.spout, actions.setSpout), app.hello.spout && h('p.note', {}, 'Pick “Vizual11” as a Spout source there. The size above is what they get.'),
      ];
    },
  };

  const pages = {
    settings: ['Settings', () => [
      field('Interface size', segmented('Interface size', [[0.9, '90%'], [1, '100%'], [1.15, '115%'], [1.3, '130%']], () => library.ui.zoom ?? 1, (v) => { library.ui.zoom = v; changeLibrary((l) => { l.ui.zoom = v; }).catch(() => {}); actions.zoom(); })),
      field('Panel side', segmented('Panel side', [['left', 'Left'], ['right', 'Right']], () => app.doc.side ?? 'right', (v) => { app.doc.side = v; actions.save(); refresh(); })),
      field('Preview', segmented('Preview quality', [['', 'Auto', 'Keeps the picture smooth on this computer'], ['full', 'Full', 'Always every pixel'], [true, 'Light', '30 frames a second, to save power']], () => app.doc.light || '', (v) => { app.doc.light = v; actions.save(); actions.layout(); })),
      h('p.note', {}, 'Videos are always made at full quality.'),
      h('div.stack', {}, link('Keyboard shortcuts', actions.toggleHelp), app.hello.standalone && link('Speakers and MIDI controllers…', () => send('soundSettings')), link('Back up presets and MIDI…', actions.backUp), link('Restore a backup…', () => send('loadPreset')), app.newVersion ? link(`Get version ${app.newVersion}`, () => send('downloadPage')) : link('Check for updates', actions.checkForUpdate), link('Hide the panel', actions.togglePanel, { title: 'Bring it back with G, or by moving the mouse' })),
      app.hello.version && h('p.note', {}, `Vizual11 ${app.hello.version}`)]],
  };

  /** With a song: the way to a finished cut, and later which part it is that changes. */
  function partNote() {
    if (!app.hello.standalone || !app.track.name) return null;
    const { timeline } = actions, i = timeline.parts.indexOf(timeline.part);
    if (!app.song.hasParts) return button('Cut the video to the song', () => timeline.cutToSong(), { className: 'wide', title: 'Finds the parts of the song and gives each one a look (W)' });
    if (timeline.rests) return h('p.note.part', {}, 'Your song rests while live music plays, and keeps its looks. To work on it, play it or click a part.');
    return i >= 0 && h('p.note.part', {}, h('b', {}, `${timeline.part.label}, part ${i + 1} of ${timeline.parts.length}`), ' keeps what you change here.');
  }

  /** A knob with a name of its own and the controls it turns. */
  function knobRow(id, i) {
    const knob = app.doc.knobs?.[i], links = Object.entries(knob?.links ?? {}), name = h('input.plain', { type: 'text', value: knob?.name ?? '', placeholder: `Knob ${i + 1}`, 'aria-label': `Name of knob ${i + 1}`, maxLength: 24, onchange() { actions.nameKnob(i, this.value.trim()); } });
    const row = slider(byId[id], controls.knobName(i));
    row.querySelector('.name').replaceChildren(name);
    return h('div.knob', {}, row, ...links.map(([to, amount]) => slide({ name: controls.plain(byId[to]), get: () => app.doc.knobs[i].links[to] ?? 0, set: (v) => actions.linkKnob(i, to, v, true), toU: (v) => (v + 1) / 2, fromU: (u) => u * 2 - 1, zero: 0.5, text: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`,
      read: (t) => { const n = parseFloat(t.replace('−', '-')); return Number.isFinite(n) ? Math.min(1, Math.max(-1, n / 100)) : null; }, extra: [iconButton('close', `Take ${controls.plain(byId[to])} off this knob`, () => actions.linkKnob(i, to, 0))], amount })));
  }

  /** Shuffle and friends, plus Save and Revert once a preset has been changed. */
  function refreshTools() {
    if (tools) for (const [b, name, what, keys] of [[tools[0], looks.undoName, 'Undo', `${CTRL}Z`], [tools[1], looks.redoName, 'Redo', `${CTRL}Y`]]) { b.disabled = !name; b.title = name ? `${what}: ${name} (${keys})` : `Nothing to ${what.toLowerCase()}`; }
  }
  function refreshQuick() {
    refreshTools();
    if (!quick) return null;
    const own = library.presets.some((p) => p.name === app.doc.preset);
    quick.replaceChildren(
      action('Shuffle', 'action:shuffle', () => looks.shuffle(), { title: 'Something new (X)' }), action('Variations', 'action:variations', () => actions.browse('variations'), { title: 'Relatives of this look to choose from (J)' }),
      button('A/B', looks.swap, { disabled: !looks.canSwap(), title: 'Compare with the look before (B)' }));
    changed.hidden = !app.edited;
    changed.replaceChildren(...(app.edited ? [h('span.note', {}, app.doc.preset ? 'Changed' : 'Not saved yet'), own && link('Update', () => actions.savePreset(app.doc.preset)), link('Save as…', () => actions.saveLook()), app.doc.preset && link('Revert', actions.revert)].filter(Boolean) : []));
    return null;
  }

  function refreshExport() {
    if (!dock) return;
    const x = app.exporting, { video } = actions, active = x.state !== 'idle' || video.going, t = app.track, children = [], song = video.hasSong(), e = app.doc.export;
    seekBar = null;
    if (native && 'ffmpeg' in app.hello && !app.hello.ffmpeg) children.push(h('p.note', {}, 'Saving video needs FFmpeg, which was not found. ', link('Locate it…', () => send('chooseFFmpeg'))));
    if (app.hello.standalone && !active) {
      const clock = h('output.time');
      children.push(h('div.song', {},
        t.name && h('button.round', { type: 'button', onclick: () => send('play'), 'aria-label': t.playing ? 'Pause' : 'Play', title: 'Space' }, h(t.playing ? 'i.pause' : 'i.play')),
        h('button.link.name', { type: 'button', onclick: () => send('openTrack'), disabled: t.loading, title: t.name ? 'Open another song' : '' }, t.loading ? 'Opening…' : t.name || 'Open a song…'), t.name && clock));
      if (t.name) { const bar = h('canvas.seek', { width: 520, height: 56, 'aria-hidden': true }); seekBar = { bar, clock, key: '' }; bar.onpointerdown = (e) => { bar.setPointerCapture(e.pointerId); bar.onpointermove(e, true); }; bar.onpointermove = (e, down) => { if (down === true || bar.hasPointerCapture(e.pointerId)) send('seek', { to: Math.max(0, Math.min(1, inside(bar, e)[0] / bar.offsetWidth)) * t.length }); }; children.push(bar); }
    }
    if (active && (video.going || x.totalFrames)) {
      children.push(h('div.song', {}, h('span.name', { role: 'status' }, video.turn, x.state === 'rendering' ? `Rendering ${Math.round(x.progress * 100)}%${app.timeLeft ?? ''}` : x.state === 'finalising' ? 'Finishing…' : 'Preparing…'), link('Cancel', actions.cancel)), h('progress', { max: 1, value: x.state === 'finalising' ? 1 : x.progress ?? 0 }), video.going && h('p.note', {}, 'Everything else rests until it is done.'));
    } else {
      const waiting = x.state === 'recording' && e.withHost && !app.hello.standalone && !app.started, off = x.state === 'preparing' || x.state === 'finalising';
      const recording = waiting ? 'Waiting for play' : { idle: 'Record', preparing: 'Preparing…', recording: 'Stop and save', finalising: 'Finishing…' }[x.state];
      const record = (main) => h(main ? 'button.rec' : 'button', { type: 'button', onclick: actions.record, disabled: off, 'aria-pressed': x.state === 'recording', title: 'Record what you see and hear, live (R)' }, recording);
      const more = [song && iconButton('lanes', 'Timeline (Z)', actions.toggleTimeline, { 'aria-pressed': !!app.doc.timeline }), iconButton('output', 'Output window (O)', () => send('toggleOutput'), { 'aria-pressed': app.outputOpen })];
      if (song && x.state === 'idle') {
        const plan = video.plan(), put = (key) => (v) => { e[key] = v; actions.save(); refreshExport(); };
        children.push(h('div.main', {}, h('button.rec', { type: 'button', onclick: actions.render, disabled: t.loading, title: `${video.describe()}\nEvery frame, perfectly in time` }, plan.button), record(false), ...more),
          h('div.song.cut', {}, cutChoice(plan, put('cut')), plan.placed ? choice('Where in the song', [['drop', plan.drop.label === 'Drop' ? 'At the drop' : 'At its best part'], ['here', 'From here']], plan.from, put('from')) : h('span.note', {}, video.describe().split(',')[0])));
      } else children.push(h('div.main', {}, record(true), ...more.filter(Boolean)));
    }
    if (app.saved && !active) children.push(...result(app.saved));
    dock.replaceChildren(...children.filter(Boolean));
    for (const el of [...root.children, ...document.querySelectorAll('#stage > section, #screen > section')]) el.inert = video.going && el !== dock;
    if (seekBar) drawSeek(true);
  }
  function cutChoice({ cuts, cut }, set) {
    const option = ([v, text]) => h('option', { value: v, selected: v === cut }, text), loops = cuts.filter(([v]) => v[0] === 'b');
    return h('select', { 'aria-label': 'What to render', onchange() { set(this.value); } }, ...cuts.filter(([v]) => v[0] !== 'b').map(option), !!loops.length && h('optgroup', { label: 'Loops' }, ...loops.map(option)));
  }
  /** What came out, and whether anything in it flashes too much. */
  function result({ files, flash, repeated }) {
    const name = files.length > 1 ? `${files.length} videos` : files[0].split(/[\\/]/).pop(), slow = repeated > 0.05;
    return [h('div.result', {}, icon('check'), h('span.name', { title: files.join('\n') }, name), link('Show', () => send('reveal')), iconButton('close', 'Dismiss', () => { app.saved = null; refreshExport(); })),
      flash?.passed && h('p.note', { title: 'No large area flashes more than three times in any second, measured as WCAG 2.3.1 describes it. This is an aid, not a certificate.' }, 'Flash check passed'),
      flash && !flash.passed && h('p.note', { role: 'status' }, 'Flashes too fast ', flash.song ? link(`at ${time(flash.at)}`, () => send('seek', { to: flash.at }), { title: 'Go there' }) : `at ${time(flash.at)}`, values.flashGuard ? '. Less Flash or Bloom there helps.' : '. ', !values.flashGuard && link('Turn on Flash Guard', () => { actions.setParam('flashGuard', 1); actions.toast('Flash Guard is on. Render again to use it.'); refresh(); })),
      slow && h('p.note', {}, `This computer was too slow for ${Math.round(repeated * 100)}% of the frames. ${actions.video.hasSong() ? 'Render video draws every one.' : 'A smaller size helps.'}`)].filter(Boolean);
  }
  /** The song in small, with where it is. */
  function drawSeek(force) {
    const { bar, clock } = seekBar, t = app.position, all = app.track.length || 1, x = Math.round((t / all) * 130), key = `${x} ${time(t)} ${!!app.map}`;
    if (key === seekBar.key && !force) return;
    seekBar.key = key;
    clock.textContent = `${time(t)} / ${time(all)}`;
    const g = bar.getContext('2d'), peaks = app.track.peaks ?? [];
    g.clearRect(0, 0, 520, 56);
    for (let i = 0; i < 130; i++) { const v = (peaks[Math.floor((i / 130) * peaks.length)] ?? 0) / 100, high = Math.max(2, v * 50); g.fillStyle = i <= x ? '#f2f2ee' : '#55554f'; g.fillRect(i * 4, 28 - high / 2, 2.4, high); }
    const { cut, span } = actions.video.plan();                                         // what “Render” would take
    if (cut !== 'whole') { g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent'); g.fillRect((span.start / all) * 520, 52, Math.max(4, (span.length / all) * 520), 4); }
  }

  let shownTab = '', late = false;
  /** Is somebody dragging a slider or typing here? Then what changes by itself has to wait. */
  const inHand = () => !!root.querySelector('.held') || (root.contains(document.activeElement) && document.activeElement.matches('textarea, input[type=text], input[type=number]'));
  const soon = () => setTimeout(() => { if (late && !inHand()) refresh(); });
  addEventListener('pointerup', soon);
  root.addEventListener('focusout', soon);
  /** `gently` waits until nobody is busy with the panel. */
  function refresh(gently = false) {
    if (gently === true && inHand()) { late = true; return; }
    late = false;
    // The keyboard stays where it was. What was only clicked gives it up, or the space bar would press it again instead of playing the song.
    const called = (x) => x.getAttribute('aria-label') || x.textContent || x.closest('label')?.textContent, now = document.activeElement, had = root.contains(now) && (now.matches(':focus-visible') || !now.matches('button, [type=checkbox]')) ? now : null, label = had && called(had);
    root.hidden = !app.doc.panel;
    document.body.classList.toggle('left', app.doc.side === 'left');
    const tab = page || (tabs[app.doc.tab] ? app.doc.tab : 'Look'), scroll = shownTab === tab ? root.querySelector('.scroll')?.scrollTop ?? 0 : 0;
    shownTab = tab;
    controls.clear();
    quick = null; groups = {}; ears = [];
    meterBars = ['Sub', 'Low-mid', 'High-mid', 'Highs'].map(() => h('i'));
    kickLight = h('b');
    meterNote = h('div.quiet', { hidden: true });
    dock = h('footer');
    tempo = button('', actions.tap, { className: 'tempo', title: 'Tap the beat here (T). Right-click for more.', oncontextmenu: (e) => openMenu(e, [['Tap the beat', actions.tap, { hint: 'T' }], ['Twice as fast', () => actions.setTempo(clock.bpm * 2)], ['Half as fast', () => actions.setTempo(clock.bpm / 2)], ['Follow the music', () => actions.setTempo(0), { on: !app.tempo }]], 'Tempo') });
    tools = [iconButton('undo', 'Undo', actions.undo), iconButton('redo', 'Redo', actions.redo)];

    root.replaceChildren(
      h('header', {}, h('h1.mark', { title: 'Vizual11', 'aria-label': 'Vizual11', innerHTML: MARK.replace('0 0 120 120', '20 20 80 80') }), h('div.meters', { 'aria-hidden': true }, kickLight, ...meterBars), tempo,
        ...tools, iconButton('find', `Find anything (${CTRL}K)`, () => actions.find.toggle()), iconButton('settings', 'Settings', () => actions.goPage(page === 'settings' ? '' : 'settings'), { 'aria-pressed': page === 'settings' })),
      page ? h('nav.page', {}, iconButton('back', 'Back', () => actions.goPage('')), h('h2', {}, pages[page][0])) : h('nav', { role: 'group', 'aria-label': 'Sections' }, ...TABS.map((name) => button(name, () => { app.doc.tab = name; actions.save(); refresh(); }, { 'aria-pressed': name === tab }))),
      h('div.scroll', {}, meterNote, ...(page ? pages[page][1]() : tabs[tab]()).filter(Boolean)), dock);
    root.querySelector('.scroll').scrollTop = scroll;
    refreshQuick();
    refreshExport();
    if (label && !had.isConnected) [...root.querySelectorAll(had.tagName)].find((x) => called(x) === label)?.focus({ preventScroll: true });
  }

  /** Brings a row or a fold into view, shows which one it is and gives it the keyboard. */
  function point(row, control = row.querySelector('[aria-pressed=true]') ?? row.querySelector('input, select, textarea, button') ?? row) {
    groups[row.closest('.group')?.dataset.group]?.open();
    row.scrollIntoView({ block: 'center' });
    row.classList.add('found'); setTimeout(() => row.classList.remove('found'), 1600);
    control?.focus({ preventScroll: true });
  }

  // The same for buttons that change nothing here.
  root.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest('button')?.blur(); });

  let lastSound = performance.now();
  return {
    refresh, refreshExport, refreshQuick, refreshTools, controls,
    get page() { return page; },
    goPage(next) { page = next; if (!app.doc.panel) { app.doc.panel = true; actions.layout(); } refresh(); },
    /** Brings one control into view and gives it the keyboard. */
    reveal(id) {
      const d = byId[id];
      page = ''; app.doc.tab = tabOf(d); app.doc.panel = true; actions.save(); refresh(); actions.layout();
      const row = root.querySelector(`[data-param="${id}"]`);
      if (!row) return actions.toast(`${d.name} does nothing in this scene.`);
      point(row, rows[id]?.track);
    },
    /** Opens a page and points at something there: a fold ("#lyrics"), or whatever has this label. */
    show(where, label = '') {
      page = pages[where] ? where : ''; if (!page) app.doc.tab = where;
      app.doc.panel = true; actions.save(); refresh(); actions.layout();
      const it = label[0] === '#' ? groups[label.slice(1)] : label && [...root.querySelectorAll('.scroll [aria-label], .scroll .field > span, .scroll .folder > span, .scroll .link, .targets button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent) === label);
      if (it) point(it.closest('.field, .swatches, .folder') ?? it, it.closest('.targets') ? null : undefined);
    },
    showValues(changed) {
      for (const id in changed) rows[id]?.show();
      const has = (...ids) => ids.some((id) => id in changed);
      if (page) return;
      if (((has('scene', 'picture', 'picture2') || listOf(slidersOf(values)) !== sceneList) && shownTab === 'Look') || (has('logoMaterial', 'logoMotion') && shownTab === 'Logo') || (has('filter') && shownTab === 'Look') || (has('time', 'whole') && shownTab === 'Effects') || (has('layer') && shownTab !== 'Logo')) { if (!root.contains(document.activeElement) || !document.activeElement.matches('input, textarea, [role=slider]')) refresh(); }
    },
    /** Opens the file picker for a picture beside the logo. */
    addPicture() { page = ''; app.doc.tab = 'Logo'; app.doc.panel = true; refresh(); actions.layout(); addPicture?.(); },
    /** Another instrument can be heard, or one less. */
    showHeard() { if ((shownTab === 'Sound' && !page) || root.querySelector('.mod')) refresh(true); },
    showBadges() { for (const id in rows) rows[id].badge?.(); },
    meters() {
      if (root.hidden || !meterBars.length) return;
      audio.bands.forEach((v, i) => meterBars[i].style.setProperty('--v', v));
      kickLight.style.opacity = 0.15 + 0.85 * audio.kick;
      for (const [part, light] of ears) light.style.opacity = 0.15 + 0.85 * ((audio.heard >> part) & 1 ? audio.parts[part] : 0);
      const bpm = clock.bpm ? String(Math.round(clock.bpm)) : '–';
      if (tempo.textContent !== bpm) tempo.textContent = bpm;
      tempo.classList.toggle('own', !!app.tempo);
      controls.tick();
      if (seekBar) drawSeek();
      const now = performance.now();
      if (audio.peak > 0.001) lastSound = now;
      const quiet = now - lastSound > 3000 && app.exporting.state !== 'rendering';
      // A song that was opened but not started, or another input, changes what the note has to say while it stays quiet.
      const { to, name } = app.listening, alone = app.hello.standalone, about = quiet ? [alone, to, name, app.track.name, app.track.playing].join('\n') : '';
      if (meterNote.hidden === quiet || (quiet && meterNote.about !== about)) {
        meterNote.hidden = !quiet;
        meterNote.about = about;
        if (quiet) meterNote.replaceChildren(h('p', {}, !alone ? 'No sound yet. Press play in your DAW.' : to === 'computer' ? 'No sound yet. Play something on this computer.' : to ? `No sound from ${name || 'the input'} yet.` : app.track.name && !app.track.playing ? 'The song is paused.' : 'No sound yet.'),
          ...(alone && to !== 'computer' ? [h('div.links', {}, to ? link('Choose another input', () => this.show('Sound', 'Input')) : app.track.name ? link('Play', () => send('play')) : link('Open a song…', () => send('openTrack')),
            !to && app.hello.computerAudio && link('Listen to this computer', () => actions.listenTo('computer')), !to && link('Use a microphone', () => actions.listenTo('input')))] : []));
      }
    },
  };
}
