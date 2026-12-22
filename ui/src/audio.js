// The analysis snapshot. The flat layout mirrors AnalysisFrame::writeTo in AudioAnalyzer.cpp.
export const SPECTRUM = 64, WAVE = 128, SCALARS = 10, FLOATS = SCALARS + SPECTRUM + WAVE;

export const audio = {
  bands: new Float32Array(4), kick: 0, kickCount: 0, rms: 0, peak: 0, correlation: 1, width: 0,
  spectrum: new Float32Array(SPECTRUM), wave: new Float32Array(WAVE).fill(0.5),
};

function scalars(a, o = 0) {
  for (let i = 0; i < 4; i++) audio.bands[i] = a[o + i];
  audio.kick = a[o + 4]; audio.kickCount = a[o + 5]; audio.rms = a[o + 6];
  audio.peak = a[o + 7]; audio.correlation = a[o + 8]; audio.width = a[o + 9];
}

export function fromMessage(m) {
  scalars(m.a);
  for (let i = 0; i < SPECTRUM; i++) audio.spectrum[i] = m.s[i] / 255;
  for (let i = 0; i < WAVE; i++) audio.wave[i] = m.w[i] / 255;
}

export function fromFeatures(f, frame) {
  const o = frame * FLOATS;
  scalars(f, o);
  audio.spectrum.set(f.subarray(o + SCALARS, o + SCALARS + SPECTRUM));
  audio.wave.set(f.subarray(o + SCALARS + SPECTRUM, o + FLOATS));
}
