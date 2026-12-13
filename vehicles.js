// Vehicles and their rider: bicycle, onewheel and moped. They differ in looks only; the ride
// physics in game.js are the same for all, so delivery rounds stay fair.
// Model space: forward is -z, right is +x, the tyres touch y = 0.
import * as THREE from './lib/three.module.min.js';

// icon: side view facing right; `paint` marks the parts in the rider's chosen colour
export const VEHICLES = {
  bike: { label: 'Bike', build: bicycle, icon: `
    <circle cx="14" cy="29" r="10"/><circle cx="50" cy="29" r="10"/>
    <path class="paint" d="M14 29 L24 13 L43 13 L30 29 Z M24 13 L30 29"/>
    <path d="M50 29 L42 8 L47 6 M22 9 L24 13 M18 9 H27"/>` },
  onewheel: { label: 'Onewheel', build: onewheel, icon: `
    <circle cx="32" cy="27" r="11"/><circle cx="32" cy="27" r="3"/>
    <path class="paint" stroke-width="4.5" d="M3 21 L9 26 H18.5 M45.5 26 H55 L61 21"/>` },
  moped: { label: 'Moped', build: moped, icon: `
    <circle cx="14" cy="32" r="7"/><circle cx="51" cy="32" r="7"/>
    <path class="paint fill" d="M5 25 Q6 16 14 16 H28 L30 28 H38 L45 11 L49 12 L45 32 H22 Q20 23 12 24 Z"/>
    <path d="M10 13 H28 M47 12 L44 5 L39 5 M51 32 L47 14"/>` },
};

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => new THREE.Vector3(...p);
const lambert = (color) => new THREE.MeshLambertMaterial({ color });

// stretch a unit-length, y-aligned mesh from a to b
function place(mesh, a, b) {
  const d = b.clone().sub(a), len = d.length();
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
}

// Join a group's meshes into one per material, except those that move by themselves
function merge(group, keep) {
  const by = new Map();
  for (const m of group.children) {
    if (!m.isMesh || keep.has(m)) continue;
    if (!by.has(m.material)) by.set(m.material, []);
    by.get(m.material).push(m);
  }
  for (const [material, meshes] of by) {
    if (meshes.length < 2) continue;
    const pos = [], nor = [];
    for (const m of meshes) {
      m.updateMatrix();
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
      for (const v of g.attributes.position.array) pos.push(v);
      for (const v of g.attributes.normal.array) nor.push(v);
      m.geometry.dispose();
      group.remove(m);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const one = new THREE.Mesh(g, material);
    one.castShadow = true;
    group.add(one);
  }
}

// Returns { root, lean, rear, front, pose(phase), R, mats }; root carries position and
// heading, lean rolls about the contact line, rear and front spin with the wheels.
// hat: 'santa' or 'witch' in place of the helmet.
export function makeVehicle(kind, paintColor = '#e84a27', shirtColor = '#13294b', hat = null) {
  const root = new THREE.Group(), lean = new THREE.Group();
  root.add(lean);
  const mat = { paint: lambert(paintColor), helmet: lambert(paintColor), shirt: lambert(shirtColor),
    dark: lambert('#222428'), metal: lambert('#9aa3ad'), skin: lambert('#d9a982'),
    pants: lambert('#2c3440') };
  const kit = {
    mat,
    add(geo, m, pos = [0, 0, 0], shadow = true) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(...pos);
      mesh.castShadow = shadow;
      lean.add(mesh);
      return mesh;
    },
    box: (size, pos, m, shadow) => kit.add(new THREE.BoxGeometry(...size), m, pos, shadow),
    tube(a, b, r, m) {
      const mesh = kit.add(new THREE.CylinderGeometry(r, r, 1, 8), m);
      place(mesh, V(a), V(b));
      return mesh;
    },
    group(pos) {
      const g = new THREE.Group();
      g.position.set(...pos);
      lean.add(g);
      return g;
    },
    wheel(z, R, tyre, spokes) {
      const g = kit.group([0, R, z]);
      const t = new THREE.Mesh(new THREE.TorusGeometry(R - tyre, tyre, 8, 28), mat.dark);
      t.rotation.y = Math.PI / 2;
      t.castShadow = true;
      g.add(t);
      for (let i = 0; i < spokes; i++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.01, (R - tyre) * 2, 0.012), mat.metal);
        s.rotation.x = (i / spokes) * Math.PI;
        g.add(s);
      }
      return g;
    },
    // torso, head, helmet and arms ([shoulder, hand] pairs)
    body({ torso, tilt, head, arms }) {
      const t = kit.add(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), mat.shirt, torso);
      t.rotation.set(...tilt);
      kit.add(new THREE.SphereGeometry(0.13, 14, 10), mat.skin, head);
      if (HATS[hat]) HATS[hat](kit, [head[0], head[1] + 0.04, head[2]]);
      else kit.add(new THREE.SphereGeometry(0.145, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat.helmet,
        [head[0], head[1] + 0.02, head[2]], false);
      for (const [a, b] of arms) kit.tube(a, b, 0.045, mat.shirt);
    },
    // a leg solved from hip and foot, its knee bending towards `bend`
    leg(bend) {
      const THIGH = 0.46, SHIN = 0.45, to = V(bend);
      const thigh = kit.add(new THREE.CylinderGeometry(0.07, 0.06, 1, 8), mat.pants);
      const shin = kit.add(new THREE.CylinderGeometry(0.055, 0.045, 1, 8), mat.pants);
      const solve = (hip, foot) => {
        const dir = foot.clone().sub(hip), d = Math.min(dir.length(), THIGH + SHIN - 1e-3);
        dir.normalize();
        const along = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * d);
        const out = to.clone().addScaledVector(dir, -to.dot(dir)).normalize();
        const knee = hip.clone().addScaledVector(dir, along)
          .addScaledVector(out, Math.sqrt(Math.max(0, THIGH * THIGH - along * along)));
        place(thigh, hip, knee);
        place(shin, knee, foot);
      };
      solve.meshes = [thigh, shin];
      return solve;
    },
  };
  const { moving = [], ...parts } = (VEHICLES[kind] || VEHICLES.bike).build(kit);
  parts.pose(0);
  for (const g of new Set([lean, parts.rear, parts.front])) merge(g, new Set(moving));
  return { root, lean, ...parts, mats: { frame: mat.paint, helmet: mat.helmet, shirt: mat.shirt } };
}

