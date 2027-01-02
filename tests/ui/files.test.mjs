import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivals, explain, isAudio, meantAs, together, told, unusable } from '../../ui/src/files.js';

test('a file that cannot be used is named, with what is wrong and what works', () => {
  assert.equal(unusable('IMG_2041.HEIC', meantAs('IMG_2041.HEIC')).message, 'IMG_2041.HEIC can’t be read. Use JPG, PNG or WebP.');
  assert.equal(unusable('cube.blend', meantAs('cube.blend')).message, 'cube.blend can’t be read. Use GLB, OBJ, STL, FBX or PLY.');
  assert.match(unusable('stuff.zip', meantAs('stuff.zip')).message, /^stuff\.zip can’t be used\. Drop a logo \(PNG, SVG\)/);
});

test('words made for the person stay, those of the browser do not', () => {
  const ours = told('This one says it all.');
  assert.equal(explain(ours, 'a.png', 'logo'), ours);
  assert.equal(explain(new Error('EncodingError: 0x80'), 'a.png', 'logo').message, 'a.png can’t be read. Use PNG or SVG.');
  assert.equal(explain(undefined, 'a.mp3', 'song', 'can’t be played').message, 'a.mp3 can’t be played. Use WAV, MP3 or FLAC.');
});

test('several useless files are named together, shortly, and one alone as always', () => {
  const no = (...names) => together(names.map((n) => unusable(n, meantAs(n) ?? { jpg: 'photo', glb: 'model', ttf: 'font' }[n.split('.')[1]])));
  assert.equal(together([]), '');
  assert.equal(no('a.HEIC'), 'a.HEIC can’t be read. Use JPG, PNG or WebP.');
  assert.equal(no('a.HEIC', 'b.jpg'), 'a.HEIC and b.jpg can’t be used. Use JPG, PNG or WebP.');
  assert.equal(no('b.jpg', 'c.glb', 'd.zip'), 'b.jpg, c.glb and d.zip can’t be used. Photos: JPG, PNG or WebP. Models: GLB, OBJ, STL, FBX or PLY.');
  assert.match(no('1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg'), /^1\.jpg, 2\.jpg, 3\.jpg and 2 more can’t/);
  assert.equal(together([unusable('a.jpg', 'photo'), told('b.mp4 is over 4 GB.')]), 'a.jpg can’t be read. Use JPG, PNG or WebP. b.mp4 is over 4 GB.');
});

test('songs are known by type or by name', () => {
  assert.ok(isAudio({ type: 'audio/mpeg', name: 'x' }) && isAudio({ type: '', name: 'Song.FLAC' }));
  assert.ok(!isAudio({ type: 'image/png', name: 'song.png' }) && !isAudio({ type: 'video/mp4', name: 'a.mp4' }));
});

test('of two files of a kind the last one chosen counts, and kinds do not disturb each other', () => {
  const newest = arrivals(), first = newest('logo'), song = newest('song'), second = newest('logo');
  assert.deepEqual([first(), second(), song()], [false, true, true]);
});
