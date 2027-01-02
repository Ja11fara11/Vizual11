/** Colours from the pixels of a logo. No window, so the tests can run it. */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const grey = (c) => Math.max(...c) - Math.min(...c) < 26;                  // of 255

function toHsl([r, g, b]) {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r / 255 ? (((g - b) / 255 / d) + 6) % 6 : max === g / 255 ? (b - r) / 255 / d + 2 : (r - g) / 255 / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl([h, s, l]) {
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h * 12) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
const hex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;

/** How well one colour stands out from another, from 1 to 21, as WCAG measures it. */
export function contrast(a, b) {
  const light = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => { const v = parseInt(c.slice(1 + 2 * i, 3 + 2 * i), 16) / 255; return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0), [x, y] = [light(a), light(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** A colour that small letters on this ground can have, or that dark letters can stand on: the same one, lightened by no more than it needs. */
export function readable(colour, ground, least = 4.5) {
  let now = colour;
  const [h, s, l] = toHsl([1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)));
  for (let k = l; contrast(now, ground) < least && k < 1; k += 0.004) now = hex(fromHsl([h, s, k]));
  return now;
}

/** Turns a hue by up to `by` towards another one, the short way round. */
const towards = (h, to, by) => { const d = ((to - h + 1.5) % 1) - 0.5; return (h + Math.sign(d) * Math.min(Math.abs(d), by) + 1) % 1; };
const BLUE = 0.68, YELLOW = 0.15;
/** The way painters shade: shadows turn towards blue, lights towards yellow. So one colour has depth, and a logo stands out from its own surroundings. */
const SHADES = {
  deep: ([h, s]) => [towards(h, BLUE, 0.1), clamp(s, 0.5, 0.85), 0.27],
  near: ([h, s, l]) => [Math.abs(towards(h, YELLOW, 1) - h) < 0.07 ? (h + 0.92) % 1 : towards(h, YELLOW, 0.09), clamp(s, 0.65, 0.95), clamp(l + 0.06, 0.5, 0.66)],
  light: ([h, s]) => [towards(h, YELLOW, 0.05), clamp(s, 0.4, 0.9), 0.88],
  dark: ([h, s]) => [towards(h, BLUE, 0.14), clamp(s, 0.4, 0.7), 0.12],
};
/** What is missing when a logo has 1, 2, 3 or 4 colours, and which of them it is made from. */
const MISSING = [[], [['deep', 0], ['near', 0], ['light', 0], ['dark', 0]], [['light', 0], ['deep', 1], ['dark', 0]], [['light', 0], ['dark', 0]], [['dark', 0]]];

/** Five colours, most prominent first. Deterministic k-means that favours saturated pixels. */
export function extractPalette(px) {
  const samples = [];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const c = [px[i], px[i + 1], px[i + 2]], max = Math.max(...c), sat = max ? (max - Math.min(...c)) / max : 0;
    samples.push({ c, w: 0.25 + sat * (max / 255) });
  }
  const dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centres = [];
  if (samples.length) {
    centres.push(samples.reduce((a, b) => (b.w > a.w ? b : a)).c);
    while (centres.length < 5) {            // farthest-point seeding
      let best = null, bestD = 900;         // closer than 30/255 counts as the same colour
      for (const s of samples) { const d = Math.min(...centres.map((c) => dist(c, s.c))) * s.w; if (d > bestD) { bestD = d; best = s.c; } }
      if (!best) break;
      centres.push(best);
    }
    for (let round = 0; round < 8; round++) {
      const sums = centres.map(() => [0, 0, 0, 0]);
      for (const s of samples) {
        let k = 0;
        for (let j = 1; j < centres.length; j++) if (dist(s.c, centres[j]) < dist(s.c, centres[k])) k = j;
        for (let j = 0; j < 3; j++) sums[k][j] += s.c[j] * s.w;
        sums[k][3] += s.w;
      }
      sums.forEach((s, k) => { if (s[3]) centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; centres[k].weight = s[3]; });
    }
    centres.sort((a, b) => b.weight - a.weight);
  }

  // Nothing to work with in a black or white logo, so add accents that flatter it.
  if (centres.every(grey)) return ['#f4f2ee', '#ff5a36', '#3ec7c2', '#ffc24b', '#7a5cff'];
  const colours = centres.map((c) => [...c]);
  // One colour among black, white or grey is a deliberate choice: add only darker shades, never a new hue.
  if (colours.some(grey)) for (let i = 0; colours.length < 5; i++) colours.push(colours[i].map((v) => v * (grey(colours[i]) ? 0.58 : 0.69)));
  else { const own = colours.map(toHsl); for (const [shade, from] of MISSING[colours.length] ?? []) colours.push(fromHsl(SHADES[shade](own[from]))); }
  return colours.map(hex);
}
