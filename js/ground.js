// The ground: the LiDAR terrain as a TIN, point queries on it (gy), and the flat ground
// layers (roads, paths, rails, streams, areas) cut to lie on it. game.js uses this module on
// the main thread and also runs it as a worker that builds the layers while the main
// thread builds the rest of the city (buildLayers, below).
import * as THREE from './lib/three.module.min.js';

// Ground surface: a TIN read from terrain.bin (format in pipeline/map/build_tin.py). Heights are
// metres above its lowest vertex; x east, y north in local metres from (x0, y0).
// A bucket grid of triangles answers point queries; the last hit is tried first.
// World coordinates as in game.js: x east, z south.
export const terrain = {
  ok: false, nv: 0, nt: 0, x0: 0, y0: 0, w: 0, h: 0,
  pos: null,   // Float64Array: x, y, height per vertex (local metres)
  tri: null,   // Uint32Array: 3 vertex indices per triangle, counter-clockwise from above
  co: null,    // Float64Array: 9 per triangle; weights of vertex 2 and 3, and height, each
               // as c0 + c1 * x + c2 * y
  S: 12, gw: 1, gh: 1, start: null, items: null, last: 0,
};
export function loadTerrain(buf) {
  if (!buf || buf.byteLength < 48) return;
  const dv = new DataView(buf), b = new Uint8Array(buf);
  if (dv.getUint32(0, true) !== 0x314E4954) return;
  const nv = dv.getUint32(4, true), nt = dv.getUint32(8, true);
  const x0 = dv.getFloat32(12, true), y0 = dv.getFloat32(16, true);
  const cell = dv.getFloat32(20, true), zs = dv.getFloat32(24, true);
  let p = 48;
  const next = () => {
    let v = 0, s = 0, c;
    do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128);
    return v;
  };
  const pos = new Float64Array(nv * 3);
  for (let k = 0; k < 3; k++) {
    const q = k < 2 ? cell : zs;
    for (let i = 0, acc = 0; i < nv; i++) {
      const v = next();
      acc += v % 2 ? -(v + 1) / 2 : v / 2;
      pos[3 * i + k] = acc * q;
    }
  }
  const tri = new Uint32Array(nt * 3);
  for (let t = 0, a = 0; t < nt * 3;) {
    a += next();
    const n = next() + 1;
    let v0 = a + 1 + next();
    for (let k = 0; k < n; k++) {
      const v1 = a + 1 + next();
      tri[t++] = a; tri[t++] = v0; tri[t++] = v1;
      v0 = v1;
    }
  }
  let w = 0, h = 0;
  for (let i = 0; i < nv; i++) { w = Math.max(w, pos[3 * i]); h = Math.max(h, pos[3 * i + 1]); }
  const co = new Float64Array(nt * 9);
  for (let t = 0; t < nt; t++) {
    const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], C = 3 * tri[3 * t + 2];
    const ax = pos[A], ay = pos[A + 1], bx = pos[B] - ax, by = pos[B + 1] - ay;
    const cx = pos[C] - ax, cy = pos[C + 1] - ay, det = bx * cy - by * cx;
    const dB = pos[B + 2] - pos[A + 2], dC = pos[C + 2] - pos[A + 2], o = 9 * t;
    const c1 = cy / det, c2 = -cx / det, c4 = -by / det, c5 = bx / det;
    const c0 = -(ax * c1 + ay * c2), c3 = -(ax * c4 + ay * c5);
    co[o] = c0; co[o + 1] = c1; co[o + 2] = c2; co[o + 3] = c3; co[o + 4] = c4; co[o + 5] = c5;
    co[o + 6] = pos[A + 2] + c0 * dB + c3 * dC; co[o + 7] = c1 * dB + c4 * dC; co[o + 8] = c2 * dB + c5 * dC;
  }
  // bucket grid: each triangle goes in the cells it overlaps (a cell is skipped when one
  // barycentric weight is negative over all of it)
  const S = terrain.S, gw = Math.ceil(w / S) + 1, gh = Math.ceil(h / S) + 1;
  const count = new Uint32Array(gw * gh + 1);
  const visit = (t, f) => {
    const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], C = 3 * tri[3 * t + 2], o = 9 * t;
    const i0 = Math.floor(Math.min(pos[A], pos[B], pos[C]) / S);
    const i1 = Math.min(gw - 1, Math.floor(Math.max(pos[A], pos[B], pos[C]) / S));
    const j0 = Math.floor(Math.min(pos[A + 1], pos[B + 1], pos[C + 1]) / S);
    const j1 = Math.min(gh - 1, Math.floor(Math.max(pos[A + 1], pos[B + 1], pos[C + 1]) / S));
    const e0 = 1 - co[o] - co[o + 3], e1 = -co[o + 1] - co[o + 4], e2 = -co[o + 2] - co[o + 5];
    for (let i = i0; i <= i1; i++) {
      const xa = i * S, xb = xa + S;
      for (let j = j0; j <= j1; j++) {
        const ya = j * S, yb = ya + S;
        if (co[o] + co[o + 1] * (co[o + 1] > 0 ? xb : xa) + co[o + 2] * (co[o + 2] > 0 ? yb : ya) < 0) continue;
        if (co[o + 3] + co[o + 4] * (co[o + 4] > 0 ? xb : xa) + co[o + 5] * (co[o + 5] > 0 ? yb : ya) < 0) continue;
        if (e0 + e1 * (e1 > 0 ? xb : xa) + e2 * (e2 > 0 ? yb : ya) < 0) continue;
        f(i * gh + j);
      }
    }
  };
  for (let t = 0; t < nt; t++) visit(t, (c) => count[c + 1]++);
  for (let c = 0; c < gw * gh; c++) count[c + 1] += count[c];
  const fill = count.slice(0, gw * gh), items = new Uint32Array(count[gw * gh]);
  for (let t = 0; t < nt; t++) visit(t, (c) => { items[fill[c]++] = t; });
  Object.assign(terrain, { ok: true, nv, nt, x0, y0, w, h, pos, tri, co, gw, gh, start: count, items });
}
// triangle under local (x, y), which must lie inside the TIN; also left in terrain.last
function tinTri(x, y) {
  const { co, S, gh, start, items } = terrain;
  let o = 9 * terrain.last, u = co[o] + co[o + 1] * x + co[o + 2] * y;
  let v = co[o + 3] + co[o + 4] * x + co[o + 5] * y;
  if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) return terrain.last;
  const c = Math.min(terrain.gw - 1, Math.floor(x / S)) * gh + Math.min(gh - 1, Math.floor(y / S));
  let best = terrain.last, bestMin = -Infinity;
  for (let k = start[c], end = start[c + 1]; k < end; k++) {
    const t = items[k];
    o = 9 * t;
    u = co[o] + co[o + 1] * x + co[o + 2] * y;
    v = co[o + 3] + co[o + 4] * x + co[o + 5] * y;
    const m = Math.min(u, v, 1 - u - v);
    if (m >= -1e-9) { terrain.last = t; return t; }
    if (m > bestMin) { bestMin = m; best = t; }
  }
  terrain.last = best;
  return best;
}
// world (x, z) -> ground height on the TIN; points outside it take the nearest edge's height
export function gy(x, z) {
  if (!terrain.ok) return 0;
  const lx = Math.max(0, Math.min(terrain.w, x - terrain.x0));
  const ly = Math.max(0, Math.min(terrain.h, -z - terrain.y0));
  const o = 9 * tinTri(lx, ly), co = terrain.co;
  return co[o + 6] + co[o + 7] * lx + co[o + 8] * ly;
}

