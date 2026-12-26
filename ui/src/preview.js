import * as THREE from 'three';
import { audio } from './audio.js';
import { LogoFx } from './logofx.js';
import { shaderPass } from './scenes/common.js';
import { FEEDBACK, PARTICLES } from './scenes/photofx.js';
import { Photo } from './scenes/photo.js';

export const W = 240, H = 136;

/** Small pictures for the effect gallery: your own photo, clip or logo with one effect on it. Leaves the engine as it was. */
export class Preview {
  constructor(engine) {
    this.engine = engine;
    this.photo = new Photo(engine);
    this.logoFx = new LogoFx(engine);
    this.raw = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    this.out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.finish = shaderPass(engine, { tIn: { value: null }, tMark: { value: null }, uReach: { value: 0 } }, /* glsl */`
      uniform sampler2D tIn, tMark; uniform float uReach;
      void main() {
        vec3 c; vec2 p = screen() * 1.25;
        if (uReach > 0.0) { vec4 m = texture2D(tMark, p / uReach * 0.5 + 0.5) * step(max(abs(p.x), abs(p.y)), uReach); c = m.rgb + (uBg * 1.3 + uPal[1] * 0.05 * exp(-dot(p, p))) * (1.0 - m.a); } else c = texture2D(tIn, vUv).rgb;
        c = c / max(1.0, max(c.r, max(c.g, c.b))); c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); gl_FragColor = vec4(c, 1.0);
      }`);
    this.pixels = new Uint8Array(W * H * 4);
    this.camera = new THREE.Camera();
    this.sheet = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal');       // with normals it would count as another program, and be built twice
  }

  /** Has the graphics driver build the effect without stopping the picture behind the gallery. */
  async prepare(kind, index) {
    const { engine, photo, logoFx } = this;
    let pass = null;
    if (kind.startsWith('picture')) { if (index !== PARTICLES) pass = photo.pass(0, index); } else if (index) pass = logoFx.pass(kind === 'logoMaterial' ? 'material' : 'motion', index);
    if (!pass) return;
    engine.renderer.setRenderTarget(this.raw);                 // the program depends on where it draws
    const ready = engine.renderer.compileAsync(new THREE.Mesh(this.sheet, pass.material), this.camera);
    engine.renderer.setRenderTarget(null);
    await ready;
  }

  /** `live` follows the music. Otherwise it shows the moment just after a kick. Returns pixels, first row at the top. */
  draw(kind, index, live) {
    const { engine, photo, logoFx } = this, { renderer, shared: u, ages } = engine, saved = {}, keep = ages.value.clone();
    for (const id of ['uKick', 'uPunch', 'uIntensity', 'uShape', 'uDetail', 'uT', 'uLevel', 'uRoom', 'tLogo']) saved[id] = u[id].value;
    const res = u.uRes.value.clone(), bands = u.uBands.value.clone(), swipe = engine.swipe.value;
    u.uRes.value.set(W, H); u.uIntensity.value = 0.8; u.uShape.value = u.uDetail.value = 0.5; engine.swipe.value = 1; u.tLogo.value = engine.logo.texture; u.uRoom.value = 1;
    if (!live) { u.uKick.value = 0.55; u.uPunch.value = 0.45; u.uLevel.value = 0.6; u.uBands.value.set(0.6, 0.5, 0.45, 0.4); u.uT.value = 7.3; ages.value.set(0.2, 0.67, 1.15, 1.6); }
    const picture = kind.startsWith('picture'), slow = picture ? FEEDBACK.has(index) : kind === 'logoMaterial' && index === 4, hit = live && audio.kickCount !== this.kicks;
    this.kicks = audio.kickCount;
    if (photo.between.width !== W) photo.setSize(W, H);
    let mark = null;
    for (let i = 0, n = slow && !live ? 26 : 1; i < n; i++) {
      if (!live && n > 1) u.uT.value = 7.3 - (n - 1 - i) / 30;
      const dt = live ? 1 / 30 : n > 1 ? 1 / 30 : 0.05;
      if (picture) photo.render(renderer, this.raw, { dt, u, picture: { first: index, second: 0, amount: 0 } });
      else {
        if (logoFx.logo !== engine.logo) logoFx.setLogo(engine.logo);
        if (!live && index) { logoFx.jelly = 0.75; logoFx.jellySpeed = 0; }
        mark = logoFx.run(dt, hit, { material: kind === 'logoMaterial' ? index : 0, motion: kind === 'logoMotion' ? index : 0, madeAmount: 0.85, movedAmount: 0.65, grain: 0.5 }, 512) ?? { texture: engine.logo.texture, room: 1 };
      }
    }
    const f = this.finish.material.uniforms;
    f.tIn.value = this.raw.texture; f.tMark.value = mark?.texture ?? null; f.uReach.value = mark?.room ?? 0;
    renderer.setRenderTarget(this.out);
    this.finish.render(renderer);
    renderer.readRenderTargetPixels(this.out, 0, 0, W, H, this.pixels);
    renderer.setRenderTarget(null);
    for (const id in saved) u[id].value = saved[id];
    u.uRes.value.copy(res); u.uBands.value.copy(bands); ages.value.copy(keep); engine.swipe.value = swipe;
    const image = new ImageData(W, H);
    for (let y = 0; y < H; y++) image.data.set(this.pixels.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4);
    return image;
  }
}
