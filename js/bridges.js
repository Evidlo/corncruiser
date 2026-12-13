// Grade-separated crossings: bridge decks drawn as solid geometry, and the level logic
// that keeps riders, cars and pedestrians on the deck or underneath it.
// Data: bridges.json from pipeline/map/build_bridges.py (decimetres, x east / y north).
import * as THREE from './lib/three.module.min.js';
import { snowOnTop } from './season.js?v=1';

export const decks = [];
const HEAD = 2.2;        // least headroom under a deck for a rider below (m)
const ENTER = 1.5;       // greatest height gap at which a mover steps onto a deck (m)
const PARAPET = 1.05;    // parapet height above the deck (m)
const PIER_R = 0.5;
const COS_UPPER = Math.cos(30 * Math.PI / 180);
let gy = () => 0;

// Parse decks; gy gives the terrain height, used to tie deck ends to the ground.
export function loadBridges(data, ground) {
  gy = ground;
  decks.length = 0;
  for (const d of (data && data.decks) || []) {
    const n = d.o.length / 2;
    const vx = new Float64Array(n), vz = new Float64Array(n);
    for (let i = 0; i < n; i++) { vx[i] = d.o[2 * i] / 10; vz[i] = -d.o[2 * i + 1] / 10; }
    let cx = 0, cz = 0;
    for (let i = 0; i < n; i++) { cx += vx[i] / n; cz += vz[i] / n; }
    // outward edge normals and offsets: inside where nx * x + nz * z <= off for every edge
    const nx = new Float64Array(n), nz = new Float64Array(n), off = new Float64Array(n);
    const end = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ex = vx[j] - vx[i], ez = vz[j] - vz[i], L = Math.hypot(ex, ez);
      let ux = ez / L, uz = -ex / L;
      if (ux * (cx - vx[i]) + uz * (cz - vz[i]) > 0) { ux = -ux; uz = -uz; }
      nx[i] = ux; nz[i] = uz; off[i] = ux * vx[i] + uz * vz[i];
    }
    for (const i of d.e) end[i] = 1;
    const ax = Math.cos(d.a), az = -Math.sin(d.a);
    // Deck top: the plane through the ground on the seats just inside its ends, so it
    // meets the terrain there; the LiDAR deck plane (shifted to the terrain's datum by the
    // ground beyond the ends) stands in when the ends do not fix a plane.
    const S = new Float64Array(10);    // sums for the least-squares normal equations
    const seats = [];
    for (let i = 0; i < n; i++) {
      if (!end[i]) continue;
      const j = (i + 1) % n;
      for (const f of [0.15, 0.5, 0.85]) {
        const wx = vx[i] + (vx[j] - vx[i]) * f - nx[i] * 0.8;
        const wz = vz[i] + (vz[j] - vz[i]) * f - nz[i] * 0.8;
        const y = gy(wx, wz), x = wx - cx, z = wz - cz;
        seats.push([wx, wz, y]);
        S[0] += 1; S[1] += x; S[2] += z; S[3] += x * x; S[4] += x * z; S[5] += z * z;
        S[6] += y; S[7] += x * y; S[8] += z * y;
      }
    }
    let [A, Bx, Bz] = solve3(S);
    A -= Bx * cx + Bz * cz;
    const [z0, zx, zy] = d.z, c0x = d.c[0] / 10, c0z = -d.c[1] / 10;
    let shift = 0;
    for (const [x, y, z] of d.g) shift += (gy(x / 10, -y / 10) - z) / d.g.length;
    const lidar = z0 - zx * c0x + zy * c0z + shift;
    // the LiDAR plane wins where it meets the ground at the ends better (ends at odd angles)
    const miss = (a, bx, bz) => Math.max(...seats.map(([x, z, y]) => Math.abs(a + bx * x + bz * z - y)));
    if (!Number.isFinite(A) || miss(lidar, zx, -zy) + 0.3 < miss(A, Bx, Bz)) [A, Bx, Bz] = [lidar, zx, -zy];
    let x0 = Infinity, z0w = Infinity, x1 = -Infinity, z1w = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, vx[i]); x1 = Math.max(x1, vx[i]);
      z0w = Math.min(z0w, vz[i]); z1w = Math.max(z1w, vz[i]);
    }
    decks.push({ n, vx, vz, nx, nz, off, end, ax, az, A, Bx, Bz, cx, cz,
      lidarGap: A + Bx * c0x + Bz * c0z - (z0 + shift), t: d.t / 10, kind: d.k, name: d.n,
      piers: d.q.map(([x, y]) => [x / 10, -y / 10]), box: [x0, z0w, x1, z1w] });
  }
}

