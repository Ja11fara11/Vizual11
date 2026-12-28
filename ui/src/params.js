import table from '../../shared/params.json';
import { audio, clock } from './audio.js';

for (const d of table) if (d.type === 'choice') { d.min = 0; d.max = d.options.length - 1; }
export const defs = table;
export const byId = Object.fromEntries(table.map((d) => [d.id, d]));
export const SCENES = byId.scene.options;
export const values = Object.fromEntries(table.map((d) => [d.id, d.default]));   // what the host knows
export const live = { ...values };                                               // after modulation

export const defaultMod = () => ({ source: 'off', amount: 0.5, attack: 5, release: 250, low: 0, high: 12, beats: 4 })
/** Parts of the 64-step spectrum, for "Move with: Range". */
export const RANGES = { Sub: [0, 11], Kick: [6, 18], Snare: [18, 38], Vocal: [22, 46], Hats: [50, 63] };
const envelopes = {};
let lastKick = -1;

export function resetModulation() {
  for (const id in envelopes) delete envelopes[id];
  lastKick = -1;
}

/** Advances every "Move with" envelope and writes the results to `live`. Returns true on a kick. */
export function modulate(mods, dt, time = 0, from = values) {
  const hit = lastKick >= 0 && audio.kickCount !== lastKick;
  lastKick = audio.kickCount;
  const ms = dt * 1000;

  for (const d of defs) {           // `reactivity` comes before everything it scales
    const m = d.mod && mods[d.id];
    let v = from[d.id];
    if (m && m.source !== 'off') {
      const e = (envelopes[d.id] ??= { v: 0, rising: false });
      if (m.source === 'kick') {
        if (hit) e.rising = true;
        if (e.rising) {
          e.v += ms / Math.max(0.5, m.attack);
          if (e.v >= 1) { e.v = 1; e.rising = false; }
        } else e.v *= Math.exp(-ms * 3 / m.release);
      } else if (m.source === 'wave') {
        const beats = clock.playing ? clock.beat : (time * clock.bpm) / 60;
        e.v = 0.5 - 0.5 * Math.cos((2 * Math.PI * beats) / (m.beats || 4));
      } else {
        let now = audio.rms;
        if (m.source === 'range') {
          const low = m.low ?? 0, high = Math.max(low, m.high ?? 12);
          now = 0;
          for (let i = low; i <= high; i++) now += audio.spectrum[i];
          now = Math.min(1, (now / (high - low + 1)) * 1.3);
        }
        const tau = now > e.v ? m.attack : m.release / 3;
        e.v += (now - e.v) * (1 - Math.exp(-ms / Math.max(0.5, tau)));
      }
      const scale = d.id === 'reactivity' ? 1 : live.reactivity;
      v = Math.min(d.max, Math.max(d.min, v + m.amount * (d.max - d.min) * e.v * scale));
    }
    live[d.id] = d.type === 'float' ? v : Math.round(v);
  }
  return hit;
}

// Slider position <-> value, with the same skew JUCE uses.
const skew = (d) => (d.centre ? Math.log(0.5) / Math.log((d.centre - d.min) / (d.max - d.min)) : 1);
export const toUnit = (d, v) => ((v - d.min) / (d.max - d.min)) ** skew(d);
export const fromUnit = (d, u) => {
  const v = d.min + (d.max - d.min) * u ** (1 / skew(d));
  return d.type === 'float' ? v : Math.round(v);
};
export const format = (d, v) => {
  if (d.unit === 'Hz' && v >= 1000) return `${(v / 1000).toFixed(1)} kHz`;
  if (d.type === 'choice') return d.options[Math.round(v)];
  if (d.type === 'int') return (d.id === 'mirror' && v === 0) || (d.id === 'tiles' && v === 1) || (d.id === 'picture2' && v < 2) ? 'Off' : String(v);
  return d.unit ? `${Math.round(v)}${d.unit === '°' ? '' : ' '}${d.unit}` : v.toFixed(2);
};
