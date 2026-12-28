/** Tiny element builder: h('button.big', { onclick }, 'text', child…) */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.'), el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) k in el ? (el[k] = v) : el.setAttribute(k, v);
  el.append(...children.filter((c) => c != null && c !== false));
  return el;
}

/** How a shortcut is written here: ⌘Z on a Mac, Ctrl+Z elsewhere. */
export const CTRL = /Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl+';

/** The key that was meant, named after its place on an American keyboard. What is printed on it counts, so Ctrl+Z is undo on a German keyboard too, and "/" is found
    wherever it sits, also on the number pad. Where other letters are printed, as in Georgian or Greek, the place counts. */
export function meant({ key = '', code }) {
  return /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : { '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight' }[key] ?? code;
}
