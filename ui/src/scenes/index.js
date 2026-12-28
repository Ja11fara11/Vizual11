import { Kaleidoscope } from './kaleidoscope.js';
import { Tunnel } from './tunnel.js';
import { Glitch } from './glitch.js';
import { Emblem } from './emblem.js';
import { PHOTO_FAINT, PHOTO_IDLE, PHOTO_MODES, Photo } from './photo.js';
import { BlackHole, Fractal, Geometry, Lasers, Silk } from './fields.js';
import { Growth, Meters, Swarm } from './sims.js';
import { MODEL_MODES, Model } from './model.js';
import { Custom } from './custom.js';

const move = ['intensity', 'camera', 'speed'], full = [...move, 'shape', 'detail'];
/** In the order of the Scene parameter. `uses` are the sliders that do something; `names` renames them. `idle` has the modes, counted from 1, in which one of them does nothing, `faint` those in which it hardly shows.
    `logo` is half the size of the logo's square at scale 1, where it is not 0.6; 0 where there is no logo to take hold of. `turns` is -1 where it turns the other way. */
export const SCENE_INFO = [
  { make: Kaleidoscope, uses: ['symmetry', ...move], logo: 0.62 },
  { make: Tunnel, uses: ['symmetry', ...move], names: { symmetry: 'Ring sides' }, turns: -1 },
  { make: Glitch, uses: move, logo: 0.72 },
  { make: Emblem, uses: move, logo: 0.44 },
  { make: Photo, uses: full, modes: PHOTO_MODES, names: { intensity: 'Effect amount' }, idle: PHOTO_IDLE, faint: PHOTO_FAINT },
  { make: Silk, uses: full, modes: ['Smoke', 'Threads'], names: { shape: 'Zoom out', detail: 'Folds', intensity: 'Bend' } },
  { make: Swarm, uses: full, modes: ['Logo', 'Planet', 'Galaxy', 'Knot', 'Helix', 'Sea'], names: { shape: 'Scatter', detail: 'Grain size', intensity: 'Burst' }, logo: (mode) => (mode < 2 ? 0.95 : 0) },
  { make: Lasers, uses: full, modes: ['Fan', 'Cross', 'Wave', 'Chase', 'Cone'], names: { shape: 'Spread', detail: 'Projectors', intensity: 'Beams' }, idle: { camera: [3, 4, 5] } },
  { make: Fractal, uses: full, modes: ['Cathedral', 'Halls'], names: { shape: 'Carve', intensity: 'Kick change' } },
  { make: Growth, uses: ['intensity', 'speed', 'shape', 'detail'], modes: ['Logo colours', 'Bands'], names: { shape: 'Pattern', detail: 'Relief', intensity: 'Growth rate' }, logo: 0.62 },
  { make: BlackHole, uses: full, names: { shape: 'Height', detail: 'Disc size', intensity: 'Glow' } },
  { make: Geometry, uses: full, modes: ['Flower', 'Star', 'Torus'], names: { shape: 'Figure', detail: 'Line width', intensity: 'Drawn' }, faint: { shape: [1], intensity: [1, 2] } },
  { make: Meters, uses: ['intensity', 'shape', 'detail'], modes: ['Spectrum', 'Scope', 'Terrain', 'Stereo'], names: { intensity: 'Height' }, idle: { detail: [3] }, faint: { shape: [4] } },
  { make: Model, uses: full, modes: MODEL_MODES, names: { shape: 'Spread' }, idle: { shape: [1, 2, 3], detail: [1, 2, 3, 5] }, faint: { intensity: [3, 4] }, logo: 0 },
  { make: Custom, uses: ['speed'] },
];

const PHOTO = 4, TIMED = ['logoMaterial', 'logoMotion', 'lens', 'chaos', 'shake', 'buzz'];       // these go on with Speed, whatever the scene does
/** What is on the picture, each with its mode: the scene, a second picture effect and the second scene. */
function shown(v) {
  const at = (id) => Math.round(v[id]), scene = at('scene'), list = [], add = (i, mode) => list.push([SCENE_INFO[i], Math.min(mode, SCENE_INFO[i].modes?.length ?? 1)]);
  const put = (i, mode) => { add(i, (i === PHOTO && at('picture')) || mode); if (i === PHOTO && at('picture2') > 1 && v.picture2Amount > 0) add(i, at('picture2')); };
  put(scene, at('mode'));
  if (at('layer') && v.layerOpacity > 0) (scene === PHOTO ? add : put)(at('layer') - 1, at('layerMode'));
  return list;
}
/** The scene sliders that do something now, each with the name it has here. */
export function slidersOf(v) {
  const found = new Map(), timed = TIMED.some((id) => v[id] > 0);
  for (const [{ uses, names, idle }, mode] of shown(v)) for (const id of uses) if (!found.has(id) && (!idle?.[id]?.includes(mode) || (id === 'speed' && timed))) found.set(id, names?.[id]);
  return found;
}
/** Would a movement of this scene slider be seen? */
export const showsWell = (v, id) => shown(v).some(([{ uses, idle, faint }, mode]) => uses.includes(id) && !idle?.[id]?.includes(mode) && !faint?.[id]?.includes(mode));
/** Where the logo is to be found: half the size of its square at scale 1 and which way it turns. Null where nothing shows it. */
export function logoIn(v) {
  for (const [{ logo = 0.6, turns }, mode] of shown(v)) { const reach = logo.call ? logo(mode) : logo; if (reach) return { reach, turns }; }
  return null;
}
