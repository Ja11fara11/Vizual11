import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { audio, SPECTRUM, WAVE } from './audio.js';
import { MOVES, Motion, isMoving, values } from './params.js';
import { SCENE_INFO } from './scenes/index.js';
import { Effects } from './effects.js';
import { Picture } from './media.js';
import { PHOTO_MODES } from './scenes/photo.js';
import { LogoFx } from './logofx.js';
import { Marks } from './marks.js';
import { TextLayer, emptyText } from './text.js';
import { FlashGuard, luma, measure } from './flash.js';
import { cover } from './capture.js';
import { FILTERS, GRADE, GRAIN } from './finish.js';
import { WRAPS } from './wording.js';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
}));
const half = { type: THREE.HalfFloatType, depthBuffer: false };
/** Which programs a look runs on: these as they are, and the rest by whether they are used at all. */
const PICKS = ['scene', 'mode', 'layer', 'layerMode', 'picture', 'picture2', 'logoMaterial', 'logoMotion', 'logoBlend', 'time', 'symmetry', 'whole', 'transition', 'textStyle', 'textWrap'];
const DUOTONE = FILTERS.indexOf('Duotone');
const WARPS = ['mirror', 'twist', 'slice', 'chaos', 'lens', 'spin'];
const AMOUNTS = [...MOVES, ...WARPS, 'layerOpacity', 'picture2Amount', 'logoMaterialAmount', 'logoMotionAmount', 'timeAmount', 'trails', 'wholeAmount'];

/** three's bloom without its last step: the final pass adds the light itself, which saves a draw over the whole picture. */
class Glow extends UnrealBloomPass {
  render(renderer, input) {
    this.quad ??= new FullScreenQuad(null);
    const draw = (material, target, uniforms) => {
      for (const k in uniforms) material.uniforms[k].value = uniforms[k];
      this.quad.material = material; renderer.setRenderTarget(target); this.quad.render(renderer);
      return target.texture;
    };
    const { renderTargetsHorizontal: across, renderTargetsVertical: down } = this;
    let texture = draw(this.materialHighPassFilter, this.renderTargetBright, { tDiffuse: input.texture });
    this.separableBlurMaterials.forEach((blur, i) => {
      texture = draw(blur, across[i], { colorTexture: texture, direction: UnrealBloomPass.BlurDirectionX });
      texture = draw(blur, down[i], { colorTexture: texture, direction: UnrealBloomPass.BlurDirectionY });
    });
    return draw(this.compositeMaterial, across[0], { bloomStrength: this.strength, bloomRadius: this.radius });
  }
}

/** Draws the picture. Time only moves through render(dt), so the same inputs give the same frames.
    A second engine can share the first one's graphics, for small pictures of other looks. */
