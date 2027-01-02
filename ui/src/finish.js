/** What the finished picture can still go through: filters, colour and film grain, and the ways from one look to the next. Only names and shader code, so that the parameter table can have the names.
    The numbers are saved in projects: new ones go at the end. */
export const FILTERS = ['None', 'Noir', 'Silver', 'Faded', 'Teal & Orange', 'Sepia', 'Cyanotype', 'Cross Process', 'Bleach', 'Golden', 'Moonlight', 'Duotone', 'Infrared', 'Poster', 'Negative', 'Candy', 'Ultraviolet'];
export const TRANSITIONS = ['Dissolve', 'Zoom', 'Slide', 'Wipe', 'Iris', 'Blur', 'Glitch'];

/** graded(c): light in, light out. Filters work on the colours as the eye has them, which is how people judge them. */
export const GRADE = /* glsl */`
  uniform int uFilter; uniform float uMix, uSat, uContrast, uWarm; uniform vec3 uInks[3]; uniform bool uClear;
  float grey(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  vec3 toEye(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  vec3 toLight(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
  // More contrast leans on both ends without cutting them off; less of it is a straight line.
  vec3 bend(vec3 e, float k) { vec3 x = (e - 0.45) / mix(vec3(0.45), vec3(0.55), step(0.45, e)); x = k > 1.0 ? x * k / (1.0 + abs(x) * (k - 1.0)) : x * k; return 0.45 + x * mix(vec3(0.45), vec3(0.55), step(0.0, x)); }
  vec3 inks(float v, vec3 dark, vec3 middle, vec3 light) { return v < 0.5 ? mix(dark, middle, v * 2.0) : mix(middle, light, v * 2.0 - 1.0); }
  vec3 filtered(vec3 e) {
    float l = grey(e); vec3 soft = mix(vec3(l), e, 0.8);
    if (uFilter == 1) return bend(vec3(dot(e, vec3(0.42, 0.46, 0.12))), 2.1);
    if (uFilter == 2) return mix(vec3(0.035, 0.042, 0.054), vec3(0.95, 0.97, 0.99), bend(vec3(dot(e, vec3(0.28, 0.58, 0.14))), 1.35) * vec3(1.06));
    if (uFilter == 3) return mix(vec3(0.125, 0.115, 0.150), vec3(0.96, 0.92, 0.85), bend(mix(vec3(l), e, 0.68), 0.9));
    if (uFilter == 4) {                                       // what is warm goes to orange, and everything else to teal
      float warm = smoothstep(0.02, 0.30, e.r - e.b) * smoothstep(0.05, 0.30, e.r);
      return bend(mix(soft, mix(inks(l, vec3(0.0, 0.085, 0.12), vec3(0.10, 0.47, 0.52), vec3(0.95, 0.98, 0.93)), inks(l, vec3(0.10, 0.05, 0.04), vec3(0.93, 0.46, 0.17), vec3(1.0, 0.90, 0.74)), warm), 0.80), 1.2);
    }
    if (uFilter == 5) return inks(l, vec3(0.075, 0.045, 0.030), vec3(0.58, 0.40, 0.25), vec3(1.0, 0.93, 0.79));
    if (uFilter == 6) return inks(pow(l, 0.85), vec3(0.015, 0.055, 0.135), vec3(0.085, 0.36, 0.62), vec3(0.94, 0.97, 0.97));
    if (uFilter == 7) return vec3(bend(e, 1.7).r, bend(e, 1.35).g * 1.02, 0.17 + 0.62 * e.b) + vec3(0.02, 0.05, 0.0) * l;
    if (uFilter == 8) { vec3 c = mix(vec3(l), e, 0.42); return bend(mix(2.0 * c * l, 1.0 - 2.0 * (1.0 - c) * (1.0 - l), step(0.5, c)) * 0.6 + c * 0.4, 1.4); }
    if (uFilter == 9) return mix(e * vec3(1.10, 0.93, 0.66), inks(l, vec3(0.085, 0.030, 0.040), vec3(0.80, 0.42, 0.17), vec3(1.0, 0.92, 0.70)), 0.55);
    if (uFilter == 10) return mix(vec3(l), e, 0.35) * mix(vec3(0.38, 0.62, 1.0), vec3(0.80, 0.90, 1.0), l * l) * 0.94 + vec3(0.0, 0.010, 0.045);
    if (uFilter == 11) return inks(smoothstep(0.0, 1.0, l), uInks[0], uInks[1], uInks[2]);
    if (uFilter == 12) { vec3 c = vec3(0.35 * e.r + 0.95 * e.g - 0.15 * e.b, 0.55 * e.r - 0.10 * e.g + 0.45 * e.b, 0.15 * e.r + 0.25 * e.g + 0.65 * e.b); return mix(vec3(grey(c)), c, 1.5) * vec3(1.04, 0.84, 0.92); }
    if (uFilter == 13) { vec3 c = clamp(mix(vec3(l), bend(e, 1.2), 1.7), 0.0, 1.0); float top = max(c.r, max(c.g, c.b)); return floor(c / max(top, 0.01) * 3.0 + 0.5) / 3.0 * floor(top * 4.0 + 0.5) / 4.0; }        // flat steps of light, and of colour
    if (uFilter == 14) return uClear ? max(e.r, max(e.g, e.b)) + min(e.r, min(e.g, e.b)) - e : 1.0 - e;        // see-through, white has to stay light, or the logo would be gone: only the colours turn round
    if (uFilter == 15) return mix(e, inks(l, vec3(0.19, 0.10, 0.34), vec3(0.96, 0.47, 0.66), vec3(0.92, 0.99, 1.0)), 0.72);
    return mix(e, inks(l, vec3(0.040, 0.010, 0.110), vec3(0.50, 0.13, 0.86), vec3(0.72, 0.97, 1.0)), 0.82);
  }
  vec3 graded(vec3 c) {
    // Under a see-through video what is black has to stay black, so there only the colour of the light is changed, and how much of it there is stays.
    float much = uClear ? max(c.r, max(c.g, c.b)) : 1.0;
    vec3 e = toEye(min(c / max(much, 1e-4), 1.0));
    if (uFilter > 0) e = mix(e, clamp(filtered(e), 0.0, 1.0), uMix);
    e = clamp(mix(vec3(grey(e)), e, uSat), 0.0, 1.0);
    if (uContrast != 1.0) e = clamp(bend(e, uContrast), 0.0, 1.0);
    c = toLight(e);
    if (uWarm != 0.0) { float l = grey(c); c *= mix(vec3(1.0), uWarm > 0.0 ? vec3(1.0, 0.80, 0.48) : vec3(0.52, 0.82, 1.0), abs(uWarm)); c = min(c * min(1.35, l / max(grey(c), 1e-5)), 1.0); }
    return c * much;
  }`;

