// Factory presets, grouped by scene. Anything not listed goes to its default.
const kick = (amount, release = 250, attack = 3) => ({ source: 'kick', amount, attack, release });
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
];