// deck top height at (x, z); defined everywhere, meaningful inside the footprint
export function deckTop(i, x, z) {
  const d = decks[i];
  return d.A + d.Bx * x + d.Bz * z;
}

// least squares plane y = A + Bx x + Bz z from sums [n, x, z, xx, xz, zz, y, xy, zy]
function solve3(S) {
  const m = [[S[0], S[1], S[2]], [S[1], S[3], S[4]], [S[2], S[4], S[5]]], r = [S[6], S[7], S[8]];
  const det = (q) => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1])
    - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const D = det(m);
  if (!(Math.abs(D) > 1e-6 * S[0] * S[3] * S[5])) return [NaN, 0, 0];
  return [0, 1, 2].map((k) => det(m.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)))) / D);
}

// how far (x, z) lies outside deck i (negative inside), and the edge most crossed
let worstEdge = -1;
function outside(d, x, z) {
  let m = -Infinity;
  for (let i = 0; i < d.n; i++) {
    const v = d.nx[i] * x + d.nz[i] * z - d.off[i];
    if (v > m) { m = v; worstEdge = i; }
  }
  return m;
}

// index of the deck whose footprint holds (x, z), or -1
export function deckAt(x, z) {
  for (let i = 0; i < decks.length; i++) {
    const b = decks[i].box;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
    if (outside(decks[i], x, z) <= 0) return i;
  }
  return -1;
}

// Level of a mover now at (x, z) that was on deck `prev` (-1: ground) at height y:
// it steps onto a deck only where the deck is level with it, and leaves at the footprint.
export function level(prev, x, z, y) {
  const i = deckAt(x, z);
  if (i < 0 || i === prev) return i;
  return Math.abs(deckTop(i, x, z) - y) < ENTER ? i : -1;
}

// level for a mover placed at (x, z) heading along (dx, dz): on a deck if it runs along it
export function levelAlong(x, z, dx, dz) {
  const i = deckAt(x, z);
  if (i < 0) return -1;
  const d = decks[i], L = Math.hypot(dx, dz) || 1;
  return Math.abs(d.ax * dx + d.az * dz) / L > COS_UPPER ? i : -1;
}

// surface height for a mover on deck i (-1: the terrain)
export function surface(i, x, z) {
  return i >= 0 ? deckTop(i, x, z) : gy(x, z);
}

// True if a rider on deck `on` (-1: ground) may not be at (x, z) with feet at height y:
// through a deck's parapet, under a deck with too little headroom, or inside a pier.
export function blocked(on, x, z, y, r) {
  if (on >= 0) {
    const d = decks[on];
    return y < deckTop(on, x, z) + PARAPET && outside(d, x, z) > -r && !d.end[worstEdge];
  }
  for (let i = 0; i < decks.length; i++) {
    const d = decks[i], b = d.box;
    if (x < b[0] - r || x > b[2] + r || z < b[1] - r || z > b[3] + r) continue;
    for (let k = 0; k < d.piers.length; k++) {
      const q = d.piers[k];
      if (y < deckTop(i, q[0], q[1]) - d.t && Math.hypot(x - q[0], z - q[1]) < PIER_R + r) return true;
    }
    if (outside(d, x, z) > 0) continue;
    const top = deckTop(i, x, z);
    if (Math.abs(top - y) < ENTER) continue;     // about to step on
    if (y < top && top - d.t - gy(x, z) < HEAD) return true;
  }
  return false;
}

