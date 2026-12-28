import { h } from './dom.js';
import { icon } from './icons.js';

/** How well a text answers a query, 0 for not at all. Every word asked for has to be there, whole, begun, or at least in order. */
export function score(query, text) {
  const t = text.toLowerCase();
  let sum = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(word);
    if (i >= 0) { const start = i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1]), end = !/[\p{L}\p{N}]/u.test(t[i + word.length] ?? ' '); sum += 10 + (start ? 6 : 0) + (start && end ? 5 : 0) + (i === 0 ? 3 : 0); continue; }
    if (word.length < 3) return 0;
    let at = -1, gaps = 0;
    for (const c of word) { const next = t.indexOf(c, at + 1); if (next < 0) return 0; gaps += at < 0 ? 0 : next - at - 1; at = next; }
    if (gaps > word.length) return 0;
    sum += Math.max(1, 6 - gaps);
  }
  return sum - text.length * 0.02;
}
/** The best answers first. What was used lately wins between equals. */
export function rank(query, items, recent = [], most = 40) {
  const late = (key) => { const i = recent.indexOf(key); return i < 0 ? 0 : 4 - i * 0.4; };
  if (!query.trim()) return [...recent.map((key) => items.find((x) => x.key === key)).filter(Boolean), ...items.filter((x) => x.first && !recent.includes(x.key))].slice(0, 12);
  return items.map((x) => [Math.max(score(query, x.name), x.words ? score(query, `${x.name} ${x.words}`) - 4 : 0), x]).filter(([s]) => s > 0).map(([s, x]) => [s + late(x.key) + (x.lift ?? 0), x]).sort((a, b) => b[0] - a[0]).slice(0, most).map(([, x]) => x);
}

/** One field that reaches everything: presets, scenes, effects, palettes, controls, actions. "bloom 80" sets Bloom to 80%. */
export function createFind(root, { items, answer, recent, used, menu }) {
  let all = [], shown = [], at = 0, before = null;
  const input = h('input', { type: 'text', placeholder: 'Find a preset, effect, control or action. Try “bloom 80”.', 'aria-label': 'Find', role: 'combobox', 'aria-expanded': true, 'aria-controls': 'found', autocomplete: 'off', spellcheck: false });
  const list = h('div', { id: 'found', role: 'listbox', 'aria-label': 'Results' });
  root.append(h('label.search', {}, icon('find'), input), list);
  const close = () => { if (root.hidden) return; root.hidden = true; before?.focus?.({ preventScroll: true }); };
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
    open() { before = document.activeElement; all = items(); root.hidden = false; input.value = ''; draw(); input.focus(); },
    toggle() { if (root.hidden) this.open(); else close(); },
  };
}
