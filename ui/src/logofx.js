import * as THREE from 'three';
import { shaderPass } from './scenes/common.js';

/** What the logo is made of, then how it moves. One of each can run at once. The order is the order of the parameters. */
export const MATERIALS = ['Off', 'Chrome', 'Neon', 'Fire', 'Smoke', 'Hologram', 'Marble', 'Picture', 'Ink', 'Contours', 'Dots', 'Glitter', 'Fur'];
export const MOTIONS = ['Off', 'Liquid', 'Melt', 'Shatter', 'Ripple', 'Jelly', 'Twist', 'Slices', 'Pixels', 'Dust', 'Spikes', '3D Turn', 'Equaliser', 'Echo', 'Fold', 'Bubbles', 'Tear'];
const ROOM = 1.7;          // the changed logo may reach this far; the plain one ends at 1
const DISTANCE = 512;

/** Exact distance to the edge of the logo (Felzenszwalb), negative inside, in logo units. */
function distances(image) {
  const N = DISTANCE, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), ctx = c.getContext('2d', { willReadFrequently: true }), size = N / ROOM;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, (N - size) / 2, (N - size) / 2, size, size);
  const px = ctx.getImageData(0, 0, N, N).data, far = 1e9, f = new Float64Array(N), d = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1);
  const transform = (inside) => {
    const g = new Float64Array(N * N);
    for (let i = 0; i < g.length; i++) {
      const a = inside ? 1 - px[i * 4 + 3] / 255 : px[i * 4 + 3] / 255;
      g[i] = a >= 0.99 ? 0 : a <= 0.01 ? far : Math.max(0, 0.5 - a) ** 2;      // the soft edge gives less than a pixel of error
    }
    const line = (get, set) => {
      for (let q = 0; q < N; q++) f[q] = get(q);
      let k = 0;
      v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < N; q++) {
        let s;
        do { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k >= 0);
        k++;
        v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      k = 0;
      for (let q = 0; q < N; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) ** 2 + f[v[k]]; }
      for (let q = 0; q < N; q++) set(q, d[q]);
    };
    for (let x = 0; x < N; x++) line((q) => g[q * N + x], (q, value) => { g[q * N + x] = value; });
    for (let y = 0; y < N; y++) line((q) => g[y * N + q], (q, value) => { g[y * N + q] = value; });
    return g;
  };
  const out = transform(false), inn = transform(true), data = new Uint16Array(N * N), unit = (2 * ROOM) / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; data[(N - 1 - y) * N + x] = THREE.DataUtils.toHalfFloat(Math.max(-4, Math.min(4, (Math.sqrt(out[i]) - Math.sqrt(inn[i])) * unit))); }
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const COMMON = /* glsl */`
  uniform sampler2D tSrc, tDist, tPhoto, tPrev; uniform float uIn, uAmt, uGrain, uJelly, uPhotoAspect, uHasPhoto, uFrames, uFresh; uniform vec4 uAges;
  const float ROOM = ${ROOM};
  vec4 src(vec2 p) { return texture2D(tSrc, p / uIn * 0.5 + 0.5) * step(max(abs(p.x), abs(p.y)), uIn); }
  vec4 fine(vec2 p) { return textureLod(tSrc, p / uIn * 0.5 + 0.5, 0.0) * step(max(abs(p.x), abs(p.y)), uIn); }     // inside loops, where slopes mean nothing
  /** The mean of a square this wide: its alpha is how much of the square the logo covers. */
  vec4 mean(vec2 p, float wide) { return textureLod(tSrc, p / uIn * 0.5 + 0.5, log2(0.5 * wide / uIn * float(textureSize(tSrc, 0).x))) * step(max(abs(p.x), abs(p.y)), uIn); }
  float sd(vec2 p) { return texture2D(tDist, p / ROOM * 0.5 + 0.5).r; }
  vec2 slope(vec2 p, float r) { vec2 e = vec2(r, 0.0); vec2 g = vec2(sd(p + e.xy) - sd(p - e.xy), sd(p + e.yx) - sd(p - e.yx)); return g / max(length(g), 1e-4); }
  vec2 grad(vec2 p) { return slope(p, 0.012); }
  float cover(float d) { return smoothstep(0.006, -0.006, d); }
  vec3 bright(vec3 c) { return c / max(0.25, max(c.r, max(c.g, c.b))); }
  /** The colour of the logo where it is nearest, for things that grow out of it. The further away, the wider it looks: so it finds the thinnest line, and two colours blend. */
  vec3 rootColour(vec2 p, float d) {
    float wide = 0.5 * (max(d, 0.0) + 0.01) / uIn, l = log2(wide * float(textureSize(tSrc, 0).x)); vec2 q = p / uIn * 0.5 + 0.5, e = vec2(0.5, -0.5) * wide;
    vec4 c = textureLod(tSrc, q + e.xx, l) + textureLod(tSrc, q + e.xy, l) + textureLod(tSrc, q + e.yx, l) + textureLod(tSrc, q + e.yy, l) + 0.1 * textureLod(tSrc, q, l + 2.0) + 0.002 * textureLod(tSrc, q, 99.0);
    return c.a > 0.0 ? c.rgb / c.a : uPal[0];
  }
`;