// Deck a rider moving to (x, z) with feet at height y is on afterwards, or BLOCKED:
// a deck's parapets stop whoever is below their top, from either side; under a deck, piers and
// low headroom do. Jumping up from below doesn't lead onto a deck.
export const BLOCKED = -2;
export function move(was, x, z, y, r) {
  if (!decks.length) return -1;
  if (was >= 0 && blocked(was, x, z, y, r)) return BLOCKED;
  let now = level(was, x, z, y);
  if (now >= 0 && now !== was) {
    const d = decks[now], gap = deckTop(now, x, z) - y, off = outside(d, x, z);
    if (off < -1 && gap > 0.6) now = -1;
    else if (off > -r && !d.end[worstEdge] && -gap < PARAPET) return BLOCKED;
  }
  return now < 0 && blocked(-1, x, z, y, r) ? BLOCKED : now;
}

// Nearest place to p ({x, z}) on deck i that is clear of the parapets, for riders who come down
// on top of one.
export function offParapet(i, p, r) {
  const d = decks[i];
  for (let e = 0; e < d.n; e++) {
    const over = d.end[e] ? 0 : Math.max(0, d.nx[e] * p.x + d.nz[e] * p.z - d.off[e] + r + 0.01);
    p.x -= d.nx[e] * over; p.z -= d.nz[e] * over;
  }
}

// camera height at (x, z) kept out of deck slabs, on the side of the subject at height sy
export function clearCamera(x, z, y, sy) {
  const i = deckAt(x, z);
  if (i < 0) return y;
  const top = deckTop(i, x, z), bottom = top - decks[i].t;
  if (y < bottom - 0.3 || y > top + PARAPET + 0.4) return y;
  return sy < bottom ? bottom - 0.3 : top + PARAPET + 0.4;
}

// Split polylines where they run along a deck: returns the parts left on the ground and
// keeps the parts on decks, which buildBridges draws on the deck tops in `color`.
const stripes = [];
export function cutLines(lines, color) {
  if (!decks.length) return lines;
  const out = [];
  for (const line of lines) {
    const { pts, w } = line;
    let cur = [pts[0]];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      let cut = null;
      for (let i = 0; i < decks.length && !cut; i++) {
        const d = decks[i], b = d.box;
        if (Math.max(ax, bx) < b[0] || Math.min(ax, bx) > b[2]
          || Math.max(az, bz) < b[1] || Math.min(az, bz) > b[3]) continue;
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1e-6 || Math.abs(d.ax * (bx - ax) + d.az * (bz - az)) / L < COS_UPPER) continue;
        // clip the segment to the convex footprint
        let t0 = 0, t1 = 1;
        for (let e = 0; e < d.n && t0 < t1; e++) {
          const pa = d.nx[e] * ax + d.nz[e] * az - d.off[e];
          const pb = d.nx[e] * bx + d.nz[e] * bz - d.off[e];
          if (pa > 0 && pb > 0) t1 = -1;
          else if (pa > 0) t0 = Math.max(t0, pa / (pa - pb));
          else if (pb > 0) t1 = Math.min(t1, pa / (pa - pb));
        }
        if (t1 - t0 > 1e-4) cut = [i, t0, t1];
      }
      if (!cut) { cur.push(pts[k + 1]); continue; }
      const [i, t0, t1] = cut;
      const p0 = [ax + (bx - ax) * t0, az + (bz - az) * t0];
      const p1 = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      if (t0 > 0) cur.push(p0);
      if (cur.length > 1) out.push({ ...line, pts: cur });
      stripes.push({ i, a: p0, b: p1, w, color });
      cur = [p1];
      if (t1 < 1) cur.push(pts[k + 1]);
    }
    if (cur.length > 1) out.push({ ...line, pts: cur });
  }
  return out;
}

const COLORS = { slab: '#8d8981', girder: '#545a61', parapet: '#a7a299', pier: '#9a958c' };

