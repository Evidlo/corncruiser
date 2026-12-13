// Headstones in the cemeteries south of campus: a few low-poly stone shapes drawn as
// InstancedMeshes in square tiles (distance-culled like trees), set out in rows that skip
// paths, roads, buildings and tree trunks. Upright stones join the tree collision grid.
import * as THREE from './lib/three.module.min.js';
import { snowOnTop } from './season.js?v=1';

// OSM landuse=cemetery outlines (x east, y north, decimetres from the map origin)
const CEMETERIES = [
  // Mount Hope
  [-4234, -7791, -4228, -9755, 2176, -9706, 2135, -7127, -4219, -7205, -4241, -7232],
  // Roselawn
  [-6197, -7804, -6114, -7803, -4234, -7791, -4228, -9755, -6060, -9759, -6141, -9727,
    -6184, -9667],
  // Saint Mary's (partly beyond the map's south edge)
  [-16155, -17895, -15654, -17901, -15645, -18437, -14960, -18450, -14943, -17912,
    -14737, -17897, -14686, -17766, -14687, -17601, -14686, -17204, -14701, -15112,
    -14690, -14430, -14691, -13932, -15257, -13943, -15659, -13941],
];
const TILE = 128;
const ROW = 4.2, SLOT = 2.6;          // row spacing, spacing along a row (m)
const EDGE = 2.5;                    // keep-out from the cemetery fence (m)
const ROAD_GAP = 1.2;                // keep-out beyond a path's half width (m)
const TRUNK_GAP = 1.3;

// Convex outline (x, y pairs, counter-clockwise) extruded `d` deep along z, without its
// bottom edge, as flat-shaded non-indexed triangles.
function prism(outline, d) {
  const n = outline.length / 2, pos = [];
  const v = (i, z) => [outline[2 * (i % n)], outline[2 * (i % n) + 1], z];
  for (let i = 1; i + 1 < n; i++) {
    pos.push(...v(0, d / 2), ...v(i, d / 2), ...v(i + 1, d / 2));
    pos.push(...v(0, -d / 2), ...v(i + 1, -d / 2), ...v(i, -d / 2));
  }
  for (let i = 1; i < n; i++) {   // edge 0 -> 1 is the bottom
    const a = v(i, d / 2), b = v(i + 1, d / 2), c = v(i + 1, -d / 2), e = v(i, -d / 2);
    pos.push(...a, ...e, ...c, ...a, ...c, ...b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
const box = (w, h, d, y = 0) =>
  prism([-w / 2, y, w / 2, y, w / 2, y + h, -w / 2, y + h], d);

function merge(...parts) {
  const pos = [];
  for (const p of parts) pos.push(...p.getAttribute('position').array);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function shapes() {
  const arch = [-0.32, 0, 0.32, 0, 0.32, 0.62, 0.2, 0.82, -0.2, 0.82, -0.32, 0.62];
  const taper = new THREE.CylinderGeometry(0.17, 0.27, 2.3, 4, 1, true).toNonIndexed();
  taper.rotateY(Math.PI / 4); taper.translate(0, 0.55 + 1.15, 0);
  const tip = new THREE.ConeGeometry(0.17, 0.3, 4, 1, true).toNonIndexed();
  tip.rotateY(Math.PI / 4); tip.translate(0, 2.85 + 0.15, 0);
  // [geometry, collision radius, share]: slab, arched, family block, obelisk, cross
  return [
    [merge(box(0.72, 0.82, 0.16)), 0.3, 0.46],
    [merge(prism(arch, 0.14)), 0.28, 0.3],
    [merge(box(1.5, 0.25, 0.75), box(1.25, 0.85, 0.42, 0.25)), 0.75, 0.1],
    [merge(box(0.8, 0.55, 0.8), taper, tip), 0.45, 0.07],
    [merge(box(0.6, 0.3, 0.4), box(0.16, 1.35, 0.14, 0.3), box(0.66, 0.16, 0.14, 1.12)),
      0.3, 0.07],
  ];
}

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(a, b) {
  let t = Math.imul(a, 73856093) ^ Math.imul(b, 19349663);
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

function inRing(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > y) !== (r[j + 1] > y) &&
      x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  }
  return c;
}
function segDist(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (L2 + 1e-9)));
  const ex = x - ax - t * dx, ey = y - ay - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
}
function edgeDist(x, y, r) {
  let d = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    d = Math.min(d, segDist(x, y, r[j], r[j + 1], r[i], r[i + 1]));
  }
  return d;
}

/**
 * Builds the headstones and adds them to the scene (none with ?tombs=0).
 *
 * Args:
 *   scene: THREE.Scene.
 *   data: map.json contents (uses `roads` and `bounds`).
 *   env: {gy, insideBuilding, onCarriageway, treeGrid, mobile} from game.js;
 *     treeGrid entries are [x, z, r, height] and receive the upright stones.
 *
 * Returns:
 *   Number of stones placed.
 */
