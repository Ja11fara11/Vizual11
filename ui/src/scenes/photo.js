import * as THREE from 'three';
import { head, seeded, shaderPass } from './common.js';
import { byId } from '../params.js';
import { COPY, FEEDBACK, MORE, MORE_MODES, PARTICLES } from './photofx.js';

/** The first is the picture as it is. The Mode parameter reaches the first 24, Picture Effect reaches all. */
export const PHOTO_MODES = ['Plain', 'Liquid', 'Spiral', 'Hallway', 'Planet', 'Shatter', 'Prism', 'Streaks', 'Slit Scan', 'Screens', 'Poster', 'Solar', 'Halftone', 'Tape', 'ASCII', 'LED Wall', 'Thermal', 'Night Vision', 'Duotone', 'Dither', 'Neon Lines', 'Rain Glass', 'Contours', 'Blocks', ...MORE_MODES];
/** The effects that also go over a whole picture, counted from 0. Left out are the plain one and those that live from the pictures before or draw a cloud of points. */
export const OVERALL = new Set(PHOTO_MODES.map((_, i) => i).filter((i) => i > 0 && i < PARTICLES && !FEEDBACK.has(i)));
/** Those that cost too much on every pixel of a large picture are drawn in half the size while it plays. A video gets all of it. */
export const HEAVY = new Set([7, 24, 29, 30, 32, 34, 37]);
/** Those with a ground of their own. Under a see-through video they would cover everything, so there they stay off. Measured on a black picture. */
export const FILLS = new Set([4, 13, 14, 16, 17, 18, 21, 24, 25, 26, 29, 31, 37, 39, 40]);
byId.whole.names = ['None', ...PHOTO_MODES.map((name, i) => (OVERALL.has(i) ? name : undefined))];
/** Modes, counted from 1, in which a slider does nothing at all, and modes in which its movement hardly shows. Measured, from one end of the slider to the other. */
export const PHOTO_IDLE = {
  camera: [3], shape: [1, 11, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 33, 40, 41], detail: [1, 2, 4, 5, 7, 12, 14, 17, 18, 19, 25, 40], speed: [1, 6, 8, 10, 11, 13, 15, 17, 19, 20, 21, 24, 35, 36, 39, 44],
};
export const PHOTO_FAINT = { shape: [8, 12, 28, 30, 31, 32, 37, 43, 44, 45], intensity: [1, 5, 8, 10, 11, 26, 28, 29, 33, 34, 37, 39, 45] };

