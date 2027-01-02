/** Tiny element builder: h('button.big', { onclick }, 'text', child…) */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.'), el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) k in el ? (el[k] = v) : el.setAttribute(k, v);
  el.append(...children.filter((c) => c != null && c !== false));
  return el;
}

/** Remembers who has the keyboard, and gives it back when called, even if the panel was drawn anew meanwhile. What was only clicked does not get it back:
    the space bar would press it again instead of playing the song. */
export function keyboard(el = document.querySelector(':focus-visible')) {
  const home = el?.closest('#panel, #browser'), names = (x) => [x.title, x.getAttribute('aria-label'), x.textContent], [...had] = el ? names(el) : [];
  return () => {
    const same = el?.isConnected ? el : home && had.map((name, i) => name && [...home.querySelectorAll(el.tagName)].find((x) => names(x)[i] === name)).find(Boolean);
    document.activeElement?.blur?.();
    same?.focus({ preventScroll: true });
    if (same && document.activeElement !== same) setTimeout(() => { if (document.activeElement === document.body) same.focus({ preventScroll: true }); }, 60);       // the first steps come back a moment after what covered them
  };
}
/** Keeps the Tab key inside a window that lies on top: after its last control comes the first. */
export function keepInside(root) {
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    const all = [...root.querySelectorAll('button, select, input, textarea')].filter((x) => !x.disabled && x.offsetParent), i = all.indexOf(document.activeElement), to = e.shiftKey ? i <= 0 && all.at(-1) : i === all.length - 1 && all[0];
    if (to) { e.preventDefault(); to.focus(); }
  });
}

/** How a shortcut is written here: ⌘Z on a Mac, Ctrl+Z elsewhere. */
export const CTRL = /Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl+';

/** The key that was meant, named after its place on an American keyboard. What is printed on it counts, so Ctrl+Z is undo on a German keyboard too, and "/" is found
    wherever it sits, also on the number pad. Where other letters are printed, as in Georgian or Greek, the place counts. */
export function meant({ key = '', code }) {
  return /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : { '/': 'Slash', '[': 'BracketLeft', ']': 'BracketRight' }[key] ?? code;
}
