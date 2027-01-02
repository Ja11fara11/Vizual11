import { test } from 'node:test';
import assert from 'node:assert/strict';

// The browser's side of playing a song, as far as Song needs it. A file tells how it behaves.
const files = new Map(), players = [], linked = new Set();
globalThis.URL = Object.assign(class extends URL {}, { createObjectURL: (file) => { const url = `blob:${files.size}`; files.set(url, file); return url; }, revokeObjectURL: (url) => files.delete(url) });
globalThis.Audio = class {
  constructor() { this.paused = true; players.push(this); }
  async play() { const { fails, ms = 1 } = files.get(this.src) ?? {}; await new Promise((ok) => { setTimeout(ok, ms); }); if (fails) throw Object.assign(new Error('no'), { name: fails }); this.paused = false; }
  pause() { this.paused = true; }
  load() {}
  removeAttribute() {}
};
globalThis.AudioContext = class {
  createAnalyser() { return { frequencyBinCount: 8, connect() {} }; }
  createMediaElementSource(player) { return { connect() { linked.add(player); }, disconnect() { linked.delete(player); } }; }
  resume() { return new Promise(() => {}); }               // as in a page that nobody has clicked yet
};
const { Song } = await import('../../ui/site/song.js');
const heard = () => players.filter((p) => !p.paused && linked.has(p)).map((p) => files.get(p.src).name);

test('a song goes on until the next one really plays, and nothing is left behind', async () => {
  const song = new Song();
  await song.load({ name: 'one' });
  await assert.rejects(song.load({ name: 'broken', fails: 'NotSupportedError' }));
  assert.deepEqual([heard(), files.size], [['one'], 1]);
  await song.load({ name: 'two' });
  assert.deepEqual([heard(), files.size], [['two'], 1]);
  song.stop();
  assert.deepEqual([heard(), files.size], [[], 0]);
});

test('a song that loads slowly does not take the place of one chosen after it', async () => {
  const song = new Song();
  let last = 0;
  const choose = (file) => { const turn = ++last; return song.load(file, () => turn === last); };
  assert.deepEqual(await Promise.all([choose({ name: 'slow', ms: 30 }), choose({ name: 'quick' })]), [false, true]);
  assert.deepEqual([heard(), files.size], [['quick'], 1]);
  song.stop();
});

test('a song that only waits for a click is kept, and waits', async () => {
  const song = new Song();
  assert.equal(await song.load({ name: 'shy', fails: 'NotAllowedError' }), true);
  assert.ok(song.waits);
  song.stop();
});
