/** Words with times. A line may begin with its moment in the song, like [01:23.45], as in every .lrc file; the text itself is the only place where times are kept. */
const STAMP = /^\s*\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]\s?/, MOST = 512, LONGEST = 64;
const seconds = (m, s) => Number(m) * 60 + Number(s.replace(':', '.'));
export const stamp = (t) => { const c = Math.max(0, Math.round(t * 100)); return `[${String(Math.floor(c / 6000)).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}]`; };

const known = new Map();
/** Every line that shows or clears something: [{ text, t }]. `t` is undefined without a time. A line with a time and no words clears the picture. */
export function parseLines(source) {
  let out = known.get(source);
  if (!out) {
    out = [];
    source.split('\n').forEach((raw, row) => {
      const m = raw.match(STAMP), text = (m ? raw.slice(m[0].length) : raw).trim().slice(0, LONGEST);
      if ((text || m) && out.length < MOST) out.push({ text, row, ...(m && { t: seconds(m[1], m[2]) }) });
    });
    if (known.size > 20) known.clear();
    known.set(source, out);
  }
  return out;
}
export const isTimed = (source) => parseLines(source).some((l) => l.t !== undefined);
/** Which line (from 1) shows at a moment; 0 before the first. Lines may be in any order. */
export function lineAt(source, t) {
  let best = 0, when = -1;
  parseLines(source).forEach((l, i) => { if (l.t !== undefined && l.t <= t && l.t >= when) { best = i + 1; when = l.t; } });
  return best;
}
/** Puts a time on line `n` (from 0, as in parseLines), or takes it off. */
export function setTime(source, n, t) {
  const line = parseLines(source)[n], rows = source.split('\n');
  if (!line) return source;
  rows[line.row] = (t === undefined ? '' : stamp(t) + ' ') + line.text;
  return rows.join('\n');
}
/** Line `n` and everything after it without times. Lines that only cleared the picture go. */
export function untimedFrom(source, n) {
  const rows = source.split('\n'), gone = new Set();
  parseLines(source).forEach((l, i) => { if (i < n) return; if (l.text) rows[l.row] = l.text; else gone.add(l.row); });
  return rows.filter((_, row) => !gone.has(row)).join('\n');
}
/** Clears the picture at a moment: an empty line with a time, before line `n`. */
export function clearBefore(source, n, t) {
  const rows = source.split('\n'), line = parseLines(source)[n];
  rows.splice(line ? line.row : rows.length, 0, stamp(t));
  return rows.join('\n');
}
export const withoutTimes = (source) => parseLines(source).filter((l) => l.text).map((l) => l.text).join('\n');

/** An .lrc, .srt, .vtt or plain text file as lines for the Words field. */
export function fromFile(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/-->/.test(clean)) {                                  // subtitles: a number, "00:01:02,300 --> 00:01:04,000", then the words
    const out = [], moment = (s) => { const p = s.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, v) => a * 60 + v, 0); };
    for (const block of clean.split(/\n\s*\n/)) {
      const rows = block.split('\n'), i = rows.findIndex((r) => r.includes('-->'));
      if (i < 0) continue;
      const [from, to] = rows[i].split('-->').map((s) => moment(s.trim().split(/\s/)[0])), words = rows.slice(i + 1).map((r) => r.replace(/<[^>]*>|\{[^}]*\}/g, '').trim()).filter(Boolean).join(' ');
      if (!words || !Number.isFinite(from)) continue;
      const last = out.at(-1);
      if (last && last.end !== undefined && from - last.end > 0.35) out.push({ t: last.end, text: '' });
      out.push({ t: from, text: words, end: to });
    }
    return out.slice(0, MOST).map((l) => `${stamp(l.t)} ${l.text}`.trimEnd()).join('\n');
  }
  const offset = Number(clean.match(/^\[offset:\s*([+-]?\d+)\]/im)?.[1] ?? 0) / 1000, out = [];
  for (const raw of clean.split('\n')) {
    if (/^\s*\[(ar|ti|al|au|by|la|length|offset|re|ve|tool|#)[^\]]*\]\s*$/i.test(raw)) continue;            // who made it, not what is sung
    const times = [];
    let rest = raw;
    for (let m = rest.match(STAMP); m; m = rest.match(STAMP)) { times.push(seconds(m[1], m[2])); rest = rest.slice(m[0].length); }
    const words = rest.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();                    // word by word times are left out
    if (times.length) for (const t of times) out.push({ t: Math.max(0, t - offset), text: words }); else if (words) out.push({ text: words });
  }
  if (out.some((l) => l.t !== undefined)) out.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  return out.slice(0, MOST).map((l) => (l.t === undefined ? l.text : `${stamp(l.t)} ${l.text}`.trimEnd())).join('\n');
}
