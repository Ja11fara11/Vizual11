import assert from 'node:assert/strict';
import test from 'node:test';
import { share } from '../../ui/src/jobs.js';

const scenes = [['symmetry', 'intensity', 'camera', 'speed'], ['intensity', 'camera', 'speed'], ['intensity', 'camera', 'speed', 'shape', 'detail'], ['intensity', 'speed', 'shape', 'detail'], ['intensity', 'shape', 'detail'], ['speed']];
const parts = (given) => Object.values(given).map((m) => m.part).sort();

test('every instrument moves something of its own, in every scene and however it is shared out', () => {
  for (const uses of scenes) for (const logo of [true, false]) for (const words of [true, false]) for (let turn = 0; turn < 6; turn++) {
    const given = share({ uses, logo, words, turn, taken: () => false });
    assert.deepEqual(parts(given), [0, 1, 2, 3, 4, 5, 6, 7]);
    for (const id in given) assert.ok(!['shape', 'detail', 'intensity', 'symmetry', 'camera'].includes(id) || uses.includes(id), `${id} does nothing in this scene`);
    if (!logo) assert.ok(!Object.keys(given).some((id) => id.startsWith('logo')));
    if (!words) assert.ok(!given.textSize);
  }
});

test('what moves already is left alone', () => {
  const taken = new Set(['punch', 'bloom', 'shape', 'hue']);
  for (const uses of scenes) for (let turn = 0; turn < 6; turn++) {
    const given = share({ uses, logo: true, words: true, turn, taken: (id) => taken.has(id) });
    assert.ok(!Object.keys(given).some((id) => taken.has(id)));
    assert.deepEqual(parts(given), [0, 1, 2, 3, 4, 5, 6, 7]);
  }
});

test('sharing out again gives most instruments something else', () => {
  const what = (turn) => share({ uses: scenes[2], logo: true, words: true, turn, taken: () => false });
  const byPart = (given) => Object.fromEntries(Object.entries(given).map(([id, m]) => [m.part, id]));
  const a = byPart(what(0)), b = byPart(what(1));
  assert.ok(Object.keys(a).filter((p) => a[p] !== b[p]).length >= 6);
});
