import table from '../../shared/params.json';
import { PARTS, SPECTRUM, clock } from './audio.js';
import { FILTERS, TRANSITIONS } from './finish.js';
import { STYLES, WRAPS } from './wording.js';

for (const d of table) if (d.type === 'choice') { d.min = 0; d.max = d.options.length - 1; }
export const defs = table;
export const byId = Object.fromEntries(table.map((d) => [d.id, d]));
/** Whole numbers that stand for something with a name. Their lists may grow, which a choice cannot without moving what people have automated. The names for `whole` come from the picture effects. */
Object.entries({ filter: FILTERS, transition: TRANSITIONS, textStyle: STYLES, textWrap: WRAPS }).forEach(([id, names]) => { byId[id].names = names; });
/** What a number means, or the first name for one that this version does not know. */
export const nameOf = (d, v) => d.names[Math.round(v)] ?? d.names[0];
/** How much of its range is in use, from 0 to 1: a knob or a curve should not have to cross numbers that mean nothing yet. */
export const reach = (d) => (d.names ? (d.names.length - 1) / d.max : 1);
/** The numbers that mean something, in the order of their names. */
export const choicesOf = (d) => d.names.map((name, i) => [i, name]).filter(([, name]) => name);
export const SCENES = byId.scene.options;
export const values = Object.fromEntries(table.map((d) => [d.id, d.default]));   // what the host knows
export const defaults = Object.freeze({ ...values });

export const defaultMod = () => ({ source: 'off', amount: 0.5, attack: 5, release: 250, low: 0, high: 12, beats: 4 });
export const isMoving = (mod) => !!mod && mod.source !== 'off' && mod.source !== undefined;
/** Parts of the 64-step spectrum, for "Part of the sound". */
export const RANGES = { Sub: [0, 11], Kick: [6, 18], Snare: [18, 38], Vocal: [22, 46], Hats: [50, 63] };
/** What stands in for an instrument while nobody plays it on a track of its own, in the order of PARTS. */
const INSTEAD = ['kick', 'Snare', 'Hats', 'Hats', 'Sub', 'Vocal', 'Vocal', 'level'];
export const WAVES = { sine: 'Smooth', rise: 'Rise', fall: 'Fall', square: 'On and off', random: 'Random' };
export const KNOBS = ['knob1', 'knob2', 'knob3', 'knob4'];

const within = (v, most) => Math.min(most, Math.max(0, Math.round(Number(v)) || 0));
const random = (n) => Math.abs(Math.sin(n * 12.9898 + 78.233) * 43758.5453) % 1;
const shapes = {
  sine: (x) => 0.5 - 0.5 * Math.cos(2 * Math.PI * x), rise: (x) => x - Math.floor(x), fall: (x) => 1 - x + Math.floor(x), square: (x) => (x - Math.floor(x) < 0.5 ? 1 : 0),
  random: (x) => { const n = Math.floor(x), k = Math.min(1, (x - n) * 6); return random(n - 1) + (random(n) - random(n - 1)) * k * k * (3 - 2 * k); },
};

/** Does this movement come with hits of its own? */
export const hasHits = (mod) => mod.source === 'part' || (mod.source === 'range' && mod.by === 'hits');
/** Energy: one control for how much happens. In the middle a look plays as it was made. */
const LOUDER = { reactivity: 0.9, camera: 1, speed: 0.45, bloom: 0.5 };
export const MOVES = ['shake', 'punch', 'sway', 'buzz', 'split', 'flash'];
function energise(live, own, energy) {
  const e = energy * 2 - 1;
  if (!e) return;
  const set = (id, v) => { live[id] = Math.min(byId[id].max, Math.max(byId[id].min, v)); };
  for (const id in LOUDER) set(id, live[id] * 2 ** (LOUDER[id] * e));
  set('intensity', live.intensity + 0.25 * e);
  if (e < 0) for (const id of MOVES) { live[id] *= 1 + e; own[id] *= 1 + e; }
  else { set('punch', live.punch + 0.35 * e); set('split', live.split + 0.3 * Math.max(0, e - 0.3)); set('shake', live.shake + 0.3 * Math.max(0, e - 0.4)); }
}

/** What moves with the sound. Every engine has one of its own, so that small previews never disturb the big picture. */
export class Motion {
  /** `own` is how much of a hit effect comes from an instrument's own hits, and so needs no kick to be seen. */
  constructor() { this.live = { ...values }; this.own = Object.fromEntries(MOVES.map((id) => [id, 0])); this.reset(); }
  reset() { this.envelopes = {}; this.lastKick = -1; this.beat = 0; }

  /** Advances every "Move with" envelope and writes the results to `live`. Returns true on a kick. */
  run(mods, dt, from, audio, knobs) {
    const { live, lastKick } = this, hit = lastKick >= 0 && audio.kickCount !== lastKick;
    this.lastKick = audio.kickCount;
    this.beat = clock.playing ? clock.beat : this.beat + (dt * clock.bpm) / 60;       // goes on counting when the song or the DAW stops
    for (const d of defs) {           // `reactivity` comes before everything it scales
      let v = from[d.id];
      if (d.mod) {
        const span = d.max - d.min;
        if (knobs) for (let i = 0; i < knobs.length; i++) v += (knobs[i]?.links?.[d.id] ?? 0) * span * from[KNOBS[i]];
        const mod = mods[d.id], push = isMoving(mod) ? (Number(mod.amount) || 0) * span * this.follow(d.id, mod, dt * 1000, hit, audio) * (d.id === 'reactivity' ? 1 : live.reactivity) : 0;
        v = Math.min(d.max, Math.max(d.min, v + push));
        if (d.id in this.own) this.own[d.id] = push > 0 && hasHits(mod) ? Math.min(v, push) : 0;
      }
      live[d.id] = d.type === 'float' ? v : Math.round(v);
    }
    energise(live, this.own, live.energy);
    return hit;
  }

