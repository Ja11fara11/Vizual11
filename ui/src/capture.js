import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const HEADER = 8;

/** Converts the finished picture to NV12 on the GPU, which more than halves what has to be read
    back and sent, and spares FFmpeg the colour conversion. BT.709, limited range. */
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
  }

  /** Resolves to a packet: 8 spare bytes for the frame channel's header, then NV12. Hand it back with release(). */
  async grab(picture) {
    const { width, height } = picture, w = width / 4, h = (height * 3) / 2;
    if (this.target?.width !== w || this.target?.height !== h) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.free = [];
    }
    this.material.uniforms.tPicture.value = picture.texture;
    this.material.uniforms.uSize.value.set(width, height);
    this.renderer.setRenderTarget(this.target);
    this.quad.render(this.renderer);
    const buffer = this.free.pop() ?? new Uint8Array(HEADER + w * h * 4);
    await this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, w, h, buffer.subarray(HEADER));
    return buffer;
  }

  release(buffer) { if (buffer.length === HEADER + this.target.width * this.target.height * 4) this.free.push(buffer); }
}