/** Film grain: as coarse in 4K as in HD, most of it in the middle greys, and none where a see-through video is black. Whole numbers make it the same on every graphics card. */
export const GRAIN = /* glsl */`
  uniform float uFilm, uReel, uCoarse;
  float speck(uvec2 p) { p = p * uvec2(1597334677u, 3812015801u); uint n = (p.x ^ p.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n >> 8) / 16777216.0; }
  float film(vec2 at) {
    vec2 q = at / uCoarse, i = floor(q), f = fract(q); uvec2 p = uvec2(i) + uvec2(uint(uReel) * 7919u, uint(uReel) * 104729u);
    if (uCoarse <= 1.0) f = vec2(0.0); else f = f * f * (3.0 - 2.0 * f);
    return mix(mix(speck(p), speck(p + uvec2(1u, 0u)), f.x), mix(speck(p + uvec2(0u, 1u)), speck(p + uvec2(1u, 1u)), f.x), f.y) + speck(p + 77u) * 0.5 - 0.75;
  }
  vec3 grained(vec3 e, vec2 at, float much) { float l = dot(e, vec3(0.2126, 0.7152, 0.0722)), top = max(e.r, max(e.g, e.b)); return clamp(e + film(at) * uFilm * much * 0.34 * (0.16 + 2.2 * l * max(0.0, 1.0 - 0.85 * l)) * (uClear ? smoothstep(0.02, 0.20, top) : 1.0), 0.0, 1.0); }`;

