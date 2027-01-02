import { PARTS, audio, hearPart } from './audio.js';
import { api, uploadMedia } from './bridge.js';
import { unusable } from './files.js';
import { share } from './jobs.js';
import { linesOf } from './text.js';
import { byId, defaultMod, toUnit, values } from './params.js';
import { logoIn, showsWell } from './scenes/index.js';

const SCENE = new Set(['shape', 'detail', 'intensity', 'symmetry', 'camera']);
const NAMES = [/kick|bass.?drum|\bbd\b/i, /snare|clap|rim|\bsd\b/i, /hat|cymbal|ride|crash|\bhh\b/i, /perc|drum|tom|conga|bongo|shaker/i, /bass|sub|808/i, /vo[cx]|voice|acap|sing|rap/i, /lead|synth|melod|guitar|piano|keys|arp|acid/i, /pad|atmo|string|chord|ambien|fx|other/i];
/** What a recording is, from its file name: an index into PARTS, or -1. */
export const guess = (name) => { const words = name.replace(/\.\w+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' '); return NAMES.findIndex((r) => r.test(words)); };

/** Instruments heard on their own: the separate tracks of a song, which are never played, or tracks of a DAW where another Vizual11 listens.
    What each one does moves things, live and in finished videos. */
export function createStems(app, { toast, remember, changed, free }) {
  const curves = new Map(), key = (s) => `${s.id} ${s.part}`, song = () => app.track.name, list = () => (song() && app.doc.stems?.[song()]) || [];

  function curve(stem) {
    const k = key(stem);
    if (!curves.has(k)) {
      const entry = { ready: null, curve: null };
      entry.ready = api(`part?id=${encodeURIComponent(stem.id)}&part=${stem.part}`).then((r) => r.arrayBuffer()).then((b) => {
        const [rate, steps] = new Float32Array(b, 0, 2), bytes = new Uint8Array(b, 8), hits = new Uint32Array(steps);
        for (let i = 0, n = 0; i < steps; i++) hits[i] = n += bytes[steps + i];
        entry.curve = { rate, steps, level: bytes.subarray(0, steps), hits };
      });
      entry.ready.catch(() => { setTimeout(() => curves.delete(k), 5000); });
      curves.set(k, entry);
    }
    return curves.get(k);
  }

  const stems = {
    list,
    /** Everything there is to hear at this moment of the song. A loop that comes round counts its hits on: `from` is where it begins, `to` where it ends. */
    hear(t, { silent = false, from, to } = {}) {
      const parts = new Map(), at = (c, time) => Math.min(c.steps - 1, Math.max(0, Math.floor(time * c.rate)));
      for (const s of list()) {
        const { curve: c } = curve(s);
        if (!c) continue;
        const i = at(c, t), known = parts.get(s.part) ?? [0, 0], turn = from === undefined ? 0 : c.hits[at(c, from)] - c.hits[at(c, to)];
        parts.set(s.part, [Math.max(known[0], silent ? 0 : c.level[i] / 255), known[1] + c.hits[i] + turn]);
      }
      for (const [part, [level, hits]] of parts) hearPart(part, level, hits);
    },
    /** A video must not begin before everything has been listened to. */
    ready: () => Promise.allSettled(list().map((s) => curve(s).ready)),
    async add(files) {
      const mine = song(), failed = [], odd = [];
      if (!mine) return toast('Open the song first, then add its stems.');
      toast(`Listening to ${files.length > 1 ? `${files.length} stems` : files[0].name}…`, 60000);
      const found = [];
      for (const f of files) {
        try {
          const stem = { id: await uploadMedia(f), name: f.name, part: guess(f.name) };
          if (stem.part < 0) { const used = [...list(), ...found].map((s) => s.part); stem.part = Math.max(0, [6, 7, 3, 5, 4, 2, 1, 0].find((i) => !used.includes(i)) ?? 6); }
          const entry = curve(stem);
          await entry.ready;
          if (Math.abs(entry.curve.steps / entry.curve.rate - app.track.length) > 3) odd.push(f.name);
          found.push(stem);
        } catch { failed.push(f.name); }
      }
      await free();
      if (song() !== mine) return;
      if (found.length) {
        remember('Stems');
        const kept = list().filter((s) => !found.some((x) => x.name === s.name));
        (app.doc.stems ??= {})[mine] = [...kept, ...found];
        changed();
      }
      toast(failed.length ? unusable(failed.join(', '), 'song').message : odd.length ? `${odd.join(', ')}: not as long as the song. Stems have to begin where the song begins.` : !app.doc.instruments.on ? `${found.map((s) => PARTS[s.part]).join(', ')}: ready to move any control, under “Part”.` : found.length > 1 ? `${found.length} stems added. Each one moves something of its own now.` : `${PARTS[found[0].part]} added. It moves something of its own now.`, 8000);
    },
    set(i, part) { remember('Stems'); app.doc.stems[song()] = list().map((s, n) => (n === i ? { ...s, part } : s)); changed(); },
    remove(i) { remember('Stems'); const rest = list().filter((_, n) => n !== i); if (rest.length) app.doc.stems[song()] = rest; else delete app.doc.stems[song()]; changed(); },
    /** Who plays now: { part, stem, i }, or only { part } for a track of a DAW. */
    playing() { const own = list(); return [...own.map((stem, i) => ({ part: stem.part, stem, i })), ...PARTS.flatMap((_, part) => ((audio.heard >> part) & 1 && !own.some((s) => s.part === part) ? [{ part }] : []))]; },
    /** Instruments that can be picked now, whoever plays them. */
    names: (also) => PARTS.map((name, i) => [i, name]).filter(([i]) => (audio.heard >> i) & 1 || i === also || list().some((s) => s.part === i)),
    /** What the instruments move by themselves, by control. A movement of your own always comes first. */
    given() {
      const { on, turn } = app.doc.instruments, own = app.doc.mods, here = list().reduce((bits, s) => bits | (1 << s.part), audio.heard);
      if (!on || !here) return {};
      const shows = (id) => (SCENE.has(id) ? showsWell(values, id) : id.startsWith('logo') ? values.logoOpacity > 0 && !!logoIn(values) : id !== 'textSize' || (!!app.doc.text.on && linesOf(app.doc.text).some(Boolean)));
      const all = share({ shows, taken: (id) => !!own[id], turn }), full = (id, { by, amount }) => by === 'level' && amount > 0 && toUnit(byId[id], values[id]) + amount > 1 && toUnit(byId[id], values[id]) > 0.5;       // no room above: go down instead
      return Object.fromEntries(Object.entries(all).filter(([, m]) => (here >> m.part) & 1).map(([id, m]) => [id, { ...defaultMod(), ...m, amount: full(id, m) ? -m.amount : m.amount }]));
    },
    /** Everything that moves now. */
    mods: () => (audio.heard || list().length ? { ...stems.given(), ...app.doc.mods } : app.doc.mods),
    /** The controls one instrument moves. */
    moves: (part) => Object.entries(stems.mods()).filter(([, m]) => m.source === 'part' && (m.part ?? 0) === part).map(([id]) => id),
  };
  return stems;
}
