import * as THREE from 'three';
import { shaderPass } from './common.js';

/** A scene that is one full-screen shader. The engine puts the logo on top of these. */
const field = (code, uniforms = () => ({})) => class {
  static overlay = true;
  constructor(engine) { this.engine = engine; this.uniforms = uniforms(); this.passes = []; }
  /** One program per mode. With all of them in one, the graphics card works out every mode and throws the others away. */
  pass(mode = this.engine.shared.uMode.value) { return (this.passes[mode] ??= shaderPass(this.engine, this.uniforms, `#define uMode ${mode}\n${code}`)); }
  render(renderer, target) { renderer.setRenderTarget(target); this.pass().render(renderer); }
};

/** Folding sheets of light, warped by the low end. */
export const Silk = field(/* glsl */`
  void main() {
    vec2 p = screen() * mix(0.7, 2.2, uShape) * (1.0 - 0.08 * uCam * uPunch);
    float t = uT * 0.14, bend = 1.4 + 2.2 * uIntensity + 1.1 * uBands.x;
    vec2 a = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
    vec2 b = vec2(fbm(p + bend * a + vec2(1.7, 9.2) + 0.15 * uStep), fbm(p + bend * a + vec2(8.3, 2.8) + t));
    float f = fbm(p + bend * b);
    vec3 col;
    if (uMode == 1) {                                       // threads: thin bright contour lines
      float lines = abs(fract(f * mix(3.0, 12.0, uDetail)) - 0.5);
      col = ramp(b.x + 0.1 * uStep) * smoothstep(0.5 * fwidth(f * mix(3.0, 12.0, uDetail)) + 0.10, 0.02, lines) * (0.4 + 1.2 * uBands.y + uKick) * (0.3 + length(a));
    } else {                                                // smoke
      float fold = pow(clamp(1.0 - abs(f - 0.5 * (a.x + b.y)) * mix(4.0, 14.0, uDetail), 0.0, 1.0), 3.0);
      col = mix(uBg, uPal[1], smoothstep(0.2, 0.9, f) * 0.55);
      col = mix(col, uPal[0], smoothstep(0.35, 1.0, length(a)) * 0.7 * f);
      col = mix(col, uPal[2], smoothstep(0.4, 0.8, b.x) * 0.55 * f);
      col += mix(uPal[3], uPal[4], a.y) * fold * (0.15 + 0.8 * uKick + 0.4 * uBands.w);
      col *= 0.3 + 1.2 * f * (0.6 + 0.8 * uLevel);
    }
    gl_FragColor = vec4(col, 1.0);
  }`);

