// Coffee cups to pick up around the map. Every rider has their own: a cup taken here is still
// there for the others, and comes back after a while. The boost itself is in game.js (step).
import * as THREE from './lib/three.module.min.js';

const REACH = 2.2, BACK_AFTER = 60, RANGE = 300, SHOWN = 40;   // m, s, m, cups drawn at most
const SIZE = 2, BEAM = 33.5;   // times a 0.55 m cup; m

function cupGeometry() {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  // [bottom radius, top radius, bottom, top, colour, closed]
  for (const [r0, r1, y0, y1, colour, closed] of [[0.13, 0.185, 0, 0.46, '#f4f1ea', true],
    [0.15, 0.181, 0.12, 0.33, '#8a5a34', false], [0.2, 0.2, 0.46, 0.5, '#3a2a20', true],
    [0.17, 0.155, 0.5, 0.55, '#3a2a20', true]]) {
    const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, 12, 1, !closed).toNonIndexed();
    g.translate(0, (y0 + y1) / 2, 0);
    c.set(colour);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export class Coffee {
  /** spots: [{x, y, z}], y being the ground there. */
  constructor(scene, spots) {
    this.spots = spots.map((s) => ({ ...s, back: 0 }));
    this.near = [];
    this.t = this.look = 0;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#6a5238' });
    this.mesh = new THREE.InstancedMesh(cupGeometry(), mat, SHOWN);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    // a bright ring on the ground, unlit so that it stands out at night and on snow
    const ring = new THREE.RingGeometry(0.85, 1.15, 28);
    ring.rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: '#ff8a1f',
      polygonOffset: true, polygonOffsetFactor: -14, polygonOffsetUnits: -60 }), SHOWN);
    this.rings.count = 0;
    this.rings.frustumCulled = false;
    // and a beam of light above it, fading out upwards, to find it by from afar
    const beam = new THREE.CylinderGeometry(0.55, 0.55, BEAM, 10, 1, true);
    beam.translate(0, 2 + BEAM / 2, 0);   // clear of the cup
    const fade = [], uv = beam.attributes.uv;
    for (let i = 0; i < uv.count; i++) fade.push(1, 0.5, 0.08, 0.75 * (1 - uv.getY(i)));
    beam.setAttribute('color', new THREE.Float32BufferAttribute(fade, 4));
    this.beams = new THREE.InstancedMesh(beam, new THREE.MeshBasicMaterial({ vertexColors: true,
      transparent: true, depthWrite: false, fog: false }), SHOWN);
    this.beams.count = 0;
    this.beams.frustumCulled = false;
    scene.add(this.mesh, this.rings, this.beams);
  }
  /** Put every cup back. */
  reset() { for (const s of this.spots) s.back = 0; this.look = 0; }
  /** Turn the cups near (x, z); true if a rider with feet at y who `wants` one reaches it. */
  update(dt, x, y, z, wants) {
    this.t += dt;
    this.look -= dt;
    if (this.look <= 0) {
      this.look = 0.3;
      this.near = this.spots.filter((s) => s.back <= this.t && Math.hypot(s.x - x, s.z - z) < RANGE)
        .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, SHOWN);
    }
    const got = wants && this.near.find((s) => Math.hypot(s.x - x, s.z - z) < REACH && Math.abs(y - s.y) < 2);
    if (got) {
      got.back = this.t + BACK_AFTER;
      this.near = this.near.filter((s) => s !== got);
    }
    this.mesh.count = this.rings.count = this.beams.count = this.near.length;
    this.near.forEach((s, i) => {
      M.makeRotationY(this.t * 1.8 + s.x).scale(BIG);
      M.setPosition(s.x, s.y + 0.7 + 0.12 * Math.sin(this.t * 2.5 + s.z), s.z);
      this.mesh.setMatrixAt(i, M);
      this.rings.setMatrixAt(i, M.makeTranslation(s.x, s.y + 0.16, s.z));
      this.beams.setMatrixAt(i, M);
    });
    this.mesh.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = true;
    this.beams.instanceMatrix.needsUpdate = true;
    return !!got;
  }
}
const M = new THREE.Matrix4(), BIG = new THREE.Vector3(SIZE, SIZE, SIZE);