// Solid geometry for every deck (slab, girders, parapets, abutments, piers, stripes),
// merged into a couple of meshes per 600 m tile.
export function buildBridges(scene) {
  const solid = new Map(), marks = new Map();
  const bucket = (map, d) => {
    const k = `${Math.floor(d.cx / 600)},${Math.floor(d.cz / 600)}`;
    if (!map.has(k)) map.set(k, { pos: [], col: [] });
    return map.get(k);
  };
  const col = new THREE.Color();
  for (let i = 0; i < decks.length; i++) {
    const d = decks[i], g = bucket(solid, d);
    const quad = (p, c) => {     // p: four [x, y, z] corners in order
      col.set(c);
      for (const k of [0, 1, 2, 0, 2, 3]) {
        g.pos.push(...p[k]);
        g.col.push(col.r, col.g, col.b);
      }
    };
    const tri = (p, c) => {
      col.set(c);
      for (const q of p) { g.pos.push(...q); g.col.push(col.r, col.g, col.b); }
    };
    const top = (x, z, up = 0) => [x, deckTop(i, x, z) + up, z];
    const side = d.kind === 'rail' ? COLORS.girder : COLORS.slab;
    // lowest ground under the deck: abutments and piers reach down to it
    let low = Infinity;
    for (let a = 0; a <= 8; a++) {
      for (let b = 0; b <= 8; b++) {
        const x = d.box[0] + (d.box[2] - d.box[0]) * a / 8;
        const z = d.box[1] + (d.box[3] - d.box[1]) * b / 8;
        if (outside(d, x, z) < 0) low = Math.min(low, gy(x, z));
      }
    }
    // top and bottom faces (fans over the convex outline)
    for (let k = 1; k + 1 < d.n; k++) {
      const v = [0, k, k + 1].map((q) => [d.vx[q], d.vz[q]]);
      const t = v.map(([x, z]) => top(x, z)), u = v.map(([x, z]) => top(x, z, -d.t));
      tri(t, COLORS.slab);
      tri([u[0], u[2], u[1]], side);
    }
    for (let e = 0; e < d.n; e++) {
      const f = (e + 1) % d.n;
      const ax = d.vx[e], az = d.vz[e], bx = d.vx[f], bz = d.vz[f];
      const L = Math.hypot(bx - ax, bz - az);
      const ix = -d.nx[e] * 0.3, iz = -d.nz[e] * 0.3;
      if (d.end[e]) {
        // abutment: wall under the deck end, down to the lowest ground under the deck
        const sx = -d.nx[e] * 0.6, sz = -d.nz[e] * 0.6;
        quad([[ax + sx, low - 0.5, az + sz], [bx + sx, low - 0.5, bz + sz],
          top(bx + sx, bz + sz, -d.t), top(ax + sx, az + sz, -d.t)], COLORS.pier);
        continue;
      }
      // slab edge (girder), then a parapet on top along the side
      quad([top(ax, az, -d.t), top(bx, bz, -d.t), top(bx, bz), top(ax, az)], side);
      if (L < 0.5) continue;
      const pa = top(ax, az), pb = top(bx, bz), h = PARAPET;
      quad([pa, pb, [bx, pb[1] + h, bz], [ax, pa[1] + h, az]], COLORS.parapet);
      const qa = top(ax + ix, az + iz), qb = top(bx + ix, bz + iz);
      quad([qb, qa, [ax + ix, qa[1] + h, az + iz], [bx + ix, qb[1] + h, bz + iz]], COLORS.parapet);
      quad([[ax, pa[1] + h, az], [bx, pb[1] + h, bz], [bx + ix, qb[1] + h, bz + iz],
        [ax + ix, qa[1] + h, az + iz]], COLORS.parapet);
    }
    for (const [px, pz] of d.piers) {
      const y1 = deckTop(i, px, pz) - d.t, y0 = gy(px, pz) - 0.3, r = PIER_R;
      const c = [[px - r, pz - r], [px + r, pz - r], [px + r, pz + r], [px - r, pz + r]];
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4];
        quad([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], COLORS.pier);
      }
    }
  }
  for (const s of stripes) {
    const d = decks[s.i], g = bucket(marks, d);
    const [ax, az] = s.a, [bx, bz] = s.b, L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) continue;
    const hw = s.w / 2, nx = -(bz - az) / L * hw, nz = (bx - ax) / L * hw;
    col.set(s.color);
    const p = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]
      .map(([x, z]) => [x, deckTop(s.i, x, z) + 0.02, z]);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      g.pos.push(...p[k]);
      g.col.push(col.r, col.g, col.b);
    }
  }
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  solidMat.onBeforeCompile = snowOnTop;
  const markMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  for (const [map, mat] of [[solid, solidMat], [marks, markMat]]) {
    for (const { pos, col: c } of map.values()) {
      if (!pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = mat === solidMat;
      m.receiveShadow = true;
      scene.add(m);
    }
  }
  stripes.length = 0;
}
