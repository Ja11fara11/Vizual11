import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { audio, SPECTRUM, WAVE } from './audio.js';
import { live, modulate, resetModulation, values } from './params.js';
import { SCENE_INFO } from './scenes/index.js';
import { Effects } from './effects.js';
import { Picture } from './media.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { LogoFx } from './logofx.js';
import { TextLayer, emptyText } from './text.js';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
}));

/** Owns the renderer. Time only moves through render(dt), so the same inputs give the same frames. */
export class Engine {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const half = { type: THREE.HalfFloatType };
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { ...half, samples: 4 });
    this.picture = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });     // sRGB-encoded, what you see and export
    this.field = new THREE.WebGLRenderTarget(512, 512, { ...half, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 1, 0.55, 0.62);

    this.audioData = new Uint16Array(WAVE * 2);
    this.audioTexture = new THREE.DataTexture(this.audioData, WAVE, 2, THREE.RedFormat, THREE.HalfFloatType);
    this.audioTexture.minFilter = this.audioTexture.magFilter = THREE.LinearFilter;

    // Blurred alpha in two widths: its slope is the glass normal, its value a glow.
    this.fieldPass = pass({ tLogo: { value: null }, uZoom: { value: 1 }, uTaps: { value: 96 } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tLogo; uniform float uZoom; uniform int uTaps;
      float blur(float radius, float lod) {
        float sum = 0.0;
        for (int i = 0; i < uTaps; i++) {
          float r = sqrt((float(i) + 0.5) / float(uTaps)), a = float(i) * 2.39996;
          sum += textureLod(tLogo, vUv + radius * uZoom * r * vec2(cos(a), sin(a)), lod).a;
        }
        return sum / float(uTaps);
      }
      void main() { gl_FragColor = vec4(blur(0.018, 2.0), blur(0.11, 4.0), 0.0, 1.0); }`);

    this.gradePass = pass({ tHdr: { value: null }, uHue: { value: 0 }, uSeed: { value: 0 }, uAspect: { value: 1 }, uGain: { value: 1 }, uEdges: { value: 0.5 }, uFade: { value: 1 }, uStyle: { value: 0 } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tHdr; uniform float uHue, uSeed, uAspect, uGain, uEdges, uFade; uniform int uStyle;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      // How much of the picture shows while it fades in. Every style ends at exactly 0 and 1.
      vec3 faded(vec2 uv) {
        vec2 p = (uv - 0.5) * vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0)); float f = uFade, far = 0.5 * length(vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0))), show = f;
        if (uStyle == 6) { vec3 s = vec3(0.0); for (int i = 0; i < 40; i++) { float a = float(i) * 2.4, r = (1.0 - f) * 0.09 * sqrt(float(i) / 40.0); s += texture2D(tHdr, uv + r * vec2(cos(a) / uAspect, sin(a))).rgb; } return s / 40.0 * smoothstep(0.0, 0.6, f); }
        if (uStyle == 7) { float n = mix(6.0, 180.0, f * f); vec2 g = vec2(n * uAspect, n); return texture2D(tHdr, (floor(uv * g) + 0.5) / g).rgb * smoothstep(0.0, 0.4, f); }
        if (uStyle == 1) show = smoothstep(0.0, 0.12, f * (far + 0.12) - length(p));
        else if (uStyle == 2) { vec2 g = p * 7.0, i = floor(g); show = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 k = i + vec2(x, y); show = max(show, smoothstep(0.0, 0.25, max(0.0, f * 1.6 - 0.6 * hash(k)) * 1.6 - length(k + 0.5 - g))); } }
        else if (uStyle == 3) show = smoothstep(0.0, 0.05, f * (far + 0.30) - length(p) - 0.25 * noise(p * 6.0 + 3.0) + 0.0);
        else if (uStyle == 4) show = step(abs(uv.y - 0.5) * 2.0, f);
        else if (uStyle == 5) show = step(hash(floor(gl_FragCoord.xy / 2.0)) * 0.999, f - 0.0005);
        return texture2D(tHdr, uv).rgb * show;
      }
      void main() {
        vec3 c = max(uFade >= 1.0 ? texture2D(tHdr, vUv).rgb : uFade <= 0.0 ? vec3(0.0) : faded(vUv), 0.0) * uGain;
        if (uHue != 0.0) {
          const vec3 k = vec3(0.57735);
          c = max(c * cos(uHue) + cross(k, c) * sin(uHue) + k * dot(k, c) * (1.0 - cos(uHue)), 0.0);
        }
        // Leaves logo colours alone and rolls off only the highlights, desaturating towards white.
        float m = max(c.r, max(c.g, c.b));
        if (m > 0.8) { float t = 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.8)); c = mix(c * t / m, vec3(t), 0.35 * (1.0 - exp(-(m - 0.8) * 0.4))); }
        vec2 v = (vUv - 0.5) * vec2(min(uAspect, 1.0), min(1.0 / uAspect, 1.0));
        c *= 1.0 - 1.1 * uEdges * smoothstep(0.35, 0.85, length(v) * 1.2);
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        // One least-significant bit of noise stops dark gradients from banding in H.264.
        c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
        gl_FragColor = vec4(c, 1.0);
      }`);
    this.copyPass = pass({ tPicture: { value: this.picture.texture } },
      'varying vec2 vUv; uniform sampler2D tPicture; void main() { gl_FragColor = vec4(texture2D(tPicture, vUv).rgb, 1.0); }');

    this.palette = Array.from({ length: 5 }, () => new THREE.Color());
    this.background = new THREE.Color();
    this.shared = {     // uniforms every scene can use
      tLogo: { value: null }, tField: { value: this.field.texture }, tAudio: { value: this.audioTexture },
      uPal: { value: this.palette }, uBg: { value: this.background }, uRes: { value: new THREE.Vector2(4, 4) },
      uT: { value: 0 }, uKick: { value: 0 }, uBands: { value: new THREE.Vector4() }, uLevel: { value: 0 }, uPunch: { value: 0 },
      uIntensity: { value: 0 }, uScale: { value: 1 }, uRot: { value: 0 }, uSym: { value: 6 }, uCam: { value: 0 }, uWidth: { value: 0 },
      uShape: { value: 0.5 }, uDetail: { value: 0.5 }, uStep: { value: 0 }, uOpacity: { value: 1 }, uPos: { value: new THREE.Vector2() }, uMode: { value: 0 }, uRoom: { value: 1 },
    };
    this.ages = { value: new THREE.Vector4(9, 9, 9, 9) };                         // seconds since each of the last four kicks
    /** Parts of the saved project that are drawn: text, media, model, shader, logoClean. */
    this.extras = { text: emptyText() };
    this.photo = new Picture();
    this.swipe = { value: 1 };
    this.text = new TextLayer((m) => this.onProblem?.(m));
    this.effects = new Effects(this);
    this.logoFx = new LogoFx(this);
    this.scenes = [];         // built on first use
    this.reset();
  }

  setSize(w, h) {
    if (this.picture.width === w && this.picture.height === h) return;
    this.hdr.setSize(w, h);
    this.picture.setSize(w, h);
    this.bloom.setSize(w, h);
    this.shared.uRes.value.set(w, h);
    this.effects.setSize(w, h);
    this.each((s) => s.setSize?.(w, h));
  }

  setLogo(logo) {
    this.logo?.dispose();
    this.logo = logo;
    this.logoFx.setLogo(logo);
    this.showLogo(logo.texture, 1, 96);
    this.each((s) => s.setLogo?.(logo));
  }

  /** What the scenes take for the logo, how far that picture reaches, and its blurred copy. */
  showLogo(texture, room, taps) {
    const f = this.fieldPass.material.uniforms;
    this.shared.tLogo.value = f.tLogo.value = texture;
    this.shared.uRoom.value = room;
    f.uZoom.value = 1 / room; f.uTaps.value = taps;
    this.renderer.setRenderTarget(this.field);
    this.fieldPass.render(this.renderer);
    this.changed = room !== 1;
  }

  setPalette(hex) {
    hex.forEach((h, i) => this.palette[i].set(h));
    const darkest = this.palette.reduce((a, b) => (b.r + b.g + b.b < a.r + a.g + a.b ? b : a));
    this.background.copy(darkest).multiplyScalar(0.016 / Math.max(0.05, darkest.r + darkest.g + darkest.b));
  }

  /** A scene, ready to draw. The layer gets its own instance, so both can run the same one. */
  scene(index, slot = 'main') {
    const list = (this.scenes[slot === 'main' ? 0 : 1] ??= []), Make = SCENE_INFO[index].make;
    if (!list[index]) {
      const s = (list[index] = new Make(this)), { width, height } = this.picture;
      s.setSize?.(width, height);
      if (this.logo) s.setLogo?.(this.logo);
      s.setExtras?.(this.extras);
      s.reset?.();
    }
    return list[index];
  }
  each(fn) { for (const list of this.scenes) list?.forEach(fn); }

  setExtras(extras) {
    this.extras = extras;
    this.swipe.value = extras.media?.swipe ?? 1;
    this.each((s) => s.setExtras?.(extras));
  }

  /** Back to time zero, so that an offline render always starts the same way. */
  reset() {
    this.time = this.spin = this.frame = this.punch = this.hueTurn = this.hits = this.step = 0;
    resetModulation();
    this.ages.value.set(9, 9, 9, 9);
    this.text.reset();
    this.logoFx.reset();
    this.effects.reset();
    this.each((s) => s.reset?.());
  }

  render(dt, mods) {
    const hit = modulate(mods, dt, this.time), r = live.reactivity, u = this.shared;
    this.time += dt * live.speed;
    if (values.logoSpin || (mods.logoSpin?.source ?? 'off') !== 'off') this.spin += dt * live.logoSpin * 2;
    else {                                             // spinning was turned off: settle upright again
      this.spin -= Math.round(this.spin / (2 * Math.PI)) * 2 * Math.PI;
      this.spin *= Math.exp(-dt * 5);
    }
    // A sharper envelope than the user's release setting, for camera hits.
    this.punch = hit ? 1 : this.punch * Math.exp(-dt * 7);

    const react = (v) => Math.min(1.6, v * r);
    u.uT.value = this.time;
    u.uKick.value = react(audio.kick);
    u.uPunch.value = react(this.punch);
    u.uBands.value.set(...Array.from(audio.bands, react));
    u.uLevel.value = react(audio.rms);
    u.uWidth.value = audio.width;
    u.uIntensity.value = live.intensity;
    u.uScale.value = live.logoScale;
    u.uRot.value = THREE.MathUtils.degToRad(live.logoRotation) + this.spin;
    u.uSym.value = live.symmetry;
    u.uCam.value = live.camera;
    u.uShape.value = live.shape;
    u.uDetail.value = live.detail;
    u.uOpacity.value = live.logoOpacity;
    u.uPos.value.set(live.logoX, live.logoY).multiply(u.uRes.value).divideScalar(Math.min(u.uRes.value.x, u.uRes.value.y));
    const a = this.ages.value;
    a.addScalar(dt);
    if (hit) { this.hits++; a.set(0, a.x, a.y, a.z); }
    this.step += (this.hits - this.step) * (1 - Math.exp(-dt * 9));      // counts kicks, gliding between them
    u.uStep.value = this.step;
    for (let i = 0; i < WAVE; i++) {
      this.audioData[i] = THREE.DataUtils.toHalfFloat(audio.wave[i] * 2 - 1);
      const s = (i / (WAVE - 1)) * (SPECTRUM - 1), k = Math.min(SPECTRUM - 2, Math.floor(s));
      this.audioData[WAVE + i] = THREE.DataUtils.toHalfFloat(react(audio.spectrum[k] + (audio.spectrum[k + 1] - audio.spectrum[k]) * (s - k)));
    }
    this.audioTexture.needsUpdate = true;

    const context = { dt, hit, time: this.time, u, picture: null }, fx = this.effects, info = SCENE_INFO[live.scene];
    // A logo nobody sees is not worth changing.
    const hidden = live.logoOpacity <= 0 && live.scene === 4 && this.photo.texture, short = Math.min(this.picture.width, this.picture.height);
    const mark = hidden ? null : this.logoFx.run(dt, hit, { material: live.logoMaterial, motion: live.logoMotion, madeAmount: live.logoMaterialAmount, movedAmount: live.logoMotionAmount, grain: live.logoGrain }, short < 200 ? 512 : short <= 800 ? 1024 : short <= 1500 ? 1536 : 2048);
    if (mark) this.showLogo(mark.texture, mark.room, 32); else if (this.changed) this.showLogo(this.logo.texture, 1, 96);
    const effectOf = (mode) => ({ first: Math.min(live.picture || mode, PHOTO_MODES.length) - 1, second: live.picture2 > 1 ? Math.min(live.picture2, PHOTO_MODES.length) - 1 : 0, amount: live.picture2Amount });
    context.picture = effectOf(live.mode);
    u.uMode.value = Math.min(live.mode, info.modes?.length ?? 1) - 1;
    // The tunnel's logo is solid geometry, which cannot melt. While an effect is on, the flat one stands in for it.
    const stand = mark && live.scene === 1, seen = u.uOpacity.value;
    if (stand) u.uOpacity.value = 0;
    this.scene(live.scene).render(this.renderer, this.hdr, context);
    u.uOpacity.value = seen;
    let out = this.hdr;

    let logoShown = !info.make.overlay && !stand;
    if (live.layer > 0 && live.layerOpacity > 0) {
      const second = SCENE_INFO[live.layer - 1];
      u.uMode.value = Math.min(live.layerMode, second.modes?.length ?? 1) - 1;
      if (live.scene === 4) context.picture = { first: Math.min(live.layerMode, PHOTO_MODES.length) - 1, second: 0, amount: 0 };       // two pictures: this one keeps to its own mode
      else context.picture = effectOf(live.layerMode);
      u.uRes.value.set(fx.layer.width, fx.layer.height);
      this.scene(live.layer - 1, 'layer').render(this.renderer, fx.layer, context);
      u.uRes.value.set(this.picture.width, this.picture.height);
      out = fx.mix(out, fx.layer, live.layerBlend, live.layerOpacity);
    }

    const { text } = this.extras, words = this.text.update(dt, hit, text, live.textLine, this.palette) && live.textOpacity > 0;
    const drawLogo = () => { if (!logoShown && live.logoOpacity > 0) { if (live.logoBlend) out = fx.draw(fx.logoMix, fx.other(out), { tIn: out.texture, uKind: live.logoBlend }); else fx.draw(fx.logo, out, { uShadow: live.logoShadow }); } logoShown = true; };
    const drawText = () => fx.draw(fx.words, out, { tText: this.text.texture, uAlpha: live.textOpacity, uSize: live.textSize * (1 + 0.04 * u.uKick.value), uAt: fx.words.material.uniforms.uAt.value.set(live.textX, live.textY) });
    if (this.extras.logoClean === false) drawLogo();         // through the effects, or on top of them
    if (words && !text.clean) drawText();
    out = fx.run(out, dt, live, hit);
    drawLogo();

    if (fx.dissolve > 0) {
      fx.dissolve = Math.max(0, fx.dissolve - dt);
      const k = 1 - fx.dissolve / fx.dissolveLength;
      out = fx.mix(out, fx.frozen, 4, 1 - k * k * (3 - 2 * k));
    }
    if (words && text.clean) drawText();
    this.out = out;

    if (live.bloom > 0.001) {
      // White gives bloom far more light than any colour does, so white logos get less of it.
      this.bloom.strength = live.bloom * (1 - 0.6 * this.logo.lightness ** 2) * (0.55 + 0.5 * u.uKick.value);
      this.bloom.render(this.renderer, null, out, dt, false);
    }
    this.hueTurn += dt * live.hueDrift * 0.6;
    if (!live.hueDrift) this.hueTurn = 0;
    const g = this.gradePass.material.uniforms;
    g.tHdr.value = out.texture;
    g.uHue.value = THREE.MathUtils.degToRad(live.hue) + this.hueTurn;
    g.uSeed.value = this.frame++ % 1024;
    g.uAspect.value = this.picture.width / this.picture.height;
    g.uGain.value = live.brightness;
    g.uEdges.value = live.vignette;
    g.uFade.value = live.fade;
    g.uStyle.value = live.fadeStyle;
    this.renderer.setRenderTarget(this.picture);
    this.gradePass.render(this.renderer);
  }

  /** The next change of scene glides instead of cutting. */
  dissolve(seconds) { if (this.out) this.effects.startDissolve(seconds, this.out); }

  /** Shows the last picture, letterboxed if the shapes differ. */
  present(width, height) {
    const r = this.renderer, k = Math.min(width / this.picture.width, height / this.picture.height);
    const w = Math.round(this.picture.width * k), h = Math.round(this.picture.height * k);
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 1);
    r.setViewport(0, 0, width, height);
    r.clear();
    r.setViewport((width - w) >> 1, (height - h) >> 1, w, h);
    this.copyPass.render(r);
  }
}
