import * as THREE from 'three';
import { head, seeded, shaderPass } from './common.js';

const PARTICLES = 5000;

/** The quiet one: logo in the middle, spectrum bars, a waveform halo and an orbiting dust ring. */
export class Emblem {
  constructor(engine) {
    this.pass = shaderPass(engine, {}, /* glsl */`
      void main() {
        vec2 p = screen() * (1.0 - 0.05 * uCam * uPunch);
        float px = 2.0 / min(uRes.x, uRes.y), r = length(p), a = atan(p.x, p.y);
        float side = abs(a) / PI;                           // mirrored: lows at the top, highs at the bottom
        vec3 col = uBg * (0.9 + 0.8 * uLevel) + uPal[1] * 0.10 * exp(-r * r * 1.6) * (0.4 + uKick);

        float base = 0.60 * mix(1.0, uScale, 0.6) * (1.0 + 0.05 * uKick);
        const float bars = 72.0;
        float slot = (floor(side * bars) + 0.5) / bars;
        float height = 0.012 + 0.30 * (0.35 + uIntensity) * pow(max(0.0, spectrum(slot)), 1.6);
        float across = abs(fract(side * bars) - 0.5) * PI * r / bars;
        float bar = smoothstep(px, -px, across - 0.0062) * smoothstep(-px, px, r - base) * smoothstep(px, -px, r - base - height);
        col += mix(uPal[0], uPal[2], slot) * bar * (0.8 + 0.7 * uKick);

        // The waveform drawn as a circle; the two ends are blended where they meet.
        float x = a / (2.0 * PI) + 0.5, seam = smoothstep(0.0, 0.08, min(x, 1.0 - x));
        float line = base - 0.055 + 0.10 * uIntensity * wave(x) * seam;
        float d = abs(r - line);
        col += uPal[3] * (smoothstep(px * 1.8, 0.0, d - 0.0015) + 0.10 * uIntensity * exp(-d * 45.0) * (0.5 + uBands.y));

        vec2 l = rot(uRot) * (p - uPos) / (0.44 * uScale * (1.0 + 0.10 * uKick));
        float inside = step(max(abs(l.x), abs(l.y)), 1.0);
        col += uPal[0] * texture2D(tField, l * 0.5 + 0.5).g * inside * uOpacity * 0.45 * uKick;
        vec4 logo = logoAt(l) * inside * uOpacity;
        gl_FragColor = vec4(logo.rgb * (1.0 + 0.2 * uKick) + col * (1.0 - logo.a), 1.0);
      }`);

    const random = seeded(11), seeds = new Float32Array(PARTICLES * 4).map(random);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    this.points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: engine.shared, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: head + /* glsl */`
        attribute vec4 seed; varying vec3 vColor;
        void main() {
          vUv = uv;
          float speed = mix(0.05, 0.22, seed.y) * (seed.w > 0.5 ? 1.0 : -1.0);
          float a = seed.x * 2.0 * PI + uT * speed;
          float spread = pow(seed.z, 2.2);
          float energy = spectrum(fract(seed.x * 2.0 + seed.y * 0.2));
          float r = mix(1.0, uScale, 0.6) * (0.80 + 0.75 * spread + 0.16 * uKick * (1.0 - spread) + 0.14 * uIntensity * energy);
          vec2 p = r * vec2(cos(a), sin(a)) + 0.03 * vec2(sin(uT * 0.7 + seed.z * 40.0), cos(uT * 0.6 + seed.y * 40.0));
          p /= 1.0 - 0.05 * uCam * uPunch;
          vColor = mix(uPal[int(seed.y * 4.99)], uPal[3], 0.3) * (0.10 + 0.9 * energy * energy + 0.5 * uKick * (1.0 - spread)) * (1.0 - 0.7 * spread);
          gl_PointSize = min(uRes.x, uRes.y) / 1080.0 * mix(1.8, 5.5, seed.w * seed.w) * (1.0 + 0.6 * uKick);
          gl_Position = vec4(p * min(uRes.x, uRes.y) / uRes, 0.0, 1.0);
        }`,
      fragmentShader: 'varying vec3 vColor; void main() { gl_FragColor = vec4(vColor * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)), 1.0); }',
    }));
    this.points.frustumCulled = false;
    this.scene = new THREE.Scene().add(this.points);
    this.camera = new THREE.Camera();
  }
  render(renderer, target) {
    renderer.setRenderTarget(target);
    this.pass.render(renderer);
    renderer.render(this.scene, this.camera);
  }
}
