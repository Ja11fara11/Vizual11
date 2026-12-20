import type { AudioAnalysisFrame, LogoTransform, VisualParams } from '../types';

interface LogoParticle {
  homeX: number; // normalized -0.5..0.5
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  seed: number;
  luma: number;
}

interface ProcessedLogo {
  key: string;
  canvas: HTMLCanvasElement; // 512x512 normalized with alpha keying & invert
  tintCanvas: HTMLCanvasElement;
  rCanvas: HTMLCanvasElement;
  gCanvas: HTMLCanvasElement;
  bCanvas: HTMLCanvasElement;
  gridAlpha: Float32Array; // 96x96 fast mask for halftone
  particles: LogoParticle[];
  aspect: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [244, 244, 245];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function formatTimecode(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

export class VisualizerEngine {
  private processed: ProcessedLogo | null = null;
  private sourceImg: HTMLImageElement | null = null;
  private sourceUrl = '';
  private grainCanvas: HTMLCanvasElement;
  private echoCanvas: HTMLCanvasElement;
  private echoCtx: CanvasRenderingContext2D;
  private scratchCanvas: HTMLCanvasElement;
  private scratchCtx: CanvasRenderingContext2D;
  private phase = 0;
  private shockwaves: { radius: number; alpha: number }[] = [];
  private lastTransient = 0;

  constructor() {
    this.grainCanvas = this.createGrainTile(256);
    this.echoCanvas = document.createElement('canvas');
    this.echoCanvas.width = 640;
    this.echoCanvas.height = 360;
    this.echoCtx = this.echoCanvas.getContext('2d')!;

    this.scratchCanvas = document.createElement('canvas');
    this.scratchCanvas.width = 512;
    this.scratchCanvas.height = 512;
    this.scratchCtx = this.scratchCanvas.getContext('2d')!;
  }

  private createGrainTile(size: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    let seed = 4201;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 48271) % 2147483647;
      const v = (seed & 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  async loadLogoImage(dataUrl: string): Promise<void> {
    if (this.sourceUrl === dataUrl && this.sourceImg) return;
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.sourceImg = img;
        this.sourceUrl = dataUrl;
        this.processed = null;
        resolve();
      };
      img.onerror = () => reject(new Error('Could not decode logo image.'));
      img.src = dataUrl;
    });
  }

  resetSimulation(): void {
    this.phase = 0;
    this.shockwaves = [];
    this.lastTransient = 0;
    this.echoCtx.clearRect(0, 0, this.echoCanvas.width, this.echoCanvas.height);
    if (this.processed) {
      for (const p of this.processed.particles) {
        p.x = p.homeX;
        p.y = p.homeY;
        p.vx = 0;
        p.vy = 0;
      }
    }
  }

  private ensureProcessedLogo(logo: LogoTransform, visual: VisualParams): ProcessedLogo | null {
    if (!this.sourceImg) return null;
    const key = [
      logo.dataUrl.slice(0, 64),
      logo.dataUrl.length,
      logo.invertColors ? 1 : 0,
      logo.removeLightBg ? 1 : 0,
      logo.bgThreshold.toFixed(2),
      logo.tintEnabled ? visual.primaryColor : 'raw',
      visual.secondaryColor,
      visual.accentColor,
    ].join('|');

    if (this.processed && this.processed.key === key) {
      return this.processed;
    }

    const size = 512;
    const base = document.createElement('canvas');
    base.width = size;
    base.height = size;
    const bctx = base.getContext('2d', { willReadFrequently: true })!;

    const nw = this.sourceImg.naturalWidth || 512;
    const nh = this.sourceImg.naturalHeight || 512;
    const aspect = nw / nh;
    let dw = size * 0.88;
    let dh = dw / aspect;
    if (dh > size * 0.88) {
      dh = size * 0.88;
      dw = dh * aspect;
    }
    const dx = (size - dw) / 2;
    const dy = (size - dh) / 2;
    bctx.drawImage(this.sourceImg, dx, dy, dw, dh);

    const imgData = bctx.getImageData(0, 0, size, size);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];
      let a = data[i + 3];