const BEAMS = 7 * 12, smooth = (x) => x * x * (3 - 2 * x);
/** Projectors along the floor, scanning through haze. Where each beam points is the same for the whole picture, so it is worked out here, once. */
export class Lasers {
  static overlay = true;
  constructor(engine) {
    this.engine = engine;
    this.uniforms = { uBeam: { value: Array.from({ length: BEAMS }, () => new THREE.Vector4()) }, uInk: { value: Array.from({ length: BEAMS }, () => new THREE.Vector3()) }, uCount: { value: 0 } };
    this.only = shaderPass(engine, this.uniforms, /* glsl */`
      uniform vec4 uBeam[${BEAMS}]; uniform vec3 uInk[${BEAMS}]; uniform int uCount;      // from, direction; colour
      void main() {
        vec2 p = screen(), span = uRes / min(uRes.x, uRes.y);
        float thick = 0.0035 + 2.0 / min(uRes.x, uRes.y), haze = 0.45 + 0.9 * fbm(p * 1.6 + vec2(uT * 0.12, -uT * 0.05));
        vec3 col = vec3(0.0);
        for (int i = 0; i < uCount; i++) {
          vec2 q = p - uBeam[i].xy, d = uBeam[i].zw; float along = dot(q, d), across = abs(q.x * d.y - q.y * d.x) / thick;
          if (along > 0.0) col += uInk[i] * (exp(-across * across) + 0.10 * exp(-across / 7.0)) / (1.0 + 0.45 * along);
        }
        gl_FragColor = vec4(uBg * 0.7 + (col + uPal[0] * 0.05 * uLevel * smoothstep(1.0, -1.0, p.y / span.y)) * haze, 1.0);
      }`);
  }
  pass() { return this.only; }
  render(renderer, target, { u }) {
    const mode = u.uMode.value, t = u.uT.value, step = u.uStep.value, wide = target.width / Math.min(target.width, target.height), high = target.height / Math.min(target.width, target.height), { palette } = this.engine;
    const rigs = 3 + Math.floor(u.uDetail.value * 4), rays = 4 + Math.floor(u.uIntensity.value * 8), open = 0.25 + 1.25 * u.uShape.value, light = 0.20 + 0.5 * u.uBands.value.y + 0.9 * u.uKick.value;
    let n = 0;
    for (let r = 0; r < rigs; r++) {
      const s = (r / (rigs - 1)) * 2 - 1, top = mode === 1 && r % 2 === 1;                  // Cross: every other projector hangs from the truss
      for (let b = 0; b < rays; b++, n++) {
        const k = (b / (rays - 1)) * 2 - 1;
        let on = 1, angle = k * open + 0.28 * u.uCam.value * Math.sin(t * 0.6 + s * 3) - s * 0.3;                 // Fan, Cross
        if (mode === 2) angle = k * open * 0.8 + 0.5 * Math.sin(t * 0.9 + k * 3 + s * 2.5);                        // Wave
        else if (mode === 3) { angle = k * open - s * 0.35; on = 0.06 + (Math.abs(b - ((Math.floor(step + 0.5) + r) % rays)) <= 1.2 ? 1 : 0); }      // Chase
        else if (mode === 4) angle = open * 0.7 * Math.sin(t * 1.4 + (b * 6.283) / rays) - s * 0.5;                // Cone
        const x = (((b / rays) * 0.6 + r * 0.2 + 0.05 * step) % 1) * 5, i = Math.floor(x), f = smooth(x - i), one = palette[i % 5], two = palette[(i + 1) % 5];
        this.uniforms.uBeam.value[n].set(s * wide * 0.92, (top ? 1.02 : -1.02) * high, Math.sin(angle), top ? -Math.cos(angle) : Math.cos(angle));
        this.uniforms.uInk.value[n].set(one.r + (two.r - one.r) * f, one.g + (two.g - one.g) * f, one.b + (two.b - one.b) * f).multiplyScalar(on * light);
      }
    }
    this.uniforms.uCount.value = n;
    renderer.setRenderTarget(target);
    this.only.render(renderer);
  }
}

