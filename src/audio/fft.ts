import type { AudioAnalysisFrame, AudioParams } from '../types';

/**
 * In-place radix-2 Cooley-Tukey FFT.
 * `real` and `imag` must have power-of-2 length.
 */
export function computeFFT(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    const wStepR = Math.cos(angleStep);
    const wStepI = Math.sin(angleStep);

    for (let start = 0; start < n; start += size) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + half;
        const tr = wr * real[oddIdx] - wi * imag[oddIdx];
        const ti = wr * imag[oddIdx] + wi * real[oddIdx];
        real[oddIdx] = real[evenIdx] - tr;
        imag[oddIdx] = imag[evenIdx] - ti;
        real[evenIdx] += tr;
        imag[evenIdx] += ti;
        const nextWr = wr * wStepR - wi * wStepI;
        wi = wr * wStepI + wi * wStepR;
        wr = nextWr;
      }
    }
  }
}

export class SpectralSmoother {
  private sub = 0;
  private bass = 0;
  private mid = 0;
  private high = 0;
  private energy = 0;
  private prevEnergy = 0;
  private transient = 0;
  private readonly spectrum = new Float32Array(64);
  private readonly waveform = new Float32Array(128);

  reset(): void {
    this.sub = 0;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this.prevEnergy = 0;
    this.transient = 0;
    this.spectrum.fill(0);
    this.waveform.fill(0);
  }

  processFromBins(
    freqBytes: Uint8Array,
    timeSamples: Float32Array,
    sampleRate: number,
    params: AudioParams
  ): AudioAnalysisFrame {
    const binCount = freqBytes.length;
    const nyquist = sampleRate / 2;
    const hzPerBin = nyquist / binCount;

    const bandAvg = (minHz: number, maxHz: number): number => {
      const i0 = Math.max(0, Math.floor(minHz / hzPerBin));
      const i1 = Math.min(binCount - 1, Math.ceil(maxHz / hzPerBin));
      if (i1 < i0) return 0;
      let sum = 0;
      let peak = 0;
      for (let i = i0; i <= i1; i++) {
        const v = freqBytes[i] / 255;
        sum += v;
        if (v > peak) peak = v;
      }
      return (sum / (i1 - i0 + 1)) * 0.6 + peak * 0.4;
    };

    const g = params.reactivity;
    const rawSub = Math.min(1.5, bandAvg(20, 80) * params.bassWeight * g * 1.15);
    const rawBass = Math.min(1.5, bandAvg(80, 260) * params.bassWeight * g * 1.15);
    const rawMid = Math.min(1.5, bandAvg(260, 2400) * params.midWeight * g * 1.2);
    const rawHigh = Math.min(1.5, bandAvg(2400, 14000) * params.highWeight * g * 1.35);

    const smooth = (prev: number, next: number): number => {
      const k = next > prev ? params.attack : params.release;
      return Math.min(1.25, prev + (next - prev) * Math.max(0.04, Math.min(0.98, k)));
    };

    this.sub = smooth(this.sub, rawSub);
    this.bass = smooth(this.bass, rawBass);
    this.mid = smooth(this.mid, rawMid);
    this.high = smooth(this.high, rawHigh);

    const rawEnergy = rawSub * 0.36 + rawBass * 0.3 + rawMid * 0.22 + rawHigh * 0.12;
    this.energy = smooth(this.energy, rawEnergy);

    const flux = Math.max(0, rawSub * 0.55 + rawBass * 0.35 + rawMid * 0.1 - this.prevEnergy * 0.96);
    this.prevEnergy = this.prevEnergy * 0.8 + (rawSub * 0.55 + rawBass * 0.35 + rawMid * 0.1) * 0.2;
    const hit = Math.min(1.2, flux * 3.8 * params.transientBoost);
    this.transient = hit > this.transient ? hit : this.transient * 0.82;

    // Logarithmic 64-band spectrum distribution (28 Hz -> 16 kHz)
    const minLog = Math.log10(28);
    const maxLog = Math.log10(Math.min(16000, nyquist));
    for (let b = 0; b < 64; b++) {
      const f0 = Math.pow(10, minLog + ((maxLog - minLog) * b) / 64);
      const f1 = Math.pow(10, minLog + ((maxLog - minLog) * (b + 1)) / 64);
      const i0 = Math.max(0, Math.floor(f0 / hzPerBin));
      const i1 = Math.min(binCount - 1, Math.max(i0, Math.floor(f1 / hzPerBin)));
      let acc = 0;
      for (let i = i0; i <= i1; i++) {
        acc += freqBytes[i] / 255;
      }
      const norm = Math.min(1, (acc / (i1 - i0 + 1)) * g * (0.9 + (b / 64) * 0.5));
      this.spectrum[b] = smooth(this.spectrum[b], norm);
    }

    // Downsample waveform to 128 points
    const step = Math.max(1, Math.floor(timeSamples.length / 128));
    for (let i = 0; i < 128; i++) {
      const idx = Math.min(timeSamples.length - 1, i * step);
      this.waveform[i] = timeSamples[idx];
    }

    return {
      sub: Math.min(1, this.sub),
      bass: Math.min(1, this.bass),
      mid: Math.min(1, this.mid),
      high: Math.min(1, this.high),
      energy: Math.min(1, this.energy),
      transient: Math.min(1, this.transient),
      spectrum: this.spectrum,
      waveform: this.waveform,
    };
  }
}

