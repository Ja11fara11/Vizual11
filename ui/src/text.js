import * as THREE from 'three';
import { unusable } from './files.js';
import { blobOf } from './media.js';
import { parseLines } from './lyrics.js';
import { pieces, shortened, styleOf, wrap } from './wording.js';

export const FONTS = { Sans: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif', Condensed: '"Bahnschrift Condensed", "Arial Narrow", sans-serif', Heavy: 'Impact, "Arial Black", sans-serif', Serif: 'Georgia, "Times New Roman", serif', Mono: 'Consolas, Menlo, monospace', Script: '"Segoe Script", "Brush Script MT", cursive' };
export const LOOKS = ['Still', 'Rise', 'Spell', 'Stack', 'Sweep', 'Ring'];
export const HANDOVERS = ['Cut', 'Fade', 'Spring'];
export const emptyText = () => ({ lines: '', on: 0, look: 'Still', handover: 'Fade', font: 'Sans', system: '', own: null, weight: 700, every: 1, colour: 'light', clean: true });
/** The words of every line. A line with a time and nothing else is empty: it clears the picture. */
export const linesOf = (text) => parseLines(text.lines).map((l) => l.text);

/** Which line was stepped to by hand. Words may have been cut down since. */
export const lineOn = (text) => Math.min(text.on, parseLines(text.lines).length);

const loaded = new Set();
const W = 1280, H = 640, BASE = 190, LEAD = 1.14, spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-7 * t) * Math.cos(11 * t));
/** Looks that draw a line over and over, and so take it in one row. */
export const ROUND = new Set(['Stack', 'Ring']);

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
    this.scale = 1; this.high = H;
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

  /** Returns false when there is nothing to show. A pinned line comes first, then the one whose time has come, then the one stepped to by hand.
      `style` and `most` rows are parameters; `size` is how large the words are on the picture. */
  update(dt, hit, text, line, palette, { style = 0, most = 1, size = 1 } = {}) {
    const all = parseLines(text.lines), now = all[(line || (this.engine.line ?? Math.min(text.on, all.length))) - 1]?.text ?? '';
    if (now !== this.shown) { this.last = this.shown; this.shown = now; this.since = 0; this.count = 0; } else this.since += dt;
    if (hit) this.count++;
    this.style = styleOf(style); this.most = most;
    this.pace = Math.min(1 / 18, 2.2 / Math.max(1, now.length));                                  // seconds for a letter that is typed
    const settled = this.since > (this.style.typed ? Math.max(1.5, now.length * this.pace + 0.7) : 1.5);
    if (!now && settled) return false;
    // As many pixels as the words cover on the picture: letters stay crisp in 4K. Live there is a limit, because every moving letter has to be drawn and sent to the graphics card.
    const { width, height } = this.engine.picture, scale = Math.min(this.engine.exact ? 3 : 2, Math.max(1, Math.ceil((Math.min(width, height) * 0.92 * size) / W / 0.5 - 0.02) * 0.5));
    const { look } = text, still = settled && look !== 'Sweep' && look !== 'Ring' && look !== 'Stack';
    const key = still ? JSON.stringify([now, text, style, most, scale, look === 'Spell' ? this.count : 0, look === 'Rise' ? this.engine.audio.kick > 0.02 && this.engine.audio.kick.toFixed(2) : 0, palette.map((c) => c.getHex())]) : '';
    if (key && key === this.drawn) return true;
    this.drawn = key;
    this.fit(text, scale);
    this.draw(text, palette);
    this.texture.needsUpdate = true;
    return true;
  }

  setFont(g, px, text) { g.font = `${text.weight} ${px}px ${this.family(text)}`; }
  /** A line as it is laid out: its rows, and how large its letters are. */
  layout(g, line, text) {
    const most = ROUND.has(text.look) ? 1 : this.most ?? 1, room = W * 0.94;
    line = shortened(line, most);
    if (this.style?.caps) line = line.toLocaleUpperCase();
    this.setFont(g, BASE, text);
    const rows = wrap(line, most, (s) => g.measureText(s).width, room), widest = Math.max(1, ...rows.map((r) => g.measureText(r).width));
    return { rows, size: Math.min(BASE, (BASE * room) / widest) };
  }
  /** The canvas is as fine as it has to be, and as high as the rows need. */
  fit(text, scale) {
    const g = this.canvas.getContext('2d', { willReadFrequently: true }), tall = (line) => { const { rows, size } = this.layout(g, line, text); return rows.length < 2 ? 0 : (rows.length + 0.5) * size * LEAD; };
    const high = this.most > 1 ? Math.max(H, Math.ceil(Math.max(tall(this.shown), tall(this.last)) / 64) * 64) : H;
    if (this.scale === scale && this.high === high) return;
    Object.assign(this, { scale, high });
    this.canvas.width = W * scale; this.canvas.height = high * scale;
    this.texture.dispose();                                        // another size is another texture
  }

  draw(text, palette) {
    const g = this.canvas.getContext('2d', { willReadFrequently: true }), t = this.since, step = Math.floor(this.count / (text.every || 1)), { style, high } = this;
    const colour = text.colour === 'light' ? '#f4f2ee' : `#${palette[Number(text.colour)]?.getHexString() ?? 'ffffff'}`, rgb = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255);
    // What stands against the letters: dark behind light ones, light behind dark ones.
    this.ink = rgb; this.against = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.3 ? [0.015, 0.015, 0.02] : [0.95, 0.94, 0.92];
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.clearRect(0, 0, W, high);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.lineJoin = 'round';
    const put = (line, alpha, enter) => {
      if (!line || alpha <= 0) return;
      const { rows, size } = this.layout(g, line, text), typed = style.typed && enter ? Math.floor(t / this.pace) : Infinity;
      const setFont = (px) => this.setFont(g, px, text);
      setFont(size);
      g.fillStyle = g.strokeStyle = colour;
      let before = 0;                                              // letters in the rows above
      rows.forEach((row, n) => {
        const { list: letters, right } = pieces(row), middle = high / 2 + (n - (rows.length - 1) / 2) * size * LEAD;
        g.direction = right ? 'rtl' : 'ltr';
        const width = g.measureText(row).width, left = (W - width) / 2, upTo = (i) => g.measureText(letters.slice(0, i).join('')).width, at = (i) => (right ? W - left - upTo(i + 1) : left + upTo(i));
        const letter = (i, x, y, a = 1, sx = 1, sy = 1) => { const w = g.measureText(letters[i]).width; g.save(); g.globalAlpha = Math.max(0, Math.min(1, a * alpha)); g.translate(x + w / 2, y); g.scale(sx, sy); g.fillText(letters[i], -w / 2, 0); g.restore(); };
        const rise = (i) => (enter && !style.typed && (text.handover === 'Spring' || text.look === 'Rise') ? spring(t - (before + i) * 0.03) : 1);
        if (style.box && text.look !== 'Ring') {
          const [r, v, b] = this.against.map((x) => Math.round(x * 255)), much = enter && text.handover !== 'Cut' ? Math.min(1, t * 5) : 1, wide = text.look === 'Stack' ? 1.04 : 1;
          g.save(); g.globalAlpha = Math.min(1, alpha) * much; g.fillStyle = `rgba(${r},${v},${b},0.86)`;
          g.fillRect(Math.max(0, left - size * 0.24 * wide), middle - size * LEAD * 0.5, Math.min(W, width + size * 0.48 * wide), size * LEAD + (n < rows.length - 1 ? 0.5 : 0)); g.restore();
        }
        if (text.look === 'Stack') {
          const turn = step + spring(this.sinceStep(step, t)), shown = typed < letters.length ? letters.slice(0, typed).join('') : row;
          for (let r = -3; r <= 3; r++) {
            const a = (r + 1 - (turn % 1 || 1)) * 0.42, y = high / 2 + Math.sin(a) * high * 0.46, k = Math.cos(a);
            g.save(); g.globalAlpha = alpha * Math.max(0, k) ** 2; g.translate(W / 2, y); g.scale(1, Math.max(0.05, k)); g.lineWidth = 2;
            if (r === 0) g.fillText(shown, -width / 2, 0); else g.strokeText(shown, -width / 2, 0);
            g.restore();
          }
        } else if (text.look === 'Ring') {
          const chars = [...letters, ...(right ? [' ', ' ', ' '] : ' '.repeat(3))], angle = t * 0.5, R = W * 0.36; setFont(size * 0.42);
          if (right) chars.reverse();
          const widths = chars.map((c) => g.measureText(c).width), total = widths.reduce((a, b) => a + b, 0), copies = Math.max(1, Math.round((2 * Math.PI * R) / total)), items = [];
          let pos = 0;
          for (let c = 0; c < copies; c++) for (let i = 0; i < chars.length; i++) { if ((right ? chars.length - 1 - i : i) < typed) items.push({ c: chars[i], w: widths[i], a: ((pos + widths[i] / 2) / (total * copies)) * 2 * Math.PI + angle }); pos += widths[i]; }
          items.sort((a, b) => Math.cos(a.a) - Math.cos(b.a));
          for (const { c, w, a } of items) { const z = Math.cos(a); g.save(); g.globalAlpha = alpha * (0.25 + 0.75 * (z * 0.5 + 0.5)); g.translate(W / 2 + Math.sin(a) * R, high / 2 + z * H * 0.16); g.scale((0.75 + 0.25 * z) * Math.abs(z), 0.75 + 0.25 * z); g.fillText(c, -w / 2, 0); g.restore(); }
        } else letters.forEach((c, i) => {
          if (before + i >= typed) return;
          if (text.look === 'Sweep') { const k = Math.exp(-(((t * 1.1) % 1.6 - 0.3 - i / letters.length) ** 2) * 40); letter(i, at(i), middle, 0.45 + 0.55 * k, 1 + 0.18 * k, 1 + 0.35 * k); return; }
          const r = rise(i), pop = text.look === 'Rise' ? 1 + 0.10 * this.engine.audio.kick : 1, lit = text.look === 'Spell' && letters.length > 1 ? (step % letters.length === i ? 1 : 0.3) : 1;
          letter(i, at(i), middle + (1 - r) * size * 0.8, lit * Math.min(1, r * 2), pop, pop);
        });
        // The place where it is typed.
        const here = typed - before, most = letters.length;
        if (style.typed && enter && !ROUND.has(text.look) && here >= 0 && (here < most || (n === rows.length - 1 && here < most + 0.7 / this.pace && Math.floor(t * 3.5) % 2 === 0))) g.fillRect((right ? W - left - upTo(Math.min(here, most)) - size * 0.1 : left + upTo(Math.min(here, most)) + size * 0.04), middle - size * 0.4, size * 0.055, size * 0.78);
        before += most;
      });
    };
    const cut = text.handover === 'Cut', fade = text.handover === 'Fade';
    if (!cut && !style.typed) put(this.last, 1 - t / 0.25, false);
    put(this.shown, cut || style.typed ? 1 : fade ? (t - 0.3) / 0.35 : 1, true);
  }
  /** Shadow, outline and hollow letters are made on the graphics card, out of the letters that are drawn here. */
  /** Words made to be read on anything. */
  get sharp() { return !!this.style?.box || this.style?.edge === 1 || this.style?.edge === 2; }
  get plain() { return !this.look.uEdge && this.high === H; }
  get look() { return { uEdge: this.style?.edge ?? (this.style?.box && this.engine.extras.text?.look === 'Ring' ? 1 : 0), uInk: this.ink, uAgainst: this.against, uTall: W / this.high }; }

  /** How far the words reach across their picture: half its width, and half of half its width, being 1. */
  extent(text) {
    const g = this.canvas.getContext('2d', { willReadFrequently: true }), line = this.shown || linesOf(text)[0] || 'Words';
    if (text.look === 'Ring') return [0.86, 0.6];
    const { rows, size } = this.layout(g, line, text);
    this.setFont(g, size, text);
    const wide = Math.max(...rows.map((r) => g.measureText(r).width));
    return [Math.max(0.05, wide / W), text.look === 'Stack' ? 0.95 : ((1 + (rows.length - 1) * (LEAD / 1.15)) * size * 1.15) / H];
  }
  sinceStep(step, t) { if (step !== this.stepSeen) { this.stepSeen = step; this.stepAt = t; } return t - this.stepAt; }
}