      if (logo.removeLightBg && a > 10) {
        const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (luma > logo.bgThreshold) {
          const fade = Math.max(0, 1 - (luma - logo.bgThreshold) / Math.max(0.02, 1 - logo.bgThreshold));
          a = Math.round(a * fade);
        }
      }

      if (logo.invertColors && a > 0) {
        r = 255 - r;
        g = 255 - g;
        b = 255 - b;
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
    bctx.putImageData(imgData, 0, 0);

    // Pre-build tinted silhouette
    const tintCanvas = document.createElement('canvas');
    tintCanvas.width = size;
    tintCanvas.height = size;
    const tctx = tintCanvas.getContext('2d')!;
    tctx.drawImage(base, 0, 0);
    if (logo.tintEnabled) {
      tctx.globalCompositeOperation = 'source-in';
      tctx.fillStyle = visual.primaryColor;
      tctx.fillRect(0, 0, size, size);
      tctx.globalCompositeOperation = 'source-over';
    }

    // Build RGB / chromatic split layers
    const makeChannel = (colorHex: string): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const cx = c.getContext('2d')!;
      cx.drawImage(base, 0, 0);
      cx.globalCompositeOperation = 'source-in';
      cx.fillStyle = colorHex;
      cx.fillRect(0, 0, size, size);
      cx.globalCompositeOperation = 'source-over';
      return c;
    };

    const rCanvas = makeChannel(visual.secondaryColor);
    const gCanvas = makeChannel(visual.primaryColor);
    const bCanvas = makeChannel(visual.accentColor);

    // Sample 96x96 mask for halftone mode
    const gridN = 96;
    const gridAlpha = new Float32Array(gridN * gridN);
    const step = size / gridN;
    for (let gy = 0; gy < gridN; gy++) {
      for (let gx = 0; gx < gridN; gx++) {
        const px = Math.min(size - 1, Math.floor((gx + 0.5) * step));
        const py = Math.min(size - 1, Math.floor((gy + 0.5) * step));
        const idx = (py * size + px) * 4;
        const a = data[idx + 3] / 255;
        const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
        gridAlpha[gy * gridN + gx] = a * Math.max(0.28, lum);
      }
    }