// Seasonal hats; (x, y, z) is the middle of the brim. Tips hang to the rear.
const HATS = {
  santa(k, [x, y, z]) {
    const red = lambert('#c4161c'), white = lambert('#f6f4ef');
    k.add(new THREE.TorusGeometry(0.135, 0.042, 8, 18), white, [x, y, z]).rotation.x = Math.PI / 2;
    const part = (a, b, r0, r1) => {
      const m = k.add(new THREE.CylinderGeometry(r1, r0, 1, 12), red);
      place(m, V(a), V(b));
    };
    const bend = [x, y + 0.2, z + 0.06], tip = [x + 0.03, y + 0.2, z + 0.25];
    part([x, y, z], bend, 0.14, 0.075);
    k.add(new THREE.SphereGeometry(0.075, 10, 8), red, bend);
    part(bend, tip, 0.075, 0.03);
    k.add(new THREE.SphereGeometry(0.055, 10, 8), white, tip);
  },
  witch(k, [x, y, z]) {
    const black = lambert('#1d1a22');
    const part = (a, b, r0, r1, m, n = 16) => place(k.add(new THREE.CylinderGeometry(r1, r0, 1, n), m), V(a), V(b));
    part([x, y, z], [x, y + 0.015, z], 0.29, 0.28, black, 20);
    part([x, y + 0.01, z], [x, y + 0.26, z + 0.03], 0.145, 0.07, black);
    part([x, y + 0.25, z + 0.027], [x + 0.02, y + 0.42, z + 0.12], 0.072, 0.008, black);
    part([x, y + 0.015, z], [x, y + 0.07, z + 0.006], 0.15, 0.14, k.mat.helmet);   // band in the rider's colour
  },
};

// free the GPU buffers of a vehicle that has been taken out of the scene
export function disposeVehicle(v) {
  v.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
}

function bicycle(k) {
  const { paint, dark, metal } = k.mat, R = 0.375, HUB = 0.34;
  const rear = k.wheel(0.52, R, 0.035, 6), front = k.wheel(-0.52, R, 0.035, 6);
  rear.position.y = front.position.y = HUB;
  const BB = [0, 0.33, 0.05], SEAT = [0, 0.86, 0.22], HEAD = [0, 0.82, -0.36];
  k.tube(BB, SEAT, 0.022, paint);
  k.tube(BB, HEAD, 0.024, paint);
  k.tube(SEAT, HEAD, 0.02, paint);
  k.tube([0, HUB, 0.52], BB, 0.016, paint);
  k.tube([0, HUB, 0.52], [0, 0.8, 0.2], 0.014, paint);
  k.tube([0, HUB, -0.52], [0, 0.98, -0.42], 0.018, metal);
  k.tube([-0.24, 1.0, -0.4], [0.24, 1.0, -0.4], 0.016, dark);
  k.box([0.12, 0.04, 0.24], [0, 0.9, 0.24], dark);
  const crank = k.box([0.02, 0.34, 0.03], [0.06, BB[1], BB[2]], metal, false);
  k.body({ torso: [0, 1.25, 0.06], tilt: [-0.55, 0, 0], head: [0, 1.62, -0.12],
    arms: [-1, 1].map((s) => [[s * 0.15, 1.42, -0.06], [s * 0.22, 1.02, -0.4]]) });
  const legs = [-0.11, 0.11].map((x) => ({ x, set: k.leg([0, 0, -1]), hip: V([x, 0.98, 0.18]) }));
  function pose(phase) {
    crank.rotation.x = phase;
    for (const { x, set, hip } of legs) {
      const ph = phase + (x > 0 ? Math.PI : 0);
      set(hip, V([x, BB[1] + Math.cos(ph) * 0.17, BB[2] - Math.sin(ph) * 0.17]));
    }
  }
  return { rear, front, pose, R: HUB, moving: [crank, ...legs.flatMap((l) => l.set.meshes)] };
}

