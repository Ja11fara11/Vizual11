import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export const EXAMPLES = {
  'Ripples': `// iTime, iResolution, iMouse and iChannel0 work as on Shadertoy.
// Also: pSub, pLowMid, pHighMid, pHighs, pKick, pLevel (0 to 1), pBeat (counts kicks),
// pColor0 to pColor4 (the palette) and logo(uv), which returns the logo as rgba.
uniform float kRings; // knob 2 40 14 rings

void mainImage(out vec4 o, in vec2 f) {
  vec2 p = (2.0 * f - iResolution.xy) / min(iResolution.x, iResolution.y);
  float r = length(p), w = sin(r * kRings - iTime * 3.0 - pKick * 4.0);
  vec3 c = mix(pColor1, pColor0, w * 0.5 + 0.5) * (0.2 + pLevel) / (0.5 + r);
  c += pColor3 * smoothstep(0.95, 1.0, w) * (0.3 + pKick);
  o = vec4(c, 1.0);
}`,
  'Equaliser city': `uniform float kFloors; // knob 4 40 18 floors

void mainImage(out vec4 o, in vec2 f) {
  vec2 u = f / iResolution.xy;
  float x = floor(u.x * 32.0) / 32.0;
  float h = texture(iChannel0, vec2(x, 0.25)).r * 0.75;
  vec2 w = fract(vec2(u.x * 32.0, u.y * kFloors));
  float lit = step(0.2, w.x) * step(w.x, 0.8) * step(0.3, w.y) * step(u.y, h);
  o = vec4(mix(pColor1, pColor0, u.y) * lit * (0.5 + pKick) + pColor2 * 0.06 * u.y, 1.0);
}`,
  'Plasma': `void mainImage(out vec4 o, in vec2 f) {
  vec2 p = (2.0 * f - iResolution.xy) / iResolution.y * 2.0;
  for (float i = 1.0; i < 6.0; i++)
    p += vec2(0.7, 0.5) / i * sin(i * p.yx * 1.4 + iTime * 0.6 + vec2(0.0, 1.6) + pSub);
  vec3 c = mix(pColor0, pColor1, 0.5 + 0.5 * sin(p.x));
  c = mix(c, pColor2, 0.5 + 0.5 * cos(p.y + p.x));
  o = vec4(c * (0.35 + 0.9 * pLevel) + 0.25 * pKick, 1.0);
}`,
};

const quad = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Adjustable values the code declares: uniform float name; // knob low high start label */
export const knobsOf = (code) => [...code.matchAll(/uniform\s+float\s+(\w+)\s*;\s*\/\/\s*knob\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*(.*)/g)]
  .slice(0, 12).map(([, id, min, max, value, name]) => ({ id, min: +min, max: +max, value: +value, name: name.trim() || id }));

const HEAD = `uniform vec3 iResolution; uniform float iTime, iTimeDelta, iFrameRate; uniform int iFrame; uniform vec4 iMouse, iDate; uniform sampler2D iChannel0, iChannel1, iChannel2, iChannel3, tLogo;
uniform float pSub, pLowMid, pHighMid, pHighs, pKick, pLevel, pBeat; uniform vec3 pColor0, pColor1, pColor2, pColor3, pColor4;
uniform float uRoom;
vec4 logo(vec2 uv) { uv = (uv - 0.5) / uRoom + 0.5; return texture(tLogo, uv) * step(max(abs(uv.x - 0.5), abs(uv.y - 0.5)), 0.5); }
vec4 toLinear(vec4 c) { return vec4(mix(c.rgb / 12.92, pow((max(c.rgb, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c.rgb)), 1.0); }
#line 1
`;

/** Runs code written for Shadertoy's Image tab. The last version that worked keeps playing after a mistake. */
export class Custom {
  static overlay = true;
  constructor(engine) {
    this.engine = engine;
    // Shadertoy keeps the spectrum in the lower half of the sound texture and the wave, centred on 0.5, in the upper.
    this.sound = new Uint8Array(128 * 2 * 4);
    this.soundTexture = new THREE.DataTexture(this.sound, 128, 2);
    this.soundTexture.magFilter = this.soundTexture.minFilter = THREE.LinearFilter;
    const v = (value) => ({ value }), sound = v(this.soundTexture);
    this.uniforms = {
      iResolution: v(new THREE.Vector3()), iTime: v(0), iTimeDelta: v(0), iFrameRate: v(60), iFrame: v(0), iMouse: v(new THREE.Vector4()), iDate: v(new THREE.Vector4(2026, 0, 1, 0)),
      iChannel0: sound, iChannel1: sound, iChannel2: sound, iChannel3: sound, tLogo: engine.shared.tLogo, uRoom: engine.shared.uRoom,
      pSub: v(0), pLowMid: v(0), pHighMid: v(0), pHighs: v(0), pKick: v(0), pLevel: v(0), pBeat: v(0),
      ...Object.fromEntries(engine.palette.map((c, i) => [`pColor${i}`, v(c)])),
    };
    this.probe = new THREE.WebGLRenderTarget(4, 4);
  }
  reset() { this.frame = 0; }

  /** Compiles in isolation first. Returns the error text, or '' if it runs. */
  compile(code) {
    const renderer = this.engine.renderer, uniforms = { ...this.uniforms };
    for (const k of knobsOf(code)) uniforms[k.id] = { value: k.value };
    const next = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms, vertexShader: quad, fragmentShader: `${HEAD}${code}\nvoid main() { vec4 c = vec4(0.0); mainImage(c, gl_FragCoord.xy); gl_FragColor = toLinear(c); }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
    let error = '';
    renderer.debug.onShaderError = (gl, program, vs, fs) => { error = gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program) || 'This shader does not compile.'; };
    renderer.setRenderTarget(this.probe);
    try { next.render(renderer); } catch (e) { error ||= e.message; }
    renderer.debug.onShaderError = null;
    if (error) next.material.dispose(); else { this.pass?.material.dispose(); this.pass = next; }
    return error.replace(/\0/g, '').replace(/ERROR: \d+:(\d+):/g, 'Line $1:').trim();
  }

  render(renderer, target, { dt, u, time }) {
    const { extras } = this.engine, code = extras.shader?.code || EXAMPLES.Ripples;
    if (code !== this.code) { this.code = code; this.error = this.compile(code); this.engine.onShader?.(this.error); }
    const s = this.uniforms, m = this.pass?.material.uniforms, b = u.uBands.value;
    renderer.setRenderTarget(target);
    if (!m) { renderer.setClearColor(0x000000, 1); renderer.clear(); return; }
    const wave = this.engine.audioData, h = THREE.DataUtils.fromHalfFloat;
    for (let i = 0; i < 128; i++) { this.sound.fill(Math.min(255, 255 * h(wave[128 + i])), i * 4, i * 4 + 4); this.sound.fill(127 + 127 * Math.max(-1, Math.min(1, h(wave[i]))), 512 + i * 4, 516 + i * 4); }
    this.soundTexture.needsUpdate = true;
    s.iResolution.value.set(target.width, target.height, 1);
    s.iTime.value = time; s.iTimeDelta.value = dt; s.iFrame.value = this.frame = (this.frame ?? 0) + 1;
    s.pSub.value = b.x; s.pLowMid.value = b.y; s.pHighMid.value = b.z; s.pHighs.value = b.w;
    s.pKick.value = u.uKick.value; s.pLevel.value = u.uLevel.value; s.pBeat.value = u.uStep.value;
    for (const k of knobsOf(this.code)) if (m[k.id]) m[k.id].value = extras.shader?.knobs?.[k.id] ?? k.value;
    this.pass.render(renderer);
  }
}