/** turned(kind, k): from the picture before (b) to the next one (a), at k from 0 to 1. Everything follows from k alone, so the same moment always looks the same, and nothing is ever brighter than the two pictures. */
export const TURNS = /* glsl */`
  vec3 turned(int kind, float k) {
    vec2 p = screen(), mid = vUv - 0.5; float far = length(uRes) / min(uRes.x, uRes.y), swell = sin(k * PI);
    if (kind == 1) {                                           // into the old one, and out of it comes the new one
      vec3 x = vec3(0.0), y = vec3(0.0); for (int i = 0; i < 8; i++) { float o = float(i) / 7.0; x += texture2D(tA, mid / (1.0 + (1.0 - k) * (0.55 + 0.10 * o)) + 0.5).rgb; y += texture2D(tB, mid / (1.0 + k * (1.1 + 0.28 * o)) + 0.5).rgb; }
      return mix(y, x, smoothstep(0.25, 0.75, k)) / 8.0;
    }
    if (kind == 2) {
      // The new one slides over the old one, which stays where it is. Sharp things that rush by make every place flicker, and Flash Guard would hold them back as ghosts. So it blurs as it moves, and it moves less far than its edge.
      float edge = 1.0 - k, wide = 0.10 * swell, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (vUv.x < edge) return texture2D(tB, vUv).rgb * (1.0 - 0.5 * smoothstep(0.10, 0.0, edge - vUv.x) * smoothstep(0.0, 0.1, k));
      vec3 c = vec3(0.0); for (int i = 0; i < 24; i++) c += textureLod(tA, vec2(clamp(vUv.x - 0.4 * edge + wide * ((float(i) + j) / 24.0 - 0.5), 0.0, 1.0), vUv.y), 0.0).rgb;
      return c / 24.0;
    }
    if (kind == 3) { float d = dot(p, vec2(0.94, 0.34)) / (far * 1.02) * 0.5 + 0.5; return mix(texture2D(tB, vUv).rgb, texture2D(tA, vUv).rgb, smoothstep(0.0, 0.10, k * 1.10 - d)); }
    if (kind == 4) return mix(texture2D(tB, vUv).rgb, texture2D(tA, vUv).rgb, smoothstep(0.0, 0.05, k * (far + 0.05) - length(p)));
    if (kind == 5) {
      // Every pixel turns the pattern a little, or its dots would show in large soft areas.
      vec3 x = vec3(0.0), y = vec3(0.0); vec2 wide = swell * 0.09 * min(uRes.x, uRes.y) / uRes; float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      for (int i = 0; i < 40; i++) { float a = float(i) * 2.39996 + turn; vec2 o = sqrt((float(i) + 0.5) / 40.0) * vec2(cos(a), sin(a)) * wide; x += texture2D(tA, vUv + o).rgb; y += texture2D(tB, vUv + o).rgb; }
      return mix(y, x, smoothstep(0.2, 0.8, k)) / 40.0;
    }
    // Strips and blocks go over one after the other, each only once, so that nothing flickers between two pictures.
    float row = floor(vUv.y * 22.0), wild = floor(k * 9.0), h = hash(vec2(row, 3.0)), jump = (hash(vec2(row, wild + 11.0)) - 0.5) * step(0.45, hash(vec2(row, wild + 5.0))) * 0.22 * swell, split = 0.014 * swell;
    vec2 at = vec2(vUv.x + jump, vUv.y), cell = vec2(floor(vUv.x * 9.0 + h * 4.0), row);
    bool next = k >= 1.0 || (k > 0.0 && 0.12 + 0.76 * (0.55 * hash(cell) + 0.45 * h) < k);
    return next ? vec3(texture2D(tA, at + vec2(split, 0.0)).r, texture2D(tA, at).g, texture2D(tA, at - vec2(split, 0.0)).b) : vec3(texture2D(tB, at + vec2(split, 0.0)).r, texture2D(tB, at).g, texture2D(tB, at - vec2(split, 0.0)).b);
  }`;
