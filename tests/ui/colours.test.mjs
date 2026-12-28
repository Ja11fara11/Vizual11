import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPalette } from '../../ui/src/colours.js';

/** Pixels of a logo that has these colours in equal shares, and is half see-through. */
const logo = (...colours) => Uint8ClampedArray.from({ length: 4 * 400 }, (_, i) => { const n = i >> 2, c = colours[(n >> 1) % colours.length]; return n % 2 ? 0 : i % 4 === 3 ? 255 : parseInt(c.slice(1 + 2 * (i % 4), 3 + 2 * (i % 4)), 16); });
const light = (c) => (0.2126 * parseInt(c.slice(1, 3), 16) + 0.7152 * parseInt(c.slice(3, 5), 16) + 0.0722 * parseInt(c.slice(5, 7), 16)) / 255;

test('a white, off-white or black logo gets colours that flatter it', () => {
  for (const c of ['#ffffff', '#f2f2ee', '#0a0a0a', '#8d8a86']) assert.deepEqual(extractPalette(logo(c)), ['#f4f2ee', '#ff5a36', '#3ec7c2', '#ffc24b', '#7a5cff']);
});

test('a logo in one colour keeps it and gets lights and shadows', () => {
  for (const c of ['#f2d13d', '#e03e1a', '#2244cc', '#1a1c5e', '#22aa55', '#e65fb4']) {
    const got = extractPalette(logo(c));
    assert.equal(got[0], c);
    assert.equal(new Set(got).size, 5);
    assert.ok(got.every((x) => /^#[\da-f]{6}$/.test(x)));
    assert.ok(light(got[3]) > 0.75, `${c}: ${got[3]} is light`);
    assert.ok(light(got[4]) < 0.15 && light(got[1]) < 0.4, `${c}: ${got[1]} and ${got[4]} are dark`);
  }
});

test('every colour of a logo is kept', () => {
  const two = extractPalette(logo('#e03e1a', '#22aa88'));
  assert.deepEqual(two.slice(0, 2).sort(), ['#22aa88', '#e03e1a']);
  assert.equal(two.length, 5);
  const five = ['#e03e1a', '#22aa88', '#2244cc', '#f2d13d', '#aa22aa'];
  assert.deepEqual(extractPalette(Uint8ClampedArray.from(five.flatMap((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(255)))).sort(), [...five].sort());
});

test('one colour beside white stays the only one', () => {
  const got = extractPalette(logo('#f2f2ee', '#e03e1a')), hue = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(r, g, b) - Math.min(r, g, b) < 26 ? null : r > g && g > b; };
  assert.equal(got.length, 5);
  assert.ok(got.every((c) => hue(c) === null || hue(c) === true));
});