/** An endless carved structure. Kicks change the fold it is built from. */
const FractalFull = field(/* glsl */`
  vec4 orbit; float foldSize;
  float map(vec3 p) {
    if (uMode == 1) p.xy = abs(mod(p.xy, 4.0) - 2.0) - 0.2;      // Halls
    p.z = mod(p.z, 4.0) - 2.0;
    float scale = 1.0; orbit = vec4(10.0);
    int n = 5 + int(uDetail * 4.0);
    for (int i = 0; i < n; i++) {
      p = clamp(p, -foldSize, foldSize) * 2.0 - p;
      float r2 = dot(p, p), k = max(1.25 / r2, 0.9);
      p *= k; scale *= k;
      orbit = min(orbit, vec4(abs(p), r2));
    }
    return 0.28 * abs(p.y) / scale;
  }
  void main() {
    vec2 s = screen();
    foldSize = mix(0.82, 1.12, uShape) + 0.05 * sin(uStep * 1.7 + 0.8) * uIntensity;
    float z = uT * 0.35;
    vec3 ro = vec3(0.35 * uCam * sin(uT * 0.21), 0.25 * uCam * cos(uT * 0.17), z), rd = normalize(vec3(s, 1.35 - 0.25 * uPunch * uCam));
    rd.xy = rot(0.25 * sin(uT * 0.1) * uCam) * rd.xy; rd.xz = rot(0.25 * uCam * sin(uT * 0.13)) * rd.xz;
    float d = 0.02, h = 0.0, glow = 0.0; int steps = 0;
    for (int i = 0; i < 76; i++) { h = map(ro + rd * d); glow += exp(-h * 60.0); if (h < 0.0012 * d || d > 8.0) break; d += h * 1.1; steps = i; }
    vec3 col = uBg;
    if (d < 8.0) {
      vec3 p = ro + rd * d; float e = 0.0015 * d; vec2 k = vec2(1.0, -1.0);
      map(p); vec4 o = orbit;
      vec3 n = normalize(k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e) + 1e-7);
      float key = max(0.0, dot(n, normalize(vec3(0.5, 0.8, -0.6)))), rim = pow(1.0 - max(0.0, dot(n, -rd)), 3.0), ao = 1.0 - float(steps) / 84.0;
      vec3 base = mix(uPal[1], uPal[0], clamp(o.x * 1.3, 0.0, 1.0)); base = mix(base, uPal[2], clamp(o.w * 0.5, 0.0, 1.0) * 0.6);
      col = base * (0.10 + 1.15 * key) * ao * ao * ao * mix(0.35, 1.0, clamp(o.w, 0.0, 1.0)) + uPal[3] * rim * (0.12 + 0.6 * uBands.w);
      col += uPal[4] * exp(-abs(fract(d * 0.35 - uT * 0.8) - 0.5) * 18.0) * uKick * 0.8 * ao;           // a pulse of light running down the hall
      col = mix(uBg, col, exp(-d * 0.45));
    }
    col += uPal[0] * glow * 0.0012 * (0.4 + 1.2 * uLevel);
    gl_FragColor = vec4(col, 1.0);
  }`);

/** Tracing is costly, so it runs on fewer pixels and is scaled up. The glow hides the difference. */
const traced = (Full, scale) => class extends Full {
  constructor(engine) {
    super(engine);
    this.small = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    this.copy = shaderPass(engine, { tSmall: { value: this.small.texture } }, 'uniform sampler2D tSmall; void main() { gl_FragColor = texture2D(tSmall, vUv); }');
  }
  render(renderer, target) {
    this.small.setSize(Math.ceil(target.width * scale), Math.ceil(target.height * scale));
    super.render(renderer, this.small);
    renderer.setRenderTarget(target);
    this.copy.render(renderer);
  }
};
export const Fractal = traced(FractalFull, 0.6);

/** Light bent around a black hole, traced for every pixel. */
export const BlackHole = traced(field(/* glsl */`
  void main() {
    vec2 s = screen();
    float tilt = mix(0.04, 1.35, uShape) + 0.08 * uCam * sin(uT * 0.1), dist = 11.0 - 0.6 * uPunch * uCam;
    vec3 ro = vec3(0.0, sin(tilt), -cos(tilt)) * dist, f = -normalize(ro), r = vec3(1.0, 0.0, 0.0), u = cross(f, r);
    vec3 v = normalize(f * 1.7 + r * s.x + u * s.y), p = ro, col = vec3(0.0);
    float h2 = dot(cross(p, v), cross(p, v)), seen = 1.0, outer = 4.6 + 2.4 * uDetail;
    for (int i = 0; i < 130; i++) {
      float r2 = dot(p, p), len = sqrt(r2);
      if (len < 1.0) { seen = 0.0; break; }
      if (len > 16.0) break;
      float dt = 0.10 * clamp(len - 0.7, 0.25, 2.6);
      vec3 q = p + v * dt;
      v += -1.5 * h2 * p / (r2 * r2 * len) * dt;
      if (p.y * q.y < 0.0) {                                 // crossed the disc
        vec3 c = mix(p, q, p.y / (p.y - q.y)); float a = length(c.xz);
        if (a > 2.1 && a < outer) {
          float ang = atan(c.z, c.x) + uT * 2.6 / pow(a, 1.5) * 2.0, x = (a - 2.1) / (outer - 2.1);
          float streak = 0.35 + 0.9 * noise(vec2(a * 7.0, 3.0 * sin(ang) + 9.0)) * noise(vec2(a * 17.0, 5.0 * cos(ang) + 3.0)) * 2.0;
          float doppler = pow(1.0 + 0.55 * dot(normalize(vec3(-c.z, 0.0, c.x)), -normalize(v)), 3.0);
          float light = streak * doppler * pow(1.0 - x, 1.4) * smoothstep(0.0, 0.06, x) * (0.55 + 0.9 * uLevel + 0.7 * uKick * (1.0 - x));
          col += seen * mix(vec3(1.0, 0.95, 0.9), ramp(0.75 * x + 0.02), smoothstep(0.0, 0.35, x)) * light * (0.5 + uIntensity);
          seen *= 0.45;
        }
      }
      p = q;
    }
    if (seen > 0.0) {
      vec3 d = normalize(v); vec2 g = vec2(atan(d.z, d.x) * 28.0, d.y * 40.0), c = floor(g); float h = hash(c);
      float star = step(0.93, h) * smoothstep(0.35, 0.0, length(fract(g) - 0.5 - 0.3 * vec2(hash(c + 3.0) - 0.5, hash(c + 7.0) - 0.5)));
      col += seen * (star * (0.25 + 0.7 * uBands.w) + uPal[1] * 0.018 * fbm(d.xy * 3.0 + d.z));
    }
    gl_FragColor = vec4(uBg * 0.4 + col, 1.0);
  }`), 0.7);

