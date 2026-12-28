import * as THREE from 'three';
import { audio } from '../audio.js';
import { head, seeded, shaderPass } from './common.js';

const clearTo = (renderer, targets, colour) => {
  renderer.setClearColor(colour, 1);
  for (const t of targets) { renderer.setRenderTarget(t); renderer.clear(); }
};

/** Reaction-diffusion (Gray-Scott) that grows out of the logo. */
export class Growth {
  constructor(engine) {
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, depthBuffer: false }));
    this.step = shaderPass(engine, { tPrev: { value: null }, uSeed: { value: 0 } }, /* glsl */`
      uniform sampler2D tPrev; uniform float uSeed;
      void main() {
        vec2 e = 1.0 / vec2(textureSize(tPrev, 0)), c = texture2D(tPrev, vUv).rg, p = screen();
        vec2 lap = -c + 0.2 * (texture2D(tPrev, vUv + vec2(e.x, 0)).rg + texture2D(tPrev, vUv - vec2(e.x, 0)).rg + texture2D(tPrev, vUv + vec2(0, e.y)).rg + texture2D(tPrev, vUv - vec2(0, e.y)).rg)
                 + 0.05 * (texture2D(tPrev, vUv + e).rg + texture2D(tPrev, vUv - e).rg + texture2D(tPrev, vUv + vec2(e.x, -e.y)).rg + texture2D(tPrev, vUv + vec2(-e.x, e.y)).rg);
        // Along this line the pattern goes from spots through worms to coral.
        float feed = mix(0.030, 0.055, uShape), kill = mix(0.0625, 0.0622, uShape), rate = c.r * c.g * c.g;
        c += vec2(1.0 * lap.r - rate + feed * (1.0 - c.r), 0.5 * lap.g + rate - (feed + kill) * c.g);
        vec2 l = rot(uRot) * (p - uPos) / (0.62 * uScale);
        float logo = logoAt(l).a * boxed(l);
        c.g = max(c.g, uSeed * (0.35 * step(0.5, logo) * step(0.6, hash(floor(vUv / e / 5.0) + uSeed)) + 0.5 * step(length(p - 1.1 * vec2(sin(uStep * 2.4), cos(uStep * 3.9))), 0.06)));
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 0.0, 1.0);
      }`);
    this.show = shaderPass(engine, { tSim: { value: null } }, /* glsl */`
      uniform sampler2D tSim;
      float h(vec2 uv) { return smoothstep(0.08, 0.34, texture2D(tSim, uv).g); }
      void main() {
        vec2 e = 1.2 / vec2(textureSize(tSim, 0)); float v = h(vUv), r = length(screen());
        vec2 s = vec2(h(vUv + vec2(e.x, 0)) - h(vUv - vec2(e.x, 0)), h(vUv + vec2(0, e.y)) - h(vUv - vec2(0, e.y)));
        vec3 n = normalize(vec3(-s * mix(0.4, 3.0, uDetail), 1.0));
        float key = max(0.0, dot(n, normalize(vec3(-0.5, 0.7, 0.6)))), shine = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.5, 1.0)))), 40.0);
        vec3 body = uMode == 1 ? ramp(r * 0.4 - uT * 0.05 + 0.04 * uStep) : mix(uPal[1], uPal[0], smoothstep(0.2, 1.0, v));
        vec3 col = mix(uBg, body * (0.25 + 0.85 * key), v);
        col += uPal[3] * length(s) * (0.12 + 0.5 * uBands.w + 0.9 * uKick * exp(-abs(r - fract(uT * 0.7) * 2.0) * 3.0));
        col += shine * v * 0.25 * uDetail;
        gl_FragColor = vec4(col * (0.7 + 0.5 * uLevel), 1.0);
      }`);
  }
  setSize(w, h) { const k = 380 / Math.min(w, h), [a, b] = [Math.round(w * k), Math.round(h * k)]; if (this.targets[0].width === a && this.targets[0].height === b) return; for (const t of this.targets) t.setSize(a, b); this.dirty = true; }
  setLogo() { this.dirty = true; }
  reset() { this.dirty = true; }
  render(renderer, target, { dt, hit, u }) {
    const s = this.step.material.uniforms;
    if (this.dirty) { clearTo(renderer, this.targets, 0xff0000); this.owed = 0; }
    this.owed = Math.min(40, (this.owed ?? 0) + dt * 60 * (this.dirty ? 1 : 5 + 10 * u.uIntensity.value * (0.4 + u.uLevel.value)));
    for (let first = true; this.owed >= 1 || first; this.owed--, first = false) {
      s.uSeed.value = first && (this.dirty || hit) ? 1 : 0;
      s.tPrev.value = this.targets[0].texture;
      renderer.setRenderTarget(this.targets[1]);
      this.step.render(renderer);
      this.targets.reverse();
      if (this.owed < 1) break;
    }
    this.dirty = false;
    this.show.material.uniforms.tSim.value = this.targets[0].texture;
    renderer.setRenderTarget(target);
    this.show.render(renderer);
  }
}

