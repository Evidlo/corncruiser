// Bus shelters: a thin dark roof on posts, glazed at the back and both ends, with a bench, open
// towards the road. pipeline/map/fix_shelters.py marks them in map.json: t: 'bus', o: the bearing of the
// open side. Their posts and panes are far too small for the walls of an ordinary building.
import * as THREE from './lib/three.module.min.js';

const DARK = new THREE.Color('#2e343a'), PANE = new THREE.Color('#9db4bf'), WOOD = new THREE.Color('#8a6a4a');
const PALE = new THREE.Color('#c9ced0'), SIGN = new THREE.Color('#1f4e9c');

/**
 * Draw one shelter over the outline `ring` (Vector2s, x east and y north) standing at height `y`.
 * Returns the walls that stop a rider, as [ax, az, bx, bz] in world coordinates.
 */
export function drawShelter(gb, ring, bearing, y, height) {
  const t = (bearing * Math.PI) / 180, f = [Math.sin(t), Math.cos(t)], r = [-f[1], f[0]];
  const rs = ring.map((p) => p.x * r[0] + p.y * r[1]), ds = ring.map((p) => p.x * f[0] + p.y * f[1]);
  const r0 = Math.min(...rs), r1 = Math.max(...rs), d0 = Math.min(...ds), d1 = Math.max(...ds);
  const P = (a, b, h) => [a * r[0] + b * f[0], h, -(a * r[1] + b * f[1])];
  const quad = (pts, n, col) => {
    const u = pts[1].map((v, i) => v - pts[0][i]), w = pts[2].map((v, i) => v - pts[0][i]);
    const s = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
    const q = s < 0 ? [pts[0], pts[3], pts[2], pts[1]] : pts;
    gb.tri(q[0], q[1], q[2], n, col); gb.tri(q[0], q[2], q[3], n, col);
  };
  const R = [r[0], 0, -r[1]], F = [f[0], 0, -f[1]], neg = (v) => v.map((k) => -k);
  const box = (a0, a1, b0, b1, h0, h1, col) => {
    quad([P(a0, b1, h0), P(a1, b1, h0), P(a1, b1, h1), P(a0, b1, h1)], F, col);
    quad([P(a0, b0, h0), P(a1, b0, h0), P(a1, b0, h1), P(a0, b0, h1)], neg(F), col);
    quad([P(a1, b0, h0), P(a1, b1, h0), P(a1, b1, h1), P(a1, b0, h1)], R, col);
    quad([P(a0, b0, h0), P(a0, b1, h0), P(a0, b1, h1), P(a0, b0, h1)], neg(R), col);
    quad([P(a0, b0, h1), P(a1, b0, h1), P(a1, b1, h1), P(a0, b1, h1)], [0, 1, 0], col);
    quad([P(a0, b0, h0), P(a1, b0, h0), P(a1, b1, h0), P(a0, b1, h0)], [0, -1, 0], col);
  };
  const p = 0.05, top = y + height, n = Math.max(2, Math.round((r1 - r0) / 1.4)), step = (r1 - r0 - 2 * p) / n;
  box(r0 - 0.15, r1 + 0.15, d0 - 0.12, d1 + 0.3, top - 0.14, top, DARK);
  for (let i = 0; i <= n; i++) box(r0 + i * step, r0 + i * step + 2 * p, d0, d0 + 2 * p, y - 0.3, top - 0.14, DARK);
  for (const a of [r0, r1 - 2 * p]) box(a, a + 2 * p, d1 - 2 * p, d1, y - 0.3, top - 0.14, DARK);
  // panes stop short of the ground and the roof
  for (let i = 0; i < n; i++) box(r0 + i * step + 2 * p, r0 + (i + 1) * step, d0 + 0.03, d0 + 0.06, y + 0.3, top - 0.45, PANE);
  for (const a of [r0 + 0.03, r1 - 0.06]) box(a, a + 0.03, d0 + 2 * p, d0 + (d1 - d0) * 0.72, y + 0.3, top - 0.45, PANE);
  const m = (r0 + r1) / 2, half = Math.min(1.2, (r1 - r0) * 0.3);
  if (d1 - d0 > 0.9) box(m - half, m + half, d0 + 0.2, d0 + 0.6, y + 0.42, y + 0.5, WOOD);
  // the stop's sign, beside the open side
  box(r1 + 0.5, r1 + 0.56, d1 + 0.2, d1 + 0.26, y - 0.3, y + 2.7, PALE);
  box(r1 + 0.36, r1 + 0.7, d1 + 0.21, d1 + 0.25, y + 2.1, y + 2.7, SIGN);
  const line = (a, b) => { const u = P(...a, 0), v = P(...b, 0); return [u[0], u[2], v[0], v[2]]; };
  return [line([r0, d0], [r1, d0]), line([r0, d0], [r0, d1]), line([r1, d0], [r1, d1])];
}

/** Posts under the corners of a pavilion's roof. */
export function drawPosts(gb, ring, y, top) {
  for (const q of ring) {
    const cx = ring.reduce((t, v) => t + v.x, 0) / ring.length, cy = ring.reduce((t, v) => t + v.y, 0) / ring.length;
    const l = Math.hypot(q.x - cx, q.y - cy) || 1, k = Math.max(0, l - 0.4) / l, x = cx + (q.x - cx) * k, z = -(cy + (q.y - cy) * k), w = 0.14;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = [x + (nx - nz) * w, z + (nz + nx) * w], b = [x + (nx + nz) * w, z + (nz - nx) * w];
      const A0 = [a[0], y - 0.4, a[1]], B0 = [b[0], y - 0.4, b[1]], A1 = [a[0], top, a[1]], B1 = [b[0], top, b[1]];
      gb.tri(A0, B0, B1, [nx, 0, nz], WOOD); gb.tri(A0, B1, A1, [nx, 0, nz], WOOD);
    }
  }
}