const material = /* glsl */`
  vec4 make(vec2 p) {
    const int m = MODE; vec4 s = src(p); float d = sd(p), k = uKick, A = uAmt;
    if (m == 1) {                                             // liquid metal: rounded edges, and a room of light to reflect
      vec2 g = (slope(p, 0.015) + 2.0 * slope(p, 0.03) + slope(p, 0.045)) / 4.0; float w = mix(0.06, 0.26, uGrain), edge = clamp(1.0 + d / w, 0.0, 1.0);       // over some distance, or the small steps of the edge show in the reflection
      vec2 flow = vec2(noise(p * 1.5 + uT * 0.25), noise(p * 1.5 - uT * 0.21 + 7.0)) - 0.5;
      vec3 n = normalize(vec3(g * edge * edge * 1.5 + p * 0.35 + flow * (0.9 + 0.9 * k + 0.6 * uBands.x), 1.0));
      float y = n.y + 0.35 * n.x + 0.12 * sin(uT * 0.4), v = 0.5 + 0.5 * sin(y * 5.5 + 0.6), horizon = smoothstep(0.30, 0.62, v);        // a studio: soft boxes above, a dark floor below
      vec3 metal = mix(vec3(0.05, 0.055, 0.065) + 0.16 * smoothstep(0.30, 0.0, v), mix(vec3(0.42, 0.45, 0.50), vec3(1.10), smoothstep(0.55, 0.98, v)), horizon);
      vec3 own = s.a > 0.01 ? bright(s.rgb / s.a) : vec3(1.0); metal *= mix(vec3(1.0), own, 0.45); metal += bright(uPal[1]) * 0.10 * pow(edge, 3.0);
      metal += pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.62, 0.65)))), 36.0) * (0.9 + 1.4 * k);
      return vec4(mix(s.rgb, metal * s.a, A), s.a);
    }
    if (m == 2) {                                             // glass tubes along the outline
      vec3 tone = bright(rootColour(p, d)); float w = mix(0.007, 0.022, uGrain), a = atan(p.y, p.x) / 6.283, run = 0.55 + 0.45 * sin(a * 25.13 - uT * 3.0), buzz = 0.90 + 0.10 * step(0.12, hash(vec2(floor(uT * 14.0), 3.0)));
      float core = smoothstep(w, w * 0.35, abs(d + 0.012)), halo = exp(-abs(d + 0.012) * mix(26.0, 9.0, 0.35 * k + 0.4 * uBands.x));
      vec3 c = mix(tone, vec3(1.0), 0.55) * core * (0.9 + 0.9 * run * uBands.y + 0.9 * k) + tone * halo * (0.35 + 0.75 * k) * buzz;
      vec4 n = vec4(c + s.rgb * 0.05, clamp(core + halo * 0.35 + s.a * 0.35, 0.0, 1.0)); return mix(s, n, A);
    }
    if (m == 3) {                                             // tongues of flame, taller with the bass
      float reach = A * mix(0.35, 0.95, uGrain) * (0.45 + 0.55 * uBands.x + 0.5 * k), t = uT * 1.5, inside = smoothstep(0.010, -0.010, d), o = 0.0, step1 = 0.0, now = d, was = d;
      vec2 way = vec2((fbm(p * 3.0 - vec2(0.0, t * 1.4)) - 0.5) * 0.34 * A + (noise(vec2(p.x * 2.0, p.y * 8.0 - t * 4.0)) - 0.5) * 0.16 * A, -reach); float pace = 1.0 / max(length(way), 1e-3);
      for (int i = 0; i < 18; i++) { if (now < 0.008 || o >= 1.0) break; step1 = max(now * 0.9, 0.022) * pace; o += step1; was = now; now = sd(p + way * o); }       // down to where the logo begins: never further at once than its nearest edge is, so thin lines burn too
      if (now < 0.008 && o > 0.0) o -= step1 * clamp((0.008 - now) / max(1e-4, was - now), 0.0, 1.0);
      float h = now < 0.008 ? clamp(o, 0.0, 1.0) : 1.0, f = smoothstep(0.24, 0.76, fbm(p * vec2(5.5, 2.4) + vec2((fbm(p * 3.4 - vec2(3.0, t * 1.7)) - 0.5) * (0.8 + 1.6 * h), -t * 2.2)));
      float heat = (1.0 - h) * smoothstep(0.02, -0.01, sd(p + way * (o + 0.03 * pace))), tongue = smoothstep(0.0, 0.62, heat - (1.0 - f) * (0.52 + 0.20 * smoothstep(0.0, 0.30, h))), within = 0.85 * smoothstep(0.42, 1.0, f * (0.66 + 0.45 * exp(d * 9.0)));
      float flame = mix(tongue, max(within, tongue * smoothstep(-0.14, 0.0, d) * smoothstep(0.0, 0.7, grad(p).y)), inside), glow = flame * (0.40 + 0.62 * f);
      vec3 hot = bright(uPal[0]), tip = min(vec3(1.0), pow(hot, vec3(0.28)) * vec3(1.0, 1.25, 0.9)), c = mix(hot * vec3(0.62, 0.30, 0.20), mix(hot, tip, 0.18), smoothstep(0.06, 0.45, glow)); c = mix(c, tip, smoothstep(0.42, 0.95, glow));
      vec2 e = vec2(p.x * 11.0 + 0.7 * sin(p.y * 5.0 + t), p.y * 7.0 - t * 5.0), cell = floor(e); float spark = step(0.90, hash(cell)) * smoothstep(0.17, 0.03, length((fract(e) - 0.5 - 0.5 * (vec2(hash(cell + 3.0), hash(cell + 7.0)) - 0.5)) * vec2(1.0, 0.65))) * smoothstep(0.02, 0.25, heat) * (1.0 - inside);
      vec4 fire = vec4(c * flame * (1.0 + 0.6 * k) + tip * spark * 1.6, min(1.0, flame * 0.9 + spark)), body = vec4(s.rgb * mix(vec3(1.0), (0.34 + 0.40 * f) * mix(vec3(1.0), hot, 0.75), A), s.a);
      return vec4(fire.rgb + body.rgb * (1.0 - fire.a * 0.8), max(fire.a, body.a));
    }
    if (m == 4) {                                             // the last frame drifts away and the logo feeds it
      vec2 c = vec2(fbm(p * 2.2 + vec2(0.0, uT * 0.25)), fbm(p * 2.2 + vec2(9.0, -uT * 0.22))) - 0.5, v = vec2(c.x * 1.6, 0.35 + c.y) * mix(0.004, 0.013, uGrain) * (0.6 + uBands.x + 2.2 * uPunch);
      vec4 old = texture2D(tPrev, (p - v * uFrames) / ROOM * 0.5 + 0.5) * pow(mix(0.90, 0.985, A), uFrames) * (1.0 - uFresh); float feed = (0.05 + 0.25 * k + 0.10 * uLevel) * min(1.5, uFrames);
      return vec4(old.rgb + s.rgb * feed * (1.0 - old.a), old.a + s.a * feed * (1.0 - old.a));
    }
    if (m == 5) {
      float line = p.y * mix(90.0, 40.0, uGrain), slip = (hash(vec2(floor(p.y * 14.0), floor(uT * 11.0))) - 0.5) * step(0.86 - 0.25 * uPunch, hash(vec2(floor(p.y * 7.0), floor(uT * 7.0) + 4.0))) * 0.30 * A; vec2 q = p + vec2(slip, 0.0); float o = 0.014 + 0.035 * k;
      vec4 r = src(q + vec2(o, 0.0)), g = src(q), b = src(q - vec2(o, 0.0)); float scan = 0.45 + 0.55 * smoothstep(0.1, 0.6, abs(fract(line - uT * 1.5) - 0.5) * 2.0), sweep = exp(-abs(fract(p.y * 0.3 - uT * 0.35) - 0.5) * 18.0), rim = exp(-abs(sd(q)) * 40.0);
      vec3 l = vec3(dot(r.rgb, vec3(0.34)), dot(g.rgb, vec3(0.34)), dot(b.rgb, vec3(0.34))), tint = bright(uPal[2]) * 0.7 + 0.3; float a = max(r.a, max(g.a, b.a));
      vec4 h = vec4((l * 0.9 + 0.12 * vec3(r.a, g.a, b.a) + rim * 0.7) * tint * scan * (0.9 + 1.4 * sweep + 0.7 * k), a * 0.55 * scan + rim * 0.3); return mix(s, h, A);
    }
    if (m == 6) {
      float z = mix(1.2, 4.5, uGrain); vec2 q = p * z, w = vec2(fbm(q + uT * 0.16), fbm(q + 5.2 - uT * 0.13)); w = vec2(fbm(q + 3.0 * w + vec2(1.7, 9.2) + 0.25 * uBands.x), fbm(q + 3.0 * w + vec2(8.3, 2.8))); float v = fbm(q + 3.2 * w);
      vec3 c = ramp(v * 1.6 + 0.10 * uStep + uT * 0.02) * (0.35 + 1.2 * v) + smoothstep(0.02, 0.0, abs(fract(v * 5.0) - 0.5) - 0.46) * 0.0; c += pow(max(0.0, w.x * 1.25), 6.0) * (0.35 + 0.8 * k);
      return vec4(mix(s.rgb, c * s.a, A), s.a);
    }
    if (m == 7) {                                             // your photo or clip, seen through the logo
      vec2 q = p * (0.98 - 0.10 * k) + 0.05 * vec2(sin(uT * 0.4), cos(uT * 0.33)); q *= uPhotoAspect > 1.0 ? vec2(1.0 / uPhotoAspect, 1.0) : vec2(1.0, uPhotoAspect);
      vec3 c = uHasPhoto > 0.5 ? fitted(texture2D(tPhoto, 1.0 - abs(mod(q * mix(1.0, 0.45, uGrain) * 0.5 + 0.5, 2.0) - 1.0)).rgb, uHasPhoto) : ramp(p.y * 0.25 + 0.2 * fbm(p * 2.0 + uT * 0.2) + uT * 0.05) * (0.7 + 0.6 * k);
      return vec4(mix(s.rgb, (c * (1.0 + 0.35 * k) + 0.45 * exp(-abs(d) * 60.0) * bright(uPal[0]) * (0.3 + k)) * s.a, A), s.a);
    }
    if (m == 8) {                                             // soaks into paper and pulls back
      float n = fbm(p * mix(2.5, 8.0, uGrain) + 3.0) + 0.5 * fbm(p * 14.0) - 0.72, grow = A * (0.01 + 0.09 * k + 0.05 * uBands.x), q = d + n * A * 0.34 - grow, a = smoothstep(0.012, -0.012, q); vec3 c = s.a > 0.5 ? s.rgb / s.a : rootColour(p, d);
      float pool = exp(-abs(q) * 34.0) * 0.45 * A; return vec4(c * (1.0 - pool + 0.25 * n) * a, a);
    }
    if (m == 9) {                                             // outlines leaving the logo on the beat
      float gap = mix(0.055, 0.16, uGrain), out1 = max(d, 0.0), x = out1 / gap - uT * 0.55 - 0.5 * uStep, w = fwidth(out1 / gap), line = smoothstep(0.07 + w, 0.07, abs(fract(x) - 0.5)) * step(0.004, d) * exp(-out1 * mix(6.0, 1.4, A)) * (0.35 + 1.1 * k + 0.7 * spectrum(clamp(out1 * 0.9, 0.0, 0.95)));
      vec3 c = bright(ramp(floor(x) * 0.2)); return vec4(s.rgb + c * line * (1.0 - s.a), max(s.a, line * 0.8));
    }
    if (m == 10) {
      float cell = mix(0.028, 0.095, uGrain); vec2 g = rot(0.4) * p / cell, c = transpose(rot(0.4)) * ((floor(g) + 0.5) * cell); vec4 t = fine(c); float wavy = 0.5 + 0.5 * sin(length(c) * 9.0 - uT * 4.0 - uStep * 1.5), r = 0.62 * sqrt(smoothstep(0.05, -0.05, sd(c))) * mix(1.0, 0.28 + 0.85 * wavy * (0.6 + 0.6 * k) + 0.25 * k, A), a = smoothstep(r, r - 0.10, length(fract(g) - 0.5)) * step(0.03, r);
      vec3 col = t.a > 0.05 ? t.rgb / t.a : rootColour(c, sd(c)); return vec4(col * (1.0 + 0.5 * wavy * k) * a, a);
    }
    if (m == 11) {
      float z = mix(70.0, 26.0, uGrain); vec2 c = floor(p * z), f = fract(p * z) - 0.5; float h = hash(c), blink = pow(0.5 + 0.5 * sin(uT * (2.0 + 5.0 * h) + h * 60.0), 18.0) * (0.35 + 1.6 * uBands.w + 1.2 * k), star = smoothstep(0.5, 0.0, abs(f.x) * 5.0 + abs(f.y)) + smoothstep(0.5, 0.0, abs(f.y) * 5.0 + abs(f.x)), facet = 0.35 + 0.9 * h * h;
      vec3 c0 = s.rgb * mix(1.0, facet, A * 0.85) + bright(mix(uPal[3], vec3(1.0), 0.6)) * blink * star * 2.4 * step(0.55, hash(c + 9.0)) * s.a * A; return vec4(c0, s.a);
    }
    if (m == 12) {                                            // strands stand up from the edge
      vec2 g = grad(p); float lng = A * mix(0.10, 0.42, uGrain) * (0.45 + 0.35 * uBands.x + 0.55 * k); vec2 lean = vec2(sin(uT * 0.9 + p.y * 3.0), cos(uT * 0.7 + p.x * 3.0)) * 0.05;
      float best = 0.0; vec3 col = vec3(0.0);
      for (int i = 0; i < 12; i++) { float o = float(i) / 11.0; vec2 q = p - (g * lng + lean * o) * o; float e = sd(q); if (cover(e + 0.004) > 0.3) { float strand = noise(q * vec2(85.0, 85.0)) * 0.75 + 0.25 * noise(q * 30.0); if (strand > o * 0.92 && 1.0 - o > best) { best = 1.0 - o; col = rootColour(q, e) * (0.45 + 1.1 * strand) * (0.75 + 0.6 * o + 0.5 * k * o); } } }
      float a = smoothstep(0.0, 0.12, best); return mix(s, vec4(col * a, a), min(1.0, A * 3.0));
    }
    return s;
  }`;

