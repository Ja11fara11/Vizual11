import { shaderPass } from './common.js';

/** Mirrored tiles of the logo act as glass over a flowing colour field; a clear logo sits on top. */
export class Kaleidoscope {
  constructor(engine) {
    this.pass = shaderPass(engine, {}, /* glsl */`
      vec3 flow(vec2 q) {
        float a = noise(q * 1.3 + vec2(uT * 0.22, -uT * 0.13));
        float b = noise(q * 2.1 + vec2(-uT * 0.17, uT * 0.2) + a * 1.8);
        vec3 c = mix(uBg, uPal[1], smoothstep(0.25, 0.85, a) * 0.6);
        c = mix(c, uPal[0], smoothstep(0.45, 0.95, b) * (0.45 + 0.5 * uBands.y));
        c = mix(c, uPal[2], smoothstep(0.62, 1.0, a * b * 1.9) * (0.4 + 0.7 * uBands.z));
        return c * (0.35 + 0.75 * uLevel);
      }
      vec2 fold(vec2 p, float n) {
        float s = PI / n, a = mod(atan(p.y, p.x), 2.0 * s);
        return length(p) * vec2(cos(abs(a - s)), sin(abs(a - s)));
      }
      void main() {
        vec2 p = screen();
        p *= 1.0 - 0.10 * uCam * uPunch;
        p += uCam * 0.06 * vec2(sin(uT * 0.31), cos(uT * 0.37));
        vec2 q = fold(rot(uT * 0.08 * (0.4 + uCam) + uKick * 0.10 * uCam) * p, uSym);
        // Lens ripple travelling outwards with the low end.
        q *= 1.0 + uIntensity * 0.14 * uBands.x * sin(length(p) * 7.0 - uT * 4.0);

        vec3 col = flow(q);
        for (int i = 0; i < 3; i++) {
          float z = fract(uT * 0.045 + float(i) / 3.0);
          float scale = mix(2.6, 0.55, z) / max(0.3, mix(1.0, uScale, 0.5));
          float fade = smoothstep(0.0, 0.3, z) * smoothstep(1.0, 0.7, z);
          vec2 g = rot(float(i) * 1.1 + uT * 0.06) * q * scale + vec2(uT * 0.05, float(i) * 0.37);
          vec2 cell = abs(fract(g * 0.5) * 2.0 - 1.0), dx = dFdx(g), dy = dFdy(g);   // mirrored repeat has no seams
          cell = (cell - 0.5) / mix(uRoom, 1.0, 0.4) + 0.5; vec2 e = vec2(0.012 / uRoom, 0.0);
          vec2 slope = vec2(texture2D(tField, cell + e.xy).r - texture2D(tField, cell - e.xy).r,
                            texture2D(tField, cell + e.yx).r - texture2D(tField, cell - e.yx).r);
          vec4 mark = textureGrad(tLogo, cell, dx, dy);
          float power = uIntensity * (0.7 + 1.3 * uKick);
          // Each channel bends a little more than the last, like a prism. Only where there is glass: this is the costly part.
          vec3 glass = vec3(0.0);
          if (mark.a * fade > 0.002) glass = vec3(flow(q + slope * power * 0.8).r, flow(q + slope * power * 1.05).g, flow(q + slope * power * 1.35).b);
          float rim = pow(clamp(length(slope) * 1.3, 0.0, 1.0), 1.6);
          vec3 tint = mix(uPal[3], uPal[4], z);
          col = mix(col, glass * 1.5 + mark.rgb * (0.16 + 0.34 * uBands.y), mark.a * fade * 0.85);
          col += tint * rim * fade * (0.18 + 0.9 * uBands.w * uIntensity + 0.5 * uKick);
        }
        col *= 1.0 - 0.45 * smoothstep(0.5, 1.9, length(p));

        // The clear logo, on a pool of shade so that it always reads.
        vec2 l = rot(uRot) * (p - uPos) / (0.62 * uScale * (1.0 + 0.09 * uKick));
        float inside = boxed(l);
        col *= 1.0 - 0.72 * uOpacity * smoothstep(1.25, 0.25, length(l));
        col += uPal[0] * fieldAt(l).g * inside * uOpacity * (0.10 + 0.5 * uKick);
        vec4 logo = logoAt(l) * inside * uOpacity;
        gl_FragColor = vec4(logo.rgb * (1.0 + 0.35 * uKick) + col * (1.0 - logo.a), 1.0);
      }`);
  }
  render(renderer, target) { renderer.setRenderTarget(target); this.pass.render(renderer); }
}
