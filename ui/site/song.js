// Browser version of the app's analysis: good enough to preview a song, but not the C++ analyser.
import { audio, SPECTRUM, WAVE } from '../src/audio.js';

const LOW = 30, HIGH = 16000;

export class Song {
  constructor() {
    this.context = new AudioContext();
    this.node = Object.assign(this.context.createAnalyser(), { fftSize: 2048, smoothingTimeConstant: 0 });
    this.node.connect(this.context.destination);
    this.now = null;                                     // { player, source, url } of what plays
    this.bins = new Uint8Array(this.node.frequencyBinCount);
    this.wave = new Uint8Array(this.node.fftSize);
    this.sub = this.quiet = 0;
  }

  /** Plays this file instead of the one before, which goes on until it is certain that this one can be played. `wanted` tells in the end whether nobody chose another one meanwhile.
      Comes back with false if that happened. */
  async load(file, wanted = () => true) {
    const url = URL.createObjectURL(file), player = Object.assign(new Audio(), { loop: true, src: url }), next = { player, url, source: this.context.createMediaElementSource(player) };
    this.context.resume();                               // not waited for: without a click it would never come back
    try { await player.play(); } catch (e) { if (e.name !== 'NotAllowedError' || !wanted()) { this.drop(next); throw e; } }       // one that only waits for a click is a good file
    if (!wanted()) { this.drop(next); return false; }
    this.stop();
    this.now = next;
    player.currentTime = 0;
    next.source.connect(this.node);
    return true;
  }
  drop({ player, source, url }) { player.pause(); source.disconnect(); player.removeAttribute('src'); player.load(); URL.revokeObjectURL(url); }
  stop() { if (this.now) this.drop(this.now); this.now = null; }

  async play() { this.context.resume(); await this.now?.player.play(); }
  pause() { this.now?.player.pause(); }
  get waits() { return !!this.now?.player.paused; }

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
