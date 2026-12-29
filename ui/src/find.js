import { h } from './dom.js';
import { icon } from './icons.js';
import { FILLER } from './synonyms.js';

/** Small letters, and one way to write colour, grey and centre. */
export const plain = (text) => text.toLowerCase().replaceAll('color', 'colour').replaceAll('gray', 'grey').replaceAll('center', 'centre');
/** How well a text answers a query, 0 for not at all. Every word asked for has to be there, whole or begun, or `loose`ly: its letters in order. */
export function score(query, text, loose = true) {
  const t = plain(text);
  let sum = 0;
  for (const word of plain(query).split(/[\s?!,]+/).filter(Boolean)) {
    const i = t.indexOf(word);
    if (i >= 0) { const start = i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1]), end = !/[\p{L}\p{N}]/u.test(t[i + word.length] ?? ' '); sum += 10 + (start ? 6 : 0) + (start && end ? 5 : 0) + (i === 0 ? 3 : 0); continue; }
    if (!loose || word.length < 3) return 0;
    let at = -1, gaps = 0;
    for (const c of word) { const next = t.indexOf(c, at + 1); if (next < 0) return 0; gaps += at < 0 ? 0 : next - at - 1; at = next; }
    if (gaps > word.length) return 0;
    sum += Math.max(1, 6 - gaps);
  }
  return sum - text.length * 0.02;
}
/** The same for a thing with a name, `words` that belong to it, and other phrases people have for it (`also`). Those count nearly as much, if they are said in full. */
function answers(query, { name, words, also }) {
  const asked = plain(query).replace(/[\s?!]+$/, '').trim(), said = (text, more) => (plain(text) === asked ? more : 0);
  return Math.max(score(query, name) + said(name, 20), words ? score(query, `${name} ${words}`) - 4 : 0, ...(also ? [score(query, `${name} ${also}`, false) + also.length * 0.02 - 5, ...also.split(', ').map((p) => score(query, p, false) - 2 + said(p, 14))] : []));
}
/** The best answers first. What was used lately wins between equals. A question that nothing answers in full is asked again without its small words, then word by word. */
export function rank(query, items, recent = [], most = 40) {
  const late = (key) => { const i = recent.indexOf(key); return i < 0 ? 0 : 4 - i * 0.4; };
  if (!query.trim()) return [...recent.map((key) => items.find((x) => x.key === key)).filter(Boolean), ...items.filter((x) => x.first && !recent.includes(x.key))].slice(0, 12);
  const best = (how, least = 0) => items.map((x) => [how(x), x]).filter(([s]) => s > least).map(([s, x]) => [s + late(x.key) + (x.lift ?? 0), x]).sort((a, b) => b[0] - a[0]).slice(0, most).map(([, x]) => x);
  const said = query.split(/[\s?!,]+/).filter(Boolean), meant = said.filter((w) => !FILLER.has(w.toLowerCase())), first = best((x) => answers(query, x));
  if (first.length || said.length < 2 || !meant.length) return first;
  const second = meant.length < said.length ? best((x) => answers(meant.join(' '), x)) : [];
  return second.length ? second : best((x) => meant.reduce((sum, w) => sum + (w.length > 2 ? Math.max(0, answers(w, x)) : 0), 0), 12).slice(0, 12);
}

/** One field that reaches everything: presets, scenes, effects, palettes, controls, actions. "bloom 80" sets Bloom to 80%. */
export function createFind(root, { items, answer, recent, used, menu }) {
  let all = [], shown = [], at = 0, before = null;
  const input = h('input', { type: 'text', placeholder: 'Find a preset, effect, control or action. Try “bloom 80”.', 'aria-label': 'Find', role: 'combobox', 'aria-expanded': true, 'aria-controls': 'found', autocomplete: 'off', spellcheck: false });
  const list = h('div', { id: 'found', role: 'listbox', 'aria-label': 'Results' });
  root.append(h('label.search', {}, icon('find'), input), list);
  const close = () => { if (root.hidden) return; root.hidden = true; if (before) before.focus({ preventScroll: true }); else input.blur(); };
  const run = (x) => { if (!x) return; close(); used(x.key); x.run(); };
  function mark(next) { at = Math.max(0, Math.min(shown.length - 1, next)); [...list.children].forEach((el, i) => el.setAttribute('aria-selected', i === at)); list.children[at]?.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', shown.length ? `found${at}` : ''); }
  function draw() {
    shown = [...answer(input.value), ...rank(input.value, all, recent())];
    list.replaceChildren(...(shown.length ? shown.map((x, i) => h('div', { role: 'option', id: `found${i}`, onclick: () => run(x), onpointermove: () => { if (at !== i) mark(i); }, oncontextmenu: (e) => { if (x.target) menu(e, x.target); else e.preventDefault(); } },
      h('span', {}, x.name), h('small', {}, x.kind), x.hint && h('kbd', {}, x.hint))) : [h('p.note', {}, 'Nothing found. Try another word.')]));
    mark(0);
  }
  input.oninput = draw;
  root.onkeydown = (e) => {
    if (e.key === 'ArrowDown') mark(at + 1); else if (e.key === 'ArrowUp') mark(at - 1); else if (e.key === 'Enter') run(shown[at]); else if (e.key === 'Escape') close(); else { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); return; }
    e.preventDefault(); e.stopPropagation();
  };
  addEventListener('pointerdown', (e) => { if (!root.hidden && !root.contains(e.target)) root.hidden = true; }, true);
  return {
    get isOpen() { return !root.hidden; }, close,
    open() { before = document.querySelector(':focus-visible'); all = items(); root.hidden = false; input.value = ''; draw(); input.focus(); },
    toggle() { if (root.hidden) this.open(); else close(); },
  };
}
