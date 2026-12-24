import * as THREE from 'three';
import { shaderPass } from './common.js';

/** Video feedback: every frame warps and fades the last one, then stamps a torn, RGB-split logo on it. */
export class Glitch {
  constructor(engine) {
    this.trails = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const tear = /* glsl */`
      // Horizontal slices jump sideways, more of them and further with highs and hits.
      vec2 tear(vec2 p, float seed) {
        float force = uIntensity * (0.15 + 0.9 * uBands.w + 0.9 * uPunch), clock = floor(uT * 14.0);
        float row = floor(p.y * mix(7.0, 26.0, hash(vec2(clock, seed)))), h = hash(vec2(row, clock + seed));
        p.x += step(1.0 - 0.35 * clamp(force, 0.0, 1.4), h) * (hash(vec2(h, row)) - 0.5) * 0.9 * force;
        p.x += uIntensity * 0.05 * uBands.z * sin(p.y * 9.0 + uT * 6.0) + uIntensity * 0.03 * uBands.x * sin(p.y * 3.0 - uT * 3.0);
        return p;
      }
      vec2 place(vec2 p) { return rot(uRot) * (p - uPos) / (0.72 * uScale * (1.0 + 0.07 * uKick)); }
      vec4 split(vec2 p, float amount) {
        vec2 d = vec2(amount, amount * 0.25);
        vec4 r = logoAt(place(p + d)), g = logoAt(place(p)), b = logoAt(place(p - d));
        return vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a) * 0.75));
      }`;
    this.feedback = shaderPass(engine, { tPrev: { value: null }, uFrames: { value: 1 } }, tear + /* glsl */`
      uniform sampler2D tPrev; uniform float uFrames;     // time step in 60ths of a second
      void main() {
        vec2 p = screen(), q = p;
        q *= 1.0 - uFrames * (0.006 + 0.022 * uCam * uKick);
        q = rot(uFrames * 0.006 * uCam * sin(uT * 0.5)) * q;
        q += uFrames * uIntensity * 0.006 * vec2(noise(p * 3.0 + uT) - 0.5, noise(p * 3.0 - uT + 9.0) - 0.5) * (1.0 + 4.0 * uBands.z);
        vec2 uv = q * min(uRes.x, uRes.y) / uRes * 0.5 + 0.5, s = vec2(0.0016 * uFrames * (0.3 + uBands.w + uPunch), 0.0) * uIntensity;
        vec3 prev = vec3(texture2D(tPrev, uv + s).r, texture2D(tPrev, uv).g, texture2D(tPrev, uv - s).b);
        prev *= step(max(abs(uv.x - 0.5), abs(uv.y - 0.5)), 0.5) * pow(0.972 - 0.05 * (1.0 - uIntensity), uFrames);

        float a = logoAt(place(tear(p, 3.0))).a;
        vec3 ink = mix(uPal[int(mod(floor(uT * 0.8), 5.0))], uPal[int(mod(floor(uT * 0.8) + 1.0, 5.0))], smoothstep(0.7, 1.0, fract(uT * 0.8)));
        float stamp = a * (0.05 + 0.55 * uKick + 0.25 * uBands.w) * min(1.0, uFrames);
        gl_FragColor = vec4(min(prev + ink * stamp * (1.0 - min(1.0, max(prev.r, max(prev.g, prev.b)))), 4.0), 1.0);
      }`);
    this.composite = shaderPass(engine, { tTrail: { value: null } }, tear + /* glsl */`
      uniform sampler2D tTrail;
      void main() {
        vec2 p = screen() * (1.0 - 0.06 * uCam * uPunch), t = tear(p, 0.0);
        vec3 trail = texture2D(tTrail, vUv).rgb;
        vec3 col = uBg * (0.6 + uLevel) + trail;
        float amount = uIntensity * (0.006 + 0.05 * uBands.w + 0.07 * uPunch);
        for (int i = 3; i > 0; i--) {                       // echoes, furthest first
          float k = float(i);
          vec4 e = logoAt(place(t / (1.0 + k * (0.07 + 0.13 * uKick * uIntensity)) + vec2(0.0, 0.02 * k * sin(uT + k))));
          float line = 0.55 + 0.45 * sin(gl_FragCoord.y / uRes.y * 420.0 + k);
          col = mix(col, uPal[i] * line * (0.35 + uBands.y), e.a * uIntensity * (0.42 - 0.1 * k));
        }
        vec4 logo = split(t, amount) * uOpacity;
        col = logo.rgb * (1.0 + 0.3 * uKick) + col * (1.0 - logo.a);
        col *= 1.0 - 0.10 * uIntensity * sin(gl_FragCoord.y / uRes.y * 900.0);
        gl_FragColor = vec4(col, 1.0);
      }`);
  }
  setSize(w, h) { for (const t of this.trails) t.setSize(w, h); this.dirty = true; }
  reset() { this.dirty = true; }

  render(renderer, target, { dt }) {
    if (this.dirty) {
      renderer.setClearColor(0x000000, 1);
      for (const t of this.trails) { renderer.setRenderTarget(t); renderer.clear(); }
      this.dirty = false;
    }
    const [prev, next] = this.trails;
    const f = this.feedback.material.uniforms;
    f.tPrev.value = prev.texture;
    f.uFrames.value = Math.min(4, dt * 60);
    renderer.setRenderTarget(next);
    this.feedback.render(renderer);
    this.composite.material.uniforms.tTrail.value = next.texture;
    renderer.setRenderTarget(target);
    this.composite.render(renderer);
    this.trails.reverse();
  }
}
