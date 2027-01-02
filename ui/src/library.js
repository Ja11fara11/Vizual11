import { api } from './bridge.js';
import { PRESETS } from './presets.js';

const empty = () => ({ version: 1, presets: [], favourites: [], hidden: [], slots: {}, midi: {}, ui: {} });
/** Everything that belongs to the person rather than the project. One file, shared by the app and all plugins. */
export const library = empty();

export async function readLibrary() {
  try { Object.assign(library, empty(), JSON.parse(await (await api('library')).text()) ?? {}); } catch { /* first run */ }
}
let turn = Promise.resolve();
/** One change after the other, and each in the newest file, so that neither two open windows nor two quick clicks undo each other's work. */
export function changeLibrary(change) {
  const mine = turn.then(async () => {
    await readLibrary();
    change(library);
    await api('library', JSON.stringify(library));
  });
  turn = mine.catch(() => {});
  return mine;
}

/** One of the person's own. */
export const ownPreset = (name) => library.presets.find((p) => p.name === name);
/** Comes with Vizual11, and nobody has one of their own under this name. */
export const isFactory = (name) => PRESETS.some((p) => p.name === name) && !ownPreset(name);
/** Puts a look of one's own under its name, exactly as it is given. Comes back with the one that had the name before, if there was one, so that it can be brought back. */
export async function keepPreset(look) {
  let old;
  await changeLibrary((l) => {
    old = l.presets.find((p) => p.name === look.name);
    if (PRESETS.some((p) => p.name === look.name)) l.hidden = [...new Set([...l.hidden, look.name])];        // out of a backup, say: then only one of the two shows
    l.presets = [...l.presets.filter((p) => p !== old), look].sort((a, b) => a.name.localeCompare(b.name));
  });
  return old;
}

const factory = PRESETS.map((p, i) => ({ ...p, factory: i, folder: 'Vizual11' }));
export const allPresets = () => [...library.presets, ...factory.filter((p) => !library.hidden.includes(p.name))];
let noting = 0;
/** What was used last, newest first. Written down a moment later, because people leaf through presets quickly. */
export function noteUsed(name) {
  if (!name) return;
  const list = (library.ui.used = [name, ...(library.ui.used ?? []).filter((n) => n !== name)].slice(0, 30));
  clearTimeout(noting);
  noting = setTimeout(() => { changeLibrary((l) => { l.ui.used = [...new Set([...list, ...(l.ui.used ?? [])])].slice(0, 30); }).catch(() => {}); }, 1500);
  noting?.unref?.();
}
/** Names that looks had since the app was started, so that undo still finds them. */
const formerly = new Map();
export const wasCalled = (name, look) => { formerly.set(name, look); };
/** The look a part of a song goes by, also if it is hidden, or had this name before. */
export function lookNamed(name) { const old = formerly.get(name); return ownPreset(name) ?? factory.find((p) => p.name === name) ?? (typeof old === 'string' ? ownPreset(old) : old); }
export const findPreset = (name) => allPresets().find((p) => p.name === name);
export const folders = () => [...new Set(library.presets.map((p) => p.folder || 'My presets'))].sort();
export const presetInSlot = (n) => findPreset(library.slots[n]);
export const slotOf = (name) => Object.keys(library.slots).find((n) => library.slots[n] === name);
