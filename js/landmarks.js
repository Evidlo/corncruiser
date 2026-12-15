// Hand-built landmarks. Positions are map metres (x east, y north); u is height above the
// landmark's base. Heights and tower positions come from LiDAR, looks from Wikimedia photos.
import * as THREE from './lib/three.module.min.js';
import { snowOnTop } from './season.js?v=1';

const TAU = Math.PI * 2, HALF = Math.PI / 2;
const BRICK = '#995444', WHITE = '#f1eee6', STONE = '#8a7c6b', STEEL = '#323b41', GLASS = '#2c343c';

// Parts in these colours get courses of stone blocks (1) or bricks (2), like other buildings
const MASONRY = { [STONE]: 1, [BRICK]: 2, '#96523f': 2, '#8f4634': 2, '#8a5444': 2, '#b58a55': 2 };
const BLOCK_M = [0, 1.1, 0.22];  // length of one block or brick

/** Collects coloured geometry into one mesh, around an origin at map point (x, y). */
class Model {
  constructor(x, y) { Object.assign(this, { x, y, pos: [], nor: [], col: [], wall: [] }); }
  add(geo, colour, x, y, u, rot = [0, 0, 0], scale = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x - this.x, u, this.y - y),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(colour);
    const P = g.attributes.position, N = g.attributes.normal, kind = MASONRY[colour] || 0;
    this.pos.push(...P.array);
    this.nor.push(...N.array);
    // wall coordinates: metres along the wall and up it, and the masonry (none on flat tops).
    // Round walls are measured about their axis, in whole blocks so that the seam closes.
    const { radiusTop: r0 = 0, radiusBottom: r1 = 0 } = geo.parameters || {};
    const round = geo.type === 'CylinderGeometry' && BLOCK_M[kind]
      * Math.max(1, Math.round((Math.PI * (r0 + r1)) / BLOCK_M[kind]));
    for (let i = 0; i < P.count; i++) {
      this.col.push(c.r, c.g, c.b);
      const nx = N.getX(i), nz = N.getZ(i), l = Math.hypot(nx, nz);
      const along = round ? g.attributes.uv.getX(i) * round : (P.getX(i) * nz - P.getZ(i) * nx) / (l || 1);
      this.wall.push(along, P.getY(i), l > 0.7 ? kind : 0);
    }
    return this;
  }
  box(x0, x1, y0, y1, u0, u1, colour) {
    return this.add(new THREE.BoxGeometry(x1 - x0, u1 - u0, y1 - y0), colour, (x0 + x1) / 2, (y0 + y1) / 2, (u0 + u1) / 2);
  }
  // centred box, turned by `turn` about the vertical
  block(x, y, u0, u1, w, d, colour, turn = 0) {
    return this.add(new THREE.BoxGeometry(w, u1 - u0, d), colour, x, y, (u0 + u1) / 2, [0, turn, 0]);
  }
  cyl(x, y, u0, u1, r0, r1, colour, n = 14, turn = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, u1 - u0, n), colour, x, y, (u0 + u1) / 2, [0, turn, 0]);
  }
  ball(x, y, u, r, colour, scale = [1, 1, 1]) { return this.add(new THREE.SphereGeometry(r, 10, 7), colour, x, y, u, [0, 0, 0], scale); }
  // surface of revolution: profile [[radius, u], ...] from the bottom up
  spin(x, y, profile, colour, n = 28) {
    const pts = profile.map(([r, u]) => new THREE.Vector2(Math.max(r, 0.001), u));
    const g = new THREE.LatheGeometry(pts, n).toNonIndexed();
    g.computeVertexNormals();
    return this.add(g, colour, x, y, 0);
  }
  pyramid(x, y, u0, u1, half, colour) { return this.add(new THREE.ConeGeometry(half * Math.SQRT2, u1 - u0, 4), colour, x, y, (u0 + u1) / 2, [0, Math.PI / 4, 0]); }
  // flat outline [[s, u], ...] standing at (x, y), `turn` 0 facing south, thickness t
  plate(outline, t, colour, x, y, turn = 0, out = 0) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map((p) => new THREE.Vector2(...p))), { depth: t, bevelEnabled: false });
    g.translate(0, 0, out);
    return this.add(g, colour, x, y, 0, [0, turn, 0]);
  }
  // profile [[x, u], ...] swept from y0 to y1
  sweep(profile, y0, y1, colour) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(profile.map((p) => new THREE.Vector2(...p))), { depth: y1 - y0, bevelEnabled: false });
    g.translate(-this.x, 0, this.y - y1);
    return this.add(g, colour, this.x, this.y, 0);
  }
  mesh(base, material) {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of [['position', this.pos], ['normal', this.nor], ['color', this.col], ['wall', this.wall]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.position.set(this.x, base, -this.y);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
const range = (n, f) => [...Array(n).keys()].map(f);
// tall opening with a round top
const arch = (w, u0, u1) => [[-w / 2, u0], [w / 2, u0], ...range(9, (i) => [(w / 2) * Math.cos((i / 8) * Math.PI), u1 - w / 2 + (w / 2) * Math.sin((i / 8) * Math.PI)])];
const FACES = [[0, -1, 0], [1, 0, HALF], [0, 1, Math.PI], [-1, 0, -HALF]];  // outward x, y; turn

// ---- models ----------------------------------------------------------------------------
function bellTower() {
  const X = -102, Y = -461.5, m = new Model(X, Y), W = 5.1, T = 1.0;
  // one half of a side: from the corner in to a narrow slot, opening out above into a tall U
  const inner = [[0.65, 0], [0.65, 18.2], ...range(8, (i) => { const a = (i / 7) * HALF; return [0.65 + 2.1 * Math.sin(a), 18.2 + 4 * (1 - Math.cos(a))]; }),
    [2.75, 38.2], ...range(5, (i) => { const a = (i / 4) * HALF; return [2.75 + 1.5 * Math.sin(a), 38.2 + 1.8 * (1 - Math.cos(a))]; })];
  const half = [...inner, [W, 40], [W, 0]];
  const edge = [...inner.slice(1), ...inner.slice(1).reverse().map(([s, u]) => [s + 0.4, u - 0.15])];
  for (const [ox, oy, turn] of FACES) {
    for (const s of [1, -1]) {
      const flip = (pts) => pts.map(([a, u]) => [a * s, u]);
      m.plate(flip(half), T, BRICK, X + ox * (W - T), Y + oy * (W - T), turn);
      m.plate(flip(edge), T + 0.16, '#d8cfb8', X + ox * (W - T), Y + oy * (W - T), turn, -0.08);
    }
  }
  // walkways across the shaft
  for (const u of [20.5, 25, 29.5, 34.5]) {
    m.block(X, Y, u, u + 0.35, 6.6, 1.2, STEEL).block(X, Y, u, u + 0.35, 1.2, 6.6, STEEL);
    m.block(X, Y + 0.6, u + 1.1, u + 1.2, 6.4, 0.08, STEEL).block(X, Y - 0.6, u + 1.1, u + 1.2, 6.4, 0.08, STEEL);
  }
  // open cage of bells
  const posts = [[4.1, 2.3], [2.3, 4.1], [-2.3, 4.1], [-4.1, 2.3], [-4.1, -2.3], [-2.3, -4.1], [2.3, -4.1], [4.1, -2.3]];
  posts.forEach(([a, b], i) => {
    m.cyl(X + a, Y + b, 38.4, 50.8, 0.2, 0.2, STEEL, 6);
    const [c, d] = posts[(i + 1) % 8], l = Math.hypot(c - a, d - b), t = Math.atan2(d - b, c - a);
    for (const u of [40.2, 42.6, 44, 46.3, 47.7, 50.2]) m.block(X + (a + c) / 2, Y + (b + d) / 2, u, u + 0.28, l, 0.2, STEEL, t);
  });
  const bell = (a, b, u, r) => m.spin(X + a, Y + b, [[r, u], [r * 0.95, u + r * 0.12], [r * 0.62, u + r * 0.8], [r * 0.5, u + r * 1.5], [r * 0.15, u + r * 1.75]], '#8f7d58', 10);
  for (const s of [1, -1]) {
    for (const u of [40.8, 44.5, 48.3]) {
      bell(0, 3.3 * s, u, 0.8); bell(3.3 * s, 0, u, 0.8);
      for (const k of [-1.5, 1.5]) { bell(k, 3.3 * s, u + 0.3, 0.55); bell(3.3 * s, k, u + 0.3, 0.55); }
    }
    for (const u of [43, 46.7]) for (const k of [-1.6, -0.8, 0, 0.8, 1.6]) { bell(k, 3.6 * s, u, 0.24); bell(3.6 * s, k, u, 0.24); }
  }
  bell(0, 0, 38.2, 1.0);
  m.cyl(X, Y, 50.6, 50.9, 5.9, 5.9, '#2c2b2e', 8, Math.PI / 8).cyl(X, Y, 50.9, 56.4, 5.9, 3.2, '#3f3d41', 8, Math.PI / 8);
  return m;
}

function unionTop() {
  const X = -104, Y = 298.8, m = new Model(X, Y);
  for (const [x, y] of [[-118, 292.5], [-118, 304], [-91, 304], [-91, 292.5]]) {
    m.block(x, y, 15, 25.4, 1.6, 2.8, BRICK).block(x, y, 22.2, 22.6, 1.9, 3.1, '#d8cfc0').block(x, y, 25.4, 25.9, 2, 3.2, '#b9b09e');
  }
  // cupola: clock stage, open lantern, bell-shaped roof
  m.block(X, Y, 19, 24.2, 5, 5, WHITE).block(X, Y, 24.2, 24.7, 5.8, 5.8, WHITE);
  for (const [ox, oy, t] of FACES) m.add(new THREE.CylinderGeometry(1.15, 1.15, 0.12, 20), '#4f93c9', X + ox * 2.54, Y + oy * 2.54, 22.6, [HALF, 0, -t]);
  m.cyl(X, Y, 24.7, 25.6, 2.1, 2.1, WHITE, 8).cyl(X, Y, 25.6, 28.6, 0.9, 0.9, '#5c646a', 8);
  for (let i = 0; i < 8; i++) m.cyl(X + 1.85 * Math.cos((i * TAU) / 8), Y + 1.85 * Math.sin((i * TAU) / 8), 25.6, 28.6, 0.3, 0.27, WHITE, 8);
  m.cyl(X, Y, 28.6, 29.3, 2.4, 2.6, WHITE, 8);
  m.spin(X, Y, [[2.6, 29.3], [2, 29.9], [1.55, 30.9], [1.2, 31.6], [0.5, 32.2], [0, 32.3]], '#3a332e', 16);
  m.ball(X, Y, 32.7, 0.45, '#6f9c8e').cyl(X, Y, 33, 35, 0.07, 0.05, '#4c5357', 5).block(X, Y, 34, 34.15, 1.6, 0.08, '#6f9c8e');
  return m;
}

function altgeld() {
  const X = -192.2, Y = 279.6, m = new Model(X, Y), H = 4.7;
  m.block(X, Y, 0, 33, 2 * H, 2 * H, STONE).block(X, Y, 13.4, 14, 2 * H + 0.4, 2 * H + 0.4, '#75685a').block(X, Y, 28, 28.5, 2 * H + 0.4, 2 * H + 0.4, '#75685a').block(X, Y, 32.2, 33.2, 2 * H + 0.7, 2 * H + 0.7, '#75685a');
  for (const [ox, oy, t] of FACES) {
    const c = Math.cos(t), s = Math.sin(t);
    const at = (k, o, p, col) => m.plate(p, 0.15, col, X + ox * H + c * k, Y + oy * H + s * k, t, o);
    for (const k of [-2.1, 0, 2.1]) { at(k, -0.05, arch(1.75, 15, 27.2), '#a39379'); at(k, 0, arch(1.3, 15.2, 26.8), '#1c1917'); }
    for (const k of [-2.6, -1.3, 0, 1.3, 2.6]) at(k, 0, arch(0.85, 29, 31.6), '#1c1917');
  }
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      const x = X + a * H, y = Y + b * H;
      m.cyl(x, y, 0, 34, 1.2, 1.15, STONE, 12).cyl(x, y, 34, 34.4, 1.35, 1.35, '#75685a', 12).cyl(x, y, 34.4, 36.8, 1.3, 0.1, '#6b6156', 12).ball(x, y, 37, 0.25, '#6b6156');
    }
  }
  m.pyramid(X, Y, 33.2, 42.5, H - 0.1, '#c65538').ball(X, Y, 42.7, 0.35, '#c65538');
  // round corner room
  m.cyl(-213.4, 281.8, -1, 13.6, 3.7, 3.7, STONE, 12).cyl(-213.4, 281.8, 13.6, 14, 4.2, 4.2, '#cfc8b8', 12).cyl(-213.4, 281.8, 14, 19, 4.1, 0.1, '#7d776c', 12);
  return m;
}

