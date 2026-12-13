// Collisions with free shapes, taken from the triangles that are drawn: landmarks modelled in
// code, vaults and shaped roofs. Riders stand on whatever faces up and are stopped by whatever
// crosses their body. World coordinates as in game.js: x east, y up, z south.

const CELL = 6;
const REACH = 0.6;   // triangles are listed this far beyond their own box (m); > a rider's radius
// heights above the feet at which the body is checked; the lowest is just over game.js's STEP_UP
const BODY = [0.42, 0.85, 1.25, 1.7];

export class Solids {
  constructor() { this.cells = new Map(); this.v = []; }

  cell(x, z) { return this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)); }

  /** Add one triangle, given as three [x, y, z] corners, counter-clockwise from outside. */
  tri(a, b, c) {
    const i = this.v.length;
    this.v.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    const x0 = Math.floor((Math.min(a[0], b[0], c[0]) - REACH) / CELL);
    const x1 = Math.floor((Math.max(a[0], b[0], c[0]) + REACH) / CELL);
    const z0 = Math.floor((Math.min(a[2], b[2], c[2]) - REACH) / CELL);
    const z1 = Math.floor((Math.max(a[2], b[2], c[2]) + REACH) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = ix * 65536 + iz, list = this.cells.get(k);
        if (list) list.push(i); else this.cells.set(k, [i]);
      }
    }
  }

  /** Add the triangles of a flat position array, moved by (x, y, z). */
  add(pos, x, y, z) {
    const at = (i) => [pos[i] + x, pos[i + 1] + y, pos[i + 2] + z];
    for (let i = 0; i < pos.length; i += 9) this.tri(at(i), at(i + 3), at(i + 6));
  }

  /** Height of the highest surface facing up at (x, z) that is not above y, or -Infinity. */
  top(x, z, y) {
    const list = this.cell(x, z), v = this.v;
    let best = -Infinity;
    if (!list) return best;
    for (const i of list) {
      const ax = v[i], az = v[i + 2], ux = v[i + 3] - ax, uz = v[i + 5] - az;
      const wx = v[i + 6] - ax, wz = v[i + 8] - az, d = uz * wx - ux * wz;   // > 0: faces up
      if (d < 1e-6) continue;
      const px = x - ax, pz = z - az, s = (pz * wx - px * wz) / d, t = (uz * px - ux * pz) / d;
      if (s < 0 || t < 0 || s + t > 1) continue;
      const h = v[i + 1] + s * (v[i + 4] - v[i + 1]) + t * (v[i + 7] - v[i + 1]);
      if (h > best && h <= y) best = h;
    }
    return best;
  }

  /**
   * Move `p` ({x, z}) out of the triangles that cross a body of radius r with its feet at
   * height y. Returns the direction of the last push as [x, z], or null if there was none.
   */
  push(p, y, r) {
    const list = this.cell(p.x, p.z), v = this.v;
    let out = null;
    if (!list) return out;
    for (const i of list) {
      for (const up of BODY) {
        // the triangle's cut at this height, a segment (ax, az)-(bx, bz)
        const h = y + up;
        let n = 0, ax = 0, az = 0, bx = 0, bz = 0;
        for (let e = 0; e < 9; e += 3) {
          const j = i + e, k = i + (e + 3) % 9, hj = v[j + 1], hk = v[k + 1];
          if ((hj > h) === (hk > h)) continue;
          const f = (h - hj) / (hk - hj), x = v[j] + f * (v[k] - v[j]);
          const z = v[j + 2] + f * (v[k + 2] - v[j + 2]);
          if (n++) { bx = x; bz = z; } else { ax = x; az = z; }
        }
        if (n < 2) continue;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L2)) : 0;
        const ox = p.x - ax - t * dx, oz = p.z - az - t * dz, d = Math.sqrt(ox * ox + oz * oz);
        if (d >= r || d < 1e-6) continue;
        p.x += (ox / d) * (r - d); p.z += (oz / d) * (r - d);
        out = [ox / d, oz / d];
      }
    }
    return out;
  }

  /** How far along the line from a to b ([x, y, z]) it meets a triangle: 0-1, or 1 if nowhere. */
  sight(a, b) {
    const v = this.v, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const steps = Math.ceil(Math.hypot(dx, dz) / (CELL / 2)) || 1;
    let best = 1, last = null;
    for (let k = 0; k <= steps; k++) {
      const list = this.cell(a[0] + (dx * k) / steps, a[2] + (dz * k) / steps);
      if (!list || list === last) continue;
      last = list;
      for (const i of list) {
        const ux = v[i + 3] - v[i], uy = v[i + 4] - v[i + 1], uz = v[i + 5] - v[i + 2];
        const wx = v[i + 6] - v[i], wy = v[i + 7] - v[i + 1], wz = v[i + 8] - v[i + 2];
        const qx = dy * wz - dz * wy, qy = dz * wx - dx * wz, qz = dx * wy - dy * wx;
        const det = ux * qx + uy * qy + uz * qz;
        if (Math.abs(det) < 1e-9) continue;
        const sx = a[0] - v[i], sy = a[1] - v[i + 1], sz = a[2] - v[i + 2];
        const s = (sx * qx + sy * qy + sz * qz) / det;
        if (s < 0 || s > 1) continue;
        const rx = sy * uz - sz * uy, ry = sz * ux - sx * uz, rz = sx * uy - sy * ux;
        const t = (dx * rx + dy * ry + dz * rz) / det;
        if (t < 0 || s + t > 1) continue;
        const f = (wx * rx + wy * ry + wz * rz) / det;
        if (f > 0 && f < best) best = f;
      }
    }
    return best;
  }
}