export class Engine {
  constructor(canvas, parent = null) {
    this.renderer = parent?.renderer ?? new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    // After the graphics driver was restarted Three.js brings back everything but what was drawn once and kept.
    if (!parent) canvas.addEventListener('webglcontextrestored', () => { this.roomTexture = null; });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.parent = parent;
    this.values = parent ? { ...values } : values;
    this.motion = new Motion();
    this.audio = audio;

    this.hdr = new THREE.WebGLRenderTarget(4, 4, half);
    this.picture = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });     // sRGB-encoded, what you see and export
    this.last = parent ? null : this.picture.clone();                               // the one before, for the flash guard
    this.field = new THREE.WebGLRenderTarget(512, 512, half);
    this.bloom = new Glow(new THREE.Vector2(4, 4), 1, 0.55, 0.62);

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

    this.dark = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.dark.needsUpdate = true;
    const finish = { tHdr: { value: null }, tGlow: { value: this.dark }, uHue: { value: 0 }, uSeed: { value: 0 }, uAspect: { value: 1 }, uGain: { value: 1 }, uEdges: { value: 0.5 }, uFade: { value: 1 }, uStyle: { value: 0 }, uGrain: { value: 1 },
      uGraded: { value: false }, uFilter: { value: 0 }, uMix: { value: 1 }, uSat: { value: 1 }, uContrast: { value: 1 }, uWarm: { value: 0 }, uInks: { value: [0, 1, 2].map(() => new THREE.Vector3()) }, uClear: { value: false }, uFilm: { value: 0 }, uReel: { value: 0 }, uCoarse: { value: 1 } }, grade = /* glsl */`
      varying vec2 vUv; uniform sampler2D tHdr, tGlow; uniform float uHue, uSeed, uAspect, uGain, uEdges, uFade, uGrain; uniform int uStyle; uniform bool uGraded;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      // A strong glow is held back, so a bright logo keeps its colour and its gaps on the beat.
      vec3 pic(vec2 uv) { vec3 g = texture2D(tGlow, uv).rgb; return texture2D(tHdr, uv).rgb + g / (1.0 + 1.6 * max(g.r, max(g.g, g.b))); }
      ${GRADE}
      // How much of the picture shows while it fades in. Every style ends at exactly 0 and 1. With a filter that waits until the filter is done, because black has to stay black.
      float seen = 1.0;
      vec3 shown(vec3 c, float k) { if (uGraded) { seen = k; return c; } return c * k; }
      vec3 faded(vec2 uv) {
        vec2 p = (uv - 0.5) * vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0)); float f = uFade, far = 0.5 * length(vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0))), show = f;
        if (uStyle == 6) { vec3 s = vec3(0.0); for (int i = 0; i < 40; i++) { float a = float(i) * 2.4, r = (1.0 - f) * 0.09 * sqrt(float(i) / 40.0); s += pic(uv + r * vec2(cos(a) / uAspect, sin(a))); } return shown(s / 40.0, smoothstep(0.0, 0.6, f)); }
        if (uStyle == 7) { float n = mix(6.0, 180.0, f * f); vec2 g = vec2(n * uAspect, n); return shown(pic((floor(uv * g) + 0.5) / g), smoothstep(0.0, 0.4, f)); }
        if (uStyle == 1) show = smoothstep(0.0, 0.12, f * (far + 0.12) - length(p));
        else if (uStyle == 2) { vec2 g = p * 7.0, i = floor(g); show = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 k = i + vec2(x, y); show = max(show, smoothstep(0.0, 0.25, max(0.0, f * 1.6 - 0.6 * hash(k)) * 1.6 - length(k + 0.5 - g))); } }
        else if (uStyle == 3) show = smoothstep(0.0, 0.05, f * (far + 0.30) - length(p) - 0.25 * noise(p * 6.0 + 3.0) + 0.0);
        else if (uStyle == 4) show = step(abs(uv.y - 0.5) * 2.0, f);
        #ifdef MEASURE
        else if (uStyle == 5) show = f;
        #else
        else if (uStyle == 5) show = step(hash(floor(gl_FragCoord.xy / 2.0)) * 0.999, f - 0.0005);
        #endif
        return shown(pic(uv), show);
      }
      vec3 finished(vec2 uv) {
        vec3 c = max(uFade >= 1.0 ? pic(uv) : uFade <= 0.0 ? vec3(0.0) : faded(uv), 0.0) * uGain;
        if (uHue != 0.0) {
          const vec3 k = vec3(0.57735);
          c = max(c * cos(uHue) + cross(k, c) * sin(uHue) + k * dot(k, c) * (1.0 - cos(uHue)), 0.0);
        }
        // Leaves logo colours alone and rolls off only the highlights, desaturating towards white.
        float m = max(c.r, max(c.g, c.b));
        if (m > 0.8) { float t = 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.8)); c = mix(c * t / m, vec3(t), 0.35 * (1.0 - exp(-(m - 0.8) * 0.4))); }
        if (uGraded) c = uFade <= 0.0 ? vec3(0.0) : graded(c) * seen;
        vec2 v = (uv - 0.5) * vec2(min(uAspect, 1.0), min(1.0 / uAspect, 1.0));
        return c * (1.0 - 1.1 * uEdges * smoothstep(0.35, 0.85, length(v) * 1.2));
      }
      #ifdef MEASURE
      ${measure('vec3 c = min(finished(uv), 1.0);')}
      #else
      ${luma}
      ${GRAIN}
      uniform sampler2D tGuard, tLast;
      void main() {
        vec3 c = finished(vUv); vec2 kept = texture2D(tGuard, vUv).rg;          // by the flash guard: of the last picture, and of too much red
        c = mix(c, vec3(luma(c)), 0.5 * kept.y);
        if (kept.x > 0.0) { vec3 o = texture2D(tLast, vUv).rgb; c = mix(c, mix(o / 12.92, pow((o + 0.055) / 1.055, vec3(2.4)), step(0.04045, o)), kept.x); }
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        if (uFilm > 0.0) c = grained(c, gl_FragCoord.xy, 1.0 - kept.x);          // what was held back has its grain already
        // One least-significant bit of noise stops dark gradients from banding in H.264.
        c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0 * uGrain;
        gl_FragColor = vec4(c, 1.0);
      }
      #endif`;
    this.free = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);          // nothing held back
    this.free.needsUpdate = true;
    this.gradePass = pass({ ...finish, tGuard: { value: this.free }, tLast: { value: this.dark } }, grade);
    this.copyPass = pass({ tPicture: { value: null }, uClear: { value: false } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tPicture; uniform bool uClear;
      ${cover}
      void main() {
        vec3 c = texture2D(tPicture, vUv).rgb; vec2 g = floor(gl_FragCoord.xy / 10.0);
        if (uClear) c += (1.0 - cover(c)) * mix(0.15, 0.21, mod(g.x + g.y, 2.0));          // what will be see-through
        gl_FragColor = vec4(c, 1.0);
      }`);

    this.palette = Array.from({ length: 5 }, () => new THREE.Color());
    this.background = new THREE.Color();
    this.ground = new THREE.Color();
    /** An overlay lies on other videos: its ground is black, which becomes see-through. `bare` leaves out the scene as well. */
    this.overlay = this.bare = false;
    /** The finest noise, against stripes in dark gradients. Files that keep every pixel as it is grow huge with it. */
    this.grain = true;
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
    this.photo = parent?.photo ?? new Picture();
    this.swipe = { value: 1 };
    this.text = new TextLayer(this);
    this.effects = new Effects(this);
    this.logoFx = new LogoFx(this);
    this.marks = new Marks(this);
    this.guard = parent ? null : new FlashGuard(this);
    if (this.guard) this.measurePass = pass({ ...finish, uCells: this.guard.shared.uCells, uTaps: this.guard.shared.uTaps }, `#define MEASURE\n${grade}`);
    this.scenes = [];         // built on first use
    this.reset();
  }

  setSize(w, h) {
    if (this.picture.width === w && this.picture.height === h) return;
    this.hdr.setSize(w, h);
    this.solid?.setSize(w, h);
    this.picture.setSize(w, h);
    this.last?.setSize(w, h);
    this.guard?.reset();            // the last picture is gone
    this.bloom.setSize(w, h);
    this.shared.uRes.value.set(w, h);
    this.effects.setSize(w, h);
    this.each((s) => s.setSize?.(w, h));
  }

  setLogo(logo) {
    if (!this.parent) this.logo?.dispose();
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

  setPalette(hex) { this.colours = hex; if (!this.before) this.paint(); }
  paint() {
    this.colours.forEach((h, i) => this.palette[i].set(h));
    this.colours = null;
    const darkest = this.palette.reduce((a, b) => (b.r + b.g + b.b < a.r + a.g + a.b ? b : a));
    this.ground.copy(darkest).multiplyScalar(0.016 / Math.max(0.05, darkest.r + darkest.g + darkest.b));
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
  /** A softly lit room for solid things to reflect. Made once, for every scene that needs it. They ask at every frame, since it can be made anew. */
  get room() {
    if (this.parent) return this.parent.room;
    if (!this.roomTexture) { const maker = new THREE.PMREMGenerator(this.renderer); this.roomTexture = maker.fromScene(this.lamps ?? new RoomEnvironment(), 0.04).texture; maker.dispose(); }
    return this.roomTexture;
  }
  /** Gets the slowest things ready before anyone asks for them. */
  async warmUp() {
    await this.prepare({ ...this.values, shake: 1, mirror: 1, time: 1, timeAmount: 1, trails: 1 });
    await this.build((this.lamps = new RoomEnvironment()));
    this.room;
    this.lamps = null;
  }

  /** Has the graphics driver build one program in the background. */
  build(object, camera = (this.eye ??= new THREE.Camera())) {
    const { renderer } = this, before = renderer.getRenderTarget();
    this.sheet ??= new THREE.PlaneGeometry(2, 2).deleteAttribute('normal');       // with normals it would count as another program, and be built twice
    renderer.setRenderTarget(this.hdr);                                            // the program depends on where it draws
    const done = renderer.compileAsync(object.isMaterial ? new THREE.Mesh(this.sheet, object) : object, camera);
    renderer.setRenderTarget(before);
    return done;
  }
  /** What a look still needs, built in the background: null if it can be shown at once, or a promise that resolves when it can. */
  prepare(p, mods = {}) {
    const passes = [], jobs = [], built = (this.built ??= new Set()), { effects: fx } = this, on = (id) => p[id] || isMoving(mods[id]);
    const effect = (mode) => [Math.min(p.picture || mode, PHOTO_MODES.length) - 1, p.picture2 > 1 && on('picture2Amount') ? Math.min(p.picture2, PHOTO_MODES.length) - 1 : 0];
    for (const [index, mode, slot] of [[p.scene, p.mode, 'main'], p.layer > 0 && on('layerOpacity') && [p.layer - 1, p.layerMode, 'layer']].filter(Boolean)) {
      const s = this.scene(index, slot);
      s.prepare?.(p);
      const own = Math.min(mode, SCENE_INFO[index].modes?.length ?? 1) - 1;
      if (index === 4) { const [first, second] = effect(mode); passes.push(...s.needs(0, first), ...(second ? s.needs(1, second) : [])); } else if (s.pass?.call) passes.push(s.pass(own));
      for (const part of Object.values(s)) if (part instanceof FullScreenQuad) passes.push(part);
      if (s.scene?.isScene && !built.has(s.scene)) { built.add(s.scene); jobs.push(this.build(s.scene, s.camera)); }
    }
    if (p.logoMaterial && on('logoMaterialAmount')) passes.push(this.logoFx.pass('material', p.logoMaterial));
    if (p.logoMotion && on('logoMotionAmount')) passes.push(this.logoFx.pass('motion', p.logoMotion));
    if (MOVES.some(on) || p.energy > 0.5 || isMoving(mods.energy)) passes.push(fx.moves);
    if (WARPS.some(on) || p.tiles > 1 || isMoving(mods.tiles)) passes.push(fx.warp);
    if (p.time && on('timeAmount')) passes.push(fx.keep, fx.past);
    if (on('trails')) passes.push(fx.smear);
    if (p.whole && on('wholeAmount')) passes.push(...fx.needsOver(p.whole));
    if (p.transition) passes.push(fx.cross);
    if ((p.textStyle || p.textWrap) && this.extras.text?.lines) passes.push(fx.styled);
    passes.push(fx.blend, p.logoBlend ? fx.logoMix : fx.logo);
    for (const { material } of passes) if (material && !built.has(material)) { built.add(material); jobs.push(this.build(material)); }
    return jobs.length ? Promise.all(jobs) : null;
  }

  /** What to draw now: the look as it is set, or the one before it for as long as the graphics driver still builds the new one.
      So the picture never stops. An offline render (`exact`) waits instead. */
  current(mods) {
    const { values } = this, key = PICKS.map((id) => values[id]).join() + AMOUNTS.map((id) => (values[id] || isMoving(mods[id]) ? 1 : 0)).join('') + (values.tiles > 1) + (values.energy > 0.5);
    if (key !== this.key) {
      this.key = key;
      const job = this.exact || !this.before ? null : this.prepare(values, mods), turn = (this.turn = {});
      this.waiting = !!job;
      if (job) Promise.race([job, new Promise((ok) => { setTimeout(ok, 6000); })]).then(() => { if (turn === this.turn) this.waiting = false; });
    }
    if (this.waiting && !this.exact) return this.before;
    if (this.colours) this.paint();
    if (this.wish < 0) this.effects.dissolve = this.wish = 0;
    if (this.wish) {
      const { dry } = this.effects;
      if (this.out && values.transition && dry && this.glow !== this.dark) this.glow = this.bloom.render(this.renderer, dry);          // the glow of words that stand still must not travel along
      if (this.out) this.effects.startDissolve(this.wish, this.out.texture, this.glow, values.transition, this.led);
      this.wish = 0;
    }
    this.before ??= { values: {} };
    Object.assign(this.before.values, values);
    this.before.mods = mods;
    return this.before;
  }

  /** Where a scene draws. Only solid geometry has edges to smooth, and smoothing is the most expensive thing on integrated graphics. */
  canvasFor(info, plain, owner, name) {
    if (!info.make.solid) return plain;
    const t = (owner[name] ??= new THREE.WebGLRenderTarget(plain.width, plain.height, { type: THREE.HalfFloatType, samples: 4 }));
    if (t.width !== plain.width || t.height !== plain.height) t.setSize(plain.width, plain.height);
    return t;
  }
  each(fn) { for (const list of this.scenes) list?.forEach(fn); }

  setExtras(extras) {
    this.extras = extras;
    this.swipe.value = extras.media?.swipe ?? 1;
    this.each((s) => s.setExtras?.(extras));
  }

  /** Back to time zero, so that an offline render always starts the same way. */
  reset() {
    this.time = this.spin = this.frame = this.punch = this.hueTurn = this.hits = this.step = this.wish = this.reel = 0;
    this.along = undefined;
    this.motion.reset();
    this.ages.value.set(9, 9, 9, 9);
    this.text.reset();
    this.logoFx.reset();
    this.effects.reset();
    this.guard?.reset();
    this.each((s) => s.reset?.());
  }

  render(dt, next) {
    const { audio } = this, { live } = this.motion, { values: base, mods } = this.current(next), hit = this.motion.run(mods, dt, base, audio, this.extras.knobs), r = live.reactivity, u = this.shared;
    if (this.bare && live.logoOpacity <= 0 && !this.extras.text?.lines?.trim()) live.logoOpacity = 1;          // or there would be nothing at all
    this.time += dt * live.speed;
    if (base.logoSpin || isMoving(mods.logoSpin)) this.spin += dt * live.logoSpin * 2;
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
    const sharp = Math.min(2048, Math.max(512, Math.ceil((short * 1.15 * Math.max(0.6, base.logoScale)) / 256) * 256));        // as many pixels as the logo covers
    const mark = hidden ? null : this.logoFx.run(dt, hit, { material: live.logoMaterial, motion: live.logoMotion, madeAmount: live.logoMaterialAmount, movedAmount: live.logoMotionAmount, grain: live.logoGrain }, sharp);
    if (mark) this.showLogo(mark.texture, mark.room, 32); else if (this.changed) this.showLogo(this.logo.texture, 1, 96);
    const effectOf = (mode) => ({ first: Math.min(live.picture || mode, PHOTO_MODES.length) - 1, second: live.picture2 > 1 ? Math.min(live.picture2, PHOTO_MODES.length) - 1 : 0, amount: live.picture2Amount });
    context.picture = effectOf(live.mode);
    u.uMode.value = Math.min(live.mode, info.modes?.length ?? 1) - 1;
    // The tunnel's logo is solid geometry, which cannot melt. While an effect is on, the flat one stands in for it.
    const stand = mark && live.scene === 1, seen = u.uOpacity.value;
    if (stand) u.uOpacity.value = 0;
    this.background.copy(this.ground).multiplyScalar(this.overlay ? 0 : 1);
    let out = this.bare ? this.empty(this.hdr) : this.canvasFor(info, this.hdr, this, 'solid');
    if (!this.bare) this.scene(live.scene).render(this.renderer, out, context);
    u.uOpacity.value = seen;

    let logoShown = !info.make.overlay && !stand && !this.bare;
    if (live.layer > 0 && live.layerOpacity > 0 && !this.bare) {
      const second = SCENE_INFO[live.layer - 1];
      u.uMode.value = Math.min(live.layerMode, second.modes?.length ?? 1) - 1;
      if (live.scene === 4) context.picture = { first: Math.min(live.layerMode, PHOTO_MODES.length) - 1, second: 0, amount: 0 };       // two pictures: this one keeps to its own mode
      else context.picture = effectOf(live.layerMode);
      u.uRes.value.set(fx.layer.width, fx.layer.height);
      const over = this.canvasFor(second, fx.layer, fx, 'layerSolid');
      this.scene(live.layer - 1, 'layer').render(this.renderer, over, context);
      u.uRes.value.set(this.picture.width, this.picture.height);
      out = fx.mix(out, over, live.layerBlend, live.layerOpacity);
    }

    const { text } = this.extras, words = this.text.update(dt, hit, text, live.textLine, this.palette, { style: live.textStyle, most: Math.min(live.textWrap, WRAPS.length - 1) + 1, size: live.textSize }) && live.textOpacity > 0;
    const drawLogo = () => { if (!logoShown && live.logoOpacity > 0) { if (live.logoBlend) out = fx.draw(fx.logoMix, fx.other(out), { tIn: out.texture, uKind: live.logoBlend }); else fx.draw(fx.logo, out = fx.flat(out), { uShadow: live.logoShadow }); } logoShown = true; };
    const drawText = () => fx.draw(this.text.plain ? fx.words : fx.styled, out = fx.flat(out), { tText: this.text.texture, uAlpha: live.textOpacity, uSize: live.textSize * (1 + 0.04 * u.uKick.value), uTurn: THREE.MathUtils.degToRad(live.textRotation), uAt: fx.words.material.uniforms.uAt.value.set(live.textX, live.textY), ...this.text.look });
    if (this.extras.logoClean === false) drawLogo();         // through the effects, or on top of them
    out = this.marks.draw(out, false);
    if (words && !text.clean) drawText();
    out = fx.run(out, dt, live, hit);
    drawLogo();
    if (live.whole && live.wholeAmount > 0) out = fx.runOver(out, live.whole, live.wholeAmount, dt);          // what has to be read stays above it
    // A transition moves the pictures, and what lies above them stands still. So it has to know the last picture without that.
    const moves = live.transition > 0, above = moves && (words || this.extras.marks?.length);
    if (moves) out = fx.pass(out, dt, this.along);
    if (above) fx.keepDry(out); else fx.dry = null;                            // one from earlier would bring back a look that is long gone
    out = this.marks.draw(out, true);
    if (!moves) out = fx.pass(out, dt, this.along);
    // White gives bloom far more light than any colour does, so white logos get less of it.
    const shine = () => { this.bloom.strength = live.bloom * (1 - 0.6 * this.logo.lightness ** 2) * (0.55 + 0.5 * u.uKick.value); this.glow = live.bloom > 0.001 ? this.bloom.render(this.renderer, out) : this.dark; };
    // Words that were given a shadow, an outline or a box have to be read above all, and their own glow would lie over just that.
    const crisp = words && text.clean && this.text.sharp;
    if (crisp) shine();
    if (words && text.clean) drawText();
    this.out = out;
    if (!crisp) shine();
    this.hueTurn += dt * live.hueDrift * 0.6;
    if (!live.hueDrift) this.hueTurn = 0;
    const g = this.gradePass.material.uniforms;
    g.tHdr.value = out.texture;
    g.tGlow.value = this.glow;
    g.uHue.value = THREE.MathUtils.degToRad(live.hue) + this.hueTurn;
    g.uSeed.value = this.frame++ % 1024;
    g.uGrain.value = this.grain ? 1 : 0;
    g.uAspect.value = this.picture.width / this.picture.height;
    g.uGain.value = live.brightness;
    g.uEdges.value = live.vignette;
    g.uFade.value = this.poster ? 1 : live.fade;
    g.uStyle.value = live.fadeStyle;
    const filter = live.filter < FILTERS.length && live.filterAmount > 0 ? live.filter : 0;          // a later version may have more of them
    g.uGraded.value = filter > 0 || live.saturation !== 1 || live.contrast !== 1 || live.warmth !== 0;
    g.uFilter.value = filter; g.uMix.value = live.filterAmount; g.uSat.value = live.saturation; g.uContrast.value = live.contrast; g.uWarm.value = live.warmth; g.uClear.value = this.overlay;
    if (filter === DUOTONE) this.inks(g.uInks.value);
    // Film has 24 pictures a second, whatever the video has, and its grain belongs to the frame: a second render repeats it.
    const size = short / 1080;
    this.reel += dt;
    g.uReel.value = Math.floor(this.reel * 24 + 1e-3) % 1024; g.uCoarse.value = Math.max(1, size); g.uFilm.value = live.filmGrain * Math.min(1, 0.35 + 0.65 * size);
    const { guard } = this, watched = guard && (base.flashGuard > 0 || this.exact || this.watching);       // a video is always looked at, even if nothing is held back
    if (watched) guard.before(dt, base.flashGuard > 0, hit, (target) => { this.renderer.setRenderTarget(target); this.measurePass.render(this.renderer); });
    g.tGuard.value = watched ? guard.texture : this.free;
    if (watched && base.flashGuard > 0) { [this.picture, this.last] = [this.last, this.picture]; g.tLast.value = this.last.texture; }
    this.renderer.setRenderTarget(this.picture);
    this.gradePass.render(this.renderer);
    if (watched) guard.after(dt);
  }

  /** Three inks for Duotone: the darkest, the middle and the lightest colour of the palette, far enough apart to tell things from each other. */
  inks(out) {
    const light = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], all = this.palette.map((c) => c.clone().convertLinearToSRGB().toArray()).sort((a, b) => light(a) - light(b));
    const dark = all[0].map((v) => v * Math.min(1, 0.11 / Math.max(0.001, light(all[0])))), k = Math.max(0, (0.86 - light(all[4])) / Math.max(0.001, 1 - light(all[4]))), bright = all[4].map((v) => v + (1 - v) * k);
    const vivid = all.slice(1, 4).sort((a, b) => Math.max(...b) - Math.min(...b) - Math.max(...a) + Math.min(...a))[0], lift = Math.min(1.6, Math.max(0.5, 0.42 / Math.max(0.05, light(vivid)))), middle = vivid.map((v) => Math.min(1, v * lift));
    [dark, middle, bright].forEach((c, i) => out[i].set(...c));
  }

  /** Draws one picture as things are set now, without time passing and without showing it: what a transition comes from, when somebody jumps into the middle of it. */
  glimpse(mods) {
    if (!this.exact && this.prepare(this.values, mods)) return;              // not ready yet, and the picture must not stop for it
    const { guard, exact, last } = this;
    this.guard = null; this.exact = true;
    this.wish = this.effects.dissolve = 0;
    this.effects.fresh = true;
    this.render(0, mods);
    Object.assign(this, { guard, exact, last });
  }

  empty(target) { const r = this.renderer; r.setRenderTarget(target); r.setClearColor(0x000000, 1); r.clear(); return target; }

  /** The next change of scene glides instead of cutting. Where a song leads, `along` says how far it is into the part, so that every moment of the song always looks the same.
      Without any seconds it cuts, and ends what is still running. */
  dissolve(seconds, bySong = false) { this.wish = seconds || -1; this.led = bySong; }

  /** Shows the last picture, letterboxed if the shapes differ. */
  present(width, height) {
    const r = this.renderer, k = Math.min(width / this.picture.width, height / this.picture.height);
    const w = Math.round(this.picture.width * k), h = Math.round(this.picture.height * k);
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 1);
    r.setViewport(0, 0, width, height);
    r.clear();
    r.setViewport((width - w) >> 1, (height - h) >> 1, w, h);
    this.copyPass.material.uniforms.uClear.value = this.overlay; this.copyPass.material.uniforms.tPicture.value = this.picture.texture;
    this.copyPass.render(r);
  }
}
