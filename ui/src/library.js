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

const factory = PRESETS.map((p, i) => ({ ...p, factory: i, folder: 'Vizual11' }));
export const allPresets = () => [...library.presets, ...factory.filter((p) => !library.hidden.includes(p.name))];
export const findPreset = (name) => allPresets().find((p) => p.name === name);
export const folders = () => [...new Set(library.presets.map((p) => p.folder || 'My presets'))].sort();
export const presetInSlot = (n) => findPreset(library.slots[n]);
export const slotOf = (name) => Object.keys(library.slots).find((n) => library.slots[n] === name);