  /** Where one control's envelope is now, 0 to 1. */
  follow(id, m, ms, kick, audio) {
    const e = (this.envelopes[id] ??= { v: 0, now: 0, floor: 1, rising: false });
    if (m.source === 'wave') return (e.now = e.v = (Object.hasOwn(shapes, m.shape) ? shapes[m.shape] : shapes.sine)(this.beat / (Number(m.beats) || 4)));
    let now = audio.rms, hit = kick, { source, low = 0, high = 12 } = m;          // a file from somebody else may say anything, so every number is held to what there is
    if (source === 'part') {
      const i = within(m.part ?? 0, PARTS.length - 1);
      if ((audio.heard >> i) & 1) { now = audio.parts[i]; hit = e.count !== undefined && audio.partHits[i] !== e.count; e.count = audio.partHits[i]; }
      else { e.count = undefined; source = RANGES[INSTEAD[i]] ? 'range' : INSTEAD[i]; [low, high] = RANGES[INSTEAD[i]] ?? []; }
    }
    if (source === 'kick') now = audio.kick;
    if (source === 'range') {
      low = within(low, SPECTRUM - 1); high = Math.max(low, within(high, SPECTRUM - 1));
      now = 0;
      for (let i = low; i <= high; i++) now += audio.spectrum[i];
      now = Math.min(1, (now / (high - low + 1)) * 1.3);
      // A hit is a jump above the quietest moment since the last one.
      e.floor = Math.min(now, e.floor + ms * 0.0012);
      hit = now - e.floor > 0.12;
      if (hit) e.floor = now;
    }
    e.now = now;
    if (m.source === 'kick' || ((m.source === 'range' || m.source === 'part') && m.by === 'hits')) {
      if (hit) e.rising = true;
      if (e.rising) {
        e.v += ms / Math.max(0.5, (Number(m.attack) || 0));
        if (e.v >= 1) { e.v = 1; e.rising = false; }
      } else e.v *= Math.exp(-ms * 3 / m.release);
    } else e.v += (now - e.v) * (1 - Math.exp(-ms / Math.max(0.5, now > e.v ? m.attack : m.release / 3)));
    if (!Number.isFinite(e.v)) Object.assign(e, { v: 0, now: 0, floor: 1, rising: false });            // or this control would never move again
    return e.v;
  }
}

// Slider position <-> value, with the same skew JUCE uses.
const skew = (d) => (d.centre ? Math.log(0.5) / Math.log((d.centre - d.min) / (d.max - d.min)) : 1);
export const toUnit = (d, v) => ((v - d.min) / (d.max - d.min)) ** skew(d);
export const fromUnit = (d, u) => {
  const v = d.min + (d.max - d.min) * Math.min(1, Math.max(0, u)) ** (1 / skew(d));
  return d.type === 'float' ? v : Math.round(v);
};
/** Controls whose lowest value means that they do nothing. */
const isOff = (d, v) => (d.id === 'mirror' && v === 0) || (d.id === 'tiles' && v === 1) || (d.id === 'picture2' && v < 2) || (d.id === 'textLine' && v === 0);
const tidy = (v, digits) => String(Number(v.toFixed(digits))).replace('-', '−');
export const format = (d, v) => {
  if (d.type === 'choice') return d.options[Math.round(v)];
  if (d.names) return nameOf(d, v);
  if (d.type === 'int') return isOff(d, v) ? 'Off' : String(v);
  if (!d.unit) return `${tidy(v * 100, 1)}%`;
  if (d.unit === 'Hz' && v >= 1000) return `${tidy(v / 1000, 1)} kHz`;
  return `${tidy(v, d.unit === 'dB' ? 1 : 0)}${d.unit === '°' ? '' : ' '}${d.unit}`;
};
/** What someone typed, in the units they see: "60", "60%", "1.2k", "off", or an option's name. Null if it makes no sense. */
export function parse(d, text) {
  const t = text.trim().toLowerCase().replace(',', '.').replace('−', '-');
  const names = (d.options ?? d.names)?.map((o) => o?.toLowerCase());
  if (names) { const i = names.indexOf(t), j = i < 0 ? names.findIndex((o) => o?.startsWith(t)) : i; if (t && j >= 0) return j; }
  if (t === 'off') return d.min;
  const n = parseFloat(t);
  if (!Number.isFinite(n)) return null;
  const v = d.type === 'float' && !d.unit ? n / 100 : /\dk/.test(t.replace(/\s/g, '')) ? n * 1000 : n;
  return Math.min(d.names ? d.names.length - 1 : d.max, Math.max(d.min, d.type === 'float' ? v : Math.round(v)));
}