function foellinger() {
  const X = -100.9, Y = -117.9, m = new Model(X, Y), C = '#6f9c8e';
  m.cyl(X, Y, 15, 17.2, 19.3, 19.3, '#7fa899', 40);
  m.spin(X, Y, [[19.6, 17.2], [18.4, 18.2], [15, 20.8], [11, 23.6], [7, 25.9], [4.6, 26.9]], C, 40);
  for (let i = 0; i < 20; i++) {
    const a = (i * TAU) / 20, pts = [[18.8, 18.1], [15, 20.9], [11, 23.7], [7, 26], [4.6, 27]];
    pts.slice(1).forEach(([r1, u1], k) => {
      const [r0, u0] = pts[k], g = new THREE.BoxGeometry(Math.hypot(r1 - r0, u1 - u0) + 0.1, 0.18, 0.35);
      g.rotateZ(Math.atan2(u1 - u0, r1 - r0)); g.translate((r0 + r1) / 2, (u0 + u1) / 2, 0); g.rotateY(a);
      m.add(g, '#5d877a', X, Y, 0);
    });
  }
  m.cyl(X, Y, 26.8, 27.5, 4.8, 4.8, '#3e4a4a', 24).cyl(X, Y, 27.5, 28.9, 4.2, 1.6, '#4b5a58', 24);
  return m;
}

