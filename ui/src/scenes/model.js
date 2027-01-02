import * as THREE from 'three';
import { explain, unusable } from '../files.js';
import { blobOf } from '../media.js';

export const MODEL_MODES = ['Solid', 'Chrome', 'Wireframe', 'Dust', 'Shatter', 'Slices'];

/** One file in, plain geometry out. Loaders are only fetched when a model is used. */
async function parse(blob, ext) {
  if (ext === 'obj') return new (await import('three/addons/loaders/OBJLoader.js')).OBJLoader().parse(await blob.text());
  const data = await blob.arrayBuffer();
  if (ext === 'fbx') return new (await import('three/addons/loaders/FBXLoader.js')).FBXLoader().parse(data, '');
  if (ext === 'stl' || ext === 'ply') {
    const geometry = ext === 'stl' ? new (await import('three/addons/loaders/STLLoader.js')).STLLoader().parse(data) : new (await import('three/addons/loaders/PLYLoader.js')).PLYLoader().parse(data);
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xbbbbbb, vertexColors: !!geometry.attributes.color }));
  }
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  return (await new GLTFLoader().parseAsync(data, '')).scene;
}
/** The same, but only if there is something to see in it. */
export async function read(blob, name) {
  const object = await parse(blob, name.split('.').pop().toLowerCase());
  let solid = false;
  object.traverse((o) => { solid ||= o.geometry?.attributes.position?.count > 2; });
  if (!solid) throw unusable(name, 'model', 'has no shape in it');
  return object;
}

