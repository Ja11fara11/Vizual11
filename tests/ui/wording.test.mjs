import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES, WRAPS, byRule, graphemes, pieces, shortened, styleOf, tooLong, wrap } from '../../ui/src/wording.js';
import { parseLines, setTime, untimedFrom, withoutTimes } from '../../ui/src/lyrics.js';

const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}', thumb = '\u{1F44D}\u{1F3FD}', flag = '\u{1F1EC}\u{1F1EA}';

test('a letter is what people count as one, with and without help from the browser', () => {
  for (const cut of [graphemes, byRule]) {
    assert.deepEqual(cut(`a${family}${flag}${flag}${thumb}e\u0301!`), ['a', family, flag, flag, thumb, 'e\u0301', '!'], cut.name);
    assert.equal(cut('Slow Orbit').join('|'), 'S|l|o|w| |O|r|b|i|t');
    assert.equal(cut('ნელი 123').join(''), 'ნელი 123');
  }
});
test('scripts whose letters hold hands stay whole words, and the others can come apart', () => {
  assert.deepEqual(pieces('مرحبا بالعالم'), { list: ['مرحبا ', 'بالعالم'], right: true });
  assert.deepEqual(pieces('नमस्ते दुनिया').list, ['नमस्ते ', 'दुनिया']);
  assert.deepEqual(pieces('שלום DJ').list.length, 1, 'two directions in one row are left to the browser');
  assert.deepEqual([pieces('Orbit').list.length, pieces('Orbit').right], [5, false]);
});
test('long lines break into as few, as even rows as they need', () => {
  const wide = (s) => s.length * 10, line = 'We were dancing in the middle of the night until the morning came';
  assert.deepEqual(wrap(line, 1, wide, 200), [line]);
  assert.deepEqual(wrap('Short', 4, wide, 200), ['Short']);
  const two = wrap(line, 2, wide, 200), three = wrap(line, 3, wide, 200);
  assert.deepEqual([two.length, three.length], [2, 3]);
  for (const rows of [two, three]) { assert.equal(rows.join(' '), line); const w = rows.map((r) => r.length); assert.ok(Math.max(...w) - Math.min(...w) < 12, rows.join(' / ')); }
  assert.equal(wrap(line, 4, wide, 340).length, 2, 'no more rows than it takes');
  assert.deepEqual(wrap('Donaudampfschifffahrtsgesellschaft', 3, wide, 100), ['Donaudampfschifffahrtsgesellschaft'], 'one word stays one word');
  assert.equal(wrap('夜空中最亮的星能否听清', 2, wide, 60).length, 2, 'scripts without spaces break between their signs');
});
test('words are shortened only where they are drawn', () => {
  const long = 'la '.repeat(30).trim();
  assert.equal(long.length, 89);
  assert.equal(parseLines(long)[0].text, long);
  const timed = setTime(`One\n${long} x`, 1, 12);
  assert.equal(timed, `One\n[00:12.00] ${long} x`);
  assert.equal(setTime(timed, 1, 13.5), `One\n[00:13.50] ${long} x`, 'dragging a mark keeps every word');
  assert.equal(untimedFrom(timed, 0), `One\n${long} x`);
  assert.equal(withoutTimes(timed), `One\n${long} x`);
  assert.ok(shortened(long).length <= 64 && shortened(long, 3) === long);
  assert.equal(graphemes(shortened(family.repeat(80))).length, 64);
});
test('a style or a number of rows that this version does not know is the plain one', () => {
  assert.deepEqual([styleOf(0), styleOf(77)], [{}, {}]);
  assert.ok(styleOf(STYLES.indexOf('Capitals, box')).caps && styleOf(STYLES.indexOf('Typewriter')).typed);
  assert.equal(WRAPS.length, 4);
});
test('it is known when a line has more than its rows show', () => {
  const long = 'la '.repeat(30).trim();
  assert.deepEqual([tooLong('Slow Orbit'), tooLong(long), tooLong(long, 2), tooLong('la '.repeat(120).trim(), 4)], [false, true, false, true]);
});