function observatory() {
  const X = -11, Y = -193.5, m = new Model(X, Y);
  m.cyl(X, Y, 5.2, 5.6, 6.6, 6.6, '#e4dfc4', 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8, b = a + TAU / 8, x0 = 6.3 * Math.cos(a), y0 = 6.3 * Math.sin(a), x1 = 6.3 * Math.cos(b), y1 = 6.3 * Math.sin(b);
    for (const u of [5.9, 6.55]) m.block(X + (x0 + x1) / 2, Y + (y0 + y1) / 2, u, u + 0.1, Math.hypot(x1 - x0, y1 - y0), 0.1, '#e4dfc4', Math.atan2(y1 - y0, x1 - x0));
    m.block(X + x0, Y + y0, 5.6, 6.8, 0.25, 0.25, '#e4dfc4');
  }
  m.cyl(X, Y, 5.6, 8.1, 4.5, 4.5, '#b58a55', 20).cyl(X, Y, 8.1, 8.5, 5.4, 5.4, '#e4dfc4', 24);
  m.spin(X, Y, [[5, 8.5], [5.05, 9.6], ...range(7, (i) => [5 * Math.cos((i / 6) * HALF), 9.6 + 4.2 * Math.sin((i / 6) * HALF)])], '#cdd2d6', 24);
  m.cyl(X, Y, 13.7, 15, 0.06, 0.06, '#555555', 5);
  return m;
}

