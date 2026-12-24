import { shaderPass } from './common.js';

export const PHOTO_MODES = ['Plain', 'Liquid', 'Spiral', 'Hallway', 'Planet', 'Shatter', 'Prism', 'Streaks', 'Slit Scan', 'Screens', 'Poster', 'Solar', 'Halftone', 'Tape', 'ASCII', 'LED Wall', 'Thermal', 'Night Vision', 'Duotone', 'Dither', 'Neon Lines', 'Rain Glass', 'Contours', 'Blocks'];

/** A photo, clip or camera feed, moved by the music. Without one, it plays with the logo. */
export class Photo {
  static overlay = true;
  constructor(engine) {
    this.engine = engine;
    // One program per mode: all of them in one shader take many seconds to compile, and every mode then pays for the others.
    this.uniforms = { tPhoto: { value: null }, uPhoto: { value: 1 }, uHas: { value: 0 }, uFit: { value: 0 }, uSwipe: engine.swipe };
    this.passes = [];
    this.fragment = /* glsl */`
      uniform sampler2D tPhoto; uniform float uPhoto, uHas, uFit, uSwipe;
      vec2 span;
      vec3 bare(vec2 p) {                                      // the picture itself, p in screen units
        if (uHas < 0.5) {
          vec4 l = logoAt(p / 1.1); l *= step(max(abs(p.x), abs(p.y)), 1.1);
          return l.rgb + (1.0 - l.a) * mix(uPal[1], uPal[0], fbm(p + uT * 0.1)) * 0.35;
        }
        vec2 q = p / span; float frame = span.x / span.y, k = uPhoto / frame;
        q *= mix(k > 1.0 ? vec2(1.0 / k, 1.0) : vec2(1.0, k), k > 1.0 ? vec2(1.0, k) : vec2(1.0 / k, 1.0), uFit);
        vec2 uv = q * 0.5 + 0.5, m = abs(mod(uv, 2.0) - 1.0); m = 1.0 - m;
        float outside = max(abs(q.x), abs(q.y));
        return texture2D(tPhoto, uFit > 0.01 ? uv : m).rgb * (uFit > 0.01 ? step(outside, 1.0) : 1.0);
      }
      float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      float lum(vec2 p) { return pow(luma(bare(p)), 0.4545); }
      vec3 inks(float v) { v = clamp(v, 0.0, 1.0) * 3.0; return v < 1.0 ? mix(uBg, uPal[1] * 0.6, v) : v < 2.0 ? mix(uPal[1] * 0.6, uPal[0], v - 1.0) : mix(uPal[0], max(uPal[3], vec3(0.75)), v - 2.0); }
      vec2 edge(vec2 p, float e) { return vec2(lum(p + vec2(e, 0)) - lum(p - vec2(e, 0)), lum(p + vec2(0, e)) - lum(p - vec2(0, e))); }
      float bayer(vec2 c) { ivec2 i = ivec2(mod(c, 4.0)); int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(m[i.y * 4 + i.x]) + 0.5) / 16.0; }

      void main() {
        span = uRes / min(uRes.x, uRes.y);
        vec2 p = screen(), s = p; float wet = uIntensity, r = length(p), size = mix(0.4, 2.2, uDetail), hit = uKick * wet;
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
        }
        col *= 1.0 + 0.25 * uKick * wet * smoothstep(0.35, 1.0, luma(col));
        // SWIPE: Shape is taken by some modes, so the wipe has a control of its own.
        gl_FragColor = vec4(uSwipe < 1.0 && s.x / span.x * 0.5 + 0.5 > uSwipe ? plain : col, 1.0);
        if (uSwipe > 0.0 && uSwipe < 1.0) gl_FragColor.rgb += uPal[3] * exp(-abs(s.x / span.x * 0.5 + 0.5 - uSwipe) * 160.0);
      }`;
  }
  render(renderer, target) {
    const { photo: picture, extras } = this.engine, u = this.uniforms, mode = this.engine.shared.uMode.value;
    u.tPhoto.value = picture.texture;
    u.uHas.value = picture.texture ? 1 : 0;
    u.uPhoto.value = picture.aspect;
    u.uFit.value = extras.media?.fit ? 1 : 0;
    renderer.setRenderTarget(target);
    (this.passes[mode] ??= shaderPass(this.engine, u, `#define MODE ${mode}\n${this.fragment}`)).render(renderer);
  }
}
