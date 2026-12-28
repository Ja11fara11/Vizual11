import * as THREE from 'three';
import { shaderPass } from './scenes/common.js';

const DEPTH = 26;          // pictures kept for the time effects

/** Everything that happens to the whole frame after a scene is drawn. Passes that would do nothing are skipped. */
export class Effects {
  constructor(engine) {
    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.engine = engine;
    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, half));
    this.trail = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, half));
    this.layer = new THREE.WebGLRenderTarget(4, 4, half);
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

    // The camera is hit, shaken and pushed by the sound. Five steps along the way give it a shutter.
    this.moves = shaderPass(engine, { tIn: v(null), uShake: v(0), uZoom: v(0), uSway: v(0), uBuzz: v(0), uSplit: v(0), uFlash: v(0), uOwn: v(new THREE.Vector4()) }, /* glsl */`
      uniform sampler2D tIn; uniform float uShake, uZoom, uSway, uBuzz, uSplit, uFlash; uniform vec4 uOwn; vec2 span;       // uOwn: shake, zoom, buzz and split by an instrument's own hits
      vec3 look(vec2 p) { return texture2D(tIn, 1.0 - abs(mod(p / span * 0.5 + 0.5, 2.0) - 1.0)).rgb; }
      vec2 at(vec2 p, float t) {
        float hit = uPunch * 0.85 + uKick * 0.15, close = (uShake + uOwn.x) * 0.045 + uSway * 0.035 + (uBuzz + uOwn.z) * 0.012, shake = uShake * hit + uOwn.x, buzz = uBuzz * uBands.x + uOwn.z;
        p *= 1.0 - close - 0.30 * (uZoom * hit + uOwn.y);
        vec2 j = vec2(noise(vec2(t * 21.0, 1.0)), noise(vec2(t * 23.0, 7.0))) - 0.5; p = rot((noise(vec2(t * 17.0, 13.0)) - 0.5) * 0.16 * shake) * (p + j * (0.03 * uShake * uBands.x + 0.24 * shake));
        p = rot(uSway * 0.045 * sin(uStep * PI * 0.5 + 0.4)) * p + uSway * 0.035 * vec2(sin(uStep * PI * 0.5), 0.6 * cos(uStep * PI));
        float r = length(p); return p + p / max(r, 0.05) * 0.022 * buzz * sin(t * 105.0 - r * 9.0) + vec2(0.010 * buzz * sin(t * 97.0), 0.0);
      }
      void main() {
        span = uRes / min(uRes.x, uRes.y); vec2 p = screen(), q = at(p, uT), last = at(p, uT - 0.012); vec3 col = vec3(0.0); vec2 s = q * (uSplit * (0.008 + 0.055 * uPunch + 0.02 * uBands.w) + 0.063 * uOwn.w) + vec2((uSplit + uOwn.w) * 0.004, 0.0);
        for (int i = 0; i < 5; i++) { vec2 k = mix(q, last, float(i) / 4.0); col += uSplit + uOwn.w > 0.0 ? vec3(look(k * 1.0 - s).r, look(k).g, look(k + s).b) : look(k); }
        gl_FragColor = vec4(col / 5.0 * (1.0 + uFlash), 1.0);
      }`);

    // The last second of the picture, thirty times a second, so that it can be shown out of order.
    this.keep = shaderPass(engine, { tIn: v(null) }, 'uniform sampler2D tIn; void main() { gl_FragColor = vec4(sqrt(clamp(texture2D(tIn, vUv).rgb / 4.0, 0.0, 1.0)), 1.0); }');
    this.past = shaderPass(engine, { tIn: v(null), tPast: v(null), uHead: v(0), uHave: v(0), uKind: v(0), uAmt: v(0), uBack: v(0) }, /* glsl */`
      precision highp sampler2DArray; uniform sampler2D tIn; uniform sampler2DArray tPast; uniform float uHead, uHave, uAmt, uBack; uniform int uKind;
      vec3 shot(vec2 uv, float n) { vec3 c = texture(tPast, vec3(uv, mod(uHead - n + ${DEPTH}.0, ${DEPTH}.0))).rgb; return c * c * 4.0; }
      vec3 ago(vec2 uv, float seconds) { float n = clamp(seconds * 30.0, 0.0, max(uHave - 1.0, 0.0)); vec3 c = mix(shot(uv, floor(n)), shot(uv, min(ceil(n), max(uHave - 1.0, 0.0))), fract(n)); return seconds < 0.012 ? textureLod(tIn, uv, 0.0).rgb : c; }
      void main() {
        vec3 now = texture2D(tIn, vUv).rgb, col = now; vec2 p = screen(); float far = ${((DEPTH - 2) / 30).toFixed(3)} * uAmt;
        if (uHave > 0.5) {
          if (uKind == 1) { for (int i = 1; i <= 6; i++) { float o = float(i) / 6.0; vec2 uv = (vUv - 0.5) * (1.0 - 0.03 * o * uKick) + 0.5; vec3 c = ago(uv, far * o); col = max(col, mix(c, uPal[i % 5] * dot(c, vec3(0.5)), 0.45) * (1.0 - 0.75 * o)); } }
          else if (uKind <= 4) col = ago(vUv, uBack);
          else if (uKind == 5) { float x = vUv.y + 0.08 * sin(vUv.x * 5.0 + uT) * uBands.y; col = ago(vUv, far * abs(fract(x * 0.5 + uT * 0.03) * 2.0 - 1.0) * (0.55 + 0.45 * uKick)); }
          else if (uKind == 6) col = ago(vUv, far * clamp(length(p) * 0.75 - 0.10 + 0.15 * uPunch, 0.0, 1.0));
          else if (uKind == 7) { float n = 3.0; vec2 g = vUv * n, c = floor(g), f = fract(g); float order = c.x + (n - 1.0 - c.y) * n; col = ago(f, far * order / (n * n - 1.0)) * (0.65 + 0.35 * step(order, mod(uStep, 1.0) * 0.0 + 9.0)) * (1.0 + 0.5 * uKick * step(abs(order - mod(floor(uStep + 0.5), n * n)), 0.5)); vec2 b = abs(f - 0.5); col *= step(max(b.x, b.y), 0.494); }
          else { vec3 d = abs(now - ago(vUv, 0.07 + 0.30 * uAmt)); float v = smoothstep(0.01, 0.22, max(d.r, max(d.g, d.b))); col = mix(now * 0.05, now * 1.2 + ramp(0.1 * uStep) * 0.35, v * (0.65 + 0.5 * uKick)); }
        }
        gl_FragColor = vec4(col, 1.0);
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

    /** A picture with see-through parts, drawn over what is there. */
    const quad = this.quad = (uniforms, code) => { const s = shaderPass(engine, uniforms, code); Object.assign(s.material, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }); return s; };
    this.logo = quad({ uShadow: v(0) }, /* glsl */`
      uniform float uShadow;
      float glow(vec2 l) { return fieldAt(l).g * boxed(l); }
      void main() {
        float k = 0.60 * uScale * (1.0 + 0.08 * uKick); vec2 p = screen() - uPos, l = rot(uRot) * p / k, s = rot(uRot) * (p + vec2(-0.05, 0.07) * uShadow) / k;
        vec4 logo = logoAt(l) * boxed(l) * uOpacity;
        float dark = clamp(glow(l) * 0.55 + glow(s) * 1.5 * uShadow, 0.0, 0.9) * uOpacity;      // a little shade keeps it readable on anything
        gl_FragColor = over(vec4(logo.rgb * (1.0 + 0.3 * uKick), logo.a), vec4(0.0, 0.0, 0.0, dark));
      }`);
    this.logoMix = shaderPass(engine, { tIn: v(null), uKind: v(1) }, /* glsl */`
      uniform sampler2D tIn; uniform int uKind;
      void main() {
        vec3 under = texture2D(tIn, vUv).rgb; vec2 l = rot(uRot) * (screen() - uPos) / (0.60 * uScale * (1.0 + 0.08 * uKick));
        vec4 logo = logoAt(l) * boxed(l) * uOpacity;
        vec3 c = uKind == 1 ? under + logo.rgb * (0.8 + 0.5 * uKick)                                    // adds its light
               : uKind == 2 ? mix(under, 1.0 - min(under, 1.0), logo.a)                                  // the negative of what is behind it
               : mix(under, under * mix(0.06, 2.4 + 0.8 * uKick, logo.a), uOpacity);                    // the scene only shows inside the logo
        gl_FragColor = vec4(c, 1.0);
      }`);
    this.words = quad({ tText: v(null), uAlpha: v(1), uSize: v(1), uTurn: v(0), uAt: v(new THREE.Vector2()) }, /* glsl */`
      uniform sampler2D tText; uniform float uAlpha, uSize, uTurn; uniform vec2 uAt;
      void main() {
        vec2 span = uRes / min(uRes.x, uRes.y), l = rot(uTurn) * (screen() - uAt * span) / (0.92 * uSize) * vec2(1.0, 2.0);
        gl_FragColor = texture2D(tText, l * 0.5 + 0.5) * step(max(abs(l.x), abs(l.y)), 1.0) * uAlpha;
      }`);
  }

  setSize(w, h) {
    for (const t of [...this.targets, ...this.trail, this.frozen]) t.setSize(w, h);
    this.have = 0;
    this.layer.setSize(Math.round(w * 0.7), Math.round(h * 0.7));
    this.fresh = true;
  }
  reset() { this.fresh = true; this.angle = 0; this.dissolve = 0; this.have = this.head = this.since = 0; this.hitAge = this.flashAge = this.ownAge = 9; this.lit = this.asked = 0; this.mayRise = true; }

  draw(pass, target, uniforms) {
    for (const k in uniforms) pass.material.uniforms[k].value = uniforms[k];
    this.engine.renderer.setRenderTarget(target);
    pass.render(this.engine.renderer);
    return target;
  }
  other(t) { return this.targets[t === this.targets[0] ? 1 : 0]; }

  /** A smoothed target cannot be drawn on without paying for the smoothing again, so its picture moves to a plain one first. */
  flat(t) { return t.samples ? this.draw(this.blend, this.other(t), { tA: t.texture, tB: t.texture, uKind: 4, uAmount: 0 }) : t; }
  mix(under, over, kind, amount) { return this.draw(this.blend, this.other(under), { tA: under.texture, tB: over.texture, uKind: kind, uAmount: amount }); }

  /** Shows an earlier moment. After a kick, Stutter repeats the last beat fragment, Rewind runs back and Freeze holds. */
  timeShift(input, dt, live) {
    const { renderer } = this.engine, k = Math.min(1, 1280 / Math.max(input.width, input.height)), w = Math.round(input.width * k), h = Math.round(input.height * k), first = !this.film;
    this.film ??= new THREE.WebGLArrayRenderTarget(w, h, DEPTH, { depthBuffer: false });
    if (first) { this.film.texture.minFilter = this.film.texture.magFilter = THREE.LinearFilter; }
    if (this.film.width !== w || this.film.height !== h) { this.film.setSize(w, h, DEPTH); this.have = 0; }
    const age = this.hitAge, piece = 0.07 + 0.13 * live.timeAmount, hold = 0.16 + 0.42 * live.timeAmount; let back = 0;
    if (live.time === 2 && age < hold) back = piece * (1 + Math.floor(age / piece));                                  // the same piece, again and again
    if (live.time === 3) back = age < hold * 0.6 ? 2 * age : Math.max(0, 1.2 * hold - (age - hold * 0.6) * 3);         // backwards, then a sprint to the present
    if (live.time === 4 && age < hold) back = age;
    this.since += dt;
    if (this.since >= 1 / 30 - 1e-4 || !this.have) {
      this.since = this.have ? Math.min(this.since - 1 / 30, 1 / 30) : 0;
      this.head = (this.head + 1) % DEPTH; this.have = Math.min(DEPTH, this.have + 1);
      this.keep.material.uniforms.tIn.value = input.texture;
      renderer.setRenderTarget(this.film, this.head);
      this.keep.render(renderer);
    }
    return this.draw(this.past, this.other(input), { tIn: input.texture, tPast: this.film.texture, uHead: this.head, uHave: this.have, uKind: live.time, uAmt: live.timeAmount, uBack: Math.min(back, (DEPTH - 2) / 30) });
  }

  /** Flashes that come with one instrument. They may only begin to rise three times a second. */
  flashBy(wanted, dt) {
    this.ownAge += dt;
    const up = wanted > this.asked + 1e-4;
    if (up && !this.goesUp && (this.mayRise = this.ownAge >= 0.36)) this.ownAge = 0;
    this.goesUp = up;
    this.asked = wanted;
    return (this.lit = up && this.mayRise ? wanted : Math.min(this.lit, wanted));
  }

  run(input, dt, live, hit) {
    this.hitAge = hit ? 0 : this.hitAge + dt;
    // Never more than three flashes a second, however fast the music is.
    if (hit && this.flashAge + dt >= 0.36) this.flashAge = 0; else this.flashAge += dt;
    this.angle += dt * live.spin * 1.2;
    if (!live.spin) this.angle *= Math.exp(-dt * 4);
    let t = input;
    if (live.time > 0 && live.timeAmount > 0) t = this.timeShift(t, dt, live); else this.have = 0;
    if (live.shake || live.punch || live.sway || live.buzz || live.split || live.flash) {
      const { own } = this.engine.motion, rest = (id) => Math.max(0, live[id] - own[id]);
      t = this.draw(this.moves, this.other(t), { tIn: t.texture, uShake: rest('shake'), uZoom: rest('punch'), uSway: live.sway, uBuzz: rest('buzz'), uSplit: rest('split'), uOwn: this.moves.material.uniforms.uOwn.value.set(own.shake, own.punch, own.buzz, own.split),
        uFlash: 0.8 * (rest('flash') * Math.exp(-this.flashAge * 9) * Math.min(1, live.reactivity) + this.flashBy(own.flash, dt)) });
    }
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
  startDissolve(seconds, picture, glow) { this.dissolve = this.dissolveLength = seconds; this.draw(this.blend, this.frozen, { tA: picture, tB: glow, uKind: 0, uAmount: 1 }); }
}