export function buildTombs(scene, data, env) {
  if (new URLSearchParams(location.search).get('tombs') === '0') return 0;
  const { gy, insideBuilding, onCarriageway, treeGrid } = env;
  const rand = rng(4242);
  const budget = env.mobile ? 1000 : 2350;
  const [bx0, by0, bx1, by1] = data.bounds;
  const rings = CEMETERIES.map((r) => r.map((v) => v / 10));
  // path segments near the cemeteries, in an 8 m grid
  const CELL = 8, segs = new Map(), cellKey = (ix, iy) => ix * 65536 + iy;
  const boxes = rings.map((r) => {
    const xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2 === 1);
    return [Math.min(...xs) - 10, Math.min(...ys) - 10, Math.max(...xs) + 10,
      Math.max(...ys) + 10];
  });
  for (const rd of data.roads) {
    const p = rd.p, hw = rd.w / 20 + ROAD_GAP;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i] / 10, ay = p[i + 1] / 10, bx = p[i + 2] / 10, by = p[i + 3] / 10;
      const x0 = Math.min(ax, bx) - hw, x1 = Math.max(ax, bx) + hw;
      const y0 = Math.min(ay, by) - hw, y1 = Math.max(ay, by) + hw;
      if (!boxes.some((b) => x1 > b[0] && x0 < b[2] && y1 > b[1] && y0 < b[3])) continue;
      for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
        for (let iy = Math.floor(y0 / CELL); iy <= Math.floor(y1 / CELL); iy++) {
          const k = cellKey(ix, iy);
          if (!segs.has(k)) segs.set(k, []);
          segs.get(k).push([ax, ay, bx, by, hw]);
        }
      }
    }
  }
  const onPath = (x, y) =>
    (segs.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))) || [])
      .some(([ax, ay, bx, by, hw]) => segDist(x, y, ax, ay, bx, by) < hw);

  // candidate slots: rows across each cemetery's longest edge, stones facing along it
  const slots = [];
  for (const ring of rings) {
    let ang = 0, best = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const L = Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]);
      if (L > best) {
        best = L;
        ang = Math.atan2(ring[i + 1] - ring[j + 1], ring[i] - ring[j]);
      }
    }
    ang += Math.PI / 2;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const u = ring[i] * ux + ring[i + 1] * uy, v = -ring[i] * uy + ring[i + 1] * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u);
      v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    for (let v = v0 + EDGE; v < v1; v += ROW) {
      const iv = Math.round(v / ROW);
      for (let u = u0 + EDGE; u < u1; u += SLOT) {
        const iu = Math.round(u / SLOT);
        // family plots: 18 x 17 m blocks, some empty, of mixed density and style
        const bu = Math.floor(iu / 7), bv = Math.floor(iv / 4);
        const fill = Math.max(0, hash(bu, bv) * 1.5 - 0.35);
        if (fill <= 0) continue;
        const x = u * ux - v * uy, y = u * uy + v * ux;
        if (x < bx0 + 5 || x > bx1 - 5 || y < by0 + 5 || y > by1 - 5) continue;
        if (!inRing(x, y, ring) || edgeDist(x, y, ring) < EDGE) continue;
        slots.push({ x, z: -y, ang, fill, old: hash(bv, bu) });
      }
    }
  }
  let total = 0;
  for (const s of slots) total += s.fill;
  const keep = Math.min(1, budget / Math.max(total, 1));

  // thin to the budget, then drop slots on paths, in buildings or at tree trunks; pick a
  // shape per stone, old blocks leaning towards arched stones and obelisks
  const kinds = shapes(), tiles = new Map();
  for (const s of slots) {
    if (rand() > s.fill * keep) continue;
    const { x, z } = s;
    if (onPath(x, -z) || onCarriageway(x, z, 1.5) || insideBuilding(x, z) ||
      insideBuilding(x + 1.5, z) || insideBuilding(x - 1.5, z) ||
      insideBuilding(x, z + 1.5) || insideBuilding(x, z - 1.5)) continue;
    const trunks = treeGrid.query(x, z);
    if (trunks.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < TRUNK_GAP)) continue;
    let r = rand(), k = 0;
    const share = kinds.map(([, , sh], i) =>
      sh * (i === 1 || i === 3 ? 0.5 + s.old : 1.5 - s.old));
    r *= share.reduce((a, b) => a + b);
    while (k < share.length - 1 && r > share[k]) r -= share[k++];
    const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
    if (!tiles.has(key)) tiles.set(key, kinds.map(() => []));
    tiles.get(key)[k].push(s);
  }

  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  mat.onBeforeCompile = snowOnTop;
  const greys = ['#8e9093', '#a9a8a3', '#6c6f73', '#c8c5bc', '#9b8b85', '#595b5f',
    '#b6b3aa', '#7d7a76'];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const cull = env.mobile ? 150 : 240;
  let placed = 0;
  for (const lists of tiles.values()) {
    lists.forEach((list, k) => {
      if (!list.length) return;
      const [geo, cr] = kinds[k];
      geo.computeBoundingBox();
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((s, i) => {
        const tilt = 0.015 + s.old * 0.06;
        const turn = k === 2 && rand() < 0.3 ? Math.PI / 2 : 0;
        const yaw = s.ang + (rand() - 0.5) * 0.12 + turn;
        q.setFromEuler(e.set((rand() - 0.5) * tilt, yaw, (rand() - 0.5) * tilt, 'YXZ'));
        const f = 0.85 + rand() * 0.3;
        sc.set(f, f * (0.9 + rand() * 0.25), f);
        m.compose(p.set(s.x, gy(s.x, s.z) - 0.06, s.z), q, sc);
        mesh.setMatrixAt(i, m);
        c.set(greys[Math.floor(rand() * greys.length)]);
        mesh.setColorAt(i, c.offsetHSL(0, 0, (rand() - 0.5) * 0.08));
        treeGrid.addBox(s.x - 1, s.z - 1, s.x + 1, s.z + 1, [s.x, s.z, cr * f,
          geo.boundingBox.max.y * sc.y - 0.06]);
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.cullDist = cull;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      placed += list.length;
    });
  }
  return placed;
}