export class Model {
  static solid = true;
  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    this.lights = [0, 1, 2].map(() => new THREE.PointLight(0xffffff, 30));
    this.pivot = new THREE.Group();
    this.scene.environment = engine.room;
    this.scene.add(this.pivot, ...this.lights);
    this.uniforms = { uBurst: { value: 0 }, uCut: { value: 0 }, uTurn: { value: 0 }, uMelt: { value: 0 }, uClock: { value: 0 } };
    this.show(new THREE.Mesh(new THREE.TorusKnotGeometry(0.62, 0.22, 260, 36), new THREE.MeshStandardMaterial({ color: 0xb8b8b8 })));
  }

  /** Centres the model, fits it to a unit ball and builds the variants the modes need. */
  show(object) {
    this.pivot.traverse((o) => { o.geometry?.dispose(); });
    this.pivot.clear();
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object), centre = box.getCenter(new THREE.Vector3()), k = 2.3 / Math.max(1e-6, box.getSize(new THREE.Vector3()).length());
    this.parts = [];
    object.traverse((o) => {
      if (!o.geometry?.attributes.position) return;
      let geometry = o.geometry.clone().applyMatrix4(o.matrixWorld).translate(-centre.x, -centre.y, -centre.z).scale(k, k, k);
      if (geometry.index) geometry = geometry.toNonIndexed();
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const n = geometry.attributes.position.count, p = geometry.attributes.position, middle = new Float32Array(n * 3);
      for (let i = 0; i + 2 < n; i += 3) for (let a = 0; a < 3; a++) {
        const c = (p.array[i * 3 + a] + p.array[i * 3 + 3 + a] + p.array[i * 3 + 6 + a]) / 3;
        middle[i * 3 + a] = middle[i * 3 + 3 + a] = middle[i * 3 + 6 + a] = c;
      }
      geometry.setAttribute('middle', new THREE.BufferAttribute(middle, 3));
      const own = [o.material].flat()[0] ?? {};
      const solid = this.patch(new THREE.MeshStandardMaterial({ map: own.map ?? null, color: own.color ?? 0xffffff, vertexColors: !!own.vertexColors, roughness: own.roughness ?? 0.5, metalness: own.metalness ?? 0.1, side: THREE.DoubleSide }));
      const chrome = this.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.12, side: THREE.DoubleSide }));
      const mesh = new THREE.Mesh(geometry, solid), wire = new THREE.Mesh(geometry, this.patch(new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })));
      const dust = new THREE.Points(geometry, this.patch(new THREE.PointsMaterial({ size: 0.012, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })));
      for (const m of [mesh, wire, dust]) m.frustumCulled = false;
      this.pivot.add(mesh, wire, dust);
      const count = Math.min(1, 9000 / n);
      this.parts.push({ count, mesh, wire, dust, solid, chrome });
    });
  }

  patch(material) {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec3 middle; uniform float uBurst, uCut, uTurn, uMelt, uClock;
        float h1(vec3 p) { return fract(sin(dot(floor(p * 900.0), vec3(12.99, 78.23, 37.71))) * 43758.5); }`)
        .replace('#include <begin_vertex>', `vec3 transformed = position;
        transformed += normal * uMelt * sin(position * 9.0 + uClock * 3.0).yzx;
        if (uBurst > 0.0) { float a = h1(middle); vec3 o = transformed - middle; float t = uBurst * (a * 6.0), c = cos(t), s = sin(t); o.xy = mat2(c, -s, s, c) * o.xy; transformed = middle + o + normalize(middle + 0.01) * uBurst * (0.15 + a); }
        if (uCut > 0.0) { float layer = floor(middle.y * uCut), w = uTurn * sin(uClock * 0.8 + layer * 0.9), c = cos(w), s = sin(w); transformed.xz = mat2(c, -s, s, c) * transformed.xz; transformed.y += layer * 0.35 / uCut; }`);
    };
    return material;
  }

  setExtras(extras) {
    const item = extras.model ?? null;
    if ((item?.id ?? '') === (this.item?.id ?? '')) return;
    this.item = item;
    if (!item) return this.show(new THREE.Mesh(new THREE.TorusKnotGeometry(0.62, 0.22, 260, 36), new THREE.MeshStandardMaterial({ color: 0xffffff })));
    this.loading = blobOf(item).then((b) => read(b, item.name)).then((o) => { if (this.item === item) this.show(o); }).catch((e) => this.engine.onProblem?.(explain(e, item.name, 'model').message));
  }

  render(renderer, target, { time, u }) {
    const { palette, background } = this.engine, mode = Math.min(5, u.uMode.value), kick = u.uKick.value, punch = u.uPunch.value, cam = u.uCam.value, shape = u.uShape.value, intensity = u.uIntensity.value, x = this.uniforms;
    x.uClock.value = time;
    x.uMelt.value = 0.05 * intensity * u.uBands.value.x;
    x.uBurst.value = mode === 4 ? 0.9 * shape * shape + 0.5 * punch * intensity : mode === 3 ? 0.35 * shape * shape + 0.16 * punch * intensity : 0;
    x.uCut.value = mode === 5 ? 4 + 20 * u.uDetail.value : 0;
    x.uTurn.value = shape * 1.8 + 0.4 * punch;
    for (const p of this.parts) {
      p.mesh.visible = mode !== 2 && mode !== 3;
      p.mesh.material = mode === 1 ? p.chrome : p.solid;
      p.wire.visible = mode === 2; p.dust.visible = mode === 3;
      p.wire.material.color.copy(palette[0]).multiplyScalar((0.05 + 0.22 * kick + 0.08 * u.uLevel.value) * Math.sqrt(p.count));
      p.dust.material.color.copy(palette[0]).multiplyScalar((0.4 + 0.9 * kick) * Math.sqrt(p.count));
      p.dust.material.size = 0.004 + 0.02 * u.uDetail.value;
      p.chrome.color.copy(palette[3]).lerp(new THREE.Color(1, 1, 1), 0.65);
    }
    this.lights.forEach((l, i) => { l.color.copy(palette[i]); const a = time * 0.4 + i * 2.1; l.position.set(3 * Math.cos(a), 1.5 - i, 3 * Math.sin(a)); l.intensity = 5 + 26 * u.uBands.value.getComponent(i) * intensity; });
    this.scene.environment = this.engine.room;                  // another one after the graphics driver was restarted
    this.scene.environmentIntensity = 0.28 + 0.3 * kick;
    this.pivot.rotation.set(0.25 * Math.sin(time * 0.3) * cam, time * 0.35, 0);
    this.pivot.scale.setScalar(1 + 0.07 * kick * intensity);
    const aspect = target.width / target.height, base = 40 * Math.PI / 180;
    this.camera.aspect = aspect;
    this.camera.fov = THREE.MathUtils.radToDeg(aspect < 1 ? 2 * Math.atan(Math.tan(base / 2) / aspect) : base);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0.35 * cam * Math.sin(time * 0.21), 3.3 - 0.25 * punch * cam);
    this.camera.lookAt(0, 0, 0);
    this.scene.background = background;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }
}
