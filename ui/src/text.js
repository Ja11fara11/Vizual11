import * as THREE from 'three';
import { unusable } from './files.js';
import { blobOf } from './media.js';
import { parseLines } from './lyrics.js';

export const FONTS = { Sans: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif', Condensed: '"Bahnschrift Condensed", "Arial Narrow", sans-serif', Heavy: 'Impact, "Arial Black", sans-serif', Serif: 'Georgia, "Times New Roman", serif', Mono: 'Consolas, Menlo, monospace', Script: '"Segoe Script", "Brush Script MT", cursive' };
export const LOOKS = ['Still', 'Rise', 'Spell', 'Stack', 'Sweep', 'Ring'];
export const HANDOVERS = ['Cut', 'Fade', 'Spring'];
export const emptyText = () => ({ lines: '', on: 0, look: 'Still', handover: 'Fade', font: 'Sans', system: '', own: null, weight: 700, every: 1, colour: 'light', clean: true });
/** The words of every line. A line with a time and nothing else is empty: it clears the picture. */
export const linesOf = (text) => parseLines(text.lines).map((l) => l.text);

const loaded = new Set();
const W = 1280, H = 640, spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-7 * t) * Math.cos(11 * t));

/** Words on their own layer. Everything follows the engine's clock, so a render repeats exactly. */
export class TextLayer {
  constructor(engine) {
    this.engine = engine;
    this.canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.premultiplyAlpha = true;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.reset();
  }
  reset() { this.shown = this.last = ''; this.since = 9; this.count = 0; this.drawn = ''; }

  family(text) {
    if (text.system && !text.own) return `"${text.system.replace(/["\\]/g, '')}", ${FONTS.Sans}`;
    if (!text.own) return FONTS[text.font] ?? FONTS.Sans;
    const name = `own-${text.own.id.replace(/\W/g, '')}`;
    if (!loaded.has(name)) {
      loaded.add(name);
      blobOf(text.own).then((b) => b.arrayBuffer()).then((b) => new FontFace(name, b).load()).then((f) => { document.fonts.add(f); this.drawn = ''; })
        .catch(() => this.engine.onProblem?.(unusable(text.own.name, 'font', 'can’t be used as a font').message));
    }
    return `${name}, ${FONTS.Sans}`;
  }

  /** Returns false when there is nothing to show. A pinned line comes first, then the one whose time has come, then the one stepped to by hand. */
  update(dt, hit, text, line, palette) {
    const all = parseLines(text.lines), now = all[(line || (this.engine.line ?? text.on)) - 1]?.text ?? '';
    if (now !== this.shown) { this.last = this.shown; this.shown = now; this.since = 0; this.count = 0; } else this.since += dt;
    if (hit) this.count++;
    const settled = this.since > 1.5;
    if (!now && settled) return false;
    const { look } = text, still = settled && look !== 'Sweep' && look !== 'Ring' && look !== 'Stack';
    const key = still ? JSON.stringify([now, text, look === 'Spell' ? this.count : 0, look === 'Rise' ? this.engine.audio.kick > 0.02 && this.engine.audio.kick.toFixed(2) : 0, palette.map((c) => c.getHex())]) : '';
    if (key && key === this.drawn) return true;
    this.drawn = key;
    this.draw(text, palette);
    this.texture.needsUpdate = true;
    return true;
  }

