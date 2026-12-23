import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { audio, SPECTRUM, WAVE } from './audio.js';
import { live, modulate, resetModulation, values } from './params.js';
import { Kaleidoscope } from './scenes/kaleidoscope.js';
import { Tunnel } from './scenes/tunnel.js';
import { Glitch } from './scenes/glitch.js';
import { Emblem } from './scenes/emblem.js';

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
    this.fieldPass = pass({ tLogo: { value: null } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tLogo;
      float blur(float radius, float lod) {
        float sum = 0.0;
        for (int i = 0; i < 96; i++) {
          float r = sqrt((float(i) + 0.5) / 96.0), a = float(i) * 2.39996;
          sum += textureLod(tLogo, vUv + radius * r * vec2(cos(a), sin(a)), lod).a;
        }
        return sum / 96.0;
      }
      void main() { gl_FragColor = vec4(blur(0.018, 2.0), blur(0.11, 4.0), 0.0, 1.0); }`);

    this.gradePass = pass({ tHdr: { value: null }, uHue: { value: 0 }, uSeed: { value: 0 }, uAspect: { value: 1 } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tHdr; uniform float uHue, uSeed, uAspect;
      void main() {
        vec3 c = max(texture2D(tHdr, vUv).rgb, 0.0);
        if (uHue != 0.0) {
          const vec3 k = vec3(0.57735);
          c = max(c * cos(uHue) + cross(k, c) * sin(uHue) + k * dot(k, c) * (1.0 - cos(uHue)), 0.0);
        }
        // Leaves logo colours alone and rolls off only the highlights, desaturating towards white.
        float m = max(c.r, max(c.g, c.b));
        if (m > 0.8) { float t = 0.8 + 0.2 * (1.0 - exp(-(m - 0.8) / 0.8)); c = mix(c * t / m, vec3(t), 0.35 * (1.0 - exp(-(m - 0.8) * 0.4))); }
        vec2 v = (vUv - 0.5) * vec2(min(uAspect, 1.0), min(1.0 / uAspect, 1.0));
        c *= 1.0 - 0.55 * smoothstep(0.35, 0.85, length(v) * 1.2);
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
    };
    this.scenes = [Kaleidoscope, Tunnel, Glitch, Emblem].map((S) => new S(this));
    this.reset();
  }

  setSize(w, h) {
    if (this.picture.width === w && this.picture.height === h) return;
    this.hdr.setSize(w, h);
    this.picture.setSize(w, h);
    this.bloom.setSize(w, h);
    this.shared.uRes.value.set(w, h);
    for (const s of this.scenes) s.setSize?.(w, h);
  }

  setLogo(logo) {
    this.logo?.dispose();
    this.logo = logo;
    this.shared.tLogo.value = this.fieldPass.material.uniforms.tLogo.value = logo.texture;
    this.renderer.setRenderTarget(this.field);
    this.fieldPass.render(this.renderer);
    for (const s of this.scenes) s.setLogo?.(logo);
  }

  setPalette(hex) {
    hex.forEach((h, i) => this.palette[i].set(h));
    const darkest = this.palette.reduce((a, b) => (b.r + b.g + b.b < a.r + a.g + a.b ? b : a));
    this.background.copy(darkest).multiplyScalar(0.016 / Math.max(0.05, darkest.r + darkest.g + darkest.b));
  }

  /** Back to time zero, so that an offline render always starts the same way. */
  reset() {
    this.time = this.spin = this.frame = this.punch = 0;
    resetModulation();
    for (const s of this.scenes) s.reset?.();
  }

  render(dt, mods) {
    const hit = modulate(mods, dt), r = live.reactivity, u = this.shared;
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
    for (let i = 0; i < WAVE; i++) {
      this.audioData[i] = THREE.DataUtils.toHalfFloat(audio.wave[i] * 2 - 1);
      const s = (i / (WAVE - 1)) * (SPECTRUM - 1), k = Math.min(SPECTRUM - 2, Math.floor(s));
      this.audioData[WAVE + i] = THREE.DataUtils.toHalfFloat(react(audio.spectrum[k] + (audio.spectrum[k + 1] - audio.spectrum[k]) * (s - k)));
    }
    this.audioTexture.needsUpdate = true;

    this.scenes[live.scene].render(this.renderer, this.hdr, { dt, hit, time: this.time, u });

    if (live.bloom > 0.001) {
      // White gives bloom far more light than any colour does, so white logos get less of it.
      this.bloom.strength = live.bloom * (1 - 0.6 * this.logo.lightness ** 2) * (0.55 + 0.5 * u.uKick.value);
      this.bloom.render(this.renderer, null, this.hdr, dt, false);
    }
    const g = this.gradePass.material.uniforms;
    g.tHdr.value = this.hdr.texture;
    g.uHue.value = THREE.MathUtils.degToRad(live.hue);
    g.uSeed.value = this.frame++ % 1024;
    g.uAspect.value = this.picture.width / this.picture.height;
    this.renderer.setRenderTarget(this.picture);
    this.gradePass.render(this.renderer);
  }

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