const GRAINS = 70000;

/** A cloud of grains that flies from shape to shape. The first shape is the logo itself. */
export class Swarm {
  constructor(engine) {
    this.engine = engine;
    const random = seeded(5), geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GRAINS * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(GRAINS * 4).map(random), 4));
    geometry.setAttribute('logoPoint', new THREE.BufferAttribute(new Float32Array(GRAINS * 2), 2));
    geometry.setAttribute('logoColour', new THREE.BufferAttribute(new Uint8Array(GRAINS * 3), 3, true));
    this.uniforms = { ...engine.shared, uFrom: { value: 0 }, uTo: { value: 0 }, uMix: { value: 1 } };
    this.back = shaderPass(engine, {}, 'void main() { float r = length(screen()); gl_FragColor = vec4(uBg * (0.8 + uLevel) + uPal[1] * 0.05 * exp(-r * r) * (0.5 + uKick), 1.0); }');
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: head + /* glsl */`
        attribute vec4 seed; attribute vec2 logoPoint; attribute vec3 logoColour; varying vec3 vColor;
        uniform int uFrom, uTo; uniform float uMix;
        vec3 shape(int k) {
          float a = seed.x * 2.0 * PI, b = seed.y;
          if (k == 0) return vec3(rot(-uRot) * logoPoint * 0.95 * uScale, (seed.z - 0.5) * 0.10);
          if (k == 1) { float y = b * 2.0 - 1.0; return 0.85 * vec3(sqrt(1.0 - y * y) * vec2(cos(a), sin(a)), y).xzy; }                 // Planet
          if (k == 2) { float r = pow(b, 0.6) * 1.35, arm = floor(seed.z * 3.0) * 2.0944 + r * 3.4 + (seed.w + fract(seed.w * 57.0) - 1.0) * 1.5 * (1.15 - r * 0.55); return vec3(r * cos(arm), (seed.x - 0.5) * 0.16 * (1.4 - r), r * sin(arm)); }   // Galaxy
          if (k == 3) { float t = a * 2.0; vec3 c = vec3((2.0 + cos(1.5 * t)) * cos(t), (2.0 + cos(1.5 * t)) * sin(t), sin(1.5 * t)) * 0.31; return c + 0.13 * vec3(cos(b * 6.283), sin(b * 6.283), cos(seed.z * 6.283)); }   // Knot
          if (k == 4) { float y = b * 2.6 - 1.3, s = seed.z > 0.5 ? PI : 0.0, w = y * 3.6 + s; if (seed.w > 0.86) { float m = seed.x * 2.0 - 1.0; y = floor(y * 9.0) / 9.0; w = y * 3.6; return vec3(0.42 * m * cos(w), y, 0.42 * m * sin(w)); } return vec3(0.42 * cos(w), y, 0.42 * sin(w)) + 0.05 * (seed.xzw - 0.5); }   // Helix
          vec2 g = (seed.xy - 0.5) * 3.6; float h = 0.26 * sin(g.x * 2.4 + uT) * cos(g.y * 2.0 - uT * 0.8) + 0.4 * uBands.x * exp(-dot(g, g)) ; return vec3(g.x, h - 0.2, g.y);   // Sea
        }
        void main() {
          vUv = uv;
          float m = smoothstep(0.0, 1.0, clamp(uMix * 1.6 - seed.w * 0.6, 0.0, 1.0));
          vec3 p = mix(shape(uFrom), shape(uTo), m);
          float logoish = mix(float(uFrom == 0), float(uTo == 0), m), away = sin(m * PI);
          vec3 drift = vec3(noise(p.xy * 3.0 + uT * 0.4) - 0.5, noise(p.yz * 3.0 - uT * 0.35 + 7.0) - 0.5, noise(p.zx * 3.0 + uT * 0.3 + 3.0) - 0.5);
          p += drift * (0.05 + 0.5 * uShape * uShape + 0.9 * away) * (0.5 + 0.8 * uBands.y);
          p += normalize(p + 0.001) * (0.16 * uIntensity * uKick * seed.z + 0.10 * uBands.x * seed.w * uIntensity);
          float turn = mix(uT * 0.25, 0.35 * sin(uT * 0.4) * uCam, logoish);
          p.xz = rot(turn) * p.xz; p.yz = rot(mix(0.42, 0.12 * sin(uT * 0.31) * uCam, logoish)) * p.yz;
          float z = 3.2 - p.z - 0.25 * uCam * uPunch;
          vec2 q = p.xy * 3.0 / z + uPos;
          vec3 own = mix(ramp(seed.x + 0.04 * uStep), uRoom > 1.0 ? textureLod(tLogo, logoPoint / uRoom * 0.5 + 0.5, 1.0).rgb : logoColour * logoColour, logoish);
          vColor = own * (0.16 + 0.35 * uLevel + 0.5 * uKick * seed.z + 0.8 * step(0.985, seed.w) * uBands.w) * mix(1.0, uOpacity, logoish);
          float size = min(uRes.x, uRes.y) / 1080.0 * mix(1.6, 5.0, uDetail * (0.4 + seed.w)) * 3.0 / max(0.5, z); gl_PointSize = max(size, 1.6); vColor *= pow(min(1.0, size / 1.6), 2.0);      // in a small window a grain gets dimmer, not lost between the pixels
          gl_Position = vec4(q * min(uRes.x, uRes.y) / uRes, 0.0, z > 0.2 ? 1.0 : 0.0);
        }`,
      fragmentShader: 'varying vec3 vColor; void main() { gl_FragColor = vec4(vColor * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)), 1.0); }',
    }));
    this.points.frustumCulled = false;
    this.scene = new THREE.Scene().add(this.points);
    this.camera = new THREE.Camera();
  }
  reset() { this.mix = 1; this.to = undefined; }
  setLogo(logo) {
    const N = 256, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(logo.texture.image, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data, solid = [], random = seeded(9);
    for (let i = 0; i < N * N; i++) if (px[i * 4 + 3] > 100) solid.push(i);
    const { logoPoint, logoColour } = this.points.geometry.attributes;
    for (let i = 0; i < GRAINS; i++) {
      const s = solid[Math.floor(random() * solid.length)];
      logoPoint.setXY(i, ((s % N) + random()) / N * 2 - 1, 1 - (Math.floor(s / N) + random()) / N * 2);
      logoColour.array.set([px[s * 4], px[s * 4 + 1], px[s * 4 + 2]], i * 3);
    }
    logoPoint.needsUpdate = logoColour.needsUpdate = true;
  }
  render(renderer, target, { dt, u }) {
    const mode = Math.min(5, u.uMode.value);
    if (this.to === undefined) { this.from = this.to = mode; this.mix = 1; }
    if (mode !== this.to) { this.from = this.to; this.to = mode; this.mix = 0; }
    this.mix = Math.min(1, this.mix + dt / 1.8);
    this.uniforms.uFrom.value = this.from; this.uniforms.uTo.value = this.to; this.uniforms.uMix.value = this.mix;
    renderer.setRenderTarget(target);
    this.back.render(renderer);
    renderer.render(this.scene, this.camera);
  }
}

