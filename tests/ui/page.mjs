// The interface's own modules, without a page: Vite reads the shaders they import, and a few empty objects stand in for the browser.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const made = [];                                                 // every element, so that buttons can be pressed
export const element = () => {
  const el = { attributes: {}, style: {}, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append(...c) { el.children.push(...c); }, replaceChildren(...c) { el.children = c; }, setAttribute(k, v) { el.attributes[k] = v; }, addEventListener() {}, getContext: () => null, querySelector: () => element() };
  made.push(el);
  return el;
};

let server;
/** Everything these modules export, in one object. */
export async function load(...names) {
  Object.assign(globalThis, { window: globalThis, location: { search: '' }, addEventListener() {}, devicePixelRatio: 1, document: { createElement: element, createElementNS: element, addEventListener() {}, body: element(), documentElement: element() } });
  const { createServer } = await import(pathToFileURL(createRequire(new URL('../../ui/package.json', import.meta.url)).resolve('vite')));
  server ??= await createServer({ root: fileURLToPath(new URL('../../ui/', import.meta.url)), logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  return Object.assign({}, ...await Promise.all(names.map((name) => server.ssrLoadModule(`/src/${name}.js`))));
}
export const close = () => server?.close();
