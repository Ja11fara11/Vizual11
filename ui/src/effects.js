import * as THREE from 'three';
import { shaderPass } from './scenes/common.js';

/** Everything that happens to the whole frame after a scene is drawn. Passes that would do nothing are skipped. */
export class Effects {
  constructor(engine) {
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.engine = engine;
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, half));
    this.trail = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, half));
    this.layer = new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: true, samples: 4 });
    this.frozen = new THREE.WebGLRenderTarget(4, 4, half);
    const v = (value) => ({ value });

    this.blend = shaderPass(engine, { tA: v(null), tB: v(null), uAmount: v(1), uKind: v(0) }, /* glsl */`
      uniform sampler2D tA, tB; uniform float uAmount; uniform int uKind;
      void main() {
        vec3 a = texture2D(tA, vUv).rgb, b = texture2D(tB, vUv).rgb;
        float la = max(a.r, max(a.g, a.b)), lb = max(b.r, max(b.g, b.b)), ka = smoothstep(0.03, 0.30, la), kb = smoothstep(0.03, 0.30, lb);
        vec3 c = uKind == 0 ? a + b * uAmount : uKind == 1 ? mix(a, b, kb * uAmount) : uKind == 2 ? mix(b * uAmount, a, mix(1.0, ka, uAmount)) : uKind == 3 ? mix(a, b * ka, uAmount) : mix(a, b, uAmount);
        gl_FragColor = vec4(c, 1.0);
      }`);

    this.warp = shaderPass(engine, { tIn: v(null), uMirror: v(0), uTiles: v(1), uTwist: v(0), uSlice: v(0), uSpin: v(0), uChaos: v(0), uLens: v(0), uStyle: v(0) }, /* glsl */`
      uniform sampler2D tIn; uniform float uTwist, uSlice, uSpin, uChaos, uLens; uniform int uMirror, uTiles, uStyle;
      vec2 span;
      vec3 look(vec2 p) { vec2 uv = p / span * 0.5 + 0.5; return texture2D(tIn, 1.0 - abs(mod(uv, 2.0) - 1.0)).rgb; }
      vec2 frame(vec2 p) {
        if (uTiles > 1) { vec2 g = (p / span * 0.5 + 0.5) * float(uTiles); p = (1.0 - abs(mod(g, 2.0) - 1.0)) * 2.0 * span - span; }
        float r = length(p);
        p = rot(uTwist * 3.0 * exp(-r * 1.1) * (1.0 + 0.25 * uKick) + uSpin) * p;
        if (uMirror == 1) p.x = abs(p.x);
        else if (uMirror == 2) p = abs(p);
        else if (uMirror > 2) { float s = PI / float(uMirror), a = mod(atan(p.x, p.y), 2.0 * s); p = r * vec2(sin(abs(a - s)), cos(abs(a - s))); }
        if (uSlice > 0.0) { float row = floor(p.y * 9.0 + 0.5); p.x += uSlice * (hash(vec2(row, floor(uStep + 0.5))) - 0.5) * (0.35 + 1.1 * uKick); }
        if (uChaos > 0.0) { vec2 w = vec2(fbm(p * 2.3 + uT * 0.35), fbm(p * 2.3 - uT * 0.3 + 11.0)) - 0.5; p += w * uChaos * uChaos * (0.5 + 0.9 * uBands.x + 1.1 * uPunch); }
        return p;
      }
      void main() {
        span = uRes / min(uRes.x, uRes.y); vec2 p = screen(); vec3 col; float k = uLens;
        if (k <= 0.0) col = look(frame(p));
        else if (uStyle == 0) { float n = 16.0, f = fract(p.x * n) - 0.5; col = look(frame(p + vec2(f * k * 0.35 * (1.0 + 0.4 * uKick), 0.0))) * (1.0 - k * 0.35 * abs(f) * 2.0 + k * 0.25 * smoothstep(0.42, 0.5, f)); }
        else if (uStyle == 1) { vec2 q = p + vec2(0.0, span.y); float a = atan(q.x, q.y) * 14.0, f = fract(a) - 0.5; col = look(frame(p + vec2(q.y, -q.x) * f * k * 0.12)) * (1.0 - k * 0.4 * abs(f)); }
        else if (uStyle == 2) { vec2 q = frame(p * vec2(1.0 - 0.22 * k, 1.0)); col = look(q); vec3 s = vec3(0.0); for (int i = -12; i <= 12; i++) s += max(look(q + vec2(float(i) * 0.06, 0.0)) - 0.45, 0.0) * exp(-abs(float(i)) * 0.18); col += s * uPal[2] * k * (0.10 + 0.25 * uKick); }
        else if (uStyle == 3) { float d = pow(noise(vec2(p.x * 7.0, 1.0)), 2.0) * fbm(vec2(p.x * 3.0, p.y * 0.8 + uT * 0.25)); col = look(frame(p + vec2(0.05 * sin(p.y * 9.0 + uT) * uBands.x, d * 1.5) * k)); }
        else if (uStyle == 4) { float c = floor(uT * 12.0), h = hash(vec2(floor(p.y * 14.0), c)), o = step(1.0 - 0.3 * k - 0.4 * k * uPunch, h) * (hash(vec2(h, c)) - 0.5) * k; vec2 q = p + vec2(o, 0.0), d = vec2(0.012 + 0.04 * uKick, 0.0) * k; col = vec3(look(frame(q + d)).r, look(frame(q)).g, look(frame(q - d)).b); }
        else if (uStyle == 5) { float c = mix(0.006, 0.14, k) * (1.0 + 0.3 * uKick); vec2 f = abs(fract(p / c) - 0.5); col = look(frame((floor(p / c) + 0.5) * c)) * (1.0 - 0.35 * smoothstep(0.42, 0.5, max(f.x, f.y))); }
        else { float c = mix(0.03, 0.26, k); vec2 q = rot(0.13 * floor(uStep + 0.5)) * p / c, s = vec2(1.0, 1.7320508), a = mod(q, s) - s * 0.5, b = mod(q - s * 0.5, s) - s * 0.5, g = dot(a, a) < dot(b, b) ? a : b; float d = length(g); vec2 back = g * rot(0.13 * floor(uStep + 0.5)); col = look(frame(p - back * c * (1.0 - 2.4 * d))) * smoothstep(0.58, 0.42, d) * 1.15; }
        gl_FragColor = vec4(col, 1.0);
      }`);

    this.smear = shaderPass(engine, { tIn: v(null), tPrev: v(null), uKeep: v(0), uFrames: v(1), uChaos: v(0) }, /* glsl */`
      uniform sampler2D tIn, tPrev; uniform float uKeep, uFrames, uChaos;
      void main() {
        vec2 p = screen(), q = rot(uFrames * 0.012 * uChaos * sin(uT * 0.4)) * p * (1.0 - uFrames * (0.0015 + 0.02 * uChaos + 0.006 * uKick)); vec2 uv = q * min(uRes.x, uRes.y) / uRes * 0.5 + 0.5;
        vec3 now = texture2D(tIn, vUv).rgb, old = texture2D(tPrev, uv).rgb * uKeep;
        gl_FragColor = vec4(min(max(now, old), 8.0), 1.0);
      }`);

    const quad = (uniforms, code) => { const s = shaderPass(engine, uniforms, code); Object.assign(s.material, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }); return s; };
    this.logo = quad({ uShadow: v(0) }, /* glsl */`
      uniform float uShadow;
      float glow(vec2 l) { return texture2D(tField, l * 0.5 + 0.5).g * step(max(abs(l.x), abs(l.y)), 1.0); }
      void main() {
        float k = 0.60 * uScale * (1.0 + 0.08 * uKick); vec2 p = screen() - uPos, l = rot(uRot) * p / k, s = rot(uRot) * (p + vec2(-0.05, 0.07) * uShadow) / k;
        vec4 logo = logoAt(l) * step(max(abs(l.x), abs(l.y)), 1.0) * uOpacity;
        float dark = clamp(glow(l) * 0.55 + glow(s) * 1.5 * uShadow, 0.0, 0.9) * uOpacity;      // a little shade keeps it readable on anything
        gl_FragColor = over(vec4(logo.rgb * (1.0 + 0.3 * uKick), logo.a), vec4(0.0, 0.0, 0.0, dark));
      }`);
    this.logoMix = shaderPass(engine, { tIn: v(null), uKind: v(1) }, /* glsl */`
      uniform sampler2D tIn; uniform int uKind;
      void main() {
        vec3 under = texture2D(tIn, vUv).rgb; vec2 l = rot(uRot) * (screen() - uPos) / (0.60 * uScale * (1.0 + 0.08 * uKick));
        vec4 logo = logoAt(l) * step(max(abs(l.x), abs(l.y)), 1.0) * uOpacity;
        vec3 c = uKind == 1 ? under + logo.rgb * (0.8 + 0.5 * uKick)                                    // adds its light
               : uKind == 2 ? mix(under, 1.0 - min(under, 1.0), logo.a)                                  // the negative of what is behind it
               : mix(under, under * mix(0.06, 2.4 + 0.8 * uKick, logo.a), uOpacity);                    // the scene only shows inside the logo
        gl_FragColor = vec4(c, 1.0);
      }`);
    this.words = quad({ tText: v(null), uAlpha: v(1), uSize: v(1), uAt: v(new THREE.Vector2()) }, /* glsl */`
      uniform sampler2D tText; uniform float uAlpha, uSize; uniform vec2 uAt;
      void main() {
        vec2 span = uRes / min(uRes.x, uRes.y), l = (screen() - uAt * span) / (0.92 * uSize) * vec2(1.0, 2.0);
        gl_FragColor = texture2D(tText, l * 0.5 + 0.5) * step(max(abs(l.x), abs(l.y)), 1.0) * uAlpha;
      }`);
  }

  setSize(w, h) {
    for (const t of [...this.targets, ...this.trail, this.frozen]) t.setSize(w, h);
    this.layer.setSize(Math.round(w * 0.7), Math.round(h * 0.7));
    this.fresh = true;
  }
  reset() { this.fresh = true; this.angle = 0; this.dissolve = 0; }

  draw(pass, target, uniforms) {
    for (const k in uniforms) pass.material.uniforms[k].value = uniforms[k];
    this.engine.renderer.setRenderTarget(target);
    pass.render(this.engine.renderer);
    return target;
  }
  other(t) { return this.targets[t === this.targets[0] ? 1 : 0]; }

  mix(under, over, kind, amount) { return this.draw(this.blend, this.other(under), { tA: under.texture, tB: over.texture, uKind: kind, uAmount: amount }); }

  run(input, dt, live) {
    this.angle += dt * live.spin * 1.2;
    if (!live.spin) this.angle *= Math.exp(-dt * 4);
    let t = input;
    if (live.mirror || live.tiles > 1 || live.twist || live.slice || live.chaos || live.lens || Math.abs(this.angle) > 0.0005) {
      t = this.draw(this.warp, this.other(t), { tIn: t.texture, uMirror: live.mirror, uTiles: live.tiles, uTwist: live.twist, uSlice: live.slice, uSpin: this.angle, uChaos: live.chaos, uLens: live.lens, uStyle: live.lensStyle });
    }
    if (live.trails > 0) {
      const keep = this.fresh ? 0 : Math.pow(0.55 + 0.44 * Math.sqrt(live.trails), dt * 60);
      this.fresh = false;
      t = this.draw(this.smear, this.trail[1], { tIn: t.texture, tPrev: this.trail[0].texture, uKeep: keep, uFrames: Math.min(4, dt * 60), uChaos: live.chaos });
      this.trail.reverse();
      t = this.mix(t, t, 4, 0);                               // bloom writes into its input, and must not feed the next frame
    } else this.fresh = true;
    return t;
  }

  /** Holds the last picture and lets the new scene come through it. */
  startDissolve(seconds, picture) { this.dissolve = this.dissolveLength = seconds; if (picture) this.draw(this.blend, this.frozen, { tA: picture.texture, tB: picture.texture, uKind: 4, uAmount: 0 }); }
}
