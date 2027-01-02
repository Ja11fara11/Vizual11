import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** GLSL shared by the scenes. The logo texture has premultiplied alpha. */
export const head = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tLogo, tField, tAudio;
  uniform vec3 uPal[5], uBg;
  uniform vec2 uRes;
  uniform vec4 uBands;   // sub, low-mid, high-mid, highs
  uniform float uT, uKick, uPunch, uLevel, uWidth, uIntensity, uScale, uRot, uSym, uCam, uShape, uDetail, uStep, uOpacity;
  uniform vec2 uPos;     // where the logo sits
  uniform int uMode;     // 0-based
  uniform float uRoom;   // how far the logo's picture reaches: 1, or more while an effect lets it leave its box
  const float PI = 3.14159265;

  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Centred coordinates; the short side of the picture spans -1..1, so vertical video just works.
  vec2 screen() { return (vUv - 0.5) * 2.0 * uRes / min(uRes.x, uRes.y); }
  vec4 logoAt(vec2 p) { return texture2D(tLogo, p / uRoom * 0.5 + 0.5); }
  vec2 fieldAt(vec2 p) { return texture2D(tField, p / uRoom * 0.5 + 0.5).rg; }
  float boxed(vec2 p) { return step(max(abs(p.x), abs(p.y)), uRoom); }
  // The light around the logo. It ends before the edge of its picture does, or a strong kick would show that edge as a box.
  float glowAt(vec2 p) { vec2 e = smoothstep(vec2(1.0), vec2(0.84), abs(p) / uRoom); return fieldAt(p).g * e.x * e.y; }
  float wave(float x) { return textureLod(tAudio, vec2(x, 0.25), 0.0).r; }
  float spectrum(float x) { return textureLod(tAudio, vec2(x, 0.75), 0.0).r; }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = rot(0.6) * p * 2.03 + 7.1; a *= 0.5; } return s; }
  /** The palette as a continuous loop. */
  vec3 ramp(float x) { x = fract(x) * 5.0; int i = int(x); return mix(uPal[i], uPal[(i + 1) % 5], smoothstep(0.0, 1.0, fract(x))); }
  vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
  /** A colour of the person's picture, as light. Photos (1) come that way. Clips (2) come as they are stored, and HDR (3) in wider colours too. */
  vec3 fitted(vec3 c, float has) {
    if (has < 1.5) return c;
    c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
    return has < 2.5 ? c : max(mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187) * c, 0.0) * 1.5;
  }
`;

export function shaderPass(engine, uniforms, fragmentShader) {
  return new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { ...engine.shared, ...uniforms },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: head + fragmentShader,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  }));
}

/** Same sequence on every run, unlike Math.random. */
export function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
