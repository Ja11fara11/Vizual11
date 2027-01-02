import { h, keyboard } from './dom.js';
import { icon } from './icons.js';
import { button, choice, iconButton, link, openMenu, segmented } from './controls.js';
import { SCENES, byId, choicesOf, values } from './params.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { MATERIALS, MOTIONS } from './logofx.js';
import { PALETTES } from './palettes.js';
import { allPresets, changeLibrary, library, ownPreset, slotOf, wasCalled } from './library.js';
import { lively as liveliness } from './director.js';
import { send } from './bridge.js';
import { H as PREVIEW_H, W as PREVIEW_W } from './preview.js';
import { H, W } from './miniature.js';

const NAMES = { presets: 'Presets', variations: 'Variations', scenes: 'Scenes', effects: 'Effects', filters: 'Filters', logo: 'Logo effects', palettes: 'Palettes' };
const EVERY = [['off', 'Off'], ['music', 'When the music changes'], ['5 s', '5 seconds'], ['15 s', '15 seconds'], ['30 s', '30 seconds'], ['60 s', '1 minute'], ['300 s', '5 minutes'], ['4 bars', '4 bars'], ['8 bars', '8 bars'], ['16 bars', '16 bars'], ['32 bars', '32 bars']];

/** How much happens in a look, from 0 to 1: a third of the presets is calm, a third lively. */
const CALM = 0.29, LIVELY = 0.52;
const ENERGIES = [['any', 'Any energy'], ['calm', 'Calm'], ['medium', 'Medium'], ['lively', 'Lively'], ['up', 'Calm ones first'], ['down', 'Lively ones first']];
/** The looks to browse: where they are from, how much happens in them, and in which order. */
export function choose(presets, { where = 'all', energy = 'any', favourites = [], used = [] } = {}) {
  const photo = (p) => p.params.scene === 4 || p.params.layer === 5, much = new Map(presets.map((p) => [p, liveliness(p)]));
  const fits = { all: () => true, used: (p) => used.includes(p.name), favourites: (p) => favourites.includes(p.name), logo: (p) => !photo(p) && p.params.scene !== 14, photo }[where] ?? ((p) => (where.startsWith('folder:') ? p.factory === undefined && (p.folder || 'My presets') === where.slice(7) : where === `scene:${p.params.scene ?? 0}`));
  const out = presets.filter((p) => fits(p) && (energy === 'calm' ? much.get(p) < CALM : energy === 'medium' ? much.get(p) >= CALM && much.get(p) <= LIVELY : energy !== 'lively' || much.get(p) > LIVELY));
  if (energy === 'up' || energy === 'down') return out.sort((a, b) => (much.get(a) - much.get(b)) * (energy === 'up' ? 1 : -1));
  return where === 'used' ? out.sort((a, b) => used.indexOf(a.name) - used.indexOf(b.name)) : out;
}