// The rider stands sideways, chest to the right, one foot on each side of the fat tyre.
function onewheel(k) {
  const { paint, dark, metal, shirt } = k.mat, R = 0.15;
  const wheel = k.group([0, R, 0]);
  const drum = (r, w, m) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), m);
    mesh.rotation.z = Math.PI / 2;
    mesh.castShadow = true;
    wheel.add(mesh);
  };
  drum(R, 0.17, dark);
  drum(0.075, 0.18, metal);
  for (const s of [-1, 1]) {
    k.box([0.025, 0.05, 0.76], [s * 0.115, 0.15, 0], metal);
    k.box([0.25, 0.04, 0.21], [0, 0.18, s * 0.28], dark);
    k.box([0.25, 0.06, 0.06], [0, 0.195, s * 0.405], paint).rotation.x = -s * 0.5;
    k.box([0.27, 0.07, 0.1], [0.02, 0.235, s * 0.27], dark);
    const hip = V([-0.06, 0.98, s * 0.09]);
    k.leg([1, 0, 0])(hip, V([-0.04, 0.27, s * 0.27]));
  }
  k.body({ torso: [0, 1.3, 0], tilt: [0, 0, -0.16], head: [0.08, 1.74, -0.02],
    arms: [[[0.04, 1.48, -0.17], [0.2, 1.2, -0.5]], [[0.04, 1.48, 0.17], [0.02, 1.14, 0.46]]] });
  return { rear: wheel, front: wheel, pose() {}, R };
}

function moped(k) {
  const { paint, dark, metal } = k.mat, R = 0.23;
  const rear = k.wheel(0.6, R, 0.065, 3), front = k.wheel(-0.64, R, 0.055, 3);
  // side profile given as (z, y) points, extruded across the width w
  const slab = (pts, w, m) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))),
      { depth: w, bevelEnabled: false });
    g.rotateY(-Math.PI / 2);
    g.translate(w / 2, 0, 0);
    return k.add(g, m);
  };
  slab([[0.06, 0.24], [0.34, 0.24], [0.4, 0.4], [0.5, 0.49], [0.7, 0.49], [0.84, 0.4], [0.92, 0.52],
    [0.86, 0.7], [0.7, 0.76], [0.1, 0.74]], 0.32, paint);
  slab([[-0.36, 0.22], [0.1, 0.22], [0.1, 0.28], [-0.33, 0.28], [-0.45, 0.92], [-0.5, 0.92]], 0.38, paint);
  slab([[-0.9, 0.36], [-0.8, 0.47], [-0.64, 0.51], [-0.48, 0.45], [-0.48, 0.4], [-0.64, 0.465],
    [-0.78, 0.43]], 0.14, paint);
  k.box([0.28, 0.08, 0.62], [0, 0.79, 0.42], dark);
  k.box([0.16, 0.07, 0.03], [0, 0.6, 0.905], lambert('#c62828'), false);
  k.tube([0, R, -0.64], [0, 1.02, -0.45], 0.028, metal);
  k.tube([-0.3, 1.03, -0.42], [0.3, 1.03, -0.42], 0.018, dark);
  k.box([0.2, 0.16, 0.12], [0, 0.98, -0.5], paint);
  k.add(new THREE.SphereGeometry(0.065, 12, 8), lambert('#fff6d8'), [0, 0.98, -0.55], false);
  k.tube([0.2, 0.28, 0.4], [0.2, 0.32, 0.86], 0.035, metal);
  k.body({ torso: [0, 1.22, 0.24], tilt: [-0.2, 0, 0], head: [0, 1.64, 0.12],
    arms: [-1, 1].map((s) => [[s * 0.17, 1.42, 0.16], [s * 0.25, 1.06, -0.4]]) });
  for (const s of [-1, 1]) {
    k.leg([0, 0.3, -1])(V([s * 0.11, 0.9, 0.3]), V([s * 0.12, 0.36, -0.14]));
    k.box([0.1, 0.07, 0.25], [s * 0.12, 0.315, -0.19], dark);
  }
  return { rear, front, pose() {}, R };
}
