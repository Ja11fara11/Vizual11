import { LIVELY } from './lively.js';

const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** How much happens in a look, 0 to 1: measured for the factory presets, estimated for your own. */
export function lively(look) {
  if (LIVELY[look.name] !== undefined && look.factory !== undefined) return LIVELY[look.name] / 100;
  const p = { intensity: 0.6, camera: 0.6, speed: 1, bloom: 0.6, punch: 0, shake: 0, buzz: 0, split: 0, flash: 0, sway: 0, ...look.params };
  return clamp(0.4 + 0.2 * (p.intensity - 0.6) + 0.1 * (p.camera - 0.6) + 0.2 * (p.speed - 1) + 0.08 * (p.bloom - 0.6) + 0.2 * (p.punch + p.shake + p.flash) + 0.1 * (p.buzz + p.split + p.sway));
}

/** What a part asks for: how lively its look should be, how it comes in, and the Energy it begins and ends with. */
const WANTS = {
  Intro: { lively: 0.2, fade: 0, energy: [0.36, 0.46] }, Build: { lively: 0.45, fade: 1, energy: [0.42, 0.68] }, Drop: { lively: 0.85, fade: 0, energy: [0.72, 0.6] },
  Groove: { lively: 0.55, fade: 0.4, energy: [0.54, 0.54] }, Break: { lively: 0.15, fade: 2, energy: [0.34, 0.4] }, Outro: { lively: 0.12, fade: 2, energy: [0.4, 0.28] },
};

/** Gives every part of a song a look, the way an editor would: lively looks for the loud parts, calm ones for the breaks,
    a hard cut on the drop, and the same look again when the same music returns.
    `relative(look)` makes a variation, for a part that goes on for long. */
export function direct(parts, pool, { seed = 1, relative }) {
  const random = dice(seed), used = new Map(), scenes = new Map(), ofKind = new Map(), out = [];
  const pick = (want, before) => {
    let best = null, least = Infinity;
    for (const look of pool) {
      const scene = look.params?.scene ?? 0, near = Math.abs(lively(look) - want);
      const s = near + 0.5 * (used.get(look.name) ?? 0) + 0.14 * (scenes.get(scene) ?? 0) + (before && scene === (before.params?.scene ?? 0) ? 0.45 : 0) + (before?.name === look.name ? 2 : 0) + random() * 0.32;
      if (s < least) { least = s; best = look; }
    }
    if (best) { used.set(best.name, (used.get(best.name) ?? 0) + 1); const scene = best.params?.scene ?? 0; scenes.set(scene, (scenes.get(scene) ?? 0) + 1); }
    return best;
  };
  let same = 0;
  parts.forEach((part, i) => {
    const before = out[i - 1], goesOn = before && parts[i - 1].kind === part.kind, wants = WANTS[part.label], known = ofKind.get(`${part.kind} ${part.label === 'Drop'}`) ?? (part.label === 'Groove' ? ofKind.get(`${part.kind} true`) : undefined);
    let look, varied = false;
    same = goesOn ? same + 1 : 0;
    if (goesOn && same % 2 === 1 && relative) { look = relative(before.look, part.label === 'Drop' ? 0.45 : 0.35); varied = true; } else if (known && !goesOn && known.name !== before?.look.name) look = known;
    else look = pick(clamp(0.6 * wants.lively + 0.4 * part.energy), before?.look);
    if (!look) return;
    if (!ofKind.has(`${part.kind} ${part.label === 'Drop'}`)) ofKind.set(`${part.kind} ${part.label === 'Drop'}`, look);
    out.push({ t: part.t, end: part.end, label: part.label, look, varied, fade: i ? wants.fade : 0, energy: wants.energy });
  });
  return out;
}

/** The Energy curve that goes with the parts, as points [time, value, bend] for a lane: it swells through a build and settles after a drop. */
export function energyCurve(cues) {
  const points = [];
  cues.forEach((c, i) => {
    const [a, b] = c.energy, next = cues[i + 1], end = (next ? next.t : c.end) - 0.02;
    points.push([c.t, a, a === b ? 2 : c.label === 'Drop' ? 1 : 0]);
    if (a !== b) points.push([c.label === 'Drop' ? Math.min(end, c.t + 6) : end, b, 2]);
  });
  return points.map(([t, v, bend]) => [Math.round(t * 1000) / 1000, v, bend]);
}
