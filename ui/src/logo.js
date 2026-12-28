import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import DEFAULT_SVG from '../../assets/mark.svg?raw';

export const SIZE = 2048;          // square texture; the logo is centred inside it
const FILL = 0.86;                 // longest side, leaving a transparent margin for clamped lookups

const loadImage = (src) => new Promise((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => reject(new Error('This image could not be read.'));
  i.src = src;
});

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const readText = (blob) => blob.text();
const readDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** File -> the serialisable form kept in the project: { name, type, data }. */
export async function fromFile(file) {
  const svg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  if (svg) return { name: file.name, type: 'svg', data: cleanSvg(await readText(file)).text };
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Drop a PNG or SVG file.');
  let data = await readDataUrl(file);
  const image = await loadImage(data);
  const longest = Math.max(image.width, image.height);
  if (longest > SIZE || file.type !== 'image/png') {      // keep DAW projects small
    const k = Math.min(1, SIZE / longest), c = canvasOf(Math.round(image.width * k), Math.round(image.height * k));
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    data = c.toDataURL('image/png');
  }
  return { name: file.name, type: 'png', data };
}

function cleanSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement;
  if (doc.querySelector('parsererror') || svg.nodeName !== 'svg') throw new Error('This SVG is not valid.');
  doc.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
  let box = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (!(box?.length === 4 && box[2] > 0 && box[3] > 0)) {
    box = [0, 0, parseFloat(svg.getAttribute('width')) || 300, parseFloat(svg.getAttribute('height')) || 150];
    svg.setAttribute('viewBox', box.join(' '));
  }
  // An explicit pixel size makes browsers rasterise at full resolution rather than upscale.
  const k = SIZE / Math.max(box[2], box[3]);
  svg.setAttribute('width', Math.round(box[2] * k));
  svg.setAttribute('height', Math.round(box[3] * k));
  return { doc, box, k, text: new XMLSerializer().serializeToString(svg) };
}

const svgUrl = (text) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
/** The part of a picture that is not see-through: left, top, right, bottom. */
function visible(image) {
  const k = Math.min(1, 512 / Math.max(image.width, image.height)), probe = canvasOf(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)));
  const g = probe.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, probe.width, probe.height);
  const px = g.getImageData(0, 0, probe.width, probe.height).data;
  let x0 = probe.width, y0 = probe.height, x1 = 0, y1 = 0;
  for (let y = 0, i = 3; y < probe.height; y++)
    for (let x = 0; x < probe.width; x++, i += 4)
      if (px[i] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  if (x1 <= x0) throw new Error('This image is completely transparent.');
  return [x0, y0, x1, y1].map((v) => v / k);
}

/** Any picture for beside the logo, without its empty margins. */
export async function cutOut(file, longest) {
  const svg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const image = await loadImage(svg ? svgUrl(cleanSvg(await readText(file)).text) : await readDataUrl(file)), [x0, y0, x1, y1] = visible(image);
  const k = Math.min(1, longest / Math.max(x1 - x0, y1 - y0)), canvas = canvasOf(Math.max(1, Math.round((x1 - x0) * k)), Math.max(1, Math.round((y1 - y0) * k))), g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
  const small = canvasOf(96, 96).getContext('2d', { willReadFrequently: true });
  small.drawImage(canvas, 0, 0, 96, 96);
  return { canvas, black: isBlack(small.getImageData(0, 0, 96, 96).data) };
}

/** Serialised logo (or null for the built-in mark) -> everything the scenes need. */
export async function buildLogo(source, ink = 'auto') {
  const s = source ?? { name: '', type: 'svg', data: DEFAULT_SVG };
  const svg = s.type === 'svg' ? cleanSvg(s.data) : null;
  const image = await loadImage(svg ? svgUrl(svg.text) : s.data);

  // Without its empty margins, Logo Scale means the same thing for every file.
  const [x0, y0, x1, y1] = visible(image);
  const scale = (SIZE * FILL) / Math.max(x1 - x0, y1 - y0);
  const ox = SIZE / 2 - ((x0 + x1) / 2) * scale, oy = SIZE / 2 - ((y0 + y1) / 2) * scale;
  const canvas = canvasOf(SIZE, SIZE), ctx = canvas.getContext('2d', { willReadFrequently: true });        // reading it back from the graphics card would stop the picture
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, ox, oy, image.width * scale, image.height * scale);

  const small = canvasOf(96, 96), sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, 96, 96);
  const pixels = sctx.getImageData(0, 0, 96, 96).data;
  const palette = extractPalette(pixels), inked = ink === 'light' || (ink === 'auto' && isBlack(pixels));

  // Scenes are dark, so a black logo would vanish.
  if (inked) {
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#f4f2ee';
    ctx.fillRect(0, 0, SIZE, SIZE);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.premultiplyAlpha = true;
  texture.anisotropy = 8;

  let shapes = null;
  return {
    name: s.name, texture, palette, lightness: inked ? 1 : lightness(pixels),
    half: [((x1 - x0) * scale) / SIZE, ((y1 - y0) * scale) / SIZE],                 // how far it reaches in its square, which runs from -1 to 1
    /** Outlines in the texture's own space, -1..1. Built on demand: only the 3D scene needs them. */
    getShapes() {
      return (shapes ??= (svg && svgShapes(svg, (x, y) => [
        (((x - svg.box[0]) * svg.k * scale + ox) / SIZE) * 2 - 1,
        1 - (((y - svg.box[1]) * svg.k * scale + oy) / SIZE) * 2,
      ])) || traceShapes(canvas));
    },
    dispose() { texture.dispose(); },
  };
}