// growable vertex buffer: x, y, z per vertex
class Buf {
  constructor() { this.a = new Float32Array(3072); this.n = 0; }
  tri(ax, ay, az, bx, by, bz, cx, cy, cz) {
    if (this.n + 9 > this.a.length) { const g = new Float32Array(this.a.length * 2); g.set(this.a); this.a = g; }
    const a = this.a, n = this.n;
    a[n] = ax; a[n + 1] = ay; a[n + 2] = az; a[n + 3] = bx; a[n + 4] = by; a[n + 5] = bz;
    a[n + 6] = cx; a[n + 7] = cy; a[n + 8] = cz;
    this.n = n + 9;
  }
}

// Emit a ground-hugging triangle (world x, z corners) lifted by `lift`. Where the TIN rises
// above it by more than DRAPE_UP, or drops below it by more than DRAPE_DOWN, it is cut
// along the TIN's edges so that it follows the ground exactly.
const DRAPE_UP = 0.04, DRAPE_DOWN = 0.25;
let drapeStamp = null, drapeMark = 0;
const clipA = new Float64Array(24), clipB = new Float64Array(24), pieces = [];
function drapeTri(out, ax, az, bx, bz, cx, cz, lift) {
  const ha = gy(ax, az), ta = terrain.last, hb = gy(bx, bz), tb = terrain.last;
  const hc = gy(cx, cz), tc = terrain.last;
  const x0 = terrain.x0, y0 = terrain.y0;
  const Ax = ax - x0, Ay = -az - y0, Bx = bx - x0 - Ax, By = -bz - y0 - Ay;
  const Cx = cx - x0 - Ax, Cy = -cz - y0 - Ay, det = Bx * Cy - By * Cx;
  if (!terrain.ok || (ta === tb && tb === tc) || Math.abs(det) < 1e-6) {
    out.tri(ax, ha + lift, az, bx, hb + lift, bz, cx, hc + lift, cz);
    return;
  }
  const { pos: P, tri, co, S, gw, gh, start, items } = terrain;
  if (!drapeStamp || drapeStamp.length !== terrain.nt) drapeStamp = new Int32Array(terrain.nt);
  drapeMark++;
  const lx0 = Math.min(0, Bx, Cx) + Ax, lx1 = Math.max(0, Bx, Cx) + Ax;
  const ly0 = Math.min(0, By, Cy) + Ay, ly1 = Math.max(0, By, Cy) + Ay;
  // slope of the uncut triangle
  const gx = ((hb - ha) * Cy - (hc - ha) * By) / det, gz = ((hc - ha) * Bx - (hb - ha) * Cx) / det;
  pieces.length = 0;
  let up = 0, down = 0;
  for (let i = Math.max(0, Math.floor(lx0 / S)); i <= Math.min(gw - 1, Math.floor(lx1 / S)); i++) {
    for (let j = Math.max(0, Math.floor(ly0 / S)); j <= Math.min(gh - 1, Math.floor(ly1 / S)); j++) {
      const c = i * gh + j;
      for (let k = start[c]; k < start[c + 1]; k++) {
        const t = items[k];
        if (drapeStamp[t] === drapeMark) continue;
        drapeStamp[t] = drapeMark;
        // skip TIN triangles that one edge of either triangle separates from the other
        const o = 9 * t;
        const u0 = co[o] + co[o + 1] * Ax + co[o + 2] * Ay, u1 = u0 + co[o + 1] * Bx + co[o + 2] * By;
        const u2 = u0 + co[o + 1] * Cx + co[o + 2] * Cy;
        if (u0 < 0 && u1 < 0 && u2 < 0) continue;
        const v0 = co[o + 3] + co[o + 4] * Ax + co[o + 5] * Ay, v1 = v0 + co[o + 4] * Bx + co[o + 5] * By;
        const v2 = v0 + co[o + 4] * Cx + co[o + 5] * Cy;
        if (v0 < 0 && v1 < 0 && v2 < 0) continue;
        if (u0 + v0 > 1 && u1 + v1 > 1 && u2 + v2 > 1) continue;
        const p0 = 3 * tri[3 * t], p1 = 3 * tri[3 * t + 1], p2 = 3 * tri[3 * t + 2];
        const s0 = ((P[p0] - Ax) * Cy - (P[p0 + 1] - Ay) * Cx) * det;
        const s1 = ((P[p1] - Ax) * Cy - (P[p1 + 1] - Ay) * Cx) * det;
        const s2 = ((P[p2] - Ax) * Cy - (P[p2 + 1] - Ay) * Cx) * det;
        if (s0 < 0 && s1 < 0 && s2 < 0) continue;
        const r0 = (Bx * (P[p0 + 1] - Ay) - By * (P[p0] - Ax)) * det;
        const r1 = (Bx * (P[p1 + 1] - Ay) - By * (P[p1] - Ax)) * det;
        const r2 = (Bx * (P[p2 + 1] - Ay) - By * (P[p2] - Ax)) * det;
        if (r0 < 0 && r1 < 0 && r2 < 0) continue;
        const dd = det * det;
        if (s0 + r0 > dd && s1 + r1 > dd && s2 + r2 > dd) continue;
        // Sutherland-Hodgman: this triangle clipped by the TIN triangle's three edges
        let src = clipA, dst = clipB, n = 3;
        src[0] = Ax; src[1] = Ay; src[2] = Ax + Bx; src[3] = Ay + By; src[4] = Ax + Cx; src[5] = Ay + Cy;
        for (let e = 0; e < 3 && n > 0; e++) {
          const p = 3 * tri[3 * t + e], q = 3 * tri[3 * t + (e + 1) % 3];
          const px = P[p], py = P[p + 1], ex = P[q] - px, ey = P[q + 1] - py;
          let m = 0, sx = src[2 * n - 2], sy = src[2 * n - 1];
          let sd = ex * (sy - py) - ey * (sx - px);
          for (let r = 0; r < n; r++) {
            const qx = src[2 * r], qy = src[2 * r + 1], qd = ex * (qy - py) - ey * (qx - px);
            if ((sd >= 0) !== (qd >= 0)) {
              const f = sd / (sd - qd);
              dst[m++] = sx + (qx - sx) * f; dst[m++] = sy + (qy - sy) * f;
            }
            if (qd >= 0) { dst[m++] = qx; dst[m++] = qy; }
            sx = qx; sy = qy; sd = qd;
          }
          n = m / 2;
          const sw = src; src = dst; dst = sw;
        }
        if (n < 3) continue;
        pieces.push(n);
        for (let r = 0; r < n; r++) {
          const x = src[2 * r], y = src[2 * r + 1], h = co[o + 6] + co[o + 7] * x + co[o + 8] * y;
          const d = h - ha - gx * (x - Ax) - gz * (y - Ay);   // TIN minus the uncut triangle
          up = Math.max(up, d); down = Math.max(down, -d);
          pieces.push(x, y, h);
        }
      }
    }
  }
  if (up < DRAPE_UP && down < DRAPE_DOWN) {
    out.tri(ax, ha + lift, az, bx, hb + lift, bz, cx, hc + lift, cz);
    return;
  }
  // On each of this triangle's own edges where an uncut neighbour would be accepted, keep
  // the edge straight, as the neighbour's is, so that no crack opens between them.
  const onEdge = (x, y) => {
    const rx = x - Ax, ry = y - Ay, u = (rx * Cy - ry * Cx) / det, v = (Bx * ry - By * rx) / det;
    return (Math.abs(v) < 1e-6 ? 1 : 0) | (Math.abs(u) < 1e-6 ? 2 : 0) | (Math.abs(u + v - 1) < 1e-6 ? 4 : 0);
  };
  let bent = 0;
  for (let k = 0; k < pieces.length; k += 1 + 3 * pieces[k]) {
    for (let r = 0, g = k + 1; r < pieces[k]; r++, g += 3) {
      const e = onEdge(pieces[g], pieces[g + 1]);
      const d = pieces[g + 2] - ha - gx * (pieces[g] - Ax) - gz * (pieces[g + 1] - Ay);
      if (e && (d >= DRAPE_UP || -d >= DRAPE_DOWN)) bent |= e;
    }
  }
  for (let k = 0; k < pieces.length; k += 1 + 3 * pieces[k]) {
    for (let r = 0, g = k + 1; r < pieces[k]; r++, g += 3) {
      const e = onEdge(pieces[g], pieces[g + 1]);
      if (e && !(e & bent)) pieces[g + 2] = ha + gx * (pieces[g] - Ax) + gz * (pieces[g + 1] - Ay);
    }
  }
  for (let k = 0; k < pieces.length;) {
    const n = pieces[k], f = k + 1;
    for (let r = 1; r + 1 < n; r++) {
      const g = f + 3 * r, h = g + 3;
      out.tri(pieces[f] + x0, pieces[f + 2] + lift, -(pieces[f + 1] + y0),
        pieces[g] + x0, pieces[g + 2] + lift, -(pieces[g + 1] + y0),
        pieces[h] + x0, pieces[h + 2] + lift, -(pieces[h + 1] + y0));
    }
    k += 1 + 3 * n;
  }
}

