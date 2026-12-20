const SAMPLE_RATE = 44100;

function createNoiseBuffer(ctx: OfflineAudioContext, durationSec: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 1337;
  for (let i = 0; i < length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = ((seed - 1) / 2147483646) * 2 - 1;
  }
  return buf;
}

function scheduleKick(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  time: number,
  gainAmount = 0.85,
  pitchStart = 148,
  pitchEnd = 42,
  decay = 0.34
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(pitchStart, time);
  osc.frequency.exponentialRampToValueAtTime(pitchEnd, time + 0.085);
  osc.frequency.exponentialRampToValueAtTime(32, time + decay);

  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(gainAmount, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decay);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + decay + 0.02);
}

function scheduleHat(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  time: number,
  gainAmount = 0.2,
  decay = 0.06,
  freq = 7800
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(freq, time);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainAmount, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decay);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(time);
  src.stop(time + decay + 0.01);
}

function scheduleSnare(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  noiseBuf: AudioBuffer,
  time: number,
  gainAmount = 0.36
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1950, time);
  bp.Q.setValueAtTime(0.9, time);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(gainAmount, time);
  nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
  src.connect(bp);
  bp.connect(nGain);
  nGain.connect(dest);
  src.start(time);
  src.stop(time + 0.18);

  const body = ctx.createOscillator();
  const bGain = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(215, time);
  body.frequency.exponentialRampToValueAtTime(115, time + 0.08);
  bGain.gain.setValueAtTime(gainAmount * 0.6, time);
  bGain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
  body.connect(bGain);
  bGain.connect(dest);
  body.start(time);
  body.stop(time + 0.11);
}

function scheduleBassNote(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  time: number,
  freq: number,
  duration: number,
  gainAmount = 0.32,
  cutoff = 620
): void {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq, time);
  filter.type = 'lowpass';
  filter.Q.setValueAtTime(4.2, time);
  filter.frequency.setValueAtTime(cutoff * 1.9, time);
  filter.frequency.exponentialRampToValueAtTime(cutoff * 0.35, time + duration);

  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(gainAmount, time + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.02);
}

function scheduleChordStab(
  ctx: OfflineAudioContext,
  dest: AudioNode,
  time: number,
  freqs: number[],
  duration: number,
  gainAmount = 0.11,
  cutoff = 1600
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, time);
  filter.frequency.exponentialRampToValueAtTime(320, time + duration);
  filter.Q.setValueAtTime(2.0, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(gainAmount, time + 0.016);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

  filter.connect(gain);
  gain.connect(dest);

  freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(f, time);
    osc.detune.setValueAtTime((idx - 1) * 7, time);
    osc.connect(filter);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  });
}

const demoBufferCache = new Map<string, AudioBuffer>();

