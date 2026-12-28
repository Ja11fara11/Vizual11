import { h } from './dom.js';
import { icon } from './icons.js';
import { button, choice, iconButton, link, openMenu, segmented } from './controls.js';
import { SCENES, values } from './params.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { MATERIALS, MOTIONS } from './logofx.js';
import { PALETTES } from './palettes.js';
import { allPresets, changeLibrary, library, slotOf } from './library.js';
import { send } from './bridge.js';
import { H as PREVIEW_H, W as PREVIEW_W } from './preview.js';
import { H, W } from './miniature.js';

const NAMES = { presets: 'Presets', variations: 'Variations', scenes: 'Scenes', effects: 'Picture effects', logo: 'Logo effects', palettes: 'Palettes' };
const EVERY = [['off', 'Off'], ['music', 'When the music changes'], ['5 s', '5 seconds'], ['15 s', '15 seconds'], ['30 s', '30 seconds'], ['60 s', '1 minute'], ['300 s', '5 minutes'], ['4 bars', '4 bars'], ['8 bars', '8 bars'], ['16 bars', '16 bars'], ['32 bars', '32 bars']];

/** Presets, variations, scenes, effects and palettes as pictures, under the big one, so that you see at once what a choice does. */
export function createBrowser(root, app, actions, thumbs) {
  const { looks } = actions;
  let kind = '', query = '', where = 'all', kids = null, far = 0.4, chosen = -1;
  /** Galleries of single effects: which parameter, its names, and what is chosen now. */
  const galleries = {
    effects: [['picture', 'First effect', PHOTO_MODES, () => (Math.round(values.picture) || (values.scene === 4 ? Math.round(values.mode) : 0)) - 1], ['picture2', 'On top of it', ['None', ...PHOTO_MODES.slice(1)], () => Math.max(0, Math.round(values.picture2) - 1)]],
    logo: [['logoMaterial', 'Made of', MATERIALS, () => Math.round(values.logoMaterial)], ['logoMotion', 'Moves like', MOTIONS, () => Math.round(values.logoMotion)]],
  };
  const parts = { effects: 0, logo: 0 }, shots = new Map(), made = new Map();
  let filling = 0, hovering = 0, watcher = null, queue = [], working = false;

  // ------------------------------------------------------------ single effects
  /** Pictures appear one by one, as their effects get ready. Those already made are kept until the photo or logo changes. */
  async function fill(cards, target) {
    const mine = ++filling, key = actions.sourceKey(target.replace('2', ''));           // both picture lists show the same effects
    if (shots.key !== key) { shots.clear(); shots.key = key; }
    const waiting = [];
    for (const { canvas, index } of cards) {
      const done = shots.get(index);
      if (done) { canvas.getContext('2d').putImageData(done, 0, 0); canvas.dataset.ready = true; } else waiting.push({ canvas, index });
    }
    // A few are built at once; the picture above keeps moving.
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

  // ------------------------------------------------------------ whole looks
  const cell = (index) => { const i = h('i.picture'); if (index >= 0) { i.style.backgroundImage = `url(${thumbs.url})`; i.style.backgroundSize = '600% auto'; i.style.backgroundPosition = `${(index % 6) * 20}% ${thumbs.rows > 1 ? (Math.floor(index / 6) * 100) / (thumbs.rows - 1) : 0}%`; } return i; };
  /** The factory pictures show the factory logo. With a logo, photo or palette of your own, every look is drawn with those. */
  const personal = () => !!(app.doc.logo || app.doc.palette || app.doc.media || app.doc.model);
  /** A picture of a look: what is known at once, then your own, then live under the pointer. */
  function pictureOf(look, id, stand) {
    if (stand && !personal() && look.factory !== undefined) return { shot: stand, play() {}, stop() {} };
    const canvas = h('canvas.picture', { width: W, height: H }), key = `${id}|${actions.sourceKey('picture')}|${look.palette ? '' : actions.palette()}|${look.params?.scene === 14 ? app.doc.shader?.code : ''}`;
    const done = made.get(key), shot = h('i.picture', stand ? { style: stand.getAttribute('style') ?? '' } : {}, canvas);
    if (done) { canvas.getContext('2d').putImageData(done, 0, 0); canvas.dataset.ready = true; } else { canvas.want = { look, key }; watcher?.observe(canvas); }
    return { shot, canvas };
  }
  async function work() {
    if (working) return;
    working = true;
    while (queue.length && kind) {
      const canvas = queue.shift(), { look, key } = canvas.want ?? {};
      if (!look || !canvas.isConnected) continue;
      const image = made.get(key) ?? await actions.miniature.still(look, actions.palette(), () => canvas.isConnected && !!kind).catch(() => null);
      if (!image) continue;
      made.set(key, image);
      if (made.size > 260) made.delete(made.keys().next().value);
      canvas.want = null;
      if (canvas.isConnected && !canvas.dataset.playing) canvas.getContext('2d').putImageData(image, 0, 0);
      canvas.dataset.ready = true;
      canvas.still = image;
    }
    working = false;
  }
  /** What a card does under the pointer: it plays, and its shaders are ready before the click. */
  function lively(card, look, canvas) {
    let timer = 0;
    card.onpointerenter = () => { looks.prepare(look); if (!canvas) return; timer = setTimeout(() => { canvas.still ??= canvas.dataset.ready ? canvas.getContext('2d').getImageData(0, 0, W, H) : null; canvas.dataset.playing = canvas.dataset.ready = true; actions.miniature.play(look, actions.palette(), canvas); }, 120); };
    card.onpointerleave = () => { clearTimeout(timer); if (!canvas?.dataset.playing) return; delete canvas.dataset.playing; actions.miniature.stop(); if (canvas.still) canvas.getContext('2d').putImageData(canvas.still, 0, 0); };
    return card;
  }

  function presetCard(p) {
    const stand = p.thumb ? h('i.picture', { style: `background-image:url(${p.thumb})` }) : cell(p.factory ?? -1);
    const { shot, canvas } = p.thumb ? { shot: stand } : pictureOf(p, p.name, stand);
    const star = library.favourites.includes(p.name), slot = slotOf(p.name), own = p.factory === undefined;
    const favour = () => changeLibrary((l) => { l.favourites = star ? l.favourites.filter((x) => x !== p.name) : [...l.favourites, p.name]; }).then(draw);
    const menu = (e) => openMenu(e, [
      [star ? 'Remove from favourites' : 'Add to favourites', favour], own && ['Rename…', () => rename(p)], own && ['Move to folder…', () => ask('Folder', p.folder ?? '', (folder) => changeLibrary((l) => { const x = l.presets.find((y) => y.name === p.name); if (x) x.folder = folder; }))],
      [slot ? `Slot ${slot}…` : 'Give it a slot number…', () => ask('Slot 1 to 128, for automation and MIDI program changes', slot ?? '', (v) => { const n = Math.round(Number(v)); return changeLibrary((l) => { for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; if (n >= 1 && n <= 128) l.slots[n] = p.name; }); }, true)],
      ['Learn MIDI or controller', () => actions.midi.learn(`preset:${p.name}`)], ['Save to file…', () => send('savePreset', { name: p.name, json: JSON.stringify({ format: 'vizual11-preset', version: 2, name: p.name, params: p.params, mods: p.mods, palette: p.palette, extras: p.extras }, null, 2) })],
      [own ? 'Delete' : 'Hide', () => remove(p)]], p.name);
    const el = card(p.name, p.name === app.doc.preset, () => { looks.load(p); draw(); }, shot, p, canvas);
    el.oncontextmenu = menu;
    el.append(h('div', {}, h('small', {}, slot ? `Slot ${slot}` : ''), iconButton('star', star ? 'Remove from favourites' : 'Add to favourites', favour, { 'aria-pressed': star }), iconButton('more', `More for ${p.name}`, menu)));
    return el;
  }
  const card = (name, on, onclick, shot, look, canvas) => { const b = button('', onclick); b.append(shot, h('span', {}, name)); return h('div.item', { 'data-on': on }, look ? lively(b, look, canvas) : b); };

  function remove(p) {
    const before = structuredClone({ presets: library.presets, hidden: library.hidden, favourites: library.favourites, slots: library.slots });
    changeLibrary((l) => { if (p.factory === undefined) l.presets = l.presets.filter((x) => x.name !== p.name); else l.hidden.push(p.name); l.favourites = l.favourites.filter((x) => x !== p.name); for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; }).then(draw);
    actions.toast(p.factory === undefined ? `Deleted “${p.name}”.` : `“${p.name}” is hidden.`, 8000, { text: 'Bring it back', run: () => changeLibrary((l) => Object.assign(l, before)).then(draw) });
  }
  const rename = (p) => ask('New name', p.name, (name) => { if (!name || allPresets().some((x) => x.name === name)) { actions.toast('That name is taken.'); return null; } if (app.doc.preset === p.name) app.doc.preset = name;
    return changeLibrary((l) => { const x = l.presets.find((y) => y.name === p.name); if (x) x.name = name; l.favourites = l.favourites.map((f) => (f === p.name ? name : f)); for (const k in l.slots) if (l.slots[k] === p.name) l.slots[k] = name; for (const k in l.midi) if (l.midi[k] === `preset:${p.name}`) l.midi[k] = `preset:${name}`; }); });
  /** One question, asked where the options are. */
  function ask(label, value, done, number) {
    const input = h('input', { type: number ? 'number' : 'text', value, maxLength: 40, 'aria-label': label }), form = root.querySelector('.bar'), ok = async () => { await done(input.value.trim()); draw(); actions.refresh(); };
    form.hidden = false;
    form.replaceChildren(h('label', {}, label, input), button('OK', ok), link('Cancel', () => draw()));
    form.onkeydown = (e) => { if (e.key === 'Enter' && e.target === input) ok(); };
    input.focus(); input.select();
  }

  function variations() {
    if (!kids) more();
    return kids.map((look, i) => { const { shot, canvas } = pictureOf(look, `kid ${look.key}`); return card(i ? `${i}` : 'As it was', chosen === i, () => { chosen = i; looks.remember('Variation', { big: true }); looks.apply(look, { fade: 0.4 }); app.edited = true; actions.refresh(); draw(); }, shot, look, canvas); });
  }
  /** Twelve relatives of the look as it is now. */
  function more() {
    const now = { ...looks.compact(), palette: app.doc.palette ? [...app.doc.palette] : undefined, name: app.doc.preset };
    kids = [now, ...looks.relatives(11, far)];
    for (const k of kids) { k.key = Math.random(); k.name = now.name; }
    chosen = 0;
  }

  // ------------------------------------------------------------ drawing
  function draw(top = false) {
    if (!kind) return;
    hovering++; queue = [];
    watcher?.disconnect();
    watcher = new IntersectionObserver((seen) => { for (const s of seen) if (s.isIntersecting && s.target.want) { watcher.unobserve(s.target); queue.push(s.target); } work(); }, { root, rootMargin: '80px' });
    const scroll = top === true ? 0 : root.querySelector('.grid')?.scrollTop ?? 0, match = (s) => s.toLowerCase().includes(query.toLowerCase());
    const places = [['all', 'All'], ['favourites', 'Favourites'], ...actions.folders().map((f) => [`folder:${f}`, f]), ...SCENES.map((s, i) => [`scene:${i}`, s])];
    let items = [], bar = [], empty = 'Nothing found.';
    if (kind === 'presets') {
      const { cycle } = looks;
      items = allPresets().filter((p) => (match(p.name) || match(SCENES[p.params.scene ?? 0])) && (where === 'all' || (where === 'favourites' && library.favourites.includes(p.name)) || (where.startsWith('folder:') && p.factory === undefined && (p.folder || 'My presets') === where.slice(7)) || where === `scene:${p.params.scene ?? 0}`)).map(presetCard);
      if (where === 'favourites') empty = 'Star a preset to keep it here.';
      bar = [h('label', {}, 'Change by itself', choice('Change by itself', EVERY, cycle.every, (v) => { looks.setCycle({ every: v }); draw(); })),
        cycle.every !== 'off' && h('label', {}, 'from', choice('What it plays', [['presets', 'All presets'], ['scenes', 'All scenes'], ...places.filter(([k]) => k === 'favourites' || k.startsWith('folder:'))], cycle.what, (v) => looks.setCycle({ what: v }))),
        h('label', {}, 'Glide', choice('Glide between presets', [[0, 'Off'], [250, '¼ s'], [1000, '1 s'], [3000, '3 s'], [8000, '8 s']], app.doc.morph ?? 0, (v) => { app.doc.morph = Number(v); actions.save(); })),
        link('Save this look…', save), link('Open file…', () => send('loadPreset')), link('Save to file…', () => send('savePreset', { name: app.doc.preset || 'My preset', json: actions.presetJson() })),
        library.hidden.length > 0 && link('Bring back hidden presets', () => changeLibrary((l) => { l.hidden = []; }).then(draw))];
    } else if (kind === 'variations') {
      items = variations();
      bar = [h('span', {}, 'Click one to use it.'), h('label', {}, 'Distance', segmented('Distance', [[0.18, 'Close'], [0.4, 'Medium'], [0.85, 'Far']], () => far, (v) => { far = v; more(); draw(true); })), button(chosen > 0 ? 'More like the chosen one' : 'Show others', () => { more(); draw(true); })];
    } else if (galleries[kind]) {
      items = gallery();
      bar = [h('div.segmented', { role: 'group', 'aria-label': 'Which effect' }, ...galleries[kind].map(([, label], i) => h('button', { type: 'button', 'aria-pressed': i === parts[kind], onclick: () => { parts[kind] = i; draw(true); } }, label))),
        h('span', {}, kind === 'logo' ? 'Pick one of each. They work in every scene.' : actions.hasPicture() ? 'Pick one, or one of each.' : 'Shown on your logo until you drop a photo or video.')];
    } else if (kind === 'scenes') {
      const first = SCENES.map((_, i) => actions.factory.findIndex((p) => p.params.scene === i));
      items = SCENES.map((s, i) => { if (!match(s)) return null; const look = { ...actions.factory[first[i]], factory: first[i] }, { shot, canvas } = pictureOf(look, look.name, cell(first[i])), el = card(s, i === Math.round(values.scene), () => { actions.goScene(i); draw(); }, shot, look, canvas); el.oncontextmenu = (e) => actions.menu(e, `scene:${i}`); return el; }).filter(Boolean);
    } else {
      items = [{ name: 'Logo colours', colours: actions.logoPalette(), own: true }, ...PALETTES].filter((p) => match(p.name)).map((p) => card(p.name, JSON.stringify(actions.palette()) === JSON.stringify(p.colours), () => { actions.setPalette(p.own ? null : p.colours); draw(); }, h('i.picture.strip', {}, ...p.colours.map((c) => h('b', { style: `background:${c}` })))));
    }
    const search = h('input', { type: 'text', value: query, placeholder: 'Search', 'aria-label': 'Search', oninput() { query = this.value; draw(); const s = root.querySelector('.search input'); s.focus(); s.setSelectionRange(99, 99); } });
    root.replaceChildren(h('i.grip', { title: 'Drag for more or less room. Double-click for all of it.' }), h('header', {}, h('div.kinds', { role: 'group', 'aria-label': 'What to browse' }, ...Object.entries(NAMES).map(([k, n]) => h('button', { type: 'button', 'aria-pressed': k === kind, onclick: () => open(k) }, n))),
      kind === 'presets' && choice('Show', places, where, (v) => { where = v; draw(true); }), kind !== 'variations' && h('label.search', {}, icon('find'), search), iconButton('close', 'Close (Esc)', close)),
    h('div.bar', { hidden: !bar.length }, ...bar.filter(Boolean)), h('div.grid', { onkeydown: walk }, ...(items.length ? items : [h('p.note', {}, empty)])));
    root.querySelector('.grid').scrollTop = scroll;
    grip(root.querySelector('.grip'));
  }
  /** Arrow keys go from card to card. */
  function walk(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 }[e.key];
    if (step === undefined) return;
    const all = [...root.querySelectorAll('.item > button:first-child')], i = all.indexOf(e.target.closest('.item')?.querySelector('button')), grid = root.querySelector('.grid');
    if (i < 0) return;
    const across = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    all[Math.max(0, Math.min(all.length - 1, i + (step || (e.key === 'ArrowDown' ? across : -across))))]?.focus();
    e.preventDefault(); e.stopPropagation();
  }
  /** How much of the window the browser takes, dragged by its upper edge. */
  function grip(handle) {
    const stage = root.parentElement, use = (share, keep) => { library.ui.sheet = Math.min(1, Math.max(0.25, share)); size(); if (keep) changeLibrary((l) => { l.ui.sheet = library.ui.sheet; }).catch(() => {}); };
    handle.onpointerdown = (e) => { handle.setPointerCapture(e.pointerId); };
    handle.onpointermove = (e) => { if (handle.hasPointerCapture(e.pointerId)) { const b = stage.getBoundingClientRect(); use((b.bottom - e.clientY) / b.height); } };
    handle.onpointerup = () => use(library.ui.sheet ?? 0.5, true);
    handle.ondblclick = () => use((library.ui.sheet ?? 0.5) > 0.9 ? 0.5 : 1, true);
  }
  function size() { root.style.height = `${(library.ui.sheet ?? 0.5) * 100}%`; }

  function save() {
    if (!kind) open('presets');
    const name = h('input', { type: 'text', value: library.presets.some((p) => p.name === app.doc.preset) ? app.doc.preset : '', placeholder: 'Name', 'aria-label': 'Preset name', maxLength: 40 }), folder = h('input', { type: 'text', placeholder: 'Folder (optional)', 'aria-label': 'Folder', maxLength: 30 });
    const keep = async () => { if (!name.value.trim()) return name.focus(); await actions.savePreset(name.value.trim(), folder.value.trim()); where = 'all'; draw(); };
    const form = root.querySelector('.bar');
    form.hidden = false;
    form.replaceChildren(name, folder, button('Save', keep), link('Cancel', () => draw()));
    form.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') keep(); };
    name.focus();
  }

  const open = (next) => {
    if (next.endsWith('2')) { next = next.slice(0, -1); parts[next] = 1; } else if (next in parts && kind !== next) parts[next] = 0;
    if (kind !== next) { query = ''; if (next === 'variations') kids = null; }
    kind = next; root.hidden = false; size(); draw(true);
  };
  const close = () => { kind = ''; root.hidden = true; queue = []; actions.miniature.stop(); watcher?.disconnect(); };
  return { open, close, draw, save, get isOpen() { return !!kind; }, toggle(next) { if (kind && kind === next.replace(/2$/, '')) close(); else open(next); } };
}