// Fill the outer wedge where a ribbon turns at (cx, cz): arriving along unit (d1x, d1z),
// leaving along (d2x, d2z), half widths h1 and h2. Sharp turns get a rounded corner.
function bevel(tri, cx, cz, d1x, d1z, d2x, d2z, h1, h2) {
  const dot = d1x * d2x + d1z * d2z, ang = Math.acos(Math.max(-1, Math.min(1, dot)));
  if (Math.max(h1, h2) * ang < 0.01) return;
  const s = d2x * -d1z + d2z * d1x > 0 ? -1 : 1;
  const px = cx - s * d1z * h1, pz = cz + s * d1x * h1, qx = cx - s * d2z * h2, qz = cz + s * d2x * h2;
  if (dot > 0.5) { tri(cx, cz, px, pz, qx, qz); return; }
  const mx = d1x - d2x, mz = d1z - d2z, r = Math.max(h1, h2) / Math.hypot(mx, mz);
  tri(cx, cz, px, pz, cx + mx * r, cz + mz * r);
  tri(cx, cz, cx + mx * r, cz + mz * r, qx, qz);
}

const tileKey = (x, z) => `${Math.floor(x / 600)},${Math.floor(z / 600)}`;
function tileBuf(tiles, x, z) {
  const k = tileKey(x, z);
  let b = tiles.get(k);
  if (!b) tiles.set(k, (b = new Buf()));
  return b;
}

