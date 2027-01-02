import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromLink, hasLink, toLink } from '../../ui/src/share.js';

const defs = [{ id: 'scene', type: 'choice', min: 0, max: 14 }, { id: 'bloom', type: 'float', min: 0, max: 2, mod: true }, { id: 'mirror', type: 'int', min: 0, max: 16 }];
const look = { name: 'Slow Orbit', params: { scene: 6, bloom: 0.75 }, mods: { bloom: { source: 'kick', amount: 0.5 } }, palette: ['#112233', '#445566', '#778899', '#aabbcc', '#ddeeff'] };
const pack = async (value) => { const all = new Uint8Array(await new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); return `x#look=${Buffer.from(all).toString('base64url')}`; };

test('a look survives the trip, also inside a message', async () => {
  const link = await toLink(look);
  assert.ok(link.length < 400, `${link.length} characters`);
  assert.ok(hasLink(link));
  assert.deepEqual(await fromLink(`look at this ${link} !`, defs), look);
});
test('what a link holds is never trusted', async () => {
  const got = await fromLink(await pack([1, 'x'.repeat(500), { scene: 99, bloom: 'loud', mirror: 2.6, evil: 1, __proto__: { a: 1 } }, { bloom: { source: 'kick', deep: { a: 1 }, long: 'y'.repeat(99), low: 5 }, scene: { source: 'kick' }, evil: {} }, ['#112233', 'url(x)', '#0', 1, null]]), defs);
  assert.equal(got.name.length, 60);
  assert.deepEqual(got.params, { scene: 14, mirror: 3 });
  assert.deepEqual(got.mods, { bloom: { source: 'kick', low: 5 } });
  assert.equal(got.palette, null);
});
test('a hostile movement is held to what there is', async () => {
  const mods = { bloom: { source: 'range', low: 0, high: 5e5, amount: -900, attack: -1, release: 0, beats: 0, part: 1e9, by: 'evil', shape: 'constructor', extra: 1 } }, { mods: got } = await fromLink(await pack([1, 'x', {}, mods, null]), defs);
  assert.deepEqual(got, { bloom: { source: 'range', low: 0, high: 63, amount: -1, attack: 0, release: 1, beats: 0.03125, part: 7 } });
  assert.deepEqual((await fromLink(await pack([1, 'x', {}, { bloom: { source: 'evil', low: '5', high: null } }, null]), defs)).mods, { bloom: {} });
});
test('broken, strange and oversized links are no looks', async () => {
  for (const text of ['', null, 'https://example.com', '#look=short', '#look=AAAAAAAAAAAA', await pack([2, 'later']), await pack({ a: 1 }), await pack([1, 'big', { a: 'z'.repeat(5e6) }])]) assert.equal(await fromLink(text, defs), null);
});