/** A photo, clip or camera feed, moved by the music. Without one, it plays with the logo. */
export class Photo {
  static overlay = true;
  constructor(engine) {
    this.engine = engine;
    // One program per mode: all of them in one shader take many seconds to compile, and every mode then pays for the others.
    this.uniforms = { uSwipe: engine.swipe, uAges: engine.ages, uHits: { value: 0 }, uFrames: { value: 1 }, tFirst: { value: null }, uFirst: { value: new THREE.Vector3(1, 0, 0) } };
    this.steps = [{ passes: [], trails: null }, { passes: [], trails: null }];     // the first effect and the one on top of it
    this.half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.between = new THREE.WebGLRenderTarget(4, 4, { ...this.half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.fragment = /* glsl */`
      uniform sampler2D tPhoto, tPrev, tFirst; uniform float uPhoto, uHas, uFit, uSwipe, uWet, uHits, uFrames, uFresh; uniform vec4 uAges; uniform vec3 uFirst;
      vec2 span;
      /** A picture with this shape, p in screen units. A negative lod lets the graphics card choose. */
      vec3 pic(sampler2D t, vec3 about, vec2 p, float lod) {
        vec3 c = vec3(0.0);
        if (about.y < 0.5) {                                   // no picture: play with the logo
          vec4 l = textureLod(tLogo, p / 1.1 / uRoom * 0.5 + 0.5, max(lod, 1.0)) * boxed(p / 1.1);
          c = l.rgb + (1.0 - l.a) * mix(uPal[1], uPal[0], fbm(p + uT * 0.1)) * 0.35;
        } else {
        vec2 q = p / span; float frame = span.x / span.y, k = about.x / frame;
        q *= mix(k > 1.0 ? vec2(1.0 / k, 1.0) : vec2(1.0, k), k > 1.0 ? vec2(1.0, k) : vec2(1.0 / k, 1.0), about.z);
        vec2 uv = q * 0.5 + 0.5, at = about.z > 0.01 ? uv : 1.0 - abs(mod(uv, 2.0) - 1.0);
        c = fitted(lod < 0.0 ? texture2D(t, at).rgb : textureLod(t, at, lod).rgb, about.y) * (about.z > 0.01 ? step(max(abs(q.x), abs(q.y)), 1.0) : 1.0);
        }
        return c;
      }
      vec3 bare(vec2 p) { return pic(tPhoto, vec3(uPhoto, uHas, uFit), p, -1.0); }      // the picture itself
      vec3 crisp(vec2 p) { return pic(tPhoto, vec3(uPhoto, uHas, uFit), p, 0.0); }      // the same inside loops, where slopes mean nothing
      float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      float lum(vec2 p) { return pow(luma(bare(p)), 0.4545); }
      vec3 inks(float v) { v = clamp(v, 0.0, 1.0) * 3.0; return v < 1.0 ? mix(uBg, uPal[1] * 0.6, v) : v < 2.0 ? mix(uPal[1] * 0.6, uPal[0], v - 1.0) : mix(uPal[0], max(uPal[3], vec3(0.75)), v - 2.0); }
      vec2 edge(vec2 p, float e) { return vec2(lum(p + vec2(e, 0)) - lum(p - vec2(e, 0)), lum(p + vec2(0, e)) - lum(p - vec2(0, e))); }
      vec3 blurryAt(vec2 p, float w) { vec3 s = vec3(0.0); for (int i = 0; i < 9; i++) { float a = float(i) * 2.4; s += pic(tPhoto, vec3(uPhoto, uHas, uFit), p + w * sqrt(float(i) / 9.0) * vec2(cos(a), sin(a)), 2.0); } return s / 9.0; }
      vec3 blurry(vec2 p) { return blurryAt(p, 0.16); }
      float soft(vec2 p) { return pow(luma(blurryAt(p, 0.012)), 0.4545); }
      float softer(vec2 p) { return pow(luma(blurryAt(p, 0.03)), 0.4545); }
      float height(vec2 p) { return pow(luma(pic(tPhoto, vec3(uPhoto, uHas, uFit), p, 3.0)), 0.6); }
      vec3 square(vec2 p) { float k = uPhoto / (span.x / span.y); vec2 big = (k > 1.0) == (uFit < 0.5) ? span * vec2(k, 1.0) : span / vec2(1.0, k); if (uHas < 0.5) big = vec2(1.1); return crisp(p * min(big.x, big.y)); }      // the largest square of it, p from -1 to 1
      vec3 bright(vec3 c) { return c / max(0.2, max(c.r, max(c.g, c.b))); }
      vec2 toUv(vec2 p) { return p / span * 0.5 + 0.5; }
      float bayer(vec2 c) { ivec2 i = ivec2(mod(c, 4.0)); int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(m[i.y * 4 + i.x]) + 0.5) / 16.0; }

      void main() {
        span = uRes / min(uRes.x, uRes.y);
        vec2 p = screen(), s = p; float wet = uWet, r = length(p), size = mix(0.4, 2.2, uDetail), hit = uKick * wet;
        p *= 1.0 - 0.06 * uCam * uPunch;
        vec3 col = bare(p), plain = bare(s); const int m = MODE;

        if (m == 1) {
          vec2 w = vec2(fbm(p * 1.5 + uT * 0.2), fbm(p * 1.5 - uT * 0.17 + 5.0)) - 0.5;
          w += 0.6 * (vec2(fbm(p * 3.0 + w * 3.0 + uT * 0.1), fbm(p * 3.0 + w * 3.0 + 9.0)) - 0.5);
          col = bare(p + w * wet * (0.35 + 0.8 * uShape) * (0.6 + uBands.x + uPunch));
        } else if (m == 2) {                                   // the picture inside itself
          float k = mix(2.0, 5.0, uShape), a = atan(p.y, p.x), l = log(max(r, 1e-4));
          l = l - uT * 0.18 - 0.05 * uPunch + a * log(k) / (2.0 * PI) * floor(1.0 + 2.0 * uDetail);
          float ring = exp(mod(l, log(k))) / k * 1.35;
          col = mix(plain, bare(rot(l * 0.15 * wet) * vec2(cos(a), sin(a)) * ring), smoothstep(0.0, 0.35, wet));
        } else if (m == 3) {
          float d = 1.0 / max(max(abs(p.x) / span.x, abs(p.y) / span.y), 0.02), z = d * mix(0.5, 1.6, uShape) + uT * 0.7;
          vec2 wall = abs(p.x) / span.x > abs(p.y) / span.y ? vec2(z, p.y * d) : vec2(z, p.x * d);
          vec3 far = bare(vec2(abs(mod(wall.x, 4.0) - 2.0) - 1.0, wall.y) * vec2(span.x, 0.98)) * exp(-d * 0.10);
          far += ramp(z * 0.1) * exp(-abs(fract(d * 0.16 - uT * 0.9) - 0.5) * 16.0) * uKick * 0.6;
          col = mix(plain, far, smoothstep(0.0, 0.4, wet));
        } else if (m == 4) {
          float R = 0.62 + 0.18 * uShape + 0.03 * uBands.x; vec2 q = p / R; float z2 = 1.0 - dot(q, q); vec3 ball = uBg;
          if (z2 > 0.0) {
            vec3 n = vec3(q, sqrt(z2)); n.yz = rot(0.3) * n.yz;
            float lon = atan(n.x, n.z) + uT * 0.25, lat = asin(clamp(n.y, -1.0, 1.0));
            ball = bare(vec2(abs(mod(lon / PI + 1.0, 2.0) - 1.0) * 2.0 - 1.0, lat / (PI * 0.5)) * span) * (0.12 + 1.1 * max(0.0, dot(vec3(q, sqrt(z2)), normalize(vec3(sin(uStep * 1.3), 0.5, 0.9)))));
          }
          ball += uPal[0] * exp(-abs(length(q) - 1.0) * 9.0) * (0.25 + 0.8 * uKick);
          col = mix(plain, ball, smoothstep(0.0, 0.4, wet));
        } else if (m == 5) {
          vec2 g = p * mix(2.0, 8.0, uDetail), c = floor(g), best = vec2(0.0); float d1 = 9.0, d2 = 9.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 k = c + vec2(x, y), o = vec2(hash(k), hash(k + 31.0)); float d = length(k + o - g);
            if (d < d1) { d2 = d1; d1 = d; best = k; } else if (d < d2) d2 = d;
          }
          vec2 push = vec2(hash(best + 5.0), hash(best + 11.0)) - 0.5; float f = wet * (0.10 + 0.7 * uShape * uPunch + 0.15 * uBands.x);
          col = bare(rot(push.x * f * 2.0) * p + push * f * 1.4) * (1.0 + push.y * wet * 0.7) * mix(1.0, smoothstep(0.0, 0.10, d2 - d1), wet);
          col += uPal[0] * smoothstep(0.07, 0.0, d2 - d1) * hit;
        } else if (m == 6) {
          vec2 d = p * (0.02 + 0.10 * uShape) * wet * (0.4 + 1.6 * uKick + uBands.w) + wet * 0.02 * vec2(sin(uT), cos(uT * 0.8));
          col = vec3(bare(p + d).r, bare(p).g, bare(p - d).b);
        } else if (m == 7) {                                   // bright runs smear down their column
          float cell = 0.012 * size, x = (floor(p.x / cell) + 0.5) * cell, h = hash(vec2(floor(p.x / cell), floor(uStep + 0.5))), reach = wet * (0.15 + 1.2 * uShape) * h * (0.5 + uBands.y + uKick), best = 0.0;
          for (int i = 0; i < 28; i++) { float o = reach * float(i) / 27.0; vec3 c = bare(vec2(x, p.y + o)); float l = luma(c) * (1.0 - 0.6 * float(i) / 27.0); if (l > best && l > 0.16) { best = l; col = max(col, c * (1.0 - 0.5 * float(i) / 27.0)); } }
        } else if (m == 8) {
          float row = floor(p.y * 60.0 / size), t = noise(vec2(row * 0.11, uT * 0.7)) - 0.5;
          col = bare(p + vec2(t * wet * (0.3 + uShape) * (0.5 + 1.8 * uBands.z + 2.0 * uPunch), 0.0)); col *= 1.0 - 0.18 * wet * step(0.5, fract(p.y * 30.0 / size));
        } else if (m == 9) {
          float n = floor(mix(2.0, 7.0, uDetail)); vec2 g = p / span * 0.5 + 0.5, c = floor(g * n), f = fract(g * n); float h = hash(c + floor(uStep * 0.5 + 0.5));
          vec2 zoom = (f - 0.5) * mix(2.0, 0.7, h * uShape) + (vec2(hash(c + 2.0), hash(c + 4.0)) - 0.5) * uShape;
          vec3 tile = bare(zoom * span) * (0.45 + 0.6 * h + 0.9 * uKick * step(0.6, h)); vec2 b = abs(f - 0.5);
          col = mix(plain, tile * step(max(b.x, b.y), 0.475), smoothstep(0.0, 0.3, wet));
        } else if (m == 10) {
          float n = mix(6.0, 2.0, uDetail) - step(0.5, uKick); vec3 g = pow(col, vec3(0.4545)); g = floor(g * n + 0.5) / n; vec2 e = edge(p, 0.004);
          col = mix(col, pow(g, vec3(2.2)) * (1.0 - smoothstep(0.12, 0.3, length(e))), wet);
        } else if (m == 11) {
          vec3 g = pow(col, vec3(0.4545)); float th = mix(0.25, 0.8, uShape) + 0.12 * sin(uT * 0.6) - 0.25 * uKick; col = mix(col, pow(mix(g, 1.0 - g, smoothstep(th - 0.03, th + 0.03, g)), vec3(2.2)), wet);
        } else if (m == 12) {
          float cell = 0.028 * size; mat2 a = rot(0.5 + 0.15 * floor(uStep + 0.5) * uShape); vec2 g = a * p / cell, c = (floor(g) + 0.5) * cell; vec3 k = bare(transpose(a) * c);
          float l = pow(luma(k), 0.4545); col = mix(col, k / max(l, 0.1) * smoothstep(0.06, -0.06, length(fract(g) - 0.5) - l * (0.62 + 0.15 * uKick)), wet);
        } else if (m == 13) {
          float t = uT, wob = (noise(vec2(p.y * 6.0, t * 3.0)) - 0.5) * 0.03 + (hash(vec2(floor(p.y * 40.0), floor(t * 20.0))) - 0.5) * 0.10 * step(0.93 - 0.2 * uPunch, hash(vec2(floor(p.y * 9.0), floor(t * 9.0)))), foot = smoothstep(-span.y * 0.86, -span.y, p.y);
          vec2 q = p + vec2(wob + foot * 0.25 * sin(p.y * 90.0 + t * 30.0), 0.0) * wet; vec2 d = vec2(0.03 * wet, 0.0);
          col = vec3(bare(q + d).r, bare(q).g, bare(q - d).b); col = mix(vec3(luma(bare(q))), col, 0.75);
          col += (hash(p + fract(t)) - 0.5) * 0.10 * wet; col *= 1.0 - 0.18 * wet * (0.5 + 0.5 * sin(gl_FragCoord.y * PI * 480.0 / uRes.y));
        } else if (m == 14) {
          vec2 cell = vec2(0.030, 0.050) * size, g = p / cell, c = (floor(g) + 0.5) * cell, f = floor(fract(g) * vec2(5.0, 7.0)); vec3 k = bare(c); float l = pow(luma(k), 0.4545);
          int row = int(f.y), x = int(f.x), id = int(clamp(l * 1.25, 0.0, 0.999) * 8.0);     // 4x6 glyphs: . : - + * o % #
          int glyph[8] = int[8](0x000002, 0x020020, 0x000f00, 0x026f20, 0x096690, 0x069960, 0x9b2d49 & 0xffffff, 0x6f66f6);
          float on = x < 4 && row < 6 ? float((glyph[id] >> (row * 4 + x)) & 1) : 0.0;
          col = mix(col, mix(uPal[0], k / max(l, 0.15), 0.6) * on * (0.45 + 0.8 * l + 0.9 * uKick), wet);
        } else if (m == 15) {
          float cell = 0.030 * size; vec2 g = p / cell, c = (floor(g) + 0.5) * cell; vec3 k = bare(c); float swell = exp(-abs(length(c) - fract(uT * 0.8) * 2.2) * 4.0) * uKick;
          col = mix(col, k * (1.5 + 1.8 * swell) * smoothstep(0.46, 0.30, length(fract(g) - 0.5)), wet);
        } else if (m == 16) {
          float v = lum(p) + 0.18 * uKick * wet; vec3 h = v < 0.25 ? mix(vec3(0.0, 0.0, 0.05), vec3(0.12, 0.0, 0.5), v * 4.0) : v < 0.5 ? mix(vec3(0.12, 0.0, 0.5), vec3(0.75, 0.02, 0.3), v * 4.0 - 1.0) : v < 0.75 ? mix(vec3(0.75, 0.02, 0.3), vec3(1.0, 0.4, 0.0), v * 4.0 - 2.0) : mix(vec3(1.0, 0.4, 0.0), vec3(1.0, 1.0, 0.7), v * 4.0 - 3.0);
          col = mix(col, h, wet);
        } else if (m == 17) {
          float v = lum(p) * (0.9 + 0.7 * uKick) + (hash(p + fract(uT)) - 0.5) * 0.22; col = mix(col, vec3(0.08, 1.0, 0.25) * v * v * smoothstep(1.02, 0.86, r) * (0.85 + 0.15 * sin(gl_FragCoord.y * 1.5)), wet);
        } else if (m == 18) {
          int k = int(mod(floor(uStep + 0.5), 4.0)) + 1; col = mix(col, mix(uBg + uPal[0] * 0.05, uPal[k] * 1.1, smoothstep(0.1, 0.95, lum(p))), wet);
        } else if (m == 19) {
          float cell = max(0.010 * size * (uKick > 0.5 ? 2.0 : 1.0), 2.0 / min(uRes.x, uRes.y)); vec2 c = floor(p / cell); float v = lum((c + 0.5) * cell), n = 3.0; col = mix(col, inks(floor(v * n + bayer(c)) / n), wet);
        } else if (m == 20) {
          vec2 e = edge(p, 0.003 * size); float g = smoothstep(0.05, 0.35, length(e)); vec2 e2 = edge(p, 0.012 * size);
          col = mix(col, col * 0.06 + ramp(atan(e.y, e.x) / 6.283 + 0.05 * uStep) * (g + 0.35 * length(e2)) * (0.6 + 1.3 * uKick), wet);
        } else if (m == 21) {
          vec3 fog = vec3(0.0); for (int i = 0; i < 12; i++) { float a = float(i) * 2.4, k = 0.05 * sqrt(float(i)); fog += bare(p + k * vec2(cos(a), sin(a))); }
          col = fog / 12.0 * 0.8 + 0.02;
          for (int L = 0; L < 2; L++) {
            float n = mix(4.0, 11.0, uDetail) * (1.0 + float(L) * 0.8); vec2 g = p * vec2(n, n * 0.6); float cx = floor(g.x); g.y += uT * (0.25 + 0.9 * hash(vec2(cx, 3.0))) * (0.5 + 1.2 * uBands.x) + hash(vec2(cx, 7.0)) * 9.0;
            vec2 c = floor(g), f = fract(g) - 0.5; f -= vec2(hash(c) - 0.5, hash(c + 8.0) - 0.5) * 0.4; float R = 0.10 + 0.22 * hash(c + 1.0) * (0.7 + 0.5 * uKick), d = length(f * vec2(1.0, 0.75));
            if (d < R && hash(c + 4.0) > 0.35) { vec2 q = f / R; col = bare(p - q * 0.35) * (0.75 + 0.6 * smoothstep(0.2, 0.9, q.y)); }
          }
          col = mix(plain, col, wet);
        } else if (m == 22) {
          float v = lum(p) * mix(5.0, 14.0, uDetail) + 0.3 * uStep, d = abs(fract(v) - 0.5) / max(fwidth(v), 1e-3), dash = step(0.35, fract((atan(p.y, p.x) * 6.0) - uT * 0.8));
          col = mix(col, uBg + inks(lum(p)) * 0.22 + ramp(floor(v) * 0.13) * smoothstep(1.6, 0.4, d) * (0.4 + 0.6 * dash) * (0.7 + uKick), wet);
        } else if (m == 23) {                                  // cubes raised by the light
          float cell = 0.075 * size; vec3 best = uBg;
          for (int i = 7; i >= 0; i--) {
            float h = float(i) / 7.0; vec2 q = p - vec2(0.0, h * cell * 2.2 * wet * (0.5 + 0.8 * uBands.x + 0.6 * uKick)), c = (floor(q / cell) + 0.5) * cell; vec3 k = bare(c);
            if (pow(luma(k), 0.4545) + 0.07 >= h) { vec2 f = abs(fract(q / cell) - 0.5); best = k * (0.35 + 0.8 * h) * step(max(f.x, f.y), 0.47); break; }
          }
          col = mix(plain, best, smoothstep(0.0, 0.3, wet));
        } ${MORE}
        else if (m == ${COPY}) col = texture2D(tPrev, vUv).rgb;
        if (m >= 42 && m <= 45) { gl_FragColor = vec4(clamp(col, 0.0, 8.0), 1.0); return; }      // these keep their own last frame, clean
        col *= 1.0 + 0.25 * uKick * wet * smoothstep(0.35, 1.0, luma(col));
        // The wipe compares with the picture as it came, whatever number of effects are on it.
        if (uSwipe < 1.0 && s.x / span.x * 0.5 + 0.5 > uSwipe) col = pic(tFirst, uFirst, s, -1.0);
        gl_FragColor = vec4(col, 1.0);
        if (uSwipe > 0.0 && uSwipe < 1.0) gl_FragColor.rgb += uPal[3] * exp(-abs(s.x / span.x * 0.5 + 0.5 - uSwipe) * 160.0);
      }`;
  }
  setSize(w, h) {
    this.between.setSize(w, h);
    this.sheet?.setSize(w, h);
    for (const s of this.steps) if (s.trails) for (const t of s.trails) t.setSize(w, h);
    this.reset();
  }
  reset() { for (const s of this.steps) s.fresh = 1; }

  pass(step, mode) {
    return (this.steps[step].passes[mode] ??= shaderPass(this.engine, { ...this.uniforms, tPhoto: { value: null }, tPrev: { value: null }, uPhoto: { value: 1 }, uHas: { value: 0 }, uFit: { value: 0 }, uWet: { value: 1 }, uFresh: { value: 0 } }, `#define MODE ${mode}\n${this.fragment}`));
  }

  /** Everything one effect draws with. */
  needs(step, mode) { return mode === PARTICLES ? [this.pass(step, COPY)] : FEEDBACK.has(mode) ? [this.pass(step, mode), this.pass(step, COPY)] : [this.pass(step, mode)]; }

  /** One effect: from a picture to a target. */
  draw(renderer, step, mode, source, wet, target) {
    const at = this.steps[step], set = (p, prev) => { const u = p.material.uniforms; u.tPhoto.value = source.texture; u.uPhoto.value = source.aspect; u.uHas.value = source.has; u.uFit.value = source.fit; u.uWet.value = wet; u.tPrev.value = prev; u.uFresh.value = at.fresh; return p; };
    if (at.mode !== mode) { at.mode = mode; at.fresh = 1; }
    if (mode === PARTICLES) {
      this.sheet ??= new THREE.WebGLRenderTarget(this.between.width, this.between.height, this.half);      // without the smoothing of the main picture, which soft grains do not need
      this.drawParticles(renderer, source, wet, this.sheet);
      renderer.setRenderTarget(target);
      set(this.pass(step, COPY), this.sheet.texture).render(renderer);
      return undefined;
    }
    if (!FEEDBACK.has(mode)) { renderer.setRenderTarget(target); set(this.pass(step, mode), null).render(renderer); return undefined; }
    at.trails ??= [0, 1].map(() => new THREE.WebGLRenderTarget(this.between.width, this.between.height, this.half));
    const [prev, next] = at.trails;
    renderer.setRenderTarget(next);
    set(this.pass(step, mode), prev.texture).render(renderer);
    renderer.setRenderTarget(target);
    set(this.pass(step, COPY), next.texture).render(renderer);
    at.trails.reverse();
    at.fresh = 0;
    return undefined;
  }

  /** The picture as a sheet of grains that the kick blows apart. */
  drawParticles(renderer, source, wet, target) {
    if (!this.grains) {
      const N = 110000, random = seeded(21), geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      geometry.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(N * 4).map(random), 4));
      this.grainUniforms = { ...this.engine.shared, tPhoto: { value: null }, uPhoto: { value: 1 }, uHas: { value: 0 }, uFit: { value: 0 }, uWet: { value: 1 } };
      this.grains = new THREE.Points(geometry, new THREE.ShaderMaterial({
        uniforms: this.grainUniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: head + /* glsl */`
          attribute vec4 seed; varying vec3 vColor; uniform sampler2D tPhoto; uniform float uPhoto, uHas, uFit, uWet;
          void main() {
            vUv = uv; vec2 span = uRes / min(uRes.x, uRes.y); float i = float(gl_VertexID); vec2 g = fract(vec2(0.5) + i * vec2(0.7548776662, 0.5698402910));      // spreads evenly at any count
            float k = uPhoto / (span.x / span.y); vec2 big = span * (uFit > 0.5 ? (k > 1.0 ? vec2(1.0, 1.0 / k) : vec2(k, 1.0)) : (k > 1.0 ? vec2(k, 1.0) : vec2(1.0, 1.0 / k)));
            vec3 c = uHas > 0.5 ? fitted(textureLod(tPhoto, g, 1.0).rgb, uHas) : textureLod(tLogo, (g - 0.5) * 2.0 * big / 1.1 / uRoom * 0.5 + 0.5, 1.0).rgb; vec2 at = uHas > 0.5 ? (g - 0.5) * 2.0 * big : (g - 0.5) * 2.0 * big;
            float v = pow(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.4545); vec3 p = vec3(at, (v - 0.35) * mix(0.1, 0.9, uShape) * uWet * (0.5 + 0.7 * uBands.x));
            vec3 w = vec3(noise(p.xy * 2.2 + uT * 0.3), noise(p.yx * 2.2 - uT * 0.27 + 5.0), noise(p.xy * 2.6 + uT * 0.33 + 9.0)) - 0.5; float loose = pow(seed.x, 3.0);
            p += w * uWet * (0.10 + 0.8 * uBands.y * loose + 1.1 * uPunch * (0.15 + loose)); p.xy += normalize(p.xy + 1e-3) * uPunch * uWet * 0.35 * seed.y * (0.3 + loose);
            float turn = 0.45 * sin(uT * 0.35) * uWet * (0.3 + uCam); p.xz = rot(turn) * p.xz; p.yz = rot(0.18 * sin(uT * 0.27) * uWet) * p.yz;
            float z = 2.6 - p.z; vec2 q = p.xy * 2.6 / z; vColor = c * (0.55 + 0.7 * uKick * seed.y + 0.25 * uLevel) + c * step(0.99, seed.w) * uBands.w * 4.0; float px = min(uRes.x, uRes.y);
            gl_PointSize = max(1.0, px / 1080.0 * mix(2.6, 7.5, uDetail * (0.35 + 0.65 * seed.z)) * 2.6 / max(0.4, z)); gl_Position = vec4(q / span, 0.0, z > 0.2 ? 1.0 : 0.0);
          }`,
        fragmentShader: 'varying vec3 vColor; void main() { gl_FragColor = vec4(vColor * smoothstep(0.5, 0.2, length(gl_PointCoord - 0.5)), 1.0); }',
      }));
      this.grains.frustumCulled = false;
      this.grainScene = new THREE.Scene().add(this.grains);
      this.grainCamera = new THREE.Camera();
    }
    const u = this.grainUniforms;
    u.tPhoto.value = source.texture; u.uPhoto.value = source.aspect; u.uHas.value = source.has; u.uFit.value = source.fit; u.uWet.value = wet;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(this.grainScene, this.grainCamera);
  }

  render(renderer, target, { dt, u, picture }) {
    const { photo, extras } = this.engine, source = { texture: photo.texture, has: photo.has, aspect: photo.aspect, fit: extras.media?.fit ? 1 : 0 }, own = this.uniforms;
    own.uHits.value = this.engine.hits; own.uFrames.value = Math.min(4, dt * 60);
    own.tFirst.value = source.texture; own.uFirst.value.set(source.aspect, source.has, source.fit);
    const { first, second, amount } = picture;
    if (!second || amount <= 0) return this.draw(renderer, 0, first, source, u.uIntensity.value, target);
    this.draw(renderer, 0, first, source, u.uIntensity.value, this.between);
    renderer.setRenderTarget(null);                            // finishes the smaller copies the next effect reads
    return this.draw(renderer, 1, second, { texture: this.between.texture, has: 1, aspect: target.width / target.height, fit: 0 }, amount, target);
  }
}