// Ribbons along polylines: xz holds world x, z of all points, line k is points
// starts[k] to starts[k + 1] - 1 with width w[k]. Bends inside a line and ends shared by
// several lines are filled so that no wedges open between pieces.
function ribbonTiles({ xz, starts, w, lift }) {
  const tiles = new Map(), ends = new Map();
  let out = null;
  const tri = (ax, az, bx, bz, cx, cz) => drapeTri(out, ax, az, bx, bz, cx, cz, lift);
  for (let k = 0; k + 1 < starts.length; k++) {
    const hw = w[k] / 2, q = [];
    for (let i = starts[k]; i < starts[k + 1]; i++) {
      const x = xz[2 * i], z = xz[2 * i + 1], l = q.length;
      if (!l || Math.hypot(x - q[l - 2], z - q[l - 1]) > 1e-3) q.push(x, z);
    }
    const n = q.length / 2 - 1;
    if (n < 1) continue;
    out = tileBuf(tiles, q[0], q[1]);
    const dir = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) {
      const ax = q[2 * i], az = q[2 * i + 1], bx = q[2 * i + 2], bz = q[2 * i + 3];
      const L = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / L, dz = (bz - az) / L;
      const nx = -dz * hw, nz = dx * hw;
      dir[2 * i] = dx; dir[2 * i + 1] = dz;
      tri(ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz);
      tri(ax + nx, az + nz, bx - nx, bz - nz, ax - nx, az - nz);
    }
    for (let i = 1; i < n; i++) {
      bevel(tri, q[2 * i], q[2 * i + 1], dir[2 * i - 2], dir[2 * i - 1], dir[2 * i], dir[2 * i + 1], hw, hw);
    }
    // ends, keyed by position in centimetres, with the direction away from them
    for (const [x, z, ux, uz] of [[q[0], q[1], dir[0], dir[1]],
      [q[2 * n], q[2 * n + 1], -dir[2 * n - 2], -dir[2 * n - 1]]]) {
      const key = Math.round(x * 100) * 1e7 + Math.round(z * 100);
      let e = ends.get(key);
      if (!e) ends.set(key, (e = []));
      e.push([ux, uz, hw, x, z]);
    }
  }
  for (const e of ends.values()) {
    if (e.length < 2) continue;
    const cx = e[0][3], cz = e[0][4];
    out = tileBuf(tiles, cx, cz);
    if (e.length === 2) {
      bevel(tri, cx, cz, -e[0][0], -e[0][1], e[1][0], e[1][1], e[0][2], e[1][2]);
      continue;
    }
    // three or more lines: fill between neighbouring ends, going round the point
    e.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
    for (let i = 0; i < e.length; i++) {
      const [ux, uz, h1] = e[i], [vx, vz, h2] = e[(i + 1) % e.length];
      if (ux * vz - uz * vx <= 0) continue;   // gap of half a turn or more
      tri(cx, cz, cx - uz * h1, cz + ux * h1, cx + vz * h2, cz - vx * h2);
    }
  }
  return tiles;
}

