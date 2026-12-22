// Browser version of the app's analysis: good enough to preview a song, but not the C++ analyser.
import { audio, SPECTRUM, WAVE } from '../src/audio.js';

const LOW = 30, HIGH = 16000;

export class Song {
  constructor() {
    this.player = Object.assign(new Audio(), { loop: true });
    this.context = new AudioContext();
    this.node = Object.assign(this.context.createAnalyser(), { fftSize: 2048, smoothingTimeConstant: 0 });
    this.context.createMediaElementSource(this.player).connect(this.node).connect(this.context.destination);
    this.bins = new Uint8Array(this.node.frequencyBinCount);
    this.wave = new Uint8Array(this.node.fftSize);
    this.sub = this.quiet = 0;
  }

  async load(file) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.player.src = this.url = URL.createObjectURL(file);
    await this.play();
  }

  async play() { await this.context.resume(); await this.player.play(); }
  pause() { this.player.pause(); }

  /** Loudest bin between two frequencies, 0..1. */
  peak(from, to) {
    const hz = this.context.sampleRate / this.node.fftSize, end = Math.max(from / hz + 1, to / hz);
    let top = 0;
    for (let i = Math.floor(from / hz); i < end && i < this.bins.length; i++) top = Math.max(top, this.bins[i]);
    return Math.max(0, top / 255 - 0.25) / 0.75;
  }

  update(dt) {
    this.node.getByteFrequencyData(this.bins);
    this.node.getByteTimeDomainData(this.wave);
    const fall = Math.exp(-dt / 0.12), follow = (was, now) => Math.max(now, was * fall);

    for (let i = 0; i < SPECTRUM; i++) {
      const at = (k) => LOW * (HIGH / LOW) ** (k / SPECTRUM);
      audio.spectrum[i] = follow(audio.spectrum[i], this.peak(at(i), at(i + 1)));
    }
    [[30, 120], [120, 600], [600, 4000], [4000, 16000]].forEach(([a, b], i) => { audio.bands[i] = follow(audio.bands[i], this.peak(a, b) ** 1.5); });

    let sum = 0;
    for (const v of this.wave) sum += (v / 128 - 1) ** 2;
    audio.rms += (Math.min(1, Math.sqrt(sum / this.wave.length) * 2.6) - audio.rms) * (1 - Math.exp(-dt / 0.06));
    for (let i = 0; i < WAVE; i++) audio.wave[i] = this.wave[i * 8] / 255;

    // A kick is a sudden rise of the lowest octaves over their recent average.
    const low = this.peak(35, 110);
    this.quiet += dt;
    if (low > 0.45 && low > this.sub + 0.09 && this.quiet > 0.18) { audio.kickCount++; audio.kick = 1; this.quiet = 0; }
    else audio.kick *= Math.exp(-dt / 0.09);
    this.sub += (low - this.sub) * (1 - Math.exp(-dt / 0.1));
  }
}