function stateFarm() {
  const X = -843.4, Y = -1188, m = new Model(X, Y), N = 96;
  // folded-plate saucer: 24 pleats that deepen towards the rim
  const pleat = (k, r) => 1.5 * (r / 61) ** 2 * Math.cos((k * 24 * TAU) / N);
  const shell = (prof, colour, sign) => {
    const pos = [];
    const at = (k, [r, u]) => [r * Math.cos((k * TAU) / N), u + sign * pleat(k, r), r * Math.sin((k * TAU) / N)];
    for (let i = 0; i + 1 < prof.length; i++) {
      for (let k = 0; k < N; k++) {
        const a = at(k, prof[i]), b = at(k + 1, prof[i]), c = at(k + 1, prof[i + 1]), d = at(k, prof[i + 1]);
        pos.push(...a, ...d, ...c, ...a, ...c, ...b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    m.add(g, colour, X, Y, 0);
  };
  shell([[61.5, 13.4], [57, 15.8], [50, 20], [40, 25.5], [30, 29], [20, 31.2], [10, 32.4], [0.01, 32.8]], '#ece9e2', 1);
  shell([[40, 2], [46, 4], [54, 8.5], [61.5, 12.6]], '#bdb6a8', 1);
  shell([[61.5, 12.6], [61.5, 13.4]], '#d5d0c4', 1);
  m.cyl(X, Y, 2.5, 9, 45, 49, '#39434b', 48).cyl(X, Y, 32.6, 33.8, 4, 3.4, '#cfcac0', 20);
  return m;
}

function stadium() {
  const X = -848, Y = -855, m = new Model(X, Y), SEAT = '#b3b7bb', TRIM = '#cfc3ab', S = -922, N = -788;
  // the bowl: the ground inside lies 3 m below the base, which is the ground at the west wall
  const LOW = -4, FRONT = -2.85;
  m.box(-888, -808, -932, -782, LOW, -2.9, '#4c8a43').box(-874, -825, -907, -798, -2.9, -2.8, '#5a9a4c');
  m.box(-874, -825, -907, -898, -2.8, -2.75, '#e06a32').box(-874, -825, -807, -798, -2.8, -2.75, '#e06a32');
  for (let i = 0; i < 11; i++) m.box(-874, -825, -898.1 + i * 9.1, -897.8 + i * 9.1, -2.8, -2.74, '#f2f2ee');
  // east: two decks in front of the arcaded outer wall
  m.sweep([[-808, LOW], [-808, FRONT], [-788, 6], [-788, 14], [-757, 32.5], [-757, LOW]], S, N, SEAT);
  m.box(-757, -750, S, N, -1, 29, BRICK).box(-757.3, -749.6, S, N, 28.2, 29.4, TRIM).box(-757.2, -749.7, S, N, 11, 11.8, TRIM);
  // west: lower deck and outer wall; the press box is its own building
  m.sweep([[-890, LOW], [-920, LOW], [-920, 18], [-913, 15], [-913, 5], [-890, FRONT]], S, N, SEAT);
  m.box(-949, -944, S, N, -1, 27, BRICK).box(-949.4, -943.6, S, N, 26.2, 27.4, TRIM).box(-949.3, -943.7, S, N, 11, 11.8, TRIM);
  for (let y = S + 5; y < N - 3; y += 7.6) {
    for (const [x, t] of [[-749.9, HALF], [-949.1, -HALF]]) {
      m.plate(arch(4.4, 0.5, 9.8), 0.12, '#3a2c28', x, y, t);
      for (const k of [-1.2, 1.2]) m.plate(arch(1.5, 14, 24), 0.12, '#4a4a4c', x, y + k * 1.1, t);
    }
  }
  // south horseshoe
  const ring = (a, r, s) => [-848 + r * Math.cos(a), -922 - s * Math.sin(a)];
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI, b = ((i + 1) / 18) * Math.PI;
    const [p, q, r, s] = [ring(a, 42, 9), ring(b, 42, 9), ring(b, 72, 37), ring(a, 72, 37)];
    const tri = (...v) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v.flatMap(([x, y, u]) => [x - X, u, Y - y]), 3)); g.computeVertexNormals(); return g; };
    m.add(tri([...p, FRONT], [...r, 10.5], [...s, 10.5], [...p, FRONT], [...q, FRONT], [...r, 10.5]), SEAT, X, Y, 0);
    m.add(tri([...s, -1], [...r, -1], [...r, 10.5], [...s, -1], [...r, 10.5], [...s, 10.5]).scale(1, 1, 1), BRICK, X, Y, 0);
    m.add(tri([...s, -1], [...r, 10.5], [...r, -1], [...s, -1], [...s, 10.5], [...r, 10.5]), BRICK, X, Y, 0);
  }
  // north end
  m.box(-892, -812, -766, -753, LOW, 13.5, BRICK).box(-892.3, -811.7, -766.3, -752.7, 12.8, 14, TRIM);
  m.box(-890, -814, -766.5, -765.8, 2, 11, '#4a5560');
  // corner towers
  for (const x of [-931, -769]) {
    for (const y of [-774, -932]) {
      m.block(x, y, LOW, 25, 33, 21, BRICK).block(x, y, 11, 11.9, 33.6, 21.6, TRIM).block(x, y, 24.2, 25.8, 34, 22, TRIM).pyramid(x, y, 25.8, 29, 5.5, '#93aaa8');
      for (const [oy, t] of [[-10.6, 0], [10.6, Math.PI]]) for (const k of [-6, 0, 6]) m.plate([[-1.6, 14], [1.6, 14], [1.6, 22.5], [-1.6, 22.5]], 0.15, '#6a675f', x + k, y + oy, t);
    }
  }
  return m;
}