// Area polygons: xy holds map x, y (north) of all rings, ring k is points starts[k] to
// starts[k + 1] - 1.
function areaTiles({ xy, starts, lift }) {
  const tiles = new Map();
  for (let k = 0; k + 1 < starts.length; k++) {
    const pts = [];
    for (let i = starts[k]; i < starts[k + 1]; i++) pts.push(new THREE.Vector2(xy[2 * i], xy[2 * i + 1]));
    if (pts.length < 3) continue;
    const out = tileBuf(tiles, pts[0].x, -pts[0].y);
    let faces = [];
    try { faces = THREE.ShapeUtils.triangulateShape(pts, []); } catch (e) { continue; }
    for (const [i, j, l] of faces) {
      // counter-clockwise when seen from above (+y)
      const cross = (pts[j].x - pts[i].x) * (pts[l].y - pts[i].y) - (pts[j].y - pts[i].y) * (pts[l].x - pts[i].x);
      const [a, b, c] = cross > 0 ? [pts[i], pts[j], pts[l]] : [pts[i], pts[l], pts[j]];
      drapeTri(out, a.x, -a.y, b.x, -b.y, c.x, -c.y, lift);
    }
  }
  return tiles;
}

// Geometry of ground layers: per job (see ribbonTiles, areaTiles; kind 'ribbon' or 'area')
// a list of tiles {pos, nrm}, every triangle facing up. Ribbons get upward normals,
// areas their faces' normals.
export function buildLayers(jobs) {
  return jobs.map((job) => {
    const tiles = job.kind === 'ribbon' ? ribbonTiles(job) : areaTiles(job);
    return [...tiles.values()].filter((b) => b.n).map((b) => {
      const pos = b.a.slice(0, b.n), nrm = new Float32Array(b.n);
      for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        let ux = pos[i + 3] - ax, uy = pos[i + 4] - ay, uz = pos[i + 5] - az;
        let vx = pos[i + 6] - ax, vy = pos[i + 7] - ay, vz = pos[i + 8] - az;
        if (ux * vz - uz * vx > 0) {
          for (let k = 3; k < 6; k++) { const t = pos[i + k]; pos[i + k] = pos[i + k + 3]; pos[i + k + 3] = t; }
          [ux, uy, uz, vx, vy, vz] = [vx, vy, vz, ux, uy, uz];
        }
        let nx = 0, ny = 1, nz = 0;
        if (job.kind === 'area') {
          nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l; ny /= l; nz /= l;
        }
        for (let k = 0; k < 9; k += 3) { nrm[i + k] = nx; nrm[i + k + 1] = ny; nrm[i + k + 2] = nz; }
      }
      return { pos, nrm };
    });
  });
}

// as a worker: {tin: ArrayBuffer, jobs} in, layers out
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    loadTerrain(data.tin);
    const layers = buildLayers(data.jobs);
    self.postMessage(layers, layers.flat().flatMap((t) => [t.pos.buffer, t.nrm.buffer]));
  };
}