const motion = /* glsl */`
  vec4 make(vec2 p) {
    const int m = MODE; float k = uKick, A = uAmt, r = length(p), a = atan(p.y, p.x);
    if (m == 1) {
      float z = mix(1.0, 3.2, uGrain); vec2 w = vec2(noise(p * z * 1.6 + uT * 0.45), noise(p * z * 1.6 - uT * 0.4 + 7.0)) - 0.5; w += 0.45 * (vec2(noise(p * z * 3.2 + w * 2.0 + uT * 0.3), noise(p * z * 3.2 + w * 2.0 - uT * 0.25 + 4.0)) - 0.5);
      return src(p + w * A * (0.32 + 0.45 * uBands.x + 0.75 * uPunch));
    }
    if (m == 2) {                                             // each column runs down at its own pace
      float c = p.x * mix(16.0, 5.0, uGrain), n = noise(vec2(c, 2.0)) * 0.7 + 0.3 * noise(vec2(c * 2.7, 5.0)), reach = A * pow(n, 2.2) * (0.7 + 0.5 * sin(uT * 0.5 + n * 6.0) + 0.9 * uBands.x + 0.5 * k); vec4 best = src(p);
      for (int i = 1; i <= 26; i++) { float o = float(i) / 26.0; vec4 s = fine(p + vec2(0.012 * A * sin(p.y * 14.0 + uT), reach * o)); float keep = smoothstep(1.0, 0.75, o + 0.25 * (1.0 - n)); s *= keep; if (s.a > best.a) best = s * vec4(vec3(1.0 - 0.45 * o), 1.0); }
      return best;
    }
    if (m == 3) {                                             // triangles thrown out by the kick, pulled back by the logo
      float cell = mix(0.13, 0.42, uGrain); vec4 out4 = vec4(0.0); vec2 g0 = floor(p / cell); float force = A * (0.05 + 0.10 * uBands.x + 0.95 * uPunch);
      for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) for (int h = 0; h < 2; h++) {
        vec2 c = g0 + vec2(x, y), mid = (c + (h == 0 ? vec2(0.33) : vec2(0.67))) * cell; float r1 = hash(c + float(h) * 17.0), r2 = hash(c + 31.0 + float(h) * 5.0);
        vec2 push = normalize(mid + vec2(r1 - 0.5, r2 - 0.5) * 0.5 + 1e-4) * force * (0.25 + r1) * cell * 2.0; vec2 q = transpose(rot((r2 - 0.5) * force * 3.2)) * (p - mid - push) + mid, f = q / cell - c;
        float e = h == 0 ? min(min(f.x, f.y), 1.0 - f.x - f.y) : min(min(1.0 - f.x, 1.0 - f.y), f.x + f.y - 1.0); if (e < 0.0) continue;
        vec4 s = fine(q); float gap = smoothstep(0.0, 0.02 + 0.05 * min(1.0, force), e); s *= mix(1.0, gap, A); s.rgb *= 1.0 + (r2 - 0.45) * 1.6 * min(1.0, force * 1.6); s.rgb += bright(uPal[0]) * smoothstep(0.10, 0.0, e) * s.a * force * 0.8; out4 = over(s, out4);
      }
      return out4;
    }
    if (m == 4) {
      vec2 dir = p / max(r, 1e-3), o = vec2(0.0); float light = 0.0; for (int i = 0; i < 4; i++) { float t = uAges[i], x = r - t * 1.9, w = exp(-x * x * mix(60.0, 14.0, uGrain)) * exp(-t * 1.8); o += dir * sin(x * mix(26.0, 13.0, uGrain)) * w; light += cos(x * 20.0) * w; } o += dir * 0.10 * sin(r * 14.0 - uT * 5.0) * uBands.x;
      vec4 s = src(p - o * A * 0.24); s.rgb *= 1.0 + light * A * 0.7; return s;
    }
    if (m == 5) {                                             // springs: wide, then tall, then still
      float j = uJelly * A * 0.75; vec2 q = p / vec2(1.0 + j * 0.55, max(0.3, 1.0 - j * 0.5)); q.x += 0.10 * A * sin(p.y * 3.0 + uT * 3.0) * (0.3 + abs(uJelly)); q *= 1.0 - 0.28 * j * exp(-dot(p, p) * mix(4.0, 1.0, uGrain)); return src(q);
    }
    if (m == 6) { float turn = A * (1.1 * sin(uT * 0.6) + 2.4 * uPunch + 0.9 * uBands.x * sin(uT * 0.37)); return src(rot(turn * exp(-r * r * mix(3.2, 0.8, uGrain))) * p); }
    if (m == 7) {
      float n = mix(26.0, 6.0, uGrain), row = floor(p.y * n), h = hash(vec2(row, floor(uStep + 0.5))); float o = (h - 0.5) * A * (0.05 + 1.1 * k) + 0.09 * A * sin(row * 0.7 + uT * 2.0) * (0.3 + uBands.y); return src(p + vec2(o, 0.0)) * mix(1.0, smoothstep(0.0, 0.12, 0.5 - abs(fract(p.y * n) - 0.5)), 0.85 * min(1.0, A * 2.0));
    }
    if (m == 8) {                                             // a square lights up if the logo fills half of it, or as much of it as thin lines ever do
      float big = mix(0.02, 0.11, uGrain) * mix(0.35, 1.0, A) * (1.0 + step(0.45, k)); vec2 c = floor(p / big); float h = hash(c + floor(uStep + 0.5) * 3.0), l = step(1.0 - 0.45 * A * (0.3 + k), h); vec2 q = (c + 0.5) * big + (vec2(hash(c + 1.0), hash(c + 2.0)) - 0.5) * l * 0.35 * A; vec4 s = mean(q, big);
      vec2 f = abs(fract(p / big) - 0.5), e = vec2(big, 0.0); float beside = max(max(mean(q + e, big).a, mean(q - e, big).a), max(mean(q + e.yx, big).a, mean(q - e.yx, big).a)); s = s.a > min(0.5, max(0.03, 0.5 * beside)) ? s / s.a : vec4(0.0); s.rgb = mix(s.rgb, bright(uPal[int(h * 4.99)]) * s.a, l * 0.6); return s * step(max(f.x, f.y), 0.46);
    }
    if (m == 9) {                                             // grains leave, blown to one side
      float cell = mix(0.009, 0.026, uGrain), blow = A * (0.22 + 0.45 * uBands.x + 0.75 * uPunch); vec4 best = vec4(0.0); vec2 wind = rot(0.35 * sin(uT * 0.3)) * vec2(1.0, 0.28);
      for (int i = 0; i < 28; i++) { float o = float(i) / 27.0; vec2 q = p - wind * blow * o * o + 0.09 * o * blow * vec2(sin(p.y * 13.0 + uT * 2.0), cos(p.x * 11.0 - uT * 2.0)), c = floor(q / cell); float h = hash(c), age = h * smoothstep(-1.2, 1.0, q.x + 0.5 * sin(uT * 0.5) + noise(q * 4.0) - 0.4); if (abs(age - o) > 0.028) continue; vec2 f = fract(q / cell) - 0.5; vec4 s = fine((c + 0.5) * cell) * smoothstep(0.52, 0.34, length(f) * (1.0 + o)); s.rgb *= 1.0 + 0.8 * o + 0.4 * k; if (s.a > best.a) best = s * (1.0 - 0.6 * o); }
      return best;
    }
    if (m == 10) {                                            // the outline becomes the spectrum
      float side = abs(a) / PI, n = mix(60.0, 18.0, uGrain), slot = (floor(side * n) + 0.5) / n, tip = 1.0 - abs(fract(side * n) - 0.5) * 2.0, e = spectrum(slot * 0.85 + 0.02) * (0.6 + 0.6 * k); float stretch = 1.0 + A * 0.75 * e * mix(0.3, 1.0, tip) * smoothstep(0.25, 0.8, r); vec4 s = src(p / stretch); s.rgb *= 1.0 + 0.8 * e * A * smoothstep(0.6, 1.2, r); return s;
    }
    if (m == 11) {                                            // a solid plate, turning
      float t = A * (0.95 * sin(uT * 0.8) + 0.5 * uPunch * (mod(floor(uStep + 0.5), 2.0) * 2.0 - 1.0)), u = A * 0.38 * sin(uT * 0.53 + 1.0), depth = mix(0.05, 0.26, uGrain); vec4 best = vec4(0.0);
      vec3 ro = vec3(0.0, 0.0, 4.2), rd = normalize(vec3(p, -4.2)); mat2 R = rot(t), U = rot(u); ro.xz = R * ro.xz; rd.xz = R * rd.xz; ro.yz = U * ro.yz; rd.yz = U * rd.yz;
      for (int i = 0; i < 30; i++) { float o = float(i) / 29.0, z = (0.5 - o) * depth; vec2 q = ro.xy + rd.xy * (z - ro.z) / rd.z; vec4 s = fine(q); if (s.a > 0.5) { best = s / s.a; if (i > 0) best.rgb = mix(best.rgb, bright(best.rgb), 0.2) * mix(0.50, 0.14, o) * (1.0 + k); else best.rgb *= 1.0 + 0.7 * pow(max(0.0, sin(q.x * 1.6 + q.y - t * 3.0)), 12.0); break; } }
      return best;
    }
    if (m == 12) {                                            // every column is a band of the sound
      float n = mix(44.0, 12.0, uGrain), c = floor((p.x + 1.0) * 0.5 * n), x = (c + 0.5) / n, e = spectrum(clamp(abs(x * 2.0 - 1.0), 0.0, 0.95)), f = abs(fract((p.x + 1.0) * 0.5 * n) - 0.5); float s0 = 1.0 + A * (1.15 * e - 0.30); vec4 s = src(vec2(p.x, p.y / max(0.2, s0))); s.rgb *= 0.75 + 0.8 * e * A + 0.25 * (1.0 - A); return s * mix(1.0, smoothstep(0.48, 0.42, f), min(1.0, A * 1.5));
    }
    if (m == 13) {
      vec4 s = src(p); for (int i = 1; i <= 6; i++) { float o = float(i), z = 1.0 + o * A * mix(0.05, 0.16, uGrain) * (0.5 + 1.0 * k + 0.5 * uBands.x); vec4 e = fine(rot(0.10 * A * o * sin(uT * 0.5)) * p / z); e.rgb = uPal[int(mod(o + floor(uStep + 0.5), 5.0))] * e.a * (1.1 - o * 0.13); s = over(s, e * (0.92 - o * 0.12)); }
      return s;
    }
    if (m == 14) { float n = floor(mix(3.0, 9.0, uGrain)), sec = PI / n, b = mod(a + uT * 0.15 + 0.2 * uStep, 2.0 * sec); vec2 q = r * vec2(cos(abs(b - sec)), sin(abs(b - sec))); q = rot(uT * 0.2) * (q - vec2(0.62 + 0.12 * k, 0.0) * A) * mix(1.0, 1.15, A); return mix(src(p), src(q), smoothstep(0.0, 0.25, A)); }
    if (m == 15) {                                            // drops of glass wander over it
      vec2 o = vec2(0.0); float shine = 0.0; for (int i = 0; i < 7; i++) { float h = float(i); vec2 c = vec2(sin(uT * (0.31 + 0.07 * h) + h * 2.1), cos(uT * (0.27 + 0.05 * h) + h * 3.7)) * vec2(0.95, 0.8); float R = mix(0.16, 0.42, uGrain) * (0.7 + 0.5 * hash(vec2(h, 2.0))) * (1.0 + 0.35 * k + 0.3 * uBands.x); vec2 q = p - c; float d = length(q) / R; if (d < 1.0) { float z = sqrt(1.0 - d * d); o = -q * (1.0 - 0.45 * z) * A * 0.9; shine = pow(max(0.0, dot(vec3(q / R, z), normalize(vec3(-0.5, 0.7, 0.6)))), 26.0) * 1.2 + pow(d, 7.0) * 0.35; } }
      vec4 s = src(p + o); return vec4(s.rgb + shine * A * (0.5 + 0.8 * s.a) * mix(vec3(1.0), uPal[3], 0.4), max(s.a, shine * 0.5 * A));
    }
    if (m == 16) {
      float c = floor(uT * 13.0), force = A * (0.18 + 0.7 * uPunch + 0.5 * uBands.w); vec2 q = p; for (int i = 0; i < 3; i++) { float n = mix(18.0, 5.0, uGrain) * (1.0 + float(i)), h = hash(vec2(floor(p.y * n + hash(vec2(c, float(i))) * 5.0), c + float(i) * 7.0)); q.x += step(1.0 - 0.45 * min(1.0, force), h) * (hash(vec2(h, c)) - 0.5) * force * 1.3; } vec2 d = vec2(0.02 + 0.10 * force, 0.0) * A; vec4 R = src(q + d), G = src(q), B = src(q - d); return vec4(R.r, G.g, B.b, max(G.a, max(R.a, B.a) * 0.8));
    }
    return src(p);
  }`;

