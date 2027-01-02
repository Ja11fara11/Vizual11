import { h, keyboard, meant } from './dom.js';
import { button, iconButton } from './controls.js';
import { send } from './bridge.js';
import { clearBefore, lineAt, parseLines, setTime, untimedFrom, withoutTimes } from './lyrics.js';

const EARLY = 0.1;            // seconds: a finger is a little late, and words read better a little early

/** Times lyrics by ear: the song plays, and every press of the space bar starts the next line. */
export function createTapper(root, app, actions) {
  let next = 0, taps = [], seen = '', giveBack = null;
  const words = h('div.lines', { 'aria-live': 'off' }), count = h('span.note'), source = () => app.doc.text.lines, lines = () => parseLines(source());
  const set = (text) => { actions.edit('Lyrics', () => { app.doc.text.lines = text; }); seen = ''; };
  const skip = (n, by) => { const all = lines(); while (all[n] && !all[n].text) n += by; return n; };       // lines without words are made here, not tapped
  root.append(h('header', {}, h('h2', {}, 'Tap along'), count, iconButton('close', 'Close (Esc)', () => close())), words,
    h('div.quick', {}, button('Next line starts now', () => tap(), { className: 'rec', title: 'Space' }), button('Clear the picture', () => clear(), { title: 'Shows nothing until the next line (C)' }), button('Back one line', () => back(), { title: 'Backspace' }), button('From the top', () => start(0))),
    h('p.note', {}, 'Space starts the next line, C clears the picture, Backspace goes back one line.'));

  function start(at) {
    if (at === 0) { set(withoutTimes(source())); if (app.track.name) send('seek', { to: 0 }); }
    next = skip(at, 1); taps = []; seen = '';
    if (app.track.name && !app.track.playing) send('play');
  }
  function tap() {
    const all = lines(), before = all.slice(0, next).findLast((l) => l.t !== undefined);
    if (!all[next]) return close();
    if (before && app.position - EARLY <= before.t) return;                       // after going back, the lines before it play once more
    taps.push({ next, text: source() });
    set(setTime(untimedFrom(source(), next), next, Math.max(0, app.position - EARLY)));      // whatever comes after this line will be tapped again
    next = skip(next + 1, 1);
    if (!lines()[next]) actions.toast('That was the last line. Press C where its words should go, or close this.', 6000);
  }
  function clear() { if (!next && !lines().some((l) => l.t !== undefined)) return; taps.push({ next, text: source() }); set(clearBefore(source(), next, Math.max(0, app.position - EARLY))); next = skip(next + 1, 1); }
  function back() {
    const last = taps.pop();
    if (!last) return;
    const { t } = lines()[last.next] ?? {};
    set(last.text); next = last.next;
    if (app.track.name && t !== undefined) send('seek', { to: Math.max(0, t - 3) });
  }
  function close() { if (root.hidden) return; root.hidden = true; document.removeEventListener('keydown', keys, true); actions.refresh(); giveBack?.(); }
  function keys(e) {
    const run = { Space: tap, KeyC: clear, Backspace: back }[meant(e)];
    if (!run || e.ctrlKey || e.metaKey || e.altKey || e.target.matches?.('input, textarea')) return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat) run();
  }
  return {
    get isOpen() { return !root.hidden; }, close,
    open() {
      if (!lines().some((l) => l.text)) return actions.toast('Type or open the words first.');
      if (!actions.hasSong()) return actions.toast(app.hello.standalone ? 'Open a song first.' : 'Press play in your DAW first.');
      if (root.hidden) giveBack = keyboard();
      root.hidden = false;
      document.addEventListener('keydown', keys, true);
      root.querySelector('.rec').focus({ preventScroll: true });
      // Goes on where the times end, or at the playhead when every line has one.
      const all = lines(), open = all.findIndex((l) => l.text && l.t === undefined);
      if (open === 0 || (open < 0 && app.position < 1)) return start(open < 0 ? 0 : open);
      start(open < 0 ? Math.min(all.length - 1, lineAt(source(), app.position)) : open);
      if (open > 0 && app.track.name) send('seek', { to: Math.max(0, (all[open - 1].t ?? app.position) - 2) });
    },
    /** Shows what is on now, what the next press brings, and what follows. */
    draw() {
      if (root.hidden) return;
      const all = lines(), key = `${next} ${all.length} ${source().length} ${Math.floor(app.position * 2)}`;
      if (key === seen) return;
      seen = key;
      const said = all.filter((l) => l.text), text = (i) => all[i]?.text ?? '';
      words.replaceChildren(h('p', {}, text(skip(next - 1, -1)) || ' '), h('p', {}, text(next) || 'All lines have a time.'), h('p', {}, text(skip(next + 1, 1)) || ' '));
      count.textContent = `${said.filter((l) => l.t !== undefined).length} of ${said.length}`;
    },
  };
}
