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