function barn(X, Y, wall, top) {
  const m = new Model(X, Y);
  m.cyl(X, Y, -1, 2.6, 9.7, 9.7, '#8a5444', 28).cyl(X, Y, 2.6, wall, 9.6, 9.6, '#dcd8ce', 28);
  for (let i = 0; i < 14; i++) { const a = (i * TAU) / 14; m.block(X + 9.62 * Math.cos(a), Y + 9.62 * Math.sin(a), 2.8, 4, 0.12, 1.1, GLASS, a); }
  m.spin(X, Y, [[10.5, wall - 0.2], [8.2, wall + (top - wall) * 0.55], [4, wall + (top - wall) * 0.9], [1.4, top - 0.3]], '#6d645a', 28);
  m.cyl(X, Y, top - 0.6, top + 1.2, 1.3, 1.3, '#dcd8ce', 10).cyl(X, Y, top + 1.2, top + 2.4, 1.7, 0.1, '#6d645a', 10);
  return m;
}

function armory() {
  const X = -508, Y = -246, m = new Model(X, Y);
  for (const [x, y] of [[-571, -211], [-571, -284], [-443.5, -211], [-443.5, -284]]) m.block(x, y, 0, 12.4, 15, 11, '#96523f').block(x, y, 12, 13, 15.6, 11.6, '#cfc3ab');
  for (const [x, t] of [[-576.4, -HALF], [-440.6, HALF]]) {
    m.plate(range(19, (i) => { const a = (i / 18) * Math.PI; return [26 * Math.cos(a), 10 + 17.5 * Math.sin(a)]; }), 0.2, '#48565f', x, Y, t);
    for (let k = -4; k <= 4; k++) m.plate([[k * 5.5 - 0.35, 10], [k * 5.5 + 0.35, 10], [k * 5.5 + 0.35, 10 + 17.4 * Math.sqrt(Math.max(0, 1 - (k * 5.5 / 26) ** 2))], [k * 5.5 - 0.35, 10 + 17.4 * Math.sqrt(Math.max(0, 1 - (k * 5.5 / 26) ** 2))]], 0.35, '#b9b2a2', x, Y, t);
    for (const u of [15, 20]) { const w = 26 * Math.sqrt(1 - ((u - 10) / 17.5) ** 2); m.plate([[-w, u], [w, u], [w, u + 0.4], [-w, u + 0.4]], 0.3, '#b9b2a2', x, Y, t); }
  }
  return m;
}

function courthouse() {
  const X = 1620, Y = 575, m = new Model(X, Y), R = '#8f4634', H = 4.4;
  m.block(X, Y, 0, 26, 2 * H, 2 * H, R).block(X, Y, 18.5, 19.1, 2 * H + 0.5, 2 * H + 0.5, '#70382b').block(X, Y, 25.6, 26.4, 2 * H + 0.8, 2 * H + 0.8, '#70382b');
  for (const [ox, oy, t] of FACES) {
    const c = Math.cos(t), s = Math.sin(t);
    for (const k of [-1.7, 1.7]) m.plate(arch(1.7, 19.6, 24.6), 0.12, '#211a18', X + ox * H + c * k, Y + oy * H + s * k, t);
    m.add(new THREE.CylinderGeometry(1.3, 1.3, 0.2, 20), '#f3efe0', X + ox * (H + 0.02), Y + oy * (H + 0.02), 16.6, [HALF, 0, -t]);
    m.plate([[-2.2, 26.2], [2.2, 26.2], [0, 30]], 0.8, R, X + ox * (H - 0.6), Y + oy * (H - 0.6), t);
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) m.cyl(X + a * H, Y + b * H, 14, 28, 0.9, 0.9, R, 10).cyl(X + a * H, Y + b * H, 28, 31, 1, 0.1, '#6b5a50', 10);
  m.cyl(X, Y, 26.2, 41, 4.6, 0.1, '#6f5f55', 8).cyl(X, Y, 41, 43, 0.07, 0.05, '#555555', 5);
  return m;
}

function almaMater() {
  const X = -207, Y = 323, m = new Model(X, Y), B = '#54402f', G = '#8b8178';
  m.block(X, Y, 0, 0.35, 5.6, 4.2, '#8f8a86').block(X, Y, 0.35, 2, 4.4, 2.8, G).block(X, Y + 0.5, 0.35, 2.05, 2.6, 2.6, G).block(X, Y, 2, 2.15, 4.5, 2.9, '#6d5f50');
  // throne
  m.block(X, Y - 0.7, 2.1, 4.4, 1.9, 0.8, B).block(X - 0.85, Y - 0.2, 2.1, 3.5, 0.35, 1.3, B).block(X + 0.85, Y - 0.2, 2.1, 3.5, 0.35, 1.3, B);
  // Alma Mater, arms spread, facing north
  m.spin(X, Y + 0.5, [[0.8, 2.1], [0.62, 3.2], [0.46, 4.3], [0.52, 4.9], [0.6, 5.25], [0.2, 5.5], [0.16, 5.65]], B, 12).ball(X, Y + 0.52, 5.95, 0.32, B, [0.9, 1.15, 1]);
  for (const s of [1, -1]) {
    m.add(new THREE.CylinderGeometry(0.17, 0.13, 1.5, 8), B, X + s * 1.15, Y + 0.7, 5.2, [0, s * 0.25, s * 1.5]);
    m.add(new THREE.CylinderGeometry(0.16, 0.5, 1.2, 8), B, X + s * 0.85, Y + 0.6, 4.62, [0, 0, s * 0.18], [1, 1, 0.5]);
    m.ball(X + s * 1.95, Y + 0.85, 5.3, 0.15, B, [1.5, 0.6, 1]);
    // Labor and Learning
    m.spin(X + s * 1.65, Y - 0.35, [[0.55, 2.1], [0.42, 3.1], [0.36, 3.9], [0.48, 4.6], [0.18, 4.9], [0.14, 5]], B, 10).ball(X + s * 1.6, Y - 0.3, 5.25, 0.28, B);
    m.add(new THREE.CylinderGeometry(0.13, 0.12, 1.1, 7), B, X + s * 1.3, Y - 0.05, 4.2, [0.3, 0, s * 0.8]);
  }
  return m;
}