function svgShapes({ doc, text }, map) {
  // Only plain fills convert exactly. Anything else is traced from the rendered image.
  if (doc.querySelector('text, image, mask, clipPath, filter')) return null;
  const { paths } = new SVGLoader().parse(text);
  const out = [];
  for (const path of paths) {
    const { fill, stroke } = path.userData.style;
    if (stroke && stroke !== 'none') return null;
    if (!fill || fill === 'none') continue;
    for (const shape of path.toShapes()) {
      const convert = (points) => points.map((p) => new THREE.Vector2(...map(p.x, p.y)));
      const { shape: outer, holes } = shape.extractPoints(16);
      const s = new THREE.Shape(convert(outer));
      s.holes = holes.map((h) => new THREE.Path(convert(h)));
      out.push(s);
    }
  }
  return out.length ? out : null;
}

/** Marching squares over the alpha channel, then nesting: islands inside holes work too. */
function traceShapes(canvas) {
  const N = 384, c = canvasOf(N, N), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data;
  const at = (x, y) => (x <= 0 || y <= 0 || x >= N - 1 || y >= N - 1 ? 0 : px[(y * N + x) * 4 + 3] / 255);

  // Each crossing lies on a grid edge shared by two cells, so edge ids link segments into loops.
  const next = new Map(), points = new Map();
  const h = (x, y) => (y * N + x) * 2, v = (x, y) => (y * N + x) * 2 + 1;
  const lerp = (a, b) => (0.5 - a) / (b - a);
  for (let y = 0; y < N - 1; y++)
    for (let x = 0; x < N - 1; x++) {
      const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
      const code = (tl > 0.5) | ((tr > 0.5) << 1) | ((br > 0.5) << 2) | ((bl > 0.5) << 3);
      if (code === 0 || code === 15) continue;
      const T = h(x, y), B = h(x, y + 1), L = v(x, y), R = v(x + 1, y);
      const add = (from, to) => {           // solid side on the right of the direction of travel
        next.set(from, to);
        for (const e of [from, to]) if (!points.has(e))
          points.set(e, e === T ? [x + lerp(tl, tr), y] : e === B ? [x + lerp(bl, br), y + 1] : e === L ? [x, y + lerp(tl, bl)] : [x + 1, y + lerp(tr, br)]);
      };
      [[], [[T, L]], [[R, T]], [[R, L]], [[B, R]], [[T, L], [B, R]], [[B, T]], [[B, L]], [[L, B]], [[T, B]], [[R, T], [L, B]], [[R, B]], [[L, R]], [[T, R]], [[L, T]]][code]
        .forEach(([a, b]) => add(a, b));
    }

  const loops = [];
  while (next.size) {
    const loop = [];
    let e = next.keys().next().value;
    while (next.has(e)) { loop.push(points.get(e)); const n = next.get(e); next.delete(e); e = n; }
    const simple = simplify(loop, 0.35).map(([x, y]) => new THREE.Vector2(((x + 0.5) / N) * 2 - 1, 1 - ((y + 0.5) / N) * 2));
    const area = Math.abs(THREE.ShapeUtils.area(simple));
    if (simple.length > 3 && area > 0.00015) loops.push({ points: simple, area });
  }
  loops.sort((a, b) => b.area - a.area).splice(300);

  const shapes = [];
  loops.forEach((loop, i) => {
    const parents = loops.slice(0, i).filter((o) => inside(loop.points[0], o.points));
    loop.solid = parents.length % 2 === 0;
    if (loop.solid) { loop.shape = new THREE.Shape(loop.points); shapes.push(loop.shape); }
    else parents.at(-1).shape?.holes.push(new THREE.Path(loop.points));
  });
  return shapes;
}

function inside(p, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function simplify(points, tolerance) {       // Douglas-Peucker, iterative
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = points[a], dx = points[b][0] - ax, dy = points[b][1] - ay, len = Math.hypot(dx, dy);
    let worst = tolerance, index = -1;
    for (let i = a + 1; i < b; i++) {
      const x = points[i][0] - ax, y = points[i][1] - ay;
      const d = len < 1e-6 ? Math.hypot(x, y) : Math.abs(x * dy - y * dx) / len;
      if (d > worst) { worst = d; index = i; }
    }
    if (index > 0) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Average brightness of the visible pixels, 0..1. */
function lightness(px) {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { sum += Math.min(px[i], px[i + 1], px[i + 2]); n++; }
  return n ? sum / n / 255 : 0;
}

function isBlack(px) {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { sum += Math.max(px[i], px[i + 1], px[i + 2]); n++; }
  return n > 0 && sum / n < 48;
}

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

  const colours = centres.map(([r, g, b]) => new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace));
  const hsl = {};
  const greyscale = colours.every((c) => c.getHSL(hsl).s < 0.12);
  if (!colours.length || greyscale) {
    // Nothing to work with in a black or white logo, so add accents that flatter it.
    const light = '#f4f2ee', accents = ['#ff5a36', '#3ec7c2', '#ffc24b', '#7a5cff'];
    return [light, ...accents];
  }
  // One colour among black, white or grey is a deliberate choice: add only darker shades, never a new hue.
  const neutral = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b) < 0.12;
  if (colours.some(neutral)) {
    for (let i = 0; colours.length < 5; i++) colours.push(colours[i].clone().multiplyScalar(neutral(colours[i]) ? 0.3 : 0.45));
  }
  for (let i = 0; colours.length < 5; i++) {  // too few colours: derive neighbours of the ones there are
    const base = colours[i].getHSL({});
    colours.push(new THREE.Color().setHSL((base.h + (i % 2 ? 0.92 : 0.09)) % 1, Math.max(0.4, base.s), Math.min(0.75, Math.max(0.35, base.l + (i % 2 ? -0.12 : 0.14)))));
  }
  return colours.map((c) => `#${c.getHexString()}`);
}