/** Compass-drawn figures that light up along their lines. */
export const Geometry = field(/* glsl */`
  float px;
  float line(float d) { float w = mix(0.0025, 0.008, uDetail); return smoothstep(w + px, w - px * 0.5, abs(d)) + 0.10 * exp(-abs(d) * 34.0) * (0.4 + uKick); }
  float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
  vec2 dir(float a) { return vec2(sin(a), cos(a)); }
  void main() {
    px = 2.0 / min(uRes.x, uRes.y);
    vec2 p = rot(uT * 0.06 + 0.04 * uStep * uCam) * screen() / (1.0 + 0.05 * uPunch * uCam);
    float r = length(p); vec3 col = uBg * (0.8 + uLevel);
    float drawn = clamp(uIntensity * 1.25, 0.0, 1.0);
    if (uMode == 0) {                                       // Flower: circles on a triangular lattice
      const float R = 0.29;
      for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
        vec2 c = R * vec2(float(x) + 0.5 * float(y), 0.8660254 * float(y)); float ring = length(c) / R;
        if (ring > 0.1 + 3.0 * mix(0.35, 0.9, uShape)) continue;
        float on = smoothstep(ring * 0.28, ring * 0.28 + 0.12, drawn), lit = exp(-abs(ring - mod(uT * 1.2, 4.0)) * 2.0);
        col += ramp(ring * 0.17 + 0.03 * uStep) * line(length(p - c) - R) * on * (0.22 + 0.55 * uKick * lit + 0.5 * spectrum(ring / 4.0));
      }
      col += uPal[4] * line(r - 0.98) * 0.5;
    } else if (uMode == 1) {                                // Star: every corner joined to every other
      int n = 5 + int(uShape * 8.0);
      for (int i = 0; i < n; i++) for (int j = i + 1; j < n; j++) {
        float k = float(j - i) / float(n), a = 2.0 * PI / float(n);
        col += ramp(k + 0.05 * uStep) * line(seg(p, 0.9 * dir(a * float(i)), 0.9 * dir(a * float(j)))) * step(float(j - i) - 1.0, drawn * float(n)) * (0.12 + 0.6 * uKick * k + 0.4 * spectrum(k));
      }
      col += uPal[3] * line(r - 0.9) * (0.4 + uKick);
    } else {                                                // Torus: circles that all pass through the middle
      int n = 8 + int(uShape * 28.0); float R = 0.47 + 0.02 * uBands.x;
      for (int i = 0; i < n; i++) {
        float k = float(i) / float(n);
        if (k > drawn) break;
        col += ramp(k + uT * 0.03) * line(length(p - R * dir(2.0 * PI * k)) - R) * (0.14 + 0.7 * pow(spectrum(abs(k * 2.0 - 1.0)), 1.5) + 0.25 * uKick);
      }
    }
    gl_FragColor = vec4(col, 1.0);
  }`);