/** Presets, variations, scenes, effects and palettes as pictures, under the big one, so that you see at once what a choice does. */
export function createBrowser(root, app, actions, thumbs) {
  const { looks } = actions;
  let kind = '', query = '', where = 'all', energy = 'any', kids = null, far = 0.4, chosen = -1, rest = false, late = [], asking = null, giveBack = null, place = { at: 0, i: 0 };
  /** Galleries of single effects: which parameter, its names, and what is chosen now. */
  const galleries = {
    filters: [['filter', 'Filter']],
    effects: [['picture', 'First effect', PHOTO_MODES, () => (Math.round(values.picture) || (values.scene === 4 ? Math.round(values.mode) : 0)) - 1], ['picture2', 'On top of it', ['None', ...PHOTO_MODES.slice(1)], () => Math.max(0, Math.round(values.picture2) - 1)], ['whole', 'Over everything']],
    logo: [['logoMaterial', 'Made of', MATERIALS, () => Math.round(values.logoMaterial)], ['logoMotion', 'Moves like', MOTIONS, () => Math.round(values.logoMotion)]],
  };
  const parts = { effects: 0, filters: 0, logo: 0 }, shots = new Map();
  let filling = 0, hovering = 0, watcher = null;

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
  /** Filters and effects for the whole picture are shown on the look as it is now, so that you see what you get. */
  function overAll(target) {
    const d = byId[target], now = { ...looks.compact(), params: { ...values }, palette: actions.palette() }, chosen = Math.round(values[target]);
    return choicesOf(d).filter(([, name]) => name.toLowerCase().includes(query.toLowerCase())).map(([n, name]) => {
      const look = { ...now, params: { ...now.params, [target]: n, ...(n && { [`${target}Amount`]: d.default === values[target] ? byId[`${target}Amount`].default : values[`${target}Amount`] }) } }, { shot, canvas } = pictureOf(look);
      return card(name, n === chosen || (!n && !choicesOf(d).some(([m]) => m === chosen)), () => { actions.useEffect(target, n); draw(); }, shot, look, canvas);
    });
  }
  function gallery() {
    const [target, , list, now] = galleries[kind][parts[kind]], cards = [];
    if (!list) return overAll(target);
    const items = list.map((name, index) => {
      if (!name.toLowerCase().includes(query.toLowerCase())) return null;
      const canvas = h('canvas.picture', { width: PREVIEW_W, height: PREVIEW_H });
      cards.push({ canvas, index });
      return h('div.item', { 'data-on': index === now(), 'data-name': name }, h('button', { type: 'button', onclick: () => { actions.useEffect(target, index); draw(); }, onpointerenter: () => hover(canvas, target, index), onpointerleave: () => { hovering++; } }, canvas, h('span', {}, name)));
    }).filter(Boolean);
    queueMicrotask(() => fill(cards, target));
    return items;
  }

  // ------------------------------------------------------------ whole looks
  const cell = (index) => { const i = h('i.picture'); if (index >= 0) { i.style.backgroundImage = `url(${thumbs.url})`; i.style.backgroundSize = '600% auto'; i.style.backgroundPosition = `${(index % 6) * 20}% ${thumbs.rows > 1 ? (Math.floor(index / 6) * 100) / (thumbs.rows - 1) : 0}%`; } return i; };
  /** The factory pictures show the factory logo. With a logo, photo or palette of your own, every look is drawn with those. */
  const personal = () => !!(app.doc.logo || app.doc.palette || app.doc.media || app.doc.model);
  const paint = (canvas, picture) => { canvas.getContext('2d').drawImage(picture, 0, 0); canvas.dataset.ready = true; };
  /** A picture of a look: what is known at once, then your own, then live under the pointer. */
  function pictureOf(look, stand) {
    if (stand && !personal() && look.factory !== undefined) return { shot: stand };
    const key = actions.pictures.keyOf(look), done = actions.pictures.ready(key), canvas = Object.assign(h('canvas.picture', { width: W, height: H }), { key, look });
    if (done) paint(canvas, done); else watcher?.observe(canvas);
    return { shot: h('i.picture', stand ? { style: stand.getAttribute('style') ?? '' } : {}, canvas), canvas };
  }
  const fetchPicture = (canvas) => actions.pictures.make(canvas.look, canvas.key, () => canvas.isConnected && !!kind).then((picture) => { if (picture && !canvas.dataset.playing) paint(canvas, picture); });
  /** What a card does under the pointer: it plays, and its shaders are ready before the click. */
  function lively(card, look, canvas) {
    let timer = 0;
    card.onpointerenter = () => { looks.prepare(look); if (!canvas) return; timer = setTimeout(() => { canvas.dataset.playing = canvas.dataset.ready = true; actions.miniature.play(look, actions.palette(), canvas); }, 120); };
    card.onpointerleave = () => { clearTimeout(timer); if (!canvas?.dataset.playing) return; delete canvas.dataset.playing; actions.miniature.stop(); const still = actions.pictures.ready(canvas.key); if (still) paint(canvas, still); };
    return card;
  }

  function presetCard(p) {
    const stand = p.thumb ? h('i.picture', { style: `background-image:url(${p.thumb})` }) : cell(p.factory ?? -1);
    const { shot, canvas } = p.thumb ? { shot: stand } : pictureOf(p, stand);
    const star = library.favourites.includes(p.name), slot = slotOf(p.name), own = p.factory === undefined;
    // The saved list decides, not the star as it was drawn: another window or a quick second click may have been first.
    const favour = () => changeLibrary((l) => { const others = l.favourites.filter((x) => x !== p.name); l.favourites = others.length < l.favourites.length ? others : [...others, p.name]; }).then(draw);
    const menu = (e) => openMenu(e, [
      [star ? 'Remove from favourites' : 'Add to favourites', favour], own && ['Rename…', () => rename(p)], own && ['Move to folder…', () => ask('Folder', p.folder ?? '', (folder) => changeLibrary((l) => { const x = l.presets.find((y) => y.name === p.name); if (x) x.folder = folder; }))],
      [slot ? `Slot ${slot}…` : 'Give it a slot number…', () => ask('Slot 1 to 128, for automation and MIDI program changes', slot ?? '', (v) => { const n = Math.round(Number(v)); return changeLibrary((l) => { for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; if (n >= 1 && n <= 128) l.slots[n] = p.name; }); }, true)],
      ['Learn MIDI or controller', () => actions.midi.learn(`preset:${p.name}`)], ['Copy a link', () => actions.share(p)], ['Save to file…', () => send('savePreset', { name: p.name, json: JSON.stringify({ format: 'vizual11-preset', version: 2, name: p.name, params: p.params, mods: p.mods, palette: p.palette, extras: p.extras }, null, 2) })],
      [own ? 'Delete' : 'Hide', () => remove(p)]], p.name);
    const el = card(p.name, p.name === app.doc.preset, () => { looks.load(p); draw(); }, shot, p, canvas);
    el.oncontextmenu = menu;
    el.append(h('div', {}, h('small', {}, slot ? `Slot ${slot}` : ''), iconButton('star', star ? 'Remove from favourites' : 'Add to favourites', favour, { 'aria-pressed': star }), iconButton('more', `More for ${p.name}`, menu)));
    return el;
  }
  const card = (name, on, onclick, shot, look, canvas) => { const b = button('', onclick); b.append(shot, h('span', {}, name)); return h('div.item', { 'data-on': on, 'data-name': name }, look ? lively(b, look, canvas) : b); };

  function remove(p) {
    const before = structuredClone({ presets: library.presets, hidden: library.hidden, favourites: library.favourites, slots: library.slots });
    // The parts of a song that use it keep the look they have, also in the video.
    if (p.factory === undefined) { actions.timeline?.kept(p); wasCalled(p.name, p); }
    changeLibrary((l) => { if (p.factory === undefined) l.presets = l.presets.filter((x) => x.name !== p.name); else l.hidden = [...new Set([...l.hidden, p.name])]; l.favourites = l.favourites.filter((x) => x !== p.name); for (const k in l.slots) if (l.slots[k] === p.name) delete l.slots[k]; }).then(draw);
    actions.toast(p.factory === undefined ? `Deleted “${p.name}”.` : `“${p.name}” is hidden.`, 8000, { text: 'Bring it back', run: () => changeLibrary((l) => Object.assign(l, before)).then(draw) });
  }
  const rename = (p) => ask('New name', p.name, (name) => { if (!name || allPresets().some((x) => x.name === name)) { actions.toast('That name is taken.'); return null; } if (app.doc.preset === p.name) app.doc.preset = name; place.name = name; wasCalled(p.name, name); actions.timeline?.renamed(p.name, name);
    return changeLibrary((l) => { const x = l.presets.find((y) => y.name === p.name); if (x) x.name = name; l.ui.used = l.ui.used?.map((u) => (u === p.name ? name : u)); l.favourites = l.favourites.map((f) => (f === p.name ? name : f)); for (const k in l.slots) if (l.slots[k] === p.name) l.slots[k] = name; for (const k in l.midi) if (l.midi[k] === `preset:${p.name}`) l.midi[k] = `preset:${name}`; }); });
  /** One question, asked where the options are. */
  function ask(label, value, done, number) {
    const input = h('input', { type: number ? 'number' : 'text', value, maxLength: 40, 'aria-label': label }), form = root.querySelector('.bar'), ok = async () => { await done(input.value.trim()); answered(); actions.refresh(); };
    asking = Object.assign(form, { follow: null });
    form.hidden = false;
    form.replaceChildren(h('label', {}, label, input), button('OK', ok), link('Cancel', answered));
    form.onkeydown = (e) => { if (e.key === 'Enter' && e.target === input) { e.preventDefault(); ok(); } };        // or the same press would also choose the card that has the keyboard next
    input.focus(); input.select();
  }

  function variations() {
    if (!kids) more();
    return kids.map((look, i) => { const { shot, canvas } = pictureOf(look); return card(i ? `${i}` : 'As it was', chosen === i, () => { chosen = i; looks.remember('Variation', { big: true }); looks.apply(look, { fade: 0.4 }); app.edited = true; actions.refresh(); draw(); }, shot, look, canvas); });
  }
  /** Twelve relatives of the look as it is now. */
  function more() {
    const now = { ...looks.compact(), palette: app.doc.palette ? [...app.doc.palette] : undefined, name: app.doc.preset };
    kids = [now, ...looks.relatives(12, far)];
    for (const k of kids) k.name = now.name;
    chosen = 0;
  }

  // ------------------------------------------------------------ the keyboard
  /** Everything is drawn anew after each choice, so the browser knows by itself which card has the keyboard, and which of its buttons. */
  const cards = () => [...root.querySelectorAll('.item')], called = (x) => x.getAttribute('aria-label') ?? x.textContent;
  root.addEventListener('focusin', ({ target }) => { const item = target.closest('.item'); if (item) place = { name: item.dataset.name, i: cards().indexOf(item), at: [...item.querySelectorAll('button')].indexOf(target) }; });
  // Safari does not give a button the keyboard when it is clicked, and the arrows should go on from there.
  root.addEventListener('click', (e) => e.target.closest('.item button')?.focus({ preventScroll: true }), true);
  function toCard() {
    const all = cards(), item = all.find((x) => x.dataset.name === place.name) ?? all[Math.min(place.i, all.length - 1)];
    (item?.querySelectorAll('button')[place.at] ?? item?.querySelector('button') ?? root.querySelector('.kinds [aria-pressed=true]'))?.focus({ preventScroll: true });
  }
  root.addEventListener('keydown', (e) => {
    if (!e.target.matches('input') || (e.key !== 'Escape' && !(e.key === 'ArrowDown' && e.target.closest('.search')))) return;
    e.preventDefault(); e.stopPropagation();                       // out of a field and back to the cards. The next Escape closes.
    if (e.key === 'Escape') answered();
    toCard();
  });

  // ------------------------------------------------------------ drawing
  /** The same again, as it is now. Whoever had the keyboard in here keeps it. A question that is open stays, with what was typed and the caret where it was. */
  function draw(top = false) {
    asking?.follow?.();
    const now = document.activeElement, caret = asking?.contains(now) && [now.selectionStart, now.selectionEnd], had = root.contains(now) && { card: !!now.closest('.item'), tag: now.tagName, name: called(now) };
    paper(top);
    if (!had || !kind) return;
    if (caret) { now.focus({ preventScroll: true }); if (typeof caret[0] === 'number') now.setSelectionRange(...caret); return; }
    const same = !had.card && [...root.querySelectorAll(had.tag)].find((x) => called(x) === had.name);
    if (same) same.focus({ preventScroll: true }); else toCard();
  }
  const answered = () => { asking = null; draw(); };
  function paper(top) {
    if (!kind) return;
    hovering++;
    watcher?.disconnect();
    watcher = new IntersectionObserver((seen) => { for (const s of seen) if (s.isIntersecting) { watcher.unobserve(s.target); fetchPicture(s.target); } }, { root, rootMargin: '80px' });
    const scroll = top === true ? 0 : root.querySelector('.grid')?.scrollTop ?? 0, match = (s) => s.toLowerCase().includes(query.toLowerCase());
    const mine = actions.folders().map((f) => [`folder:${f}`, f]), places = [['all', 'All presets'], ['used', 'Lately used'], ['favourites', 'Favourites'], ['logo', 'For a logo'], ['photo', 'For a photo or video'], ...(mine.length ? [['Your own', mine]] : []), ['Scenes', SCENES.map((s, i) => [`scene:${i}`, s])]];
    let items = [], bar = [], under = [], empty = 'Nothing found.';
    if (kind === 'presets') {
      const { cycle } = looks;
      items = choose(allPresets(), { where, energy, favourites: library.favourites, used: late }).filter((p) => match(p.name) || match(SCENES[p.params.scene ?? 0])).map(presetCard);
      if (where === 'favourites') empty = 'Star a preset to keep it here.'; else if (where === 'used' && !query) empty = 'The presets you use appear here.';
      const every = cycle.every !== 'off' && EVERY.find(([v]) => v === cycle.every)[1];
      bar = [h('label', {}, 'Show', choice('Show', places, where, (v) => { where = v; late = [...(library.ui.used ?? [])]; draw(true); })), choice('How much happens', ENERGIES, energy, (v) => { energy = v; draw(true); }), link('Save this look…', save), link('Copy a link', () => actions.share(), { title: 'Shows this look, moving, in any browser' }),
        link('More', () => { rest = !rest; draw(); }, { className: 'link more', 'aria-expanded': rest, 'aria-controls': 'looksmore' }), !rest && every && h('span', {}, every === EVERY[1][1] ? 'Changes with the music.' : `Changes every ${every}.`)];
      under = rest ? [h('label', {}, 'Change by itself', choice('Change by itself', EVERY, cycle.every, (v) => { looks.setCycle({ every: v }); draw(); })),
        cycle.every !== 'off' && h('label', {}, 'from', choice('What it plays', [['presets', 'All presets'], ['scenes', 'All scenes'], ['favourites', 'Favourites'], ...mine], cycle.what, (v) => looks.setCycle({ what: v }))),
        h('label', {}, 'Glide', choice('Glide between presets', [[0, 'Off'], [250, '¼ s'], [1000, '1 s'], [3000, '3 s'], [8000, '8 s']], app.doc.morph ?? 0, (v) => { app.doc.morph = Number(v); actions.save(); })),
        link('Open file…', () => send('loadPreset')), link('Save to file…', actions.presetFile),
        library.hidden.length > 0 && link('Bring back hidden presets', () => changeLibrary((l) => { l.hidden = []; }).then(draw))] : [];
    } else if (kind === 'variations') {
      items = variations();
      bar = [h('span', {}, 'Click one to use it.'), h('label', {}, 'Distance', segmented('Distance', [[0.18, 'Close'], [0.4, 'Medium'], [0.85, 'Far']], () => far, (v) => { far = v; more(); draw(true); })), button(chosen > 0 ? 'More like the chosen one' : 'Show others', () => { more(); draw(true); })];
    } else if (galleries[kind]) {
      items = gallery();
      const over = galleries[kind][parts[kind]][0] === 'whole';
      bar = kind === 'filters' ? [h('span', {}, 'A filter colours the whole picture, logo and words included.'), values.filter > 0 && link('Set its amount', () => actions.reveal('filterAmount'))] : [h('div.segmented', { role: 'group', 'aria-label': 'Which effect' }, ...galleries[kind].map(([, label], i) => h('button', { type: 'button', 'aria-pressed': i === parts[kind], onclick: () => { parts[kind] = i; draw(true); } }, label))),
        h('span', {}, kind === 'logo' ? 'Pick one of each. They work in every scene.' : over ? 'Lies over the scene and the logo. Words and extra pictures stay clear.' : !actions.showsPicture() ? 'Brings up your photo or video. To keep this scene, use “Over everything”.' : actions.hasPicture() ? 'Pick one, or one of each.' : 'Shown on your logo until you drop a photo or video.')];
    } else if (kind === 'scenes') {
      const first = SCENES.map((_, i) => actions.factory.findIndex((p) => p.params.scene === i));
      items = SCENES.map((s, i) => { if (!match(s)) return null; const look = { ...actions.factory[first[i]], factory: first[i] }, { shot, canvas } = pictureOf(look, cell(first[i])), el = card(s, i === Math.round(values.scene), () => { actions.goScene(i); draw(); }, shot, look, canvas); el.oncontextmenu = (e) => actions.menu(e, `scene:${i}`); return el; }).filter(Boolean);
    } else {
      items = [{ name: 'Logo colours', colours: actions.logoPalette(), own: true }, ...PALETTES].filter((p) => match(p.name)).map((p) => card(p.name, JSON.stringify(actions.palette()) === JSON.stringify(p.colours), () => { actions.setPalette(p.own ? null : p.colours); draw(); }, h('i.picture.strip', {}, ...p.colours.map((c) => h('b', { style: `background:${c}` })))));
    }
    const search = h('input', { type: 'text', value: query, placeholder: 'Search', 'aria-label': 'Search', oninput() { query = this.value; asking = null; draw(); const s = root.querySelector('.search input'); s.focus(); s.setSelectionRange(99, 99); } });
    root.replaceChildren(h('i.grip', { title: 'Drag for more or less room. Double-click for all of it.' }), h('header', {}, h('div.kinds', { role: 'group', 'aria-label': 'What to browse' }, ...Object.entries(NAMES).map(([k, n]) => h('button', { type: 'button', 'aria-pressed': k === kind, onclick: () => open(k) }, n))),
      kind !== 'variations' && h('label.search', {}, icon('find'), search), iconButton('close', 'Close (Esc)', close)),
    asking ?? h('div.bar', { hidden: !bar.length }, ...bar.filter(Boolean)), h('div.bar.under', { id: 'looksmore', hidden: !under.length }, ...under.filter(Boolean)), h('div.grid', { onkeydown: walk }, ...(items.length ? items : [h('p.note', {}, empty)])));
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
    const there = asking && root.querySelector('[aria-label="Preset name"]');
    if (there) return there.focus();
    if (!kind) open('presets');
    const own = ownPreset(app.doc.preset), name = h('input', { type: 'text', value: own?.name ?? '', placeholder: 'Name', 'aria-label': 'Preset name', maxLength: 40 }), folder = h('input', { type: 'text', value: own?.folder ?? '', placeholder: 'Folder (optional)', 'aria-label': 'Folder', maxLength: 30 });
    // The folder that a preset of this name has is there to see, and to change. What the form says is what is saved.
    let busy = false, chose = false, typed = false, from = app.doc.preset;
    folder.oninput = () => { chose = true; };
    name.oninput = () => { typed = true; if (!chose) folder.value = ownPreset(name.value.trim())?.folder ?? ''; };
    const keep = async () => {
      if (!name.value.trim()) return name.focus();
      if (busy) return;                                     // Enter twice would replace the preset with itself
      busy = true;
      if (!await actions.savePreset(name.value.trim(), folder.value.trim())) { busy = false; name.focus(); name.select(); return; }
      where = 'all'; place = { ...place, name: name.value.trim(), at: 0 }; answered();
    };
    const form = root.querySelector('.bar');
    // Another preset was loaded meanwhile: a name that nobody typed has to be that one's, or this look would replace the wrong one.
    asking = Object.assign(form, { follow() { if (typed || from === app.doc.preset) return; from = app.doc.preset; name.value = ownPreset(from)?.name ?? ''; if (!chose) folder.value = ownPreset(from)?.folder ?? ''; } });
    form.hidden = false;
    form.replaceChildren(name, folder, button('Save', keep), link('Cancel', answered));
    form.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); keep(); } };
    name.focus();
  }

  const open = (next) => {
    // A number behind the name says which of its lists. Without a photo on the picture, the effects that go over any scene come first.
    if (/[23]$/.test(next)) { parts[next.slice(0, -1)] = Number(next.at(-1)) - 1; next = next.slice(0, -1); } else if (next in parts && kind !== next) parts[next] = next === 'effects' && !actions.showsPicture() ? 2 : 0;
    if (kind !== next) { query = ''; if (next === 'variations') kids = null; }
    asking = null;
    const outside = !root.contains(document.activeElement);
    if (outside) giveBack = keyboard();
    late = [...(library.ui.used ?? [])];
    kind = next; root.hidden = false; size(); draw(true);
    if (!outside) return;
    // The keyboard goes to what is chosen now, or to the first card.
    const all = cards(), i = Math.max(0, all.findIndex((x) => x.dataset.on === 'true'));
    place = { name: all[i]?.dataset.name, i, at: 0 };
    toCard();
    all[i]?.scrollIntoView({ block: 'nearest' });
  };
  function close() {
    if (!kind) return;
    const inside = root.contains(document.activeElement) || document.activeElement === document.body;
    kind = ''; asking = null; root.hidden = true; actions.miniature.stop(); watcher?.disconnect();
    if (inside) giveBack?.();                               // somebody who works in the panel meanwhile stays there
  }
  /** Opens the presets with everything that is there, and points at one of the things under More. */
  function unfold(label) { rest = true; asking = null; if (kind !== 'presets') open('presets'); else draw(); [...root.querySelectorAll('.under select, .under button')].find((x) => called(x) === label)?.focus(); }
  return { open, close, draw, save, unfold, get isOpen() { return !!kind; }, get asking() { return !!asking; }, toggle(next) { if (kind && kind === next.replace(/[23]$/, '')) close(); else open(next); } };
}
