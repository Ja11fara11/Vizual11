import * as THREE from 'three';

const RINGS = 44, SPACING = 1.15, GHOSTS = 10;
const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), size = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);

/** The logo extruded into solid geometry, floating in a tunnel whose rings are the spectrum. */
export class Tunnel {
  static solid = true;
  constructor(engine) {
    this.engine = engine;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x000000, 6, RINGS * SPACING * 0.8);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 80);

    this.scene.environment = engine.room;
    this.scene.environmentIntensity = 0.45;

    this.key = new THREE.PointLight(0xffffff, 40);
    this.rimA = new THREE.PointLight(0xffffff, 0);
    this.rimB = new THREE.PointLight(0xffffff, 0);
    this.scene.add(this.key, this.rimA, this.rimB);

    this.face = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.15, emissive: 0xffffff, fog: false });
    this.edge = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.85, fog: false });
    this.logo = new THREE.Mesh(new THREE.BufferGeometry(), [this.face, this.edge]);
    this.ghosts = new THREE.InstancedMesh(this.logo.geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), GHOSTS);
    this.ghosts.frustumCulled = false;
    this.scene.add(this.logo, this.ghosts);
  }

  setLogo(logo) { this.pending = logo; }
  prepare({ symmetry }) { if (this.pending) this.build(); if (this.sides !== symmetry) this.buildRings(symmetry); }
  reset() { this.travel = 0; }

  build() {
    const geometry = new THREE.ExtrudeGeometry(this.pending.getShapes(), { depth: 0.34, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.012, bevelSegments: 3, curveSegments: 12 });
    geometry.translate(0, 0, -0.17);
    const p = geometry.attributes.position, uv = geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.5 + 0.5, p.getY(i) * 0.5 + 0.5);
    this.logo.geometry.dispose();
    this.logo.geometry = this.ghosts.geometry = geometry;
    this.face.map = this.face.emissiveMap = this.pending.texture;
    this.face.needsUpdate = true;
    this.pending = null;
  }

  buildRings(sides) {
    if (this.rings) { this.scene.remove(this.rings); this.rings.geometry.dispose(); this.rings.dispose(); }
    // A torus with N segments is a polygon; two sides would be flat, so 2 means a circle.
    this.rings = new THREE.InstancedMesh(new THREE.TorusGeometry(2.7, 0.028, 6, sides < 3 ? 96 : sides), new THREE.MeshBasicMaterial(), RINGS);
    this.rings.frustumCulled = false;
    this.rings.setColorAt(0, new THREE.Color());
    this.sides = sides;
    this.scene.add(this.rings);
  }

  render(renderer, target, { dt, time, u }) {
    this.scene.environment = this.engine.room;                  // another one after the graphics driver was restarted
    if (this.pending) this.build();
    if (this.sides !== u.uSym.value) this.buildRings(u.uSym.value);
    const { palette, background } = this.engine, kick = u.uKick.value, punch = u.uPunch.value, cam = u.uCam.value, intensity = u.uIntensity.value;
    const bands = u.uBands.value, spectrum = this.engine.audioData;

    this.travel += dt * (0.8 + 2.2 * intensity + 2.5 * kick * intensity) * (0.4 + 0.8 * cam);
    const color = new THREE.Color();
    for (let i = 0; i < RINGS; i++) {
      const z = 4 - (((i * SPACING - this.travel) % (RINGS * SPACING)) + RINGS * SPACING) % (RINGS * SPACING);
      const energy = THREE.DataUtils.fromHalfFloat(spectrum[128 + (i % 22) * 5]);
      q.setFromAxisAngle(Z, i * 0.09 + time * 0.12 + Math.sin(time * 0.3 + i * 0.2) * 0.25);
      this.rings.setMatrixAt(i, m.compose(pos.set(0, 0, z), q, size.setScalar(1 + 0.12 * energy * intensity)));
      this.rings.setColorAt(i, color.copy(palette[i % 5]).multiplyScalar(0.12 + 1.9 * energy * energy + 0.5 * kick));
    }
    this.rings.instanceMatrix.needsUpdate = this.rings.instanceColor.needsUpdate = true;

    for (let i = 0; i < GHOSTS; i++) {        // small copies streaming past
      const span = 30, z = 3 - (((i * 3 - this.travel * 1.4) % span) + span) % span, a = i * 2.4 + time * 0.1;
      q.setFromAxisAngle(Z, a);
      this.ghosts.setMatrixAt(i, m.compose(pos.set(Math.cos(a) * 1.75, Math.sin(a) * 1.75, z), q, size.setScalar(0.22 + 0.1 * bands.y)));
    }
    this.ghosts.instanceMatrix.needsUpdate = true;
    this.ghosts.material.color.copy(palette[2]).multiplyScalar(0.3 + 1.2 * bands.z);

    this.logo.visible = u.uOpacity.value > 0.01;
    this.face.transparent = this.edge.transparent = u.uOpacity.value < 1;
    this.face.opacity = this.edge.opacity = u.uOpacity.value;
    this.logo.position.set(u.uPos.value.x * 1.5, u.uPos.value.y * 1.5, 0);
    this.logo.scale.setScalar(u.uScale.value * (1 + 0.10 * kick));
    this.logo.scale.z *= 0.6 + 1.6 * intensity * (0.4 + kick);
    this.logo.rotation.set(Math.sin(time * 0.53) * 0.16 * cam, Math.sin(time * 0.41) * 0.55 * cam, -u.uRot.value);
    this.face.emissiveIntensity = 0.25 + 0.5 * kick;
    this.edge.color.copy(palette[1]);
    this.edge.emissive.copy(palette[1]).multiplyScalar(0.05 + 0.5 * kick);

    this.key.position.set(2.5 * Math.sin(time * 0.5), 2.2, 4);
    this.key.intensity = 26 + 40 * kick;
    this.rimA.color.copy(palette[0]); this.rimA.position.set(-3, 1, -1.5); this.rimA.intensity = 20 + 120 * bands.x;
    this.rimB.color.copy(palette[2]); this.rimB.position.set(3, -1, -1.5); this.rimB.intensity = 20 + 120 * bands.z;

    const aspect = target.width / target.height;
    this.camera.aspect = aspect;
    // Fit the short side, so the logo is as prominent in 9:16 as in 16:9.
    const base = (50 + 14 * punch * cam) * Math.PI / 180;
    this.camera.fov = THREE.MathUtils.radToDeg(aspect < 1 ? 2 * Math.atan(Math.tan(base / 2) / aspect) : base);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(Math.sin(time * 0.37) * 0.3 * cam, Math.cos(time * 0.29) * 0.2 * cam, 3.6 - 0.35 * punch * cam);
    this.camera.lookAt(0, 0, 0);
    this.camera.rotateZ(0.05 * cam * punch * Math.sin(time * 9));

    this.scene.background = background;
    this.scene.fog.color.copy(background);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }
}
