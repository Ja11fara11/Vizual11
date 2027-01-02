import * as THREE from 'three';
import { uploadMedia } from './bridge.js';
import { explain } from './files.js';
import { cutOut } from './logo.js';
import { blobOf } from './media.js';

/** Pictures beside the logo: a label, a guest, a QR code. The project keeps where they are, the files lie in the store. */
export const MOST = 4;
const CORNERS = [[0.76, -0.74], [-0.76, -0.74], [0.76, 0.74], [-0.76, 0.74]];

export async function makeMark(file, others) {
  const { canvas, black } = await cutOut(file, 1024), blob = await new Promise((ok) => { canvas.toBlob(ok, 'image/png'); });
  const id = await uploadMedia(new File([blob], 'picture.png', { type: 'image/png' }));
  const [x, y] = CORNERS.find(([a, b]) => !others.some((m) => Math.hypot(m.x - a, m.y - b) < 0.3)) ?? [0, 0];
  return { id, name: file.name.replace(/\.\w+$/, ''), x, y, size: 0.3, turn: 0, opacity: 1, beat: 0.3, light: black, clean: true };
}

export class Marks {
  constructor(engine) {
    this.engine = engine;
    this.pictures = new Map();
    const v = (value) => ({ value });
    this.pass = engine.effects.quad({ tMark: v(null), uAlpha: v(1), uTurn: v(0), uLight: v(0), uAt: v(new THREE.Vector2()), uHalf: v(new THREE.Vector2()) }, /* glsl */`
      uniform sampler2D tMark; uniform float uAlpha, uTurn, uLight; uniform vec2 uAt, uHalf;
      void main() {
        vec2 l = rot(uTurn) * (screen() - uAt * uRes / min(uRes.x, uRes.y)) / uHalf, edge = clamp((1.0 - abs(l)) / max(fwidth(l), 1e-5) + 0.5, 0.0, 1.0);
        vec4 c = texture2D(tMark, l * 0.5 + 0.5); if (uLight > 0.5) c.rgb = vec3(0.9, 0.88, 0.85) * c.a;
        gl_FragColor = c * edge.x * edge.y * uAlpha;
      }`);
  }

  /** The picture of a mark. It has no texture yet while it is on its way. */
  picture({ id, name }) {
    let p = this.pictures.get(id);
    if (p) return p;
    this.pictures.set(id, (p = { aspect: 1 }));
    p.ready = blobOf({ id, name, kind: 'image' }).then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'premultiply' })).then(async (image) => {
      p.aspect = image.width / image.height;
      await this.engine.build(this.pass.material);
      p.texture = Object.assign(new THREE.Texture(image), { flipY: false, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, needsUpdate: true });
    }).catch((e) => { this.engine.onProblem?.(explain(e, name, 'picture').message); });
    return p;
  }
  ready() { return Promise.all((this.engine.extras.marks ?? []).map((m) => this.picture(m).ready)); }

  /** Half its width and height, in the units of `screen()`. */
  half(m) { const { aspect } = this.picture(m), k = 0.6 * m.size; return aspect > 1 ? [k, k / aspect] : [k * aspect, k]; }

  /** Draws those above the effects, or those that go through them. */
  draw(out, clean) {
    const { effects: fx, shared, extras } = this.engine;
    for (const m of extras.marks ?? []) {
      const { texture } = this.picture(m);
      if (!texture || (m.clean !== false) !== clean || !(m.opacity > 0)) continue;
      const u = this.pass.material.uniforms, [w, h] = this.half(m), k = 1 + 0.25 * (m.beat ?? 0) * shared.uKick.value;
      fx.draw(this.pass, out = fx.flat(out), { tMark: texture, uAlpha: m.opacity, uTurn: THREE.MathUtils.degToRad(m.turn), uLight: m.light ? 1 : 0, uAt: u.uAt.value.set(m.x, m.y), uHalf: u.uHalf.value.set(w * k, h * k) });
    }
    return out;
  }
}