const ROWS = 96;
/** Plain measurements, drawn well. */
export class Meters {
  static points = 96;
  static overlay = true;
  constructor(engine) {
    this.engine = engine;
    this.data = new Uint16Array(128 * ROWS);
    this.history = new THREE.DataTexture(this.data, 128, ROWS, THREE.RedFormat, THREE.HalfFloatType);
    this.history.minFilter = this.history.magFilter = THREE.LinearFilter;
    this.uniforms = { tHistory: { value: this.history }, uXY: { value: Array.from({ length: Meters.points }, () => new THREE.Vector2()) } };
    this.passes = [];
    this.code = /* glsl */`
      uniform sampler2D tHistory; uniform vec2 uXY[${Meters.points}];
      void main() {
        vec2 p = screen(), span = uRes / min(uRes.x, uRes.y); float px = 2.0 / min(uRes.x, uRes.y), x = vUv.x;
        vec3 col = uBg * 0.8;
        if (uMode == 0) {                                     // Spectrum
          float n = floor(mix(24.0, 96.0, uDetail)), s = (floor(x * n) + 0.5) / n, h = spectrum(s) * (0.35 + 0.9 * uIntensity), y = abs(vUv.y - mix(0.08, 0.5, uShape)), k = mix(1.0, 0.5, uShape);
          float bar = step(0.12, fract(x * n)) * step(fract(x * n), 0.88) * smoothstep(px, 0.0, y - h * k * 0.8 - 0.003);
          col += ramp(s * 0.75) * bar * (0.55 + 0.6 * uKick);
        } else if (uMode == 1) {                              // Scope
          for (int i = 0; i < 4; i++) {
            float k = float(i), w = wave(x) * (0.35 + 1.3 * uIntensity) * (1.0 - 0.22 * k) * smoothstep(0.0, 0.06, min(x, 1.0 - x)) * 1.6, d = abs(p.y - w - (k - 1.5) * 0.22 * uShape);
            float slope = 1.0 + 8.0 * abs(wave(x + 0.004) - wave(x - 0.004));
            col += uPal[i] * (smoothstep((0.006 + 0.008 * uDetail) * slope, 0.0, d) + 0.12 * exp(-d * 14.0)) * (0.5 + 0.7 * uKick);
          }
        } else if (uMode == 3) {                              // Stereo: left against right, as on a studio scope
          float near = 9.0, late = 0.0, size = 0.8 + 2.4 * uIntensity;
          for (int i = 1; i < ${Meters.points}; i++) {
            vec2 a = uXY[i - 1] * size, b = uXY[i] * size, ab = b - a, ap = p - a; float d = length(ap - ab * clamp(dot(ap, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
            if (d < near) { near = d; late = float(i) / ${Meters.points}.0; }
          }
          col += ramp(late * 0.8 + uT * 0.05) * (smoothstep(0.004 + 0.012 * uDetail, 0.0, near) * 1.4 + 0.16 * exp(-near * 16.0)) * (0.6 + 0.9 * uKick);
          vec2 q = abs(rot(PI * 0.25) * p); col += uPal[0] * 0.10 * uShape * smoothstep(px * 1.5, 0.0, min(q.x, q.y)) * step(max(q.x, q.y), 0.9);
        } else {                                              // Terrain: the last seconds as a landscape
          float horizon = 0.25;
          if (p.y < horizon + 0.6) {
            for (int i = 36; i >= 0; i--) {
              float z = float(i) / 36.0, depth = mix(0.9, 6.0, z), base = horizon - 1.15 / depth;
              float u = p.x * depth * 0.32 / span.x + 0.5;
              if (u < 0.0 || u > 1.0) continue;
              float h = textureLod(tHistory, vec2(u, z * 0.98 + 0.01), 0.0).r * (0.25 + 0.9 * uIntensity) * mix(0.5, 1.4, uShape) / depth, d = p.y - base - h;
              float w = px * 1.4 + 0.003 / depth;
              if (d < 0.0) col = mix(uBg * 0.6, uPal[1] * 0.12, h);                        // nearer ridges hide farther ones
              col += ramp(z * 0.7) * smoothstep(w, 0.0, abs(d)) * exp(-z * 1.6) * (0.5 + 1.6 * h * depth + 0.4 * uKick);
            }
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }`;
  }
  pass(mode = this.engine.shared.uMode.value) { return (this.passes[mode] ??= shaderPass(this.engine, this.uniforms, `#define uMode ${mode}\n${this.code}`)); }      // one program per mode, as in fields.js
  reset() { this.data.fill(0); this.owed = 0; }
  render(renderer, target, { dt }) {
    this.uniforms.uXY.value.forEach((v, i) => v.set((0.5 - audio.side[i + 16]) * 2, (audio.wave[i + 16] - 0.5) * 2));
    this.owed = (this.owed ?? 0) + dt * 45;
    for (; this.owed >= 1; this.owed--) {
      this.data.copyWithin(128, 0, 128 * (ROWS - 1));
      this.data.set(this.engine.audioData.subarray(128, 256));
    }
    this.history.needsUpdate = true;
    renderer.setRenderTarget(target);
    this.pass().render(renderer);
  }
}
