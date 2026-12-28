import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const HEADER = 8;
/** How much of what lies behind an overlay stays covered: as much as the picture is bright. Laid over a video like this, light looks like light. */
export const cover = 'float cover(vec3 c) { return clamp((max(c.r, max(c.g, c.b)) - 0.012) / 0.988, 0.0, 1.0); }';

/** Turns the finished picture into what the video needs, on the GPU. NV12 more than halves what has to be read
    back and sent, and spares FFmpeg the colour conversion: BT.709, limited range. */
export class Capture {
  constructor(renderer) {
    this.renderer = renderer;
    this.free = [];
    this.material = new THREE.ShaderMaterial({
      uniforms: { tPicture: { value: null }, uSize: { value: new THREE.Vector2() } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tPicture;
        uniform vec2 uSize;
        // Video rows run top to bottom, GL rows bottom to top.
        vec3 px(int x, int y) { return texelFetch(tPicture, ivec2(x, int(uSize.y) - 1 - y), 0).rgb; }
        float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        float Y(int x, int y) { return (16.0 + 219.0 * luma(px(x, y))) / 255.0; }
        vec2 UV(int x, int y) {
          vec3 c = 0.25 * (px(x, y) + px(x + 1, y) + px(x, y + 1) + px(x + 1, y + 1));
          float l = luma(c);
          return (128.0 + 224.0 * vec2((c.b - l) / 1.8556, (c.r - l) / 1.5748)) / 255.0;
        }
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy);
          int x = p.x * 4, h = int(uSize.y);
          if (p.y < h) gl_FragColor = vec4(Y(x, p.y), Y(x + 1, p.y), Y(x + 2, p.y), Y(x + 3, p.y));
          else { int y = (p.y - h) * 2; gl_FragColor = vec4(UV(x, y), UV(x + 2, y)); }
        }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.quad = new FullScreenQuad(this.material);
    this.whole = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...this.material.uniforms, uClear: { value: false } }, vertexShader: this.material.vertexShader,
      fragmentShader: /* glsl */`
        uniform sampler2D tPicture; uniform vec2 uSize; uniform bool uClear;
        ${cover}
        void main() {
          vec3 c = texelFetch(tPicture, ivec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y), 0).rgb; float a = uClear ? cover(c) : 1.0;
          gl_FragColor = vec4(min(c / max(a, 0.05), 1.0), a);          // what hardly shows needs no colour of its own
        }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
  }

  /** Resolves to a packet: 8 spare bytes for the frame channel's header, then the pixels: 'nv12', 'rgba', or 'overlay' where black is see-through.
      Hand it back with release(). */
  async grab(picture, kind = 'nv12') {
    const { width, height } = picture, plain = kind === 'nv12', w = plain ? width / 4 : width, h = plain ? (height * 3) / 2 : height, quad = plain ? this.quad : this.whole;
    if (this.target?.width !== w || this.target?.height !== h) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.free = [];
    }
    this.material.uniforms.tPicture.value = picture.texture;
    this.material.uniforms.uSize.value.set(width, height);
    this.whole.material.uniforms.uClear.value = kind === 'overlay';
    this.renderer.setRenderTarget(this.target);
    quad.render(this.renderer);
    const buffer = this.free.pop() ?? new Uint8Array(HEADER + w * h * 4);
    await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, w, h, buffer.subarray(HEADER));
    return buffer;
  }

  release(buffer) { if (buffer.length === HEADER + this.target.width * this.target.height * 4) this.free.push(buffer); }
}

/** Lets a loop end where it begins: the pictures from just before the start are kept, and come in over the last ones. */
export class Seam {
  constructor(engine, frames) {
    const { width, height } = engine.picture;
    this.size = Math.max(2, Math.min(frames, Math.floor(3e8 / (width * height * 4))));        // of graphics memory
    this.engine = engine;
    this.kept = Array.from({ length: this.size }, () => new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }));
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tKept: { value: null }, uAmount: { value: 1 } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D tKept; uniform float uAmount; void main() { gl_FragColor = vec4(texture2D(tKept, vUv).rgb, uAmount); }',
      depthTest: false, depthWrite: false, transparent: true, blending: THREE.NormalBlending,
    }));
  }
  draw(from, to, amount) { const { uniforms } = this.quad.material, { renderer } = this.engine; uniforms.tKept.value = from.texture; uniforms.uAmount.value = amount; renderer.setRenderTarget(to); this.quad.render(renderer); }
  keep(i) { this.draw(this.engine.picture, this.kept[i], 1); }
  /** The last frame is entirely the one before the first. */
  mix(i) { const k = (i + 1) / this.size; this.draw(this.kept[i], this.engine.picture, k * k * (3 - 2 * k)); }
  dispose() { this.kept.forEach((t) => t.dispose()); this.quad.material.dispose(); }
}
