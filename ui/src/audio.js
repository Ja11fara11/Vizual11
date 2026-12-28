// The analysis snapshot. The flat layout mirrors AnalysisFrame::writeTo in AudioAnalyzer.cpp.
export const SPECTRUM = 64, WAVE = 128, SCALARS = 10, FLOATS = SCALARS + SPECTRUM + WAVE * 2;

/** Instruments that can be heard on their own: from single tracks of a DAW, or from the stems of a song. The order of PartEar in Parts.h. */
export const PARTS = ['Kick', 'Snare', 'Hats', 'Percussion', 'Bass', 'Vocals', 'Lead', 'Pads'];

export const audio = {
  bands: new Float32Array(4), kick: 0, kickCount: 0, rms: 0, peak: 0, correlation: 1, width: 0,
  spectrum: new Float32Array(SPECTRUM), wave: new Float32Array(WAVE).fill(0.5), side: new Float32Array(WAVE).fill(0.5),
  heard: 0, parts: new Float32Array(PARTS.length), partHits: new Float32Array(PARTS.length),       // `heard` has one bit for each of the PARTS
};

/** What one instrument does now. A kick on a track of its own is clearer than the one in the mix, so it takes over. */
export function hearPart(i, level, hits) {
  audio.heard |= 1 << i;
  audio.parts[i] = level;
  audio.partHits[i] = hits;
  if (i === 0) { audio.kick = level; audio.kickCount = hits; }
}

function scalars(a, o = 0) {
  for (let i = 0; i < 4; i++) audio.bands[i] = a[o + i];
  audio.kick = a[o + 4]; audio.kickCount = a[o + 5]; audio.rms = a[o + 6];
  audio.peak = a[o + 7]; audio.correlation = a[o + 8]; audio.width = a[o + 9];
}

export function fromMessage(m) {
  scalars(m.a);
  for (let i = 0; i < SPECTRUM; i++) audio.spectrum[i] = m.s[i] / 255;
  for (let i = 0; i < WAVE; i++) { audio.wave[i] = m.w[i] / 255; audio.side[i] = m.d ? m.d[i] / 255 : 0.5; }
  audio.heard = 0;
  if (m.q) PARTS.forEach((_, i) => { if ((m.q[0] >> i) & 1) hearPart(i, m.q[1 + i], m.q[1 + PARTS.length + i]); });
}

export function fromFeatures(f, frame) {
  const o = frame * FLOATS;
  scalars(f, o);
  audio.heard = 0;
  audio.spectrum.set(f.subarray(o + SCALARS, o + SCALARS + SPECTRUM));
  audio.wave.set(f.subarray(o + SCALARS + SPECTRUM, o + SCALARS + SPECTRUM + WAVE));
  audio.side.set(f.subarray(o + SCALARS + SPECTRUM + WAVE, o + FLOATS));
}

/** Song position: from the DAW when it plays, otherwise a tempo guessed from the kicks. */
export const clock = { bpm: 120, beat: 0, playing: false, host: false };

/** Median gap between kicks, folded into 80..160 bpm. */
export function tempoOf(times) {
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((g) => g > 0.2 && g < 2).sort((a, b) => a - b);
  if (gaps.length < 4) return 0;
  let bpm = 60 / gaps[gaps.length >> 1];
  while (bpm < 80) bpm *= 2;
  while (bpm > 160) bpm /= 2;
  return bpm;
}
