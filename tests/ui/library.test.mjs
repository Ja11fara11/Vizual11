import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { close, load } from './page.mjs';

/** The app's side of it: one file, a few milliseconds away. */
let file = 'null', asked = 0, ui;
async function answer(url, { method, body }) {
  const text = file;
  if (method === 'POST') file = body;
  await new Promise((ok) => { setTimeout(ok, 2 + (asked++ * 7) % 11); });
  return { ok: true, text: async () => text };
}

before(async () => {
  globalThis.__JUCE__ = { backend: { emitEvent() {}, addEventListener() {} } };
  ui = await load('library');
  globalThis.fetch = answer;
});
after(close);

test('changes of the presets file that come at the same moment are all kept', async () => {
  const { changeLibrary, library, readLibrary } = ui;
  await Promise.all([
    changeLibrary((l) => { l.presets.push({ name: 'Mine', params: {} }); }),
    changeLibrary((l) => { l.favourites.push('Mine'); }),
    changeLibrary(() => { throw new Error('this one goes wrong'); }).catch(() => {}),
    changeLibrary((l) => { l.slots[3] = 'Mine'; }),
  ]);
  await readLibrary();
  assert.deepEqual([library.presets.map((p) => p.name), library.favourites, library.slots], [['Mine'], ['Mine'], { 3: 'Mine' }]);
});

test('a look saved under a taken name comes back with the one it replaced, which can be put back', async () => {
  const { isFactory, keepPreset, library } = ui, scene = () => library.presets.filter((p) => p.name === 'Twice').map((p) => [p.params.scene, p.folder]);
  assert.equal(await keepPreset({ name: 'Twice', params: { scene: 1 }, folder: '' }), undefined);
  const old = await keepPreset({ name: 'Twice', params: { scene: 2 }, folder: 'Live' });
  assert.deepEqual([old.params.scene, scene()], [1, [[2, 'Live']]]);
  await keepPreset(old);
  assert.deepEqual(scene(), [[1, '']], 'also out of the folder that the other one was in');
  assert.deepEqual([isFactory('Stained Glass'), isFactory('Twice')], [true, false]);
});