// ---- design specs for walls (format: pipeline/designs/prompts/) ------------------------------
const win = (style, width, height, sill, more = {}) => ({ style, width, height, sill, group: 1, panes_x: 2, panes_y: 3, surround: 'lintel', ...more });
const plainBrick = (wall, color) => ({ face: 0, wall_height_m: wall, storeys: [{ count: 1, height: 1, material: 'brick', color, window: { style: 'none' } }],
  bay_width_m: 5, cornice: { height_m: 0.5, overhang_m: 0.1, color: '#5a3227' }, roof: { type: 'flat', color: '#8d8780' }, features: [] });
const UNION = { face: 0, wall_height_m: 14, bay_width_m: 4.3, trim_color: '#ded5c4', frame_color: '#f6f4ee',
  storeys: [{ height: 1.15, material: 'brick', color: BRICK, band: true, window: win('rect', 0.36, 0.58, 0.2, { panes_x: 4, panes_y: 6 }) },
    { height: 1.1, material: 'brick', color: BRICK, window: win('rect', 0.36, 0.6, 0.16, { panes_x: 4, panes_y: 6 }) },
    { height: 0.9, material: 'brick', color: BRICK, window: win('rect', 0.36, 0.52, 0.2, { panes_x: 4, panes_y: 4 }) }],
  cornice: { height_m: 1, overhang_m: 0.6, color: WHITE }, roof: { type: 'sloped', height_m: 7, color: '#40362f' },
  entrance: { at: 0.473, width_m: 9, height_m: 3.6, style: 'glass', color: '#dddddd' },
  features: [{ type: 'portico', at: 0.473, width_m: 17, height_m: 6.6, depth_m: 5, columns: 8, pediment: false, color: WHITE },
    { type: 'gable', at: 0.473, width_m: 16, height_m: 5.2, bottom_m: 14, color: WHITE }, { type: 'dormers', count: 10, width_m: 2, color: WHITE }] };
const UNION_LOW = { face: 180, wall_height_m: 6.8, bay_width_m: 4.4, trim_color: WHITE, frame_color: '#f6f4ee',
  storeys: [{ height: 1, material: 'brick', color: BRICK, window: win('rect', 0.4, 0.5, 0.2, { panes_x: 4, panes_y: 5 }) }],
  cornice: { height_m: 0.6, overhang_m: 0.3, color: WHITE }, roof: { type: 'flat', color: '#9a948a' }, features: [] };
const UNION_SOUTH = { ...UNION, face: 180, wall_height_m: 14.5,
  storeys: [{ ...UNION.storeys[0], window: win('arched', 0.55, 0.72, 0.06, { panes_x: 4, panes_y: 5, surround: 'full' }) }, UNION.storeys[1], UNION.storeys[2]],
  entrance: { at: 0.5, width_m: 8, height_m: 3.6, style: 'glass', color: '#dddddd' },
  features: [{ type: 'portico', at: 0.5, width_m: 30, height_m: 5.4, depth_m: 4, columns: 10, pediment: false, color: WHITE }, { type: 'dormers', count: 9, width_m: 2, color: WHITE }] };
const ALTGELD = { face: 0, wall_height_m: 13.5, bay_width_m: 4.6, trim_color: '#a3937a', frame_color: '#d9cfb8',
  storeys: [{ height: 1.1, material: 'stone', color: '#8f8170', band: true, window: win('rect', 0.32, 0.5, 0.24) },
    { height: 1.15, material: 'stone', color: STONE, window: win('arched', 0.5, 0.6, 0.12, { group: 2 }) }, { height: 0.35, material: 'stone', color: STONE, window: { style: 'none' } }],
  cornice: { height_m: 0.4, overhang_m: 0.3, color: '#6f6356' }, roof: { type: 'sloped', height_m: 5.5, color: '#5d554e' },
  entrance: { at: 0.52, width_m: 4.4, height_m: 6, style: 'arch', color: '#3a2a20' },
  features: [{ type: 'gable', at: 0.52, width_m: 14.5, height_m: 7, bottom_m: 13.3, color: STONE }] };
const FOELLINGER = { face: 0, wall_height_m: 16.2, bay_width_m: 5, trim_color: '#d9d2c0', frame_color: '#e8e2d2',
  storeys: [{ height: 1, material: 'brick', color: '#97543f', band: true, window: win('rect', 0.3, 0.5, 0.25) }, { height: 1.1, material: 'brick', color: '#97543f', band: true, window: win('rect', 0.3, 0.5, 0.2) },
    { height: 0.55, material: 'brick', color: '#97543f', window: { style: 'none' } }],
  cornice: { height_m: 1.3, overhang_m: 0.8, color: '#7fa899' }, roof: { type: 'flat', color: '#93a69c' },
  entrance: { at: 0.5, width_m: 15, height_m: 5, style: 'glass', color: '#6b4a32' },
  features: [{ type: 'panel', from: 0.2, to: 0.8, bottom_m: 6.5, top_m: 12, depth_m: 0.15, material: 'stone', color: '#d9d2c0' },
    { type: 'portico', at: 0.5, width_m: 27, height_m: 14, depth_m: 2, columns: 8, pediment: false, color: '#d5cdbb' }] };
