import { Engine } from './engine.js';
import { SPECTRUM, WAVE, audio } from './audio.js';
import { FEEDBACK } from './scenes/photofx.js';
import { complete } from './looks.js';
import { emptyText } from './text.js';

export const W = 256, H = 144;
const pause = () => new Promise((ok) => { requestAnimationFrame(ok); });

/** One moment of made-up music, so that pictures do not depend on what plays now. */
export function beat(a, t, bpm = 126) {
  const x = (t * bpm) / 60, k = Math.exp(-(x % 1) * 6), hat = Math.exp(-((x * 2) % 1) * 9);
  a.bands.set([k * 0.9, 0.55, 0.5, hat * 0.8]);
  a.kick = k; a.kickCount = Math.floor(x); a.rms = 0.55 + 0.35 * k; a.peak = 0.9; a.width = 0.3; a.correlation = 0.8;
  for (let i = 0; i < SPECTRUM; i++) a.spectrum[i] = Math.max(0, (i < 14 ? k : 0.55) * (0.95 - i / 110) * (0.65 + 0.35 * Math.sin(i * 1.7 + t * 5)));
  for (let i = 0; i < WAVE; i++) { a.wave[i] = 0.5 + 0.3 * k * Math.sin(i * 0.2 + t * 20) + 0.1 * Math.sin(i * 0.9 + t * 9); a.side[i] = 0.5 + 0.2 * Math.sin(i * 0.31 + t * 13); }
}
export const quietAudio = () => ({ bands: new Float32Array(4), kick: 0, kickCount: 0, rms: 0, peak: 0, correlation: 1, width: 0, spectrum: new Float32Array(SPECTRUM), wave: new Float32Array(WAVE).fill(0.5), side: new Float32Array(WAVE).fill(0.5), heard: 0, parts: [], partHits: [] });

/** Small moving pictures of whole looks, with your own logo, photo and colours. A second engine draws them, so the big picture is never disturbed. */
export class Miniature {
  constructor(parent) {
    this.parent = parent;
    this.engine = new Engine(null, parent);
    this.engine.exact = true;
    this.engine.setSize(W, H);
    this.made = quietAudio();
    this.turn = Promise.resolve();
    this.playing = 0;
  }
  /** One at a time: a look has to be finished before the next one starts. */
  alone(job) { const next = this.turn.then(job, job); this.turn = next.catch(() => {}); return next; }

  async show(look, colours) {
    const { engine, parent } = this, p = complete(look), mods = look.mods ?? {};
    Object.assign(engine.values, p, { energy: 0.5, flashGuard: 0, fade: 1 });
    if (engine.logo !== parent.logo) engine.setLogo(parent.logo);
    if (this.extras !== parent.extras) { this.extras = parent.extras; engine.setExtras({ ...parent.extras, text: emptyText(), marks: [], knobs: [] }); }
    const job = engine.prepare(engine.values, mods);
    if (job) await job;
    engine.setPalette(look.palette ?? colours);
    engine.reset();
    return { p, mods };
  }
  async read() {
    const { engine } = this, raw = new Uint8Array(W * H * 4), image = new ImageData(W, H);
    await engine.renderer.readRenderTargetPixelsAsync(engine.picture, 0, 0, W, H, raw);
    for (let y = 0; y < H; y++) image.data.set(raw.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4);
    return image;
  }

  /** A still, taken just after a kick. `wanted` may call it off. */
  still(look, colours, wanted = () => true) {
    return this.alone(async () => {
      while (this.playing && wanted()) await pause();
      if (!wanted()) return null;
      const { p, mods } = await this.show(look, colours), { engine } = this;
      // What builds up over time needs a second or two; everything else is there at once.
      const slow = p.trails > 0 || p.time > 0 || [6, 9].includes(p.scene) || [7, 10].includes(p.layer) || FEEDBACK.has((p.picture || p.mode) - 1), frames = slow ? 44 : 9;
      engine.audio = this.made;
      engine.time = 4;
      for (let i = 0; i < frames; i++) {
        beat(this.made, 4.86 - (frames - 1 - i) / 30);
        engine.render(1 / 30, mods);
        if (i % 5 === 4) { await pause(); if (!wanted()) return null; }
      }
      return this.read();
    });
  }

  /** Runs a look live in a small canvas until stop() is called. */
  play(look, colours, canvas) {
    const mine = (this.playing = (this.count = (this.count ?? 0) + 1)), g = canvas.getContext('2d');
    this.alone(async () => {
      if (this.playing !== mine) return;
      const { mods } = await this.show(look, colours), { engine } = this;
      engine.audio = audio;
      engine.time = 4;
      let last = performance.now();
      while (this.playing === mine && canvas.isConnected) {
        await pause();
        const now = performance.now();
        if (now - last < 30) continue;
        engine.render(Math.min(0.1, (now - last) / 1000), mods);
        last = now;
        const image = await this.read();
        if (this.playing === mine) g.putImageData(image, 0, 0);
      }
      if (this.playing === mine) this.playing = 0;
    });
  }
  stop() { this.playing = 0; }
}
