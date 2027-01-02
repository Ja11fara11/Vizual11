/** A look as a link: small enough for a message, and it opens on the website as a moving picture.
    Only the look goes along, never a logo, words or files. */
const SITE = 'https://ja11fara11.github.io/Vizual11/';
const MOST = 20000;                                    // bytes of a look once unpacked. A real one has a few hundred.

/** What a movement may say, and how far its numbers may go: a list of words, or the least and the most, in whole steps or not. */
const MOVEMENT = {
  source: ['off', 'kick', 'level', 'range', 'part', 'wave'], by: ['level', 'hits'], shape: ['sine', 'rise', 'fall', 'square', 'random'],
  amount: { min: -1, max: 1 }, attack: { min: 0, max: 5000 }, release: { min: 1, max: 20000 }, beats: { min: 0.03125, max: 1024 }, low: { min: 0, max: 63, whole: true }, high: { min: 0, max: 63, whole: true }, part: { min: 0, max: 7, whole: true },
};
function movement(from) {
  const out = {};
  for (const [k, may] of Object.entries(MOVEMENT)) {
    const v = Object.hasOwn(from, k) ? from[k] : undefined;
    if (Array.isArray(may)) { if (may.includes(v)) out[k] = v; } else if (Number.isFinite(v)) out[k] = Math.min(may.max, Math.max(may.min, may.whole ? Math.round(v) : v));
  }
  return out;
}

const through = (data, stream) => new Response(new Blob([data]).stream().pipeThrough(stream));

export async function toLink({ name, params, mods, palette }) {
  const packed = new Uint8Array(await through(JSON.stringify([1, name, params, mods, palette]), new CompressionStream('deflate-raw')).arrayBuffer());
  return `${SITE}#look=${btoa(String.fromCharCode(...packed)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

export const hasLink = (text) => /[#&]look=[\w-]{8}/.test(text ?? '');

/** The look in a text that holds such a link, or null. It comes from a stranger, so only what a look may hold is taken over. */
export async function fromLink(text, defs) {
  const packed = /[#&]look=([\w-]{8,8000})/.exec(text ?? '')?.[1];
  if (!packed) return null;
  try {
    const bytes = Uint8Array.from(atob(packed.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)), reader = through(bytes, new DecompressionStream('deflate-raw')).body.getReader(), parts = [];
    let size = 0;
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      parts.push(r.value);
      if ((size += r.value.length) > MOST) { reader.cancel(); return null; }
    }
    const [version, name, params, mods, palette] = JSON.parse(await new Blob(parts).text());
    if (version !== 1) return null;
    const look = { name: String(name ?? '').slice(0, 60), params: {}, mods: {}, palette: null };
    for (const d of defs) {
      const v = params?.[d.id], m = mods?.[d.id];
      if (Number.isFinite(v)) look.params[d.id] = Math.min(d.max, Math.max(d.min, d.type === 'float' ? v : Math.round(v)));
      if (d.mod && m && typeof m === 'object') look.mods[d.id] = movement(m);
    }
    if (Array.isArray(palette) && palette.length === 5 && palette.every((c) => /^#[\da-f]{6}$/i.test(c))) look.palette = palette;
    return look;
  } catch { return null; }
}