const ARMORY = { face: 180, wall_height_m: 8.2, bay_width_m: 6, trim_color: '#d8ccb4', frame_color: '#e8e2d2', pilasters: false,
  storeys: [{ height: 1, material: 'brick', color: '#96523f', band: true, window: win('arched', 0.5, 0.66, 0.14, { panes_x: 4, panes_y: 4, surround: 'full' }) }, { height: 0.3, material: 'brick', color: '#96523f', window: { style: 'none' } }],
  cornice: { height_m: 0.6, overhang_m: 0.3, color: '#cfc3ab' }, roof: { type: 'flat', color: '#8d8880' }, entrance: { at: 0.5, width_m: 6, height_m: 5, style: 'arch', color: '#4a3426' },
  features: [{ type: 'vault', from: 0.03, to: 0.95, inset_m: 6, depth_m: 70, spring_m: 8, top_m: 30.5, color: '#b4b7b9', end_color: '#96523f' }] };
const COURT = { face: 0, wall_height_m: 15.5, bay_width_m: 4, trim_color: '#70382b', frame_color: '#3a302c',
  storeys: [{ height: 0.8, material: 'stone', color: '#a08a78', band: true, window: win('rect', 0.4, 0.5, 0.25) }, { height: 1, material: 'brick', color: '#8f4634', window: win('rect', 0.42, 0.6, 0.18) },
    { height: 1, material: 'brick', color: '#8f4634', band: true, window: win('arched', 0.45, 0.62, 0.15) }],
  cornice: { height_m: 0.7, overhang_m: 0.4, color: '#70382b' }, roof: { type: 'sloped', height_m: 5, color: '#5d514c' }, features: [] };
const OBSERVATORY = { face: 180, wall_height_m: 5.2, bay_width_m: 4, trim_color: '#8a7a60', frame_color: '#e4dfc4',
  storeys: [{ height: 1, material: 'brick', color: '#b58a55', window: win('rect', 0.3, 0.45, 0.3) }], cornice: { height_m: 0.2, overhang_m: 0.1, color: '#e4dfc4' }, roof: { type: 'flat', color: '#b8b0a2' },
  entrance: { at: 0.5, width_m: 1.4, height_m: 2.8, style: 'door', color: '#d9d3b4' }, features: [] };

// The map has one outline for the hotel's tower and the low wings around it
const HILTON = (wall, count, roof) => ({ face: 90, wall_height_m: wall, bay_width_m: 3.8, trim_color: '#d9d4c6', frame_color: '#f2efe6',
  storeys: [{ count, height: 1, material: 'stucco', color: '#e9e6df', window: win('rect', 0.4, 0.55, 0.25, { group: 2, panes_x: 1, panes_y: 2 }) }],
  cornice: { height_m: 0.4, overhang_m: 0.4, color: '#e2ddd2' }, roof, features: [] });

// ---- wiring --------------------------------------------------------------------------------
const key = (b) => `${b.p[0]},${b.p[1]}`;
const rect = (x0, x1, y0, y1, h, more) => ({ p: [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => Math.round(v * 10)), h: Math.round(h * 10), c: 'uni', ...more });
let models = [];

/**
 * Edit the list of buildings before the city is built: hide or reshape the generic versions.
 * b.x leaves a building out; b.bare isn't drawn and doesn't stop anybody, but still counts as a
 * building for names, trees and stops. Returns design specs by key.
 */
