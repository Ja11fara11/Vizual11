/** How words are taken apart and laid out: letters as people count them, scripts whose letters belong together, and lines that break into rows. */
// The numbers are saved in projects: new ones go at the end.
export const STYLES = ['Plain', 'Shadow', 'Outline', 'Hollow', 'Box', 'Capitals', 'Capitals, shadow', 'Capitals, outline', 'Capitals, box', 'Typewriter'];
export const WRAPS = ['One row', 'Up to 2 rows', 'Up to 3 rows', 'Up to 4 rows'];
/** What a style does. `edge`: 1 shadow, 2 outline, 3 hollow. */
const WHAT = [{}, { edge: 1 }, { edge: 2 }, { edge: 3 }, { box: true }, { caps: true }, { caps: true, edge: 1 }, { caps: true, edge: 2 }, { caps: true, box: true }, { typed: true }];
export const styleOf = (n) => WHAT[Math.round(n)] ?? WHAT[0];
/** How many letters are drawn in one row, and in several. Nothing is taken from the text itself. */
const LONGEST = 64, WRAPPED = 240;

// A letter with everything that sits on it. Firefox 115, which the website still has to run in, cannot tell by itself.
const WHOLE = /\p{RI}\p{RI}|\p{Extended_Pictographic}[\uFE0F\p{EMod}\u20E3]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{EMod}]*)*[\u{E0020}-\u{E007F}]*|[^\p{M}][\p{M}\u200C\u200D\uFE0F\u20E3]*|./gsu;
const cutter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const byRule = (text) => text.match(WHOLE) ?? [];
export const graphemes = (text) => (cutter ? Array.from(cutter.segment(text), (s) => s.segment) : byRule(text));

const RIGHT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;
/** In these the shape of a letter depends on those beside it, so they can only be drawn a word at a time. */
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
/** The pieces of a row that may move on their own, in reading order, and whether it runs from right to left. */
export function pieces(row) {
  const right = RIGHT.test(row);
  if (!right && !JOINED.test(row)) return { list: graphemes(row), right };
  if (right && /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d]/u.test(row)) return { list: [row], right };          // two directions in one row: only the browser knows the order
  return { list: row.match(/\S+\s*|\s+/g) ?? [], right };
}

/** What is drawn of a line. */
export const shortened = (line, rows = 1) => { const all = graphemes(line), most = rows > 1 ? WRAPPED : LONGEST; return all.length > most ? all.slice(0, most).join('').trimEnd() : line; };

/** Is there more in this line than that many rows show? */
export const tooLong = (line, rows = 1) => line.length > LONGEST && shortened(line, rows) !== line;

/** Breaks a line into at most `most` rows, as few and as equally wide as the largest letters need. `measure` gives the width of a text at the size `base`, `room` is how wide the rows may be. */
export function wrap(line, most, measure, room) {
  if (most < 2 || measure(line) <= room) return [line];
  let words = line.match(/\S+\s*/g) ?? [line];
  const solid = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;             // written without spaces
  words = words.flatMap((w) => (solid.test(w) ? graphemes(w) : [w]));
  const wide = words.map((w) => measure(w.trimEnd())), full = words.map((w) => measure(w)), n = words.length;
  const span = (from, to) => { let s = 0; for (let i = from; i < to - 1; i++) s += full[i]; return s + wide[to - 1]; };
  let best = { width: measure(line), rows: [line] };
  for (let k = 2; k <= Math.min(most, n); k++) {
    if (best.width <= room) break;                                         // the letters cannot get any larger
    // The narrowest way to put the words into k rows.
    const least = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity)), from = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
    least[0][0] = 0;
    for (let r = 1; r <= k; r++) for (let to = r; to <= n; to++) for (let at = to - 1; at >= r - 1; at--) { const w = Math.max(least[r - 1][at], span(at, to)); if (w < least[r][to]) { least[r][to] = w; from[r][to] = at; } }
    if (least[k][n] < best.width * 0.98) { const rows = []; for (let r = k, to = n; r > 0; r--) { const at = from[r][to]; rows.unshift(words.slice(at, to).join('').trimEnd()); to = at; } best = { width: least[k][n], rows }; }
  }
  return best.rows;
}
