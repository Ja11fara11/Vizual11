import type { AudioAnalysisFrame, AudioParams, AudioSourceKind } from '../types';
import { renderDemoTrackBuffer } from './demoSynth';
import { SpectralSmoother, extractWaveformPeaks } from './fft';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;

  private buffer: AudioBuffer | null = null;
  private freqData = new Uint8Array(1024);
  private timeData = new Float32Array(2048);
  private smoother = new SpectralSmoother();

  public sourceKind: AudioSourceKind = 'demo';
  public trackName = 'Subterranean Pulse';
  public duration = 24;
  public waveformPeaks: Float32Array = new Float32Array(180);
  public isPlaying = false;
  public isLooping = true;
  public volume = 0.85;
  public isMuted = false;

  private startCtxTime = 0;
  private pausedOffset = 0;
  private idlePhase = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.45;
      this.analyser.minDecibels = -92;
      this.analyser.maxDecibels = -8;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.isMuted ? 0 : this.volume;

      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);

      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
    }
    return this.ctx;
  }

  async loadDemoTrack(trackId: string, title: string): Promise<AudioBuffer> {
    this.stopSourceNodes();
    this.sourceKind = 'demo';
    this.trackName = title;
    const buffer = await renderDemoTrackBuffer(trackId);
    this.buffer = buffer;
    this.duration = buffer.duration;
    this.pausedOffset = 0;
    this.waveformPeaks = extractWaveformPeaks(buffer, 180);
    return buffer;
  }

  async loadAudioFile(file: File): Promise<AudioBuffer> {
    this.stopSourceNodes();
    const ctx = this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arrayBuffer);
    this.sourceKind = 'file';
    this.trackName = file.name.replace(/\.[^/.]+$/, '');
    this.buffer = buffer;
    this.duration = buffer.duration;
    this.pausedOffset = 0;
    this.waveformPeaks = extractWaveformPeaks(buffer, 180);
    return buffer;
  }

  getBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  async enableMicrophone(): Promise<void> {
    this.stopSourceNodes();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    this.micStream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    if (this.analyser) {
      this.micSource.connect(this.analyser);
    }
    if (this.gainNode) {
      // Prevent acoustic feedback when monitoring mic
      this.gainNode.gain.setValueAtTime(0, ctx.currentTime);
    }
    this.sourceKind = 'mic';
    this.trackName = 'Live Audio Input';
    this.isPlaying = true;
  }

  disableMicrophone(): void {
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setValueAtTime(this.isMuted ? 0 : this.volume, this.ctx.currentTime);
    }
    if (this.sourceKind === 'mic') {
      this.isPlaying = false;
    }
  }

  async play(): Promise<void> {
    if (this.sourceKind === 'mic') {
      this.isPlaying = true;
      return;
    }
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (!this.buffer) return;

    this.stopBufferSource();
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = this.isLooping;
    src.connect(this.analyser!);

    const offset = Math.max(0, Math.min(this.pausedOffset, Math.max(0, this.duration - 0.01)));
    src.start(0, offset);
    src.onended = () => {
      if (this.sourceNode === src && !this.isLooping && this.isPlaying) {
        this.isPlaying = false;
        this.pausedOffset = 0;
      }
    };

    this.sourceNode = src;
    this.startCtxTime = ctx.currentTime - offset;
    this.isPlaying = true;
  }

  pause(): void {
    if (this.sourceKind === 'mic') {
      this.disableMicrophone();
      return;
    }
    if (!this.isPlaying || !this.ctx) return;
    this.pausedOffset = this.getCurrentTime();
    this.stopBufferSource();
    this.isPlaying = false;
  }

  seek(timeSec: number): void {
    if (this.sourceKind === 'mic' || this.duration <= 0) return;
    const clamped = Math.max(0, Math.min(this.duration, timeSec));
    this.pausedOffset = clamped;
    if (this.isPlaying && this.buffer) {
      this.stopBufferSource();
      const ctx = this.ensureContext();
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = this.isLooping;
      src.connect(this.analyser!);
      src.start(0, clamped);
      this.sourceNode = src;
      this.startCtxTime = ctx.currentTime - clamped;
    }
  }

  setLooping(loop: boolean): void {
    this.isLooping = loop;
    if (this.sourceNode) {
      this.sourceNode.loop = loop;
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.gainNode && this.ctx && this.sourceKind !== 'mic') {
      this.gainNode.gain.setValueAtTime(this.isMuted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.gainNode && this.ctx && this.sourceKind !== 'mic') {
      this.gainNode.gain.setValueAtTime(muted ? 0 : this.volume, this.ctx.currentTime);
    }
  }

  getCurrentTime(): number {
    if (this.sourceKind === 'mic') return 0;
    if (!this.isPlaying || !this.ctx) return this.pausedOffset;
    const raw = this.ctx.currentTime - this.startCtxTime;
    if (this.isLooping && this.duration > 0) {
      return raw % this.duration;
    }
    return Math.min(this.duration, raw);
  }

  private stopBufferSource(): void {
    if (this.sourceNode) {
      try {
        this.sourceNode.onended = null;
        this.sourceNode.stop();
      } catch {
        // ignore if already stopped
      }
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
  }

  private stopSourceNodes(): void {
    this.stopBufferSource();
    this.disableMicrophone();
    this.isPlaying = false;
  }

  getAnalysisFrame(params: AudioParams, dt: number): AudioAnalysisFrame {
    if (this.isPlaying && this.analyser && this.ctx) {
      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getFloatTimeDomainData(this.timeData);
      return this.smoother.processFromBins(this.freqData, this.timeData, this.ctx.sampleRate, params);
    }

    // Subtle organic idle motion while paused so the studio canvas always feels alive
    this.idlePhase += dt * 1.4;
    const t = this.idlePhase;
    const beatPulse = Math.pow(Math.max(0, Math.sin(t * 2.2)), 6);
    const breath = 0.22 + 0.14 * Math.sin(t * 0.9);
    const spectrum = new Float32Array(64);
    for (let i = 0; i < 64; i++) {
      const f = i / 64;
      spectrum[i] =
        (0.14 + 0.24 * Math.exp(-f * 3.5) * beatPulse + 0.08 * Math.sin(t * 1.8 + i * 0.35)) *
        Math.max(0.4, params.reactivity * 0.55);
    }
    const waveform = new Float32Array(128);
    for (let i = 0; i < 128; i++) {
      waveform[i] = Math.sin(i * 0.18 + t * 2.6) * 0.18 * (0.5 + beatPulse);
    }

    return {
      sub: 0.18 + beatPulse * 0.28,
      bass: 0.16 + beatPulse * 0.24,
      mid: breath * 0.65,
      high: 0.12 + 0.08 * Math.cos(t * 1.9),
      energy: 0.18 + beatPulse * 0.22,
      transient: beatPulse * 0.36,
      spectrum,
      waveform,
    };
  }

  dispose(): void {
    this.stopSourceNodes();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
