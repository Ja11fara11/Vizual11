import { Kaleidoscope } from './kaleidoscope.js';
import { Tunnel } from './tunnel.js';
import { Glitch } from './glitch.js';
import { Emblem } from './emblem.js';
import { PHOTO_MODES, Photo } from './photo.js';
import { BlackHole, Fractal, Geometry, Lasers, Silk } from './fields.js';
import { Growth, Meters, Swarm } from './sims.js';
import { MODEL_MODES, Model } from './model.js';
import { Custom } from './custom.js';

const move = ['intensity', 'camera', 'speed'], full = [...move, 'shape', 'detail'];
/** In the order of the Scene parameter. `uses` are the sliders that do something; `names` renames them. */
export const SCENE_INFO = [
  { make: Kaleidoscope, uses: ['symmetry', ...move] },
  { make: Tunnel, uses: ['symmetry', ...move], names: { symmetry: 'Ring sides' } },
  { make: Glitch, uses: move },
  { make: Emblem, uses: move },
  { make: Photo, uses: full, modes: PHOTO_MODES, names: { intensity: 'Effect amount' } },
  { make: Silk, uses: full, modes: ['Smoke', 'Threads'], names: { shape: 'Zoom out', detail: 'Folds', intensity: 'Bend' } },
  { make: Swarm, uses: full, modes: ['Logo', 'Planet', 'Galaxy', 'Knot', 'Helix', 'Sea'], names: { shape: 'Scatter', detail: 'Grain size', intensity: 'Burst' } },
  { make: Lasers, uses: full, modes: ['Fan', 'Cross', 'Wave', 'Chase', 'Cone'], names: { shape: 'Spread', detail: 'Projectors', intensity: 'Beams' } },
  { make: Fractal, uses: full, modes: ['Cathedral', 'Halls'], names: { shape: 'Carve', intensity: 'Kick change' } },
  { make: Growth, uses: ['intensity', 'speed', 'shape', 'detail'], modes: ['Logo colours', 'Bands'], names: { shape: 'Pattern', detail: 'Relief', intensity: 'Growth rate' } },
  { make: BlackHole, uses: full, names: { shape: 'Height', detail: 'Disc size', intensity: 'Glow' } },
  { make: Geometry, uses: full, modes: ['Flower', 'Star', 'Torus'], names: { shape: 'Figure', detail: 'Line width', intensity: 'Drawn' } },
  { make: Meters, uses: ['intensity', 'shape', 'detail'], modes: ['Spectrum', 'Scope', 'Terrain', 'Stereo'], names: { intensity: 'Height' } },
  { make: Model, uses: full, modes: MODEL_MODES, names: { shape: 'Spread' } },
  { make: Custom, uses: ['speed'] },
];