export class OfflineAudioAnalyzer {
  private readonly fftSize = 1024;
  private readonly hann = new Float32Array(1024);
  private readonly real = new Float32Array(1024);
  private readonly imag = new Float32Array(1024);
  private readonly magBytes = new Uint8Array(512);
  private readonly timeWindow = new Float32Array(1024);
  private readonly smoother = new SpectralSmoother();

  constructor() {
    for (let i = 0; i < this.fftSize; i++) {
      this.hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.fftSize - 1)));
    }
  }

  reset(): void {
    this.smoother.reset();
  }

  analyzeAt(buffer: AudioBuffer, timeSec: number, params: AudioParams): AudioAnalysisFrame {
    const sr = buffer.sampleRate;
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
    const center = Math.floor(timeSec * sr);
    const start = center - this.fftSize / 2;

    for (let i = 0; i < this.fftSize; i++) {
      const idx = start + i;
      const s = idx >= 0 && idx < ch0.length ? (ch0[idx] + ch1[idx]) * 0.5 : 0;
      this.timeWindow[i] = s;
      this.real[i] = s * this.hann[i];
      this.imag[i] = 0;
    }

    computeFFT(this.real, this.imag);

    const half = this.fftSize / 2;
    const minDb = -88;
    const maxDb = -10;
    const dbRange = maxDb - minDb;
    const scale = 2 / this.fftSize;

    for (let k = 0; k < half; k++) {
      const mag = Math.hypot(this.real[k], this.imag[k]) * scale;
      const db = mag > 1e-6 ? 20 * Math.log10(mag) : minDb;
      const norm = Math.max(0, Math.min(1, (db - minDb) / dbRange));
      this.magBytes[k] = Math.round(norm * 255);
    }

    return this.smoother.processFromBins(this.magBytes, this.timeWindow, sr, params);
  }
}

export function extractWaveformPeaks(buffer: AudioBuffer, buckets = 180): Float32Array {
  const peaks = new Float32Array(buckets);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const blockSize = Math.max(1, Math.floor(buffer.length / buckets));

  let maxVal = 0.001;
  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(buffer.length, start + blockSize);
    let peak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 128));
    for (let s = start; s < end; s += stride) {
      const v = Math.abs((ch0[s] + ch1[s]) * 0.5);
      if (v > peak) peak = v;
    }
    peaks[i] = peak;
    if (peak > maxVal) maxVal = peak;
  }

  for (let i = 0; i < buckets; i++) {
    peaks[i] = Math.min(1, peaks[i] / maxVal);
  }
  return peaks;
}