  draw(text, palette) {
    const g = this.canvas.getContext('2d', { willReadFrequently: true }), t = this.since, step = Math.floor(this.count / (text.every || 1));
    const colour = text.colour === 'light' ? '#f4f2ee' : `#${palette[Number(text.colour)]?.getHexString() ?? 'ffffff'}`;
    g.clearRect(0, 0, W, H);
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const put = (line, alpha, enter) => {
      if (!line || alpha <= 0) return;
      const letters = [...line], base = 190;
      const setFont = (px, weight = text.weight) => { g.font = `${weight} ${px}px ${this.family(text)}`; };
      setFont(base);
      const size = Math.min(base, (base * W * 0.94) / Math.max(1, g.measureText(line).width));
      setFont(size);
      const width = g.measureText(line).width, at = (i) => (W - width) / 2 + g.measureText(letters.slice(0, i).join('')).width;
      g.fillStyle = g.strokeStyle = colour;
      const letter = (i, x, y, a = 1, sx = 1, sy = 1) => { const w = g.measureText(letters[i]).width; g.save(); g.globalAlpha = Math.max(0, Math.min(1, a * alpha)); g.translate(x + w / 2, y); g.scale(sx, sy); g.fillText(letters[i], -w / 2, 0); g.restore(); };
      const rise = (i) => (enter && (text.handover === 'Spring' || text.look === 'Rise') ? spring(t - i * 0.03) : 1);
      if (text.look === 'Stack') {
        const turn = step + spring(this.sinceStep(step, t));
        for (let r = -3; r <= 3; r++) {
          const a = (r + 1 - (turn % 1 || 1)) * 0.42, y = H / 2 + Math.sin(a) * H * 0.46, k = Math.cos(a);
          g.save(); g.globalAlpha = alpha * Math.max(0, k) ** 2; g.translate(W / 2, y); g.scale(1, Math.max(0.05, k)); g.lineWidth = 2;
          if (r === 0) g.fillText(line, -width / 2, 0); else g.strokeText(line, -width / 2, 0);
          g.restore();
        }
      } else if (text.look === 'Ring') {
        const copy = `${line}   `, chars = [...copy], angle = t * 0.5, R = W * 0.36; setFont(size * 0.42);
        const widths = chars.map((c) => g.measureText(c).width), total = widths.reduce((a, b) => a + b, 0), copies = Math.max(1, Math.round((2 * Math.PI * R) / total)), items = [];
        let pos = 0;
        for (let c = 0; c < copies; c++) for (let i = 0; i < chars.length; i++) { items.push({ c: chars[i], w: widths[i], a: ((pos + widths[i] / 2) / (total * copies)) * 2 * Math.PI + angle }); pos += widths[i]; }
        items.sort((a, b) => Math.cos(a.a) - Math.cos(b.a));
        for (const { c, w, a } of items) { const z = Math.cos(a); g.save(); g.globalAlpha = alpha * (0.25 + 0.75 * (z * 0.5 + 0.5)); g.translate(W / 2 + Math.sin(a) * R, H / 2 + z * H * 0.16); g.scale((0.75 + 0.25 * z) * Math.abs(z), 0.75 + 0.25 * z); g.fillText(c, -w / 2, 0); g.restore(); }
      } else letters.forEach((c, i) => {
        if (text.look === 'Sweep') { const k = Math.exp(-(((t * 1.1) % 1.6 - 0.3 - i / letters.length) ** 2) * 40); letter(i, at(i), H / 2, 0.45 + 0.55 * k, 1 + 0.18 * k, 1 + 0.35 * k); return; }
        const r = rise(i), pop = text.look === 'Rise' ? 1 + 0.10 * this.engine.audio.kick : 1, lit = text.look === 'Spell' ? (step % letters.length === i ? 1 : 0.3) : 1;
        letter(i, at(i), H / 2 + (1 - r) * size * 0.8, lit * Math.min(1, r * 2), pop, pop);
      });
    };
    const cut = text.handover === 'Cut', fade = text.handover === 'Fade';
    if (!cut) put(this.last, 1 - t / 0.25, false);
    put(this.shown, cut ? 1 : fade ? (t - 0.3) / 0.35 : 1, true);
  }
  /** How far the words reach across their picture, half its width and height being 1. */
  extent(text) {
    const g = this.canvas.getContext('2d', { willReadFrequently: true }), line = this.shown || linesOf(text)[0] || 'Words', base = 190;
    if (text.look === 'Ring') return [0.86, 0.6];
    g.font = `${text.weight} ${base}px ${this.family(text)}`;
    const wide = g.measureText(line).width, k = Math.min(1, (W * 0.94) / Math.max(1, wide));
    return [Math.max(0.05, (wide * k) / W), text.look === 'Stack' ? 0.95 : (base * k * 1.15) / H];
  }
  sinceStep(step, t) { if (step !== this.stepSeen) { this.stepSeen = step; this.stepAt = t; } return t - this.stepAt; }
}