export async function renderDemoTrackBuffer(trackId: string): Promise<AudioBuffer> {
  const cached = demoBufferCache.get(trackId);
  if (cached) return cached;

  const durationSec = 24;
  const ctx = new OfflineAudioContext(2, SAMPLE_RATE * durationSec, SAMPLE_RATE);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.72, 0);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-12, 0);
  comp.knee.setValueAtTime(16, 0);
  comp.ratio.setValueAtTime(4.5, 0);
  comp.attack.setValueAtTime(0.005, 0);
  comp.release.setValueAtTime(0.14, 0);

  master.connect(comp);
  comp.connect(ctx.destination);

  const noiseBuf = createNoiseBuffer(ctx, 0.3);

  if (trackId === 'analog-drift') {
    const bpm = 96;
    const beat = 60 / bpm;
    const step = beat / 4;
    const totalSteps = Math.floor(durationSec / step);
    const chords = [
      [130.81, 155.56, 196.0, 233.08], // Cm7
      [116.54, 146.83, 174.61, 220.0], // Bbmaj7
      [103.83, 130.81, 155.56, 196.0], // Abmaj7
      [98.0, 123.47, 146.83, 174.61], // G7
    ];

    for (let s = 0; s < totalSteps; s++) {
      const t = s * step;
      const bar = Math.floor(s / 16);
      const pos = s % 16;

      if (pos === 0 || pos === 6 || pos === 10) {
        scheduleKick(ctx, master, t, 0.88, 125, 38, 0.44);
      }
      if (pos === 4 || pos === 12) {
        scheduleSnare(ctx, master, noiseBuf, t, 0.28);
      }
      if (pos % 2 === 0) {
        scheduleHat(ctx, master, noiseBuf, t, pos % 4 === 2 ? 0.14 : 0.08, pos % 4 === 2 ? 0.09 : 0.04, 6200);
      }
      if (pos === 0) {
        const chord = chords[bar % chords.length];
        scheduleChordStab(ctx, master, t, chord, beat * 3.8, 0.11, 1300 + (bar % 4) * 260);
        scheduleBassNote(ctx, master, t, chord[0] * 0.5, beat * 1.9, 0.36, 360);
      }
      if (pos === 10) {
        const chord = chords[bar % chords.length];
        scheduleBassNote(ctx, master, t, chord[0] * 0.5, beat * 1.1, 0.32, 420);
      }
    }
  } else if (trackId === 'kinetic-break') {
    const bpm = 138;
    const beat = 60 / bpm;
    const step = beat / 4;
    const totalSteps = Math.floor(durationSec / step);
    const bassSeq = [55.0, 55.0, 65.41, 55.0, 73.42, 65.41, 49.0, 55.0];

    for (let s = 0; s < totalSteps; s++) {
      const t = s * step;
      const bar = Math.floor(s / 16);
      const pos = s % 16;

      if (pos === 0 || pos === 10 || (bar % 2 === 1 && pos === 14)) {
        scheduleKick(ctx, master, t, 0.92, 162, 44, 0.26);
      }
      if (pos === 4 || pos === 12 || (bar % 4 === 3 && pos === 15)) {
        scheduleSnare(ctx, master, noiseBuf, t, 0.42);
      }
      scheduleHat(
        ctx,
        master,
        noiseBuf,
        t,
        pos % 2 === 1 ? 0.17 : 0.08,
        pos === 6 || pos === 14 ? 0.12 : 0.035,
        8400
      );
      if (pos === 0 || pos === 3 || pos === 6 || pos === 10 || pos === 12) {
        const note = bassSeq[(bar * 2 + Math.floor(pos / 4)) % bassSeq.length];
        scheduleBassNote(ctx, master, t, note, step * 2.4, 0.36, 900 + Math.sin(bar * 0.7) * 350);
      }
      if (pos === 2 || pos === 8 || pos === 14) {
        scheduleChordStab(ctx, master, t, [220, 261.63, 329.63, 392], step * 3, 0.09, 2400);
      }
    }
  } else {
    // Subterranean Pulse (122 BPM)
    const bpm = 122;
    const beat = 60 / bpm;
    const step = beat / 4;
    const totalSteps = Math.floor(durationSec / step);
    const roots = [55.0, 55.0, 49.0, 65.41]; // A1, A1, G1, C2

    for (let s = 0; s < totalSteps; s++) {
      const t = s * step;
      const bar = Math.floor(s / 16);
      const pos = s % 16;
      const root = roots[bar % roots.length];

      if (pos % 4 === 0) {
        scheduleKick(ctx, master, t, 0.96, 152, 41, 0.34);
      }
      if (pos === 4 || pos === 12) {
        scheduleSnare(ctx, master, noiseBuf, t, bar >= 2 ? 0.28 : 0.14);
      }
      if (pos % 4 === 2) {
        scheduleHat(ctx, master, noiseBuf, t, 0.22, 0.11, 7600);
      } else if (pos % 2 === 1) {
        scheduleHat(ctx, master, noiseBuf, t, 0.075, 0.035, 9200);
      }

      if (pos === 2 || pos === 6 || pos === 10 || pos === 14) {
        scheduleBassNote(ctx, master, t, root, step * 1.9, 0.38, 480 + (bar % 4) * 160);
      }
      if (pos === 0 && bar % 2 === 0) {
        scheduleChordStab(
          ctx,
          master,
          t,
          [root * 4, root * 4 * 1.189, root * 4 * 1.498, root * 4 * 1.782],
          beat * 2.5,
          0.11,
          1550 + (bar % 4) * 280
        );
      }
      if (bar >= 1 && (pos === 3 || pos === 7 || pos === 11 || pos === 15)) {
        const arpMult = [2, 3, 2.378, 4][Math.floor(pos / 4) % 4];
        scheduleBassNote(ctx, master, t, root * arpMult * 2, step * 1.2, 0.1, 2200);
      }
    }
  }

  const rendered = await ctx.startRendering();
  demoBufferCache.set(trackId, rendered);
  return rendered;
}