export function prepareLandmarks(list) {
  const specs = {}, made = [];
  const inBox = (b, x, y) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]); } return x * 10 > x0 && x * 10 < x1 && y * 10 > y0 && y * 10 < y1; };
  const named = (n) => list.filter((b) => b.n === n && !b.x);
  const at = (x, y, ok = () => true) => list.filter((b) => !b.x && inBox(b, x, y) && ok(b));
  const design = (bs, spec, then) => bs.forEach((b) => { specs[key(b)] = spec; delete b.rf; delete b.s; then?.(b); });

  for (const b of named('McFarland Memorial Bell Tower')) b.x = 1;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const c = [-102 + a * 5.1, -461.5 + b * 5.1], e = [-102 + a * 0.7, -461.5 + b * 0.7], t = [c[0] - a, c[1] - b];
    made.push({ p: [c[0], c[1], e[0], c[1], e[0], t[1], t[0], t[1], t[0], e[1], c[0], e[1]].map((v) => Math.round(v * 10)), h: 400, c: 'oth', bare: 1 });
  }
  // the Union's outline includes its portico, which is rebuilt with columns
  design(at(-120, 298, (b) => b.h === 216), UNION, (b) => { b.p = b.p.filter((v, i) => { const k = i - (i % 2); return !(b.p[k + 1] > 3110 && b.p[k] > -1130 && b.p[k] < -970); }); b.n = 'Illini Union'; });
  design(at(-105, 260, (b) => b.h === 98), UNION_LOW);
  design(at(-112, 230, (b) => b.h === 236), UNION_SOUTH, (b) => { b.n = 'Illini Union'; });
  // Altgeld's outline has a nub for the round corner room, which makes a spike in the roof
  design(named('Altgeld Hall'), ALTGELD, (b) => {
    const i = b.p.findIndex((v, k) => k % 2 === 0 && v === -2118 && b.p[k + 1] === 2854);
    if (i > 0) b.p.splice(i, 8, -2095, 2790);
  });
  made.push(rect(-216, -210.8, 279, 284.4, 13, { bare: 1 }));
  design(named('Armory'), ARMORY);
  design(named('Hilton Garden Inn'), HILTON(5.5, 1, { type: 'flat', color: '#b9b5b0' }), (b) => {
    b.h = 55;
    const tower = rect(-1724.4, -1703.6, -896.5, -842.5, 19.5);
    made.push(tower);
    specs[key(tower)] = HILTON(19.5, 6, { type: 'sloped', height_m: 4.2, color: '#3f6b50' });
  });
  design(named('Foellinger Auditorium'), FOELLINGER);
  design(named('Champaign County Courthouse'), COURT);
  design([...at(-11, -193.5, (b) => b.h === 125), ...named('University of Illinois Observatory')], OBSERVATORY, (b) => { b.h = 52; });
  for (const b of named('State Farm Center')) Object.assign(b, { h: 32, c: 'std', k: '#c9c4b8', fx: null, r: '#b9b3a6' });
  for (const b of at(-850, -855, (q) => q.h === 178)) b.bare = 1;
  for (const b of named('Gies Memorial Stadium')) b.x = 1;
  for (const b of at(-932, -855, (q) => q.h === 418)) Object.assign(b, { k: '#d9dcdf', fx: [90, 60, 4, 0] });
  for (const b of list) if (b.n === 'Dairy Experimental Round Barns' && (inBox(b, 157.6, -1463) || inBox(b, 213, -1443))) b.bare = 1;
  for (const b of named('Krannert Center for the Performing Arts')) Object.assign(b, { h: 65, c: 'std', k: '#b5aa9b', fx: null, r: '#aaa294' });
  for (const [x0, x1, y0, y1, h] of [[220, 236, 134, 166, 24], [236, 263, 136, 170, 12.8], [268, 311, 97, 127, 19.5], [311, 337, 98, 126, 19], [242, 273, 42, 63, 25], [242, 273, 63.2, 90, 12.3], [258, 283, 170.2, 190, 10.6]]) {
    const b = rect(x0, x1, y0, y1, h);
    made.push(b);
    specs[key(b)] = plainBrick(h, '#70402f');
  }
  made.push(rect(-209.4, -204.6, 321.4, 324.6, 6, { bare: 1 }));
  list.push(...made);

  models = [[bellTower()], [unionTop()], [altgeld()], [foellinger()], [observatory()], [stateFarm()], [stadium(), -962, -850],
    [barn(157.6, -1463, 5.4, 13)], [barn(213, -1443.3, 8, 15.2)], [courthouse()], [almaMater()], [armory()]];
  return specs;
}

// Shade of a wall of coursed masonry; same block sizes as facade.js, and likewise faded out
// before the joints get too fine to draw.
const MASONRY_GLSL = `
  varying vec3 vWall;
  float lmHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float lmNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(lmHash(i), lmHash(i + vec2(1, 0)), f.x), mix(lmHash(i + vec2(0, 1)), lmHash(i + vec2(1, 1)), f.x), f.y);
  }
  float masonry(vec3 w) {
    vec2 fw = fwidth(w.xy);
    if (w.z < 0.5) return 1.0;
    bool stone = w.z < 1.5;
    vec2 size = stone ? vec2(1.1, 0.55) : vec2(0.22, 0.075);
    float row = floor(w.y / size.y), px = max(fw.x, fw.y);
    vec2 cell = vec2(w.x / size.x + 0.5 * mod(row, 2.0), w.y / size.y);
    vec2 edge = (0.5 - abs(fract(cell) - 0.5)) * size, half_ = stone ? vec2(0.0135) : vec2(0.01);
    vec2 gap = clamp(0.5 + (half_ - edge) / max(fw, vec2(0.002)), 0.0, 1.0);
    float k = stone ? 1.0 - smoothstep(0.05, 0.2, px) : 1.0 - smoothstep(0.012, 0.045, px);
    float shade = 0.9 + 0.12 * lmNoise(w.xy * vec2(0.5, 0.25)) + 0.08 * lmNoise(w.xy * 2.3);
    return shade * (1.0 + k * ((stone ? 0.1 : 0.26) * (lmHash(floor(cell)) - 0.5) - 0.22 * max(gap.x, gap.y)));
  }
`;

/** The flat wall OSM names "Scoreboard", for js/screen.js, in map metres: `face` is the two ends
 *  of its north edge, west first, the face that rises above the south seats; `u` is the band of
 *  wall the picture covers, above the ground along that edge (the seats in front come up to 8.7 m
 *  of it, so a lower picture would hide behind them); `field` is the grass, the track and the rows
 *  low enough to watch from, whose surface sits `level` above the base at `at` where the stadium
 *  model stands. */
export const BOARD = {
  face: [[-864.5, -962.8], [-826.6, -962]], u: [9.4, 27.6],
  at: [-962, -850], field: [-903, -793, -947, -767], level: -2.9,
};

/** gy(x, z) is the ground height at world coordinates; solids (solids.js) gets the triangles. */
export function buildLandmarks(scene, gy, solids) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec3 wall; varying vec3 vWall;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall;');
    snowOnTop(sh);
    sh.fragmentShader = MASONRY_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= masonry(vWall);')
      // a little bounce light, as on the other buildings
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.15;');
  };
  for (const [m, x = m.x, y = m.y] of models) {
    const base = gy(x, -y);
    scene.add(m.mesh(base, mat));
    solids.add(m.pos, m.x, base, -m.y);
  }
  models = [];
}