    // Sample particle anchors from opaque pixels
    const particles: LogoParticle[] = [];
    const sampleStep = 6;
    let seed = 9187;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let py = 4; py < size - 4; py += sampleStep) {
      for (let px = 4; px < size - 4; px += sampleStep) {
        const idx = (py * size + px) * 4;
        const a = data[idx + 3] / 255;
        if (a > 0.25) {
          const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
          const hx = px / size - 0.5 + (rand() - 0.5) * 0.004;
          const hy = py / size - 0.5 + (rand() - 0.5) * 0.004;
          particles.push({
            homeX: hx,
            homeY: hy,
            x: hx,
            y: hy,
            vx: 0,
            vy: 0,
            size: 0.75 + rand() * 0.95,
            seed: rand() * Math.PI * 2,
            luma: Math.max(0.35, lum),
          });
        }
      }
    }

    this.processed = {
      key,
      canvas: base,
      tintCanvas,
      rCanvas,
      gCanvas,
      bCanvas,
      gridAlpha,
      particles,
      aspect,
    };
    return this.processed;
  }

  renderFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams,
    timeSec: number,
    dt: number
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.phase += safeDt * visual.speed * (1 + audio.energy * 0.55);

    // Track kick-triggered shockwaves
    if (audio.transient > 0.52 && this.lastTransient <= 0.52) {
      this.shockwaves.push({ radius: 0.12, alpha: 0.75 * visual.intensity });
      if (this.shockwaves.length > 5) this.shockwaves.shift();
    }
    this.lastTransient = audio.transient;

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.radius += safeDt * (0.65 + audio.bass * 0.45) * visual.speed;
      sw.alpha *= Math.pow(0.22, safeDt * 1.4);
      if (sw.alpha < 0.015 || sw.radius > 1.35) {
        this.shockwaves.splice(i, 1);
      }
    }

    // 1. Background pass
    this.renderBackground(ctx, width, height, audio, visual);

    // 2. Active logo visualizer pass
    const proc = this.ensureProcessedLogo(logo, visual);
    const minDim = Math.min(width, height);
    const pulseScale = 1 + (audio.sub * 0.12 + audio.transient * 0.16) * visual.logoPulse * visual.intensity;
    const drawSize = minDim * 0.68 * logo.scale * pulseScale;
    const cx = width * (0.5 + logo.offsetX);
    const cy = height * (0.5 + logo.offsetY);

    if (proc) {
      ctx.save();
      switch (visual.mode) {
        case 'halftone':
          this.renderHalftone(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual);
          break;
        case 'liquid':
          this.renderLiquid(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual);
          break;
        case 'crt':
          this.renderCrt(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual);
          break;
        case 'echo':
          this.renderEcho(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual);
          break;
        case 'halo':
          this.renderHalo(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual);
          break;
        case 'particles':
          this.renderParticles(ctx, proc, width, height, cx, cy, drawSize, audio, logo, visual, safeDt);
          break;
      }
      ctx.restore();
    }

    // 3. Shockwave rings overlay (subtle architectural pulse)
    if (visual.glow > 0.1 && this.shockwaves.length > 0 && visual.mode !== 'particles') {
      ctx.save();
      for (const sw of this.shockwaves) {
        ctx.beginPath();
        ctx.arc(cx, cy, sw.radius * minDim * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(visual.secondaryColor, sw.alpha * 0.34);
        ctx.lineWidth = Math.max(1, minDim * 0.0022);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Optional subtle studio overlays
    if (visual.overlaySpectrum) {
      this.renderSpectrumOverlay(ctx, width, height, audio, visual);
    }
    if (visual.titleText || visual.subtitleText || visual.overlayTimecode) {
      this.renderTypographyOverlay(ctx, width, height, visual, timeSec, audio);
    }

    // 5. Film grain & vignette
    if (visual.grain > 0.01) {
      ctx.save();
      ctx.globalAlpha = visual.grain * 0.22;
      ctx.globalCompositeOperation = 'overlay';
      const pat = ctx.createPattern(this.grainCanvas, 'repeat');
      if (pat) {
        const ox = Math.floor((Math.sin(timeSec * 37.3) * 0.5 + 0.5) * 256);
        const oy = Math.floor((Math.cos(timeSec * 53.7) * 0.5 + 0.5) * 256);
        ctx.translate(-ox, -oy);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, width + 256, height + 256);
      }
      ctx.restore();
    }

    if (visual.vignette > 0.01) {
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        minDim * 0.28,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.76
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(visual.vignette * 0.78).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private renderBackground(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    audio: AudioAnalysisFrame,
    visual: VisualParams
  ): void {
    ctx.fillStyle = visual.bgColor;
    ctx.fillRect(0, 0, w, h);

    if (visual.bgStyle === 'radial') {
      const grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        0,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * (0.55 + audio.bass * 0.22)
      );
      grad.addColorStop(0, rgba(visual.secondaryColor, 0.14 + audio.sub * 0.12 * visual.intensity));
      grad.addColorStop(0.45, rgba(visual.primaryColor, 0.04));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (visual.bgStyle === 'mesh') {
      const ox = Math.sin(this.phase * 0.55) * w * 0.16;
      const oy = Math.cos(this.phase * 0.43) * h * 0.14;
      const g1 = ctx.createRadialGradient(w * 0.35 + ox, h * 0.4 + oy, 0, w * 0.35 + ox, h * 0.4 + oy, Math.max(w, h) * 0.55);
      g1.addColorStop(0, rgba(visual.secondaryColor, 0.16 + audio.bass * 0.14));
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const g2 = ctx.createRadialGradient(w * 0.68 - ox, h * 0.62 - oy, 0, w * 0.68 - ox, h * 0.62 - oy, Math.max(w, h) * 0.52);
      g2.addColorStop(0, rgba(visual.accentColor, 0.1 + audio.high * 0.1));
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);
    } else if (visual.bgStyle === 'grid') {
      const step = Math.max(26, Math.round(Math.min(w, h) / 22));
      const pulse = 0.055 + audio.bass * 0.05;
      ctx.strokeStyle = rgba(visual.primaryColor, pulse);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = (w % step) / 2; x <= w; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = (h % step) / 2; y <= h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Subtle center glow on grid mode
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.45);
      grad.addColorStop(0, rgba(visual.secondaryColor, 0.14 + audio.sub * 0.1));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private renderHalftone(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams
  ): void {
    const gridN = 96;
    const stride = Math.max(2, Math.round(3.6 - visual.density * 1.4)); // 1..3
    const cell = (drawSize / gridN) * stride;
    const x0 = cx - drawSize / 2;
    const y0 = cy - drawSize / 2;
    const maxR = cell * 0.56;

    // Ambient outer optical field dots
    const fieldStep = Math.max(24, Math.min(width, height) / (26 + visual.density * 14));
    ctx.fillStyle = rgba(visual.secondaryColor, 0.14 + audio.high * 0.16);
    for (let fy = fieldStep / 2; fy < height; fy += fieldStep) {
      for (let fx = fieldStep / 2; fx < width; fx += fieldStep) {
        const dx = fx - cx;
        const dy = fy - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < drawSize * 0.48) continue;
        const wave = Math.sin(dist * 0.025 - this.phase * 2.8) * 0.5 + 0.5;
        const r = (0.7 + wave * 1.3 * (0.4 + audio.sub * 0.9)) * Math.min(1.6, visual.intensity);
        if (r > 0.65) {
          ctx.beginPath();
          ctx.arc(fx, fy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Soft halo bloom underneath logo halftone
    if (visual.glow > 0.1) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.45, 0.12 + audio.bass * 0.25 * visual.glow);
      ctx.filter = `blur(${Math.round(Math.min(width, height) * 0.025 * visual.glow)}px)`;
      ctx.drawImage(proc.rCanvas, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
      ctx.restore();
    }

    // Main logo halftone matrix
    ctx.save();
    ctx.globalCompositeOperation = logo.blendMode;
    const splitPx = visual.chromaticSplit * (audio.transient * 8 + audio.high * 3) * (drawSize / 512);

    for (let gy = 0; gy < gridN; gy += stride) {
      const rowNorm = gy / gridN;
      const specIdx = Math.min(63, Math.floor(rowNorm * 63));
      const bandVal = audio.spectrum[specIdx];
      const waveX =
        Math.sin(rowNorm * 10 + this.phase * 3.1) *
        visual.distortion *
        (audio.bass * 16 + audio.transient * 10) *
        (drawSize / 512);

      for (let gx = 0; gx < gridN; gx += stride) {
        const maskVal = proc.gridAlpha[gy * gridN + gx];
        if (maskVal < 0.08) continue;

        const px = x0 + (gx + 0.5) * (drawSize / gridN) + waveX;
        const py = y0 + (gy + 0.5) * (drawSize / gridN);
        const distNorm = Math.hypot(gx / gridN - 0.5, gy / gridN - 0.5) * 2;
        const ripple = Math.sin(distNorm * 7 - this.phase * 3.8) * 0.22 * visual.distortion;

        const r =
          maxR *
          maskVal *
          (0.68 + bandVal * 0.52 * visual.intensity + ripple + audio.transient * 0.25) *
          logo.opacity;

        if (r < 0.5) continue;

        if (splitPx > 0.8) {
          ctx.fillStyle = rgba(visual.secondaryColor, 0.58 * logo.opacity);
          ctx.beginPath();
          ctx.arc(px - splitPx, py, r * 0.96, 0, Math.PI * 2);
          ctx.fill();
        }

        const isHighlight = maskVal * bandVal > 0.48 || audio.transient > 0.55;
        ctx.fillStyle = isHighlight
          ? rgba(visual.accentColor, Math.min(1, 0.72 + audio.high * 0.28) * logo.opacity)
          : rgba(visual.primaryColor, Math.min(1, 0.68 + maskVal * 0.32) * logo.opacity);

        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  private renderLiquid(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams
  ): void {
    const slices = Math.round(52 + visual.density * 48);
    const sliceH = drawSize / slices;
    const srcSliceH = proc.canvas.height / slices;
    const x0 = cx - drawSize / 2;
    const y0 = cy - drawSize / 2;

    // Chromatic bloom backing
    if (visual.glow > 0.08) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.6, (0.18 + audio.sub * 0.38) * visual.glow);
      ctx.filter = `blur(${Math.round(Math.min(width, height) * 0.028 * visual.glow)}px)`;
      const bloomScale = 1 + audio.bass * 0.08;
      ctx.drawImage(
        proc.rCanvas,
        cx - (drawSize * bloomScale) / 2,
        cy - (drawSize * bloomScale) / 2,
        drawSize * bloomScale,
        drawSize * bloomScale
      );
      ctx.restore();
    }

    const dispAmp =
      (audio.bass * 26 + audio.mid * 18 + audio.transient * 28) *
      visual.distortion *
      visual.intensity *
      (drawSize / 512);
    const rgbSplit =
      visual.chromaticSplit * (audio.transient * 16 + audio.bass * 7 + 1.5) * (drawSize / 512);

    ctx.save();
    ctx.globalCompositeOperation = logo.blendMode;
    ctx.globalAlpha = logo.opacity;

    for (let i = 0; i < slices; i++) {
      const t = i / slices;
      const spec = audio.spectrum[Math.min(63, Math.floor(t * 63))];
      const wave1 = Math.sin(t * Math.PI * 5 + this.phase * 3.2);
      const wave2 = Math.cos(t * Math.PI * 11 - this.phase * 2.1);
      const offsetX = (wave1 * 0.65 + wave2 * 0.35) * dispAmp * (0.35 + spec * 1.15);
      const stretch = 1 + spec * 0.09 * visual.distortion;
      const sw = drawSize * stretch;
      const sx = x0 - (sw - drawSize) / 2 + offsetX;
      const sy = y0 + i * sliceH;
      const srcY = i * srcSliceH;

      if (rgbSplit > 0.6) {
        ctx.save();
        ctx.globalAlpha = logo.opacity * 0.45;
        ctx.drawImage(proc.rCanvas, 0, srcY, proc.canvas.width, srcSliceH + 1, sx - rgbSplit, sy, sw, sliceH + 1);
        ctx.drawImage(proc.bCanvas, 0, srcY, proc.canvas.width, srcSliceH + 1, sx + rgbSplit, sy, sw, sliceH + 1);
        ctx.restore();
      }

      ctx.drawImage(proc.tintCanvas, 0, srcY, proc.canvas.width, srcSliceH + 1, sx, sy, sw, sliceH + 1);
    }

    ctx.restore();
  }

  private renderCrt(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams
  ): void {
    const x0 = cx - drawSize / 2;
    const y0 = cy - drawSize / 2;

    // Soft phosphor glow
    if (visual.glow > 0.05) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.7, (0.24 + audio.energy * 0.32) * visual.glow);
      ctx.filter = `blur(${Math.round(Math.min(width, height) * 0.024 * visual.glow)}px)`;
      ctx.drawImage(proc.rCanvas, x0, y0, drawSize, drawSize);
      ctx.restore();
    }

    // Glitch slice tearing driven by transients & high-end energy
    const bands = Math.round(20 + visual.density * 26);
    const bandH = drawSize / bands;
    const srcBandH = proc.canvas.height / bands;
    const split =
      visual.chromaticSplit * (audio.transient * 18 + audio.high * 10 + 2) * (drawSize / 512);
    const glitchProb = Math.min(0.85, 0.14 + audio.transient * 0.65 + audio.high * 0.25);

    ctx.save();
    ctx.globalCompositeOperation = logo.blendMode;
    for (let i = 0; i < bands; i++) {
      const hash = Math.sin(i * 12.9898 + Math.floor(this.phase * 14) * 78.233) * 43758.5453;
      const r = hash - Math.floor(hash);
      const isGlitch = r < glitchProb && audio.energy > 0.15;
      const tear = isGlitch
        ? (r * 2 - 1) * visual.distortion * (audio.transient * 46 + audio.mid * 20) * (drawSize / 512)
        : 0;

      const sy = y0 + i * bandH;
      const srcY = i * srcBandH;

      ctx.globalAlpha = logo.opacity * 0.55;
      ctx.drawImage(proc.rCanvas, 0, srcY, proc.canvas.width, srcBandH + 1, x0 + tear - split, sy, drawSize, bandH + 1);
      ctx.drawImage(proc.bCanvas, 0, srcY, proc.canvas.width, srcBandH + 1, x0 + tear + split, sy, drawSize, bandH + 1);
      ctx.globalAlpha = logo.opacity;
      ctx.drawImage(proc.tintCanvas, 0, srcY, proc.canvas.width, srcBandH + 1, x0 + tear, sy, drawSize, bandH + 1);
    }
    ctx.restore();

    // Horizontal CRT scanlines
    ctx.save();
    const scanGap = Math.max(3, Math.round(6 - visual.density * 1.5));
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    for (let y = 0; y < height; y += scanGap) {
      ctx.fillRect(0, y, width, 1);
    }

    // Sweeping phosphor hum bar
    const humY = ((this.phase * 0.35) % 1) * height;
    const humGrad = ctx.createLinearGradient(0, humY - 40, 0, humY + 40);
    humGrad.addColorStop(0, 'rgba(255,255,255,0)');
    humGrad.addColorStop(0.5, rgba(visual.primaryColor, 0.06 + audio.high * 0.06));
    humGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = humGrad;
    ctx.fillRect(0, humY - 40, width, 80);
    ctx.restore();
  }

  private renderEcho(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams
  ): void {
    // Persistent feedback buffer resized if needed
    const ew = Math.min(800, Math.max(320, Math.round(width * 0.55)));
    const eh = Math.round((ew * height) / Math.max(1, width));
    if (this.echoCanvas.width !== ew || this.echoCanvas.height !== eh) {
      this.echoCanvas.width = ew;
      this.echoCanvas.height = eh;
    }

    // Zoom previous echo frame outward
    this.scratchCanvas.width = ew;
    this.scratchCanvas.height = eh;
    this.scratchCtx.clearRect(0, 0, ew, eh);
    this.scratchCtx.drawImage(this.echoCanvas, 0, 0);

    const decay = Math.min(0.92, 0.45 + visual.feedback * 0.46);
    const zoom = 1.032 + audio.bass * 0.045 * visual.intensity;
    const rot = Math.sin(this.phase * 0.8) * 0.025 * visual.distortion;

    this.echoCtx.clearRect(0, 0, ew, eh);
    this.echoCtx.save();
    this.echoCtx.globalAlpha = decay;
    this.echoCtx.translate(ew * (0.5 + logo.offsetX), eh * (0.5 + logo.offsetY));
    this.echoCtx.rotate(rot);
    this.echoCtx.scale(zoom, zoom);
    this.echoCtx.drawImage(this.scratchCanvas, -ew * (0.5 + logo.offsetX), -eh * (0.5 + logo.offsetY));
    this.echoCtx.restore();

    // Stamp new echo silhouette
    const scaleFactor = ew / width;
    const eSize = drawSize * scaleFactor;
    this.echoCtx.save();
    this.echoCtx.globalCompositeOperation = 'lighter';
    this.echoCtx.globalAlpha = 0.25 + audio.energy * 0.35;
    this.echoCtx.drawImage(
      audio.transient > 0.42 ? proc.rCanvas : proc.bCanvas,
      ew * (0.5 + logo.offsetX) - eSize / 2,
      eh * (0.5 + logo.offsetY) - eSize / 2,
      eSize,
      eSize
    );
    this.echoCtx.restore();

    // Composite feedback tunnel onto main frame
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(1, 0.72 + audio.energy * 0.28);
    ctx.drawImage(this.echoCanvas, 0, 0, width, height);
    ctx.restore();

    // Crisp concentric geometric rings behind foreground logo
    const copies = Math.round(4 + visual.density * 5);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = copies; i >= 1; i--) {
      const f = i / copies;
      const sc = 1 + f * (0.85 + audio.sub * 0.55) * visual.intensity;
      const sz = drawSize * sc;
      const angle = Math.sin(this.phase + f * 3.0) * 0.08 * visual.distortion * f;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.globalAlpha = (1 - f) * 0.26 * (0.5 + audio.bass * 0.7);
      ctx.drawImage(i % 2 === 0 ? proc.rCanvas : proc.bCanvas, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }
    ctx.restore();

    // Sharp foreground logo
    ctx.save();
    ctx.globalCompositeOperation = logo.blendMode;
    ctx.globalAlpha = logo.opacity;
    ctx.drawImage(proc.tintCanvas, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
    ctx.restore();
  }

  private renderHalo(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams
  ): void {
    const minDim = Math.min(width, height);
    const baseR = drawSize * 0.52;

    // Volumetric spectral radial rays
    const bars = 64;
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < bars; i++) {
      const angle = (i / bars) * Math.PI * 2 + this.phase * 0.25;
      const mag = audio.spectrum[i % 64] * visual.intensity;
      const r0 = baseR * (0.94 + audio.sub * 0.06);
      const r1 = r0 + (minDim * 0.04 + mag * minDim * 0.16 * (0.55 + visual.density * 0.4));
      ctx.strokeStyle = i % 2 === 0 ? rgba(visual.secondaryColor, 0.22 + mag * 0.55) : rgba(visual.primaryColor, 0.14 + mag * 0.38);
      ctx.lineWidth = Math.max(1.2, (minDim / 520) * (1.2 + mag * 1.6));
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * r0, Math.sin(angle) * r0);
      ctx.lineTo(Math.cos(angle) * r1, Math.sin(angle) * r1);
      ctx.stroke();
    }

    // Concentric warped contour rings
    const ringCount = Math.round(2 + visual.density * 2.5);
    for (let r = 0; r < ringCount; r++) {
      const ringR = baseR * (1.06 + r * 0.13 + audio.bass * 0.08);
      ctx.beginPath();
      const segs = 96;
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const spec = audio.spectrum[Math.floor(((s % segs) / segs) * 63)];
        const wobble =
          Math.sin(theta * (3 + r * 2) + this.phase * (1.6 + r * 0.5)) *
          visual.distortion *
          (8 + spec * 24) *
          (minDim / 720);
        const rad = ringR + wobble;
        const px = Math.cos(theta) * rad;
        const py = Math.sin(theta) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = rgba(r === 0 ? visual.secondaryColor : visual.primaryColor, 0.26 - r * 0.04 + audio.mid * 0.2);
      ctx.lineWidth = r === 0 ? 1.5 : 1;
      ctx.stroke();
    }
    ctx.restore();

    // Soft multi-pass glow behind the logo silhouette
    if (visual.glow > 0.05) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.65, (0.22 + audio.sub * 0.36) * visual.glow);
      ctx.filter = `blur(${Math.round(minDim * 0.032 * visual.glow)}px)`;
      ctx.drawImage(proc.rCanvas, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
      ctx.restore();
    }

    // Subtle chromatic offset
    const split = visual.chromaticSplit * (audio.transient * 10 + audio.high * 4) * (drawSize / 512);
    ctx.save();
    ctx.globalCompositeOperation = logo.blendMode;
    if (split > 0.5) {
      ctx.globalAlpha = logo.opacity * 0.45;
      ctx.drawImage(proc.rCanvas, cx - drawSize / 2 - split, cy - drawSize / 2, drawSize, drawSize);
      ctx.drawImage(proc.bCanvas, cx - drawSize / 2 + split, cy - drawSize / 2, drawSize, drawSize);
    }
    ctx.globalAlpha = logo.opacity;
    ctx.drawImage(proc.tintCanvas, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
    ctx.restore();
  }

  private renderParticles(
    ctx: CanvasRenderingContext2D,
    proc: ProcessedLogo,
    width: number,
    height: number,
    cx: number,
    cy: number,
    drawSize: number,
    audio: AudioAnalysisFrame,
    logo: LogoTransform,
    visual: VisualParams,
    dt: number
  ): void {
    const particles = proc.particles;
    const step = visual.density > 1.3 ? 1 : visual.density > 0.75 ? 1 : 2;
    const springK = 22;
    const damping = Math.pow(0.06, dt);
    const blast = (audio.transient * 1.45 + audio.sub * 0.42) * visual.distortion * visual.intensity;
    const minDim = Math.min(width, height);
    const dotBase = Math.max(1.2, (minDim / 480) * (1.55 + (1 - Math.min(1, visual.density * 0.4))));

    // Faint ghost anchor underneath so logo stays readable on extreme bass hits
    ctx.save();
    ctx.globalAlpha = Math.max(0.04, 0.16 - audio.transient * 0.08) * logo.opacity;
    ctx.drawImage(proc.tintCanvas, cx - drawSize / 2, cy - drawSize / 2, drawSize, drawSize);
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < particles.length; i += step) {
      const p = particles[i];
      const dxHome = p.homeX - p.x;
      const dyHome = p.homeY - p.y;

      p.vx += dxHome * springK * dt;
      p.vy += dyHome * springK * dt;

      // Radial audio kick + curl turbulence
      const dist = Math.hypot(p.homeX, p.homeY) + 0.01;
      const nx = p.homeX / dist;
      const ny = p.homeY / dist;
      const band = audio.spectrum[i % 64];

      if (blast > 0.08) {
        const force = blast * (0.35 + band * 0.95) * (0.5 + Math.sin(p.seed + this.phase * 4.2) * 0.5) * dt * 4.6;
        p.vx += nx * force;
        p.vy += ny * force;
      }

      // Continuous subtle orbital drift
      const swirl = (audio.mid * 0.65 + audio.high * 0.4) * visual.distortion * dt * 0.55;
      p.vx += Math.sin(p.homeY * 14 + this.phase * 2.4 + p.seed) * swirl;
      p.vy += Math.cos(p.homeX * 14 - this.phase * 2.1 + p.seed) * swirl;

      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      const sx = cx + p.x * drawSize;
      const sy = cy + p.y * drawSize;
      const vel = Math.hypot(p.vx, p.vy);
      const radius = dotBase * p.size * (0.75 + band * 0.5 + Math.min(0.6, vel * 0.6));

      ctx.fillStyle =
        vel > 0.32 || band > 0.62
          ? rgba(visual.secondaryColor, Math.min(1, 0.55 + p.luma * 0.45) * logo.opacity)
          : rgba(visual.primaryColor, Math.min(1, 0.48 + p.luma * 0.52) * logo.opacity);

      ctx.fillRect(sx - radius * 0.5, sy - radius * 0.5, radius, radius);
    }
    ctx.restore();
  }

  private renderSpectrumOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    audio: AudioAnalysisFrame,
    visual: VisualParams
  ): void {
    const padX = Math.max(24, w * 0.04);
    const barAreaW = w - padX * 2;
    const baseY = h - Math.max(22, h * 0.042);
    const maxH = Math.min(54, h * 0.085);
    const count = 48;
    const gap = Math.max(2, barAreaW / count * 0.32);
    const bw = Math.max(2, (barAreaW - gap * (count - 1)) / count);

    ctx.save();
    for (let i = 0; i < count; i++) {
      const v = audio.spectrum[Math.min(63, Math.floor((i / count) * 60))];
      const bh = Math.max(2, v * maxH * (0.75 + visual.intensity * 0.25));
      const x = padX + i * (bw + gap);
      ctx.fillStyle = i < 12 ? rgba(visual.secondaryColor, 0.78) : rgba(visual.primaryColor, 0.45 + v * 0.45);
      ctx.fillRect(x, baseY - bh, bw, bh);
    }
    ctx.restore();
  }

  private renderTypographyOverlay(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    visual: VisualParams,
    timeSec: number,
    audio: AudioAnalysisFrame
  ): void {
    const padX = Math.max(24, w * 0.04);
    const padY = Math.max(22, h * 0.042);
    const fontScale = Math.max(10, Math.round(Math.min(w, h) * 0.017));

    ctx.save();
    ctx.textBaseline = 'top';
    if (visual.titleText) {
      ctx.font = `600 ${Math.round(fontScale * 1.15)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillStyle = rgba(visual.primaryColor, 0.88);
      ctx.fillText(visual.titleText, padX, padY);
    }
    if (visual.subtitleText) {
      ctx.font = `400 ${Math.round(fontScale * 0.88)}px "DM Sans", system-ui, sans-serif`;
      ctx.fillStyle = rgba(visual.primaryColor, 0.48);
      ctx.fillText(visual.subtitleText, padX, padY + (visual.titleText ? fontScale * 1.45 : 0));
    }

    if (visual.overlayTimecode) {
      ctx.textAlign = 'right';
      ctx.font = `500 ${Math.round(fontScale * 0.92)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = audio.transient > 0.55 ? rgba(visual.secondaryColor, 0.95) : rgba(visual.primaryColor, 0.62);
      ctx.fillText(formatTimecode(timeSec), w - padX, padY);
    }
    ctx.restore();
  }
}