const MAIN = /* glsl */`
  void main() {
    vec2 p = (vUv - 0.5) * 2.0 * ROOM; vec4 c = make(p); vec2 b = smoothstep(vec2(ROOM), vec2(ROOM - 0.08), abs(p));
    gl_FragColor = clamp(c, 0.0, 12.0) * b.x * b.y; gl_FragColor.a = min(gl_FragColor.a, 1.0);        // nothing may touch the rim: lookups are clamped there
  }`;

/** Redraws the logo's own picture on every frame, so every scene that shows it shows the changed one. */
export class LogoFx {
  constructor(engine) {
    this.engine = engine;
    const v = (value) => ({ value });
    this.uniforms = { tDist: v(null), tPhoto: v(null), uGrain: v(0.5), uJelly: v(0), uPhotoAspect: v(1), uHasPhoto: v(0), uFrames: v(1), uFresh: v(1), uAges: engine.ages };
    this.passes = {};
    this.jelly = this.jellySpeed = 0;
  }
  setLogo(logo) { this.logo = logo; this.uniforms.tDist.value?.dispose(); this.uniforms.tDist.value = null; }
  reset() { this.jelly = this.jellySpeed = 0; this.uniforms.uFresh.value = 1; }

  pass(kind, mode) {
    return (this.passes[kind + mode] ??= shaderPass(this.engine, { ...this.uniforms, tSrc: { value: null }, tPrev: { value: null }, uIn: { value: 1 }, uAmt: { value: 1 } }, `#define MODE ${mode}\n${COMMON}${kind === 'material' ? material : motion}${MAIN}`));
  }
  target(name, size) {
    const t = (this[name] ??= new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }));
    if (t.width !== size) { t.setSize(size, size); this.uniforms.uFresh.value = 1; }
    return t;
  }

  /** Returns the picture to use and how far it reaches, or null to use the plain logo. */
  run(dt, hit, { material: made, motion: moved, madeAmount, movedAmount, grain }, size) {
    if (!(made && madeAmount > 0) && !(moved && movedAmount > 0)) return null;
    const { uniforms: u, engine } = this, { photo, renderer } = engine;
    u.tDist.value ??= distances(this.logo.texture.image);
    u.uGrain.value = grain; u.tPhoto.value = photo.texture; u.uHasPhoto.value = photo.has; u.uPhotoAspect.value = photo.aspect; u.uFrames.value = Math.min(4, dt * 60);
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {        // a spring, in small steps so that every frame rate gives the same swing
      const h = Math.min(left, 1 / 120);
      this.jellySpeed += (-190 * this.jelly - 7 * this.jellySpeed) * h;
      this.jelly += this.jellySpeed * h;
    }
    if (hit) this.jellySpeed += 13;
    u.uJelly.value = Math.max(-1.3, Math.min(1.3, this.jelly));
    const draw = (pass, target, source, room, amount, prev) => {
      Object.assign(pass.material.uniforms.tSrc, { value: source }); pass.material.uniforms.uIn.value = room; pass.material.uniforms.uAmt.value = amount; pass.material.uniforms.tPrev.value = prev;
      renderer.setRenderTarget(target); pass.render(renderer); renderer.setRenderTarget(null);
      return target.texture;
    };
    let texture = this.logo.texture, room = 1;
    if (made && madeAmount > 0) {
      const name = this.flip ? 'a' : 'b', other = this.flip ? 'b' : 'a';
      const prev = this.target(other, size);
      if (made === 4) this.flip = !this.flip;
      texture = draw(this.pass('material', made), this.target(name, size), texture, room, madeAmount, made === 4 ? prev.texture : null);
      u.uFresh.value = made === 4 ? 0 : 1; room = ROOM;
    } else u.uFresh.value = 1;
    if (moved && movedAmount > 0) { texture = draw(this.pass('motion', moved), this.target('c', size), texture, room, movedAmount, null); room = ROOM; }
    return { texture, room };
  }
}
