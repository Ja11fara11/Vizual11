import { PALETTES } from './palettes.js';

// Factory presets, grouped by scene. Anything not listed goes to its default.
const kick = (amount, release = 250, attack = 3) => ({ source: 'kick', amount, attack, release });
const wave = (amount, beats) => ({ source: 'wave', amount, beats, attack: 5, release: 250 });
const hats = (amount) => ({ source: 'range', amount, low: 50, high: 63, attack: 3, release: 200 });
const level = (amount, release = 500, attack = 40) => ({ source: 'level', amount, attack, release });

export const PRESETS = [
  { name: 'Stained Glass', params: { scene: 0, symmetry: 6, intensity: 0.6, bloom: 0.5 }, mods: { bloom: kick(0.2) } },
  { name: 'Prism Rush', params: { scene: 0, symmetry: 12, intensity: 0.85, bloom: 0.8, camera: 1.3, speed: 1.5 }, mods: { hue: level(0.12), logoScale: kick(0.06) } },
  { name: 'Quiet Mosaic', params: { scene: 0, symmetry: 4, intensity: 0.3, bloom: 0.25, camera: 0.25, speed: 0.35, release: 700 }, mods: {} },
  { name: 'Mandala Bloom', params: { scene: 0, symmetry: 16, intensity: 1, bloom: 1.1, camera: 0.5, speed: 0.7, logoScale: 0.75 }, mods: { symmetry: level(-0.4, 1500, 300), bloom: kick(0.25) } },

  { name: 'Hyperspace', params: { scene: 1, symmetry: 6, intensity: 0.7, bloom: 0.55, camera: 1.2 }, mods: { bloom: kick(0.1) } },
  { name: 'Slow Orbit', params: { scene: 1, symmetry: 2, intensity: 0.35, bloom: 0.5, camera: 0.9, speed: 0.5, release: 600 }, mods: {} },
  { name: 'Triangle Drive', params: { scene: 1, symmetry: 3, intensity: 0.9, bloom: 0.4, camera: 1.6, speed: 1.4, release: 160 }, mods: { logoScale: kick(0.07, 180), hue: level(0.08) } },
  { name: 'Turntable', params: { scene: 1, symmetry: 2, intensity: 0.5, bloom: 0.4, camera: 0.4, speed: 0.8, logoSpin: 0.3, logoScale: 0.9 }, mods: { logoSpin: kick(0.2, 400) } },

  { name: 'Tape Damage', params: { scene: 2, intensity: 0.75, bloom: 0.45, camera: 0.8 }, mods: { intensity: kick(0.25, 180) } },
  { name: 'Ghost Signal', params: { scene: 2, intensity: 0.4, bloom: 0.7, camera: 1.6, speed: 0.6 }, mods: { bloom: level(0.2) } },
  { name: 'Broken Broadcast', params: { scene: 2, intensity: 1, bloom: 0.3, camera: 0.3, speed: 1.8, release: 120 }, mods: { hue: kick(0.3, 200), logoScale: kick(0.1, 120) } },
  { name: 'Afterglow', params: { scene: 2, intensity: 0.2, bloom: 1.1, camera: 2, speed: 0.4, release: 900 }, mods: { logoRotation: level(0.03, 1200, 200) } },

  { name: 'Clean Emblem', params: { scene: 3, intensity: 0.4, bloom: 0.35, camera: 0.3 }, mods: {} },
  { name: 'Halo', params: { scene: 3, intensity: 0.9, bloom: 0.9, camera: 0.8 }, mods: { logoScale: kick(0.05), bloom: kick(0.2) } },
  { name: 'Heartbeat', params: { scene: 3, intensity: 0.15, bloom: 0.5, camera: 1, logoScale: 1.25, speed: 0.4, release: 450 }, mods: { logoScale: kick(0.12, 450) } },
  { name: 'Solar Storm', params: { scene: 3, intensity: 1, bloom: 1.5, camera: 1.4, speed: 2, logoScale: 0.85 }, mods: { hue: level(0.1), bloom: kick(0.2) } },

  { name: 'Liquid Photo', params: { scene: 4, mode: 2, intensity: 0.55, bloom: 0.3, logoOpacity: 0 }, mods: {} },
  { name: 'Broken Mirror', params: { scene: 4, mode: 6, intensity: 0.8, shape: 0.7, bloom: 0.35, logoOpacity: 0 }, mods: {} },
  { name: 'Night Shift', params: { scene: 4, mode: 21, intensity: 1, bloom: 0.8, detail: 0.4 }, palette: 'Night City', mods: {} },
  { name: 'Newsprint', params: { scene: 4, mode: 20, intensity: 1, bloom: 0.1, detail: 0.3, logoOpacity: 0 }, palette: 'Bone', mods: {} },

  { name: 'Slow Smoke', params: { scene: 5, intensity: 0.5, speed: 0.6, detail: 0.35, shape: 0.35, release: 600 }, mods: {} },
  { name: 'Aurora Veil', params: { scene: 5, intensity: 0.9, speed: 0.8, shape: 0.2, detail: 0.15, mirror: 1, trails: 0.3 }, palette: 'Aurora', mods: { bloom: kick(0.15) } },
  { name: 'Marble Threads', params: { scene: 5, mode: 2, intensity: 0.4, detail: 0.35, shape: 0.15, bloom: 0.8 }, palette: 'Sodium', mods: {} },

  { name: 'Logo Dust', params: { scene: 6, intensity: 0.8, shape: 0.35, trails: 0.4 }, mods: { shape: kick(0.35, 500) } },
  { name: 'Spiral Arms', params: { scene: 6, mode: 3, intensity: 0.7, shape: 0.25, bloom: 1, trails: 0.3 }, palette: 'Vapour', mods: {} },
  { name: 'Gene Pool', params: { scene: 6, mode: 5, intensity: 0.6, shape: 0.2, tiles: 3, bloom: 0.8 }, palette: 'Lagoon', mods: {} },

  { name: 'Main Floor', params: { scene: 7, mode: 4, intensity: 0.8, detail: 0.7, shape: 0.5, bloom: 1, trails: 0.35 }, palette: 'Prism', mods: {} },
  { name: 'Searchlights', params: { scene: 7, mode: 3, intensity: 0.2, detail: 0.3, shape: 0.35, speed: 0.7, bloom: 1.1 }, mods: { shape: wave(0.3, 16) } },
  { name: 'Net of Light', params: { scene: 7, mode: 2, intensity: 1, detail: 1, shape: 0.8, mirror: 2, bloom: 0.8 }, palette: 'Acid', mods: {} },

  { name: 'Cathedral', params: { scene: 8, intensity: 0.5, bloom: 0.6 }, palette: 'Cobalt', mods: {} },
  { name: 'Machine Halls', params: { scene: 8, mode: 2, intensity: 0.8, shape: 0.62, speed: 1.4, camera: 1 }, palette: 'Ember', mods: {} },

  { name: 'Coral Mark', params: { scene: 9, shape: 0.75, detail: 0.8, intensity: 0.7, bloom: 0.3, logoOpacity: 0 }, palette: 'Tropic', mods: {} },
  { name: 'Petri Dish', params: { scene: 9, mode: 2, shape: 0.2, detail: 0.5, mirror: 6, bloom: 0.5 }, palette: 'Vapour', mods: {} },

  { name: 'Event Horizon', params: { scene: 10, shape: 0.08, detail: 0.6, intensity: 0.6, camera: 0.6, logoOpacity: 0 }, palette: 'Ember', mods: {} },
  { name: 'Crown', params: { scene: 10, shape: 0.9, detail: 0.9, intensity: 0.6, logoScale: 0.45, bloom: 0.5 }, mods: {} },

  { name: 'Blueprint', params: { scene: 11, intensity: 0.9, shape: 0.8, detail: 0.3, bloom: 0.6, logoScale: 0.6 }, palette: 'Glacier', mods: { intensity: wave(-0.35, 32) } },
  { name: 'Star Chart', params: { scene: 11, mode: 2, intensity: 0.8, shape: 0.6, bloom: 0.9, logoScale: 0.6 }, palette: 'Velvet', mods: {} },
  { name: 'Halo Torus', params: { scene: 11, mode: 3, intensity: 1, shape: 0.7, trails: 0.5, spin: 0.15, logoScale: 0.5 }, palette: 'Sodium', mods: {} },

  { name: 'Ridge Lines', params: { scene: 12, mode: 3, intensity: 0.8, shape: 0.6, bloom: 0.8, logoY: 0.45, logoScale: 0.7 }, mods: {} },
  { name: 'Studio Scope', params: { scene: 12, mode: 2, intensity: 0.6, detail: 0.2, bloom: 0.9, logoOpacity: 0 }, palette: 'Moss', mods: {} },

  { name: 'Chrome Object', params: { scene: 13, mode: 2, intensity: 0.7, bloom: 0.5 }, palette: 'Vapour', mods: {} },
  { name: 'Shard Storm', params: { scene: 13, mode: 5, shape: 0.35, intensity: 0.9, bloom: 0.6, trails: 0.25 }, palette: 'Ember', mods: { shape: kick(0.2, 500) } },

  { name: 'Your Own Code', params: { scene: 14, logoScale: 0.6 }, mods: {} },
  { name: 'Smoke and Beams', params: { scene: 5, intensity: 0.4, speed: 0.5, detail: 0.2, layer: 8, layerMode: 4, layerOpacity: 0.8, bloom: 0.8 }, palette: 'Night City', mods: {} },
  { name: 'Stained Honeycomb', params: { scene: 0, symmetry: 8, lens: 0.45, lensStyle: 6, bloom: 0.5 }, mods: { lens: hats(0.2) } },

  // Pictures and clips
  { name: 'Bass Shake', params: { scene: 4, picture: 1, shake: 0.5, punch: 0.55, buzz: 0.6, split: 0.4, bloom: 0.3, logoOpacity: 0 }, mods: {} },
  { name: 'Lost Signal', params: { scene: 4, picture: 44, intensity: 0.8, shape: 0.6, split: 0.4, punch: 0.25, bloom: 0.3, logoOpacity: 0 }, mods: {} },
  { name: 'Disco Room', params: { scene: 4, picture: 29, intensity: 1, shape: 0.55, detail: 0.6, bloom: 0.8, logoOpacity: 0 }, mods: {} },
  { name: 'Oil on Canvas', params: { scene: 4, picture: 33, intensity: 0.8, detail: 0.55, sway: 0.4, punch: 0.15, bloom: 0.15, logoOpacity: 0 }, mods: {} },
  { name: 'Sketchbook', params: { scene: 4, picture: 32, intensity: 1, detail: 0.35, shape: 0.2, sway: 0.25, bloom: 0, vignette: 0.3, logoOpacity: 0 }, mods: {} },
  { name: 'Photo Cube', params: { scene: 4, picture: 26, intensity: 1, shape: 0.55, detail: 0.6, bloom: 0.6, logoOpacity: 0 }, mods: {} },
  { name: 'Mountain Photo', params: { scene: 4, picture: 25, intensity: 0.9, shape: 0.6, camera: 1, bloom: 0.4, logoOpacity: 0 }, mods: {} },
  { name: 'Church Window', params: { scene: 4, picture: 41, intensity: 1, detail: 0.45, picture2: 31, picture2Amount: 0.6, bloom: 0.6, logoOpacity: 0 }, mods: {} },
  { name: 'Scattered', params: { scene: 4, picture: 47, intensity: 0.8, shape: 0.6, detail: 0.5, bloom: 0.7, trails: 0.3, logoOpacity: 0 }, mods: { intensity: kick(0.2, 500) } },
  { name: 'Metal Photo', params: { scene: 4, picture: 38, intensity: 0.9, shape: 0.5, sway: 0.3, bloom: 0.4, logoOpacity: 0 }, mods: {} },
  { name: 'Frame in Frame', params: { scene: 4, picture: 42, intensity: 1, shape: 0.3, detail: 0.6, bloom: 0.4, logoOpacity: 0 }, mods: {} },
  { name: 'Long Exposure', params: { scene: 4, picture: 45, intensity: 0.8, detail: 0.7, bloom: 0.7, logoOpacity: 0 }, palette: 'Vapour', mods: {} },
  { name: 'Skipping Tape', params: { scene: 4, picture: 40, intensity: 0.7, time: 2, timeAmount: 0.6, shake: 0.2, bloom: 0.2, logoOpacity: 0 }, mods: {} },

  // The logo itself
  { name: 'Liquid Chrome', params: { scene: 5, intensity: 0.4, speed: 0.6, shape: 0.3, detail: 0.2, brightness: 0.9, logoMaterial: 1, logoMaterialAmount: 1, logoMotion: 1, logoMotionAmount: 0.28, logoScale: 1.25, bloom: 0.4 }, palette: 'Cobalt', mods: {} },
  { name: 'Neon Sign', params: { scene: 7, mode: 5, intensity: 0.3, detail: 0.3, logoMaterial: 2, logoMaterialAmount: 1, logoScale: 1.3, bloom: 0.8 }, palette: 'Night City', mods: {} },
  { name: 'Set on Fire', params: { scene: 10, shape: 0.9, detail: 0.3, intensity: 0.2, logoMaterial: 3, logoMaterialAmount: 0.8, logoGrain: 0.5, logoScale: 1.05, bloom: 0.6 }, palette: 'Ember', mods: {} },
  { name: 'Glass Break', params: { scene: 1, symmetry: 4, intensity: 0.7, camera: 0.8, logoMotion: 3, logoMotionAmount: 0.8, logoGrain: 0.35, logoScale: 1.2, bloom: 0.4, split: 0.3 }, mods: {} },
  { name: 'Meltdown', params: { scene: 9, shape: 0.6, detail: 0.6, intensity: 0.5, logoMotion: 2, logoMotionAmount: 0.8, logoScale: 1.2, bloom: 0.4 }, palette: 'Tropic', mods: {} },
  { name: 'Blown Away', params: { scene: 12, mode: 3, intensity: 0.7, shape: 0.6, logoMotion: 9, logoMotionAmount: 0.8, logoGrain: 0.3, logoScale: 1.2, bloom: 0.6 }, palette: 'Sodium', mods: {} },
  { name: 'Ferrofluid', params: { scene: 3, intensity: 0.5, logoMaterial: 1, logoMaterialAmount: 1, logoMotion: 10, logoMotionAmount: 0.8, logoGrain: 0.4, logoScale: 1.35, bloom: 0.5 }, palette: 'Glacier', mods: {} },
  { name: 'Hologram', params: { scene: 11, intensity: 0.5, shape: 0.5, logoMaterial: 5, logoMaterialAmount: 1, logoMotion: 11, logoMotionAmount: 0.6, logoScale: 1.1, bloom: 0.8 }, palette: 'Glacier', mods: {} },
  { name: 'Rubber Stamp', params: { scene: 0, symmetry: 8, intensity: 0.5, logoMotion: 5, logoMotionAmount: 0.8, logoScale: 1.15, punch: 0.2, bloom: 0.4 }, mods: {} },
  { name: 'Beat Plates', params: { scene: 7, mode: 4, intensity: 0.6, detail: 0.5, logoMotion: 11, logoMotionAmount: 1, logoGrain: 0.7, logoScale: 1.35, bloom: 0.6 }, palette: 'Prism', mods: {} },
  { name: 'Rewind Swarm', params: { scene: 6, mode: 3, intensity: 0.8, shape: 0.25, time: 3, timeAmount: 0.7, trails: 0.3, bloom: 0.9, logoMaterial: 6, logoScale: 0.9 }, palette: 'Lagoon', mods: {} },

  // The whole picture through a filter or an effect
  { name: 'Silver Screen', params: { scene: 10, shape: 0.6, intensity: 0.6, filter: 1, filmGrain: 0.4, bloom: 0.7, vignette: 0.7 }, mods: {} },
  { name: 'Night Drive', params: { scene: 7, intensity: 0.7, filter: 4, filmGrain: 0.25, bloom: 0.9 }, palette: 'Ember', mods: {} },
  { name: 'Bootleg Tape', params: { scene: 1, symmetry: 4, intensity: 0.7, whole: 14, wholeAmount: 0.55, filter: 3, filterAmount: 0.8, bloom: 0.6 }, palette: 'Vapour', mods: {} },
  { name: 'Old Newspaper', params: { scene: 0, symmetry: 6, intensity: 0.5, whole: 13, wholeAmount: 0.9, filter: 5, bloom: 0.2 }, mods: {} },
  { name: 'Sun Print', params: { scene: 8, intensity: 0.5, filter: 6, filmGrain: 0.3, bloom: 0.3 }, mods: {} },
  { name: 'LED Stage', params: { scene: 12, mode: 2, intensity: 0.8, whole: 16, wholeAmount: 1, bloom: 0.9 }, palette: 'Night City', mods: {} },
  { name: 'Two Inks', params: { scene: 2, intensity: 0.6, filter: 11, filmGrain: 0.3, bloom: 0.4 }, palette: 'Sodium', mods: {} },
  { name: 'Golden Smoke', params: { scene: 5, intensity: 0.6, shape: 0.7, filter: 9, filmGrain: 0.35, bloom: 0.6, vignette: 0.7 }, mods: {} },
];
for (const p of PRESETS) if (p.palette) p.palette = PALETTES.find((x) => x.name === p.palette).colours;
