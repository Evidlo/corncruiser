import * as THREE from './lib/three.module.min.js';
import { FAMILY, facadeMaterial, wallColour, wallMaterial } from './facade.js?v=31';
import { Front, addFeatures, customTexture, loadCustom, shapedRoof, slopedRoof, startSigns, updateSigns } from './custom.js?v=37';
import { buildLandmarks, prepareLandmarks } from './landmarks.js?v=9';
import { Race } from './race.js?v=29';
import { ChannelBroker, LocalBroker, Relay, findLocalServer } from './relay.js?v=3';
import { buildLayers, gy, loadTerrain, terrain } from './ground.js?v=1';
import { buildTombs } from './tombs.js?v=4';
import { VEHICLES, disposeVehicle, makeVehicle } from './vehicles.js?v=4';
import { BLOCKED, buildBridges, clearCamera, cutLines, deckAt, level, levelAlong, loadBridges,
  move as bridgeMove, offParapet, surface } from './bridges.js?v=4';
import { GROUND_SNOW, HAT, SEASONS, groundSeason, seasonFor, showSeason, treeSeason } from './season.js?v=1';
import { roofY, skirtWidth } from './roofs.js?v=2';
import { Solids } from './solids.js?v=1';
import { drawPosts, drawShelter } from './shelters.js?v=1';
import { Coffee } from './coffee.js?v=3';
import { buildScreen } from './screen.js?v=2';

// ---------------------------------------------------------------------------
// World coordinates: x = east, z = south (so north is -z), metres, y up.
// Map data stores (x east, y north) in decimetres.
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
// for text set every frame: the page is only laid out and painted again when it changes
function setText(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}
const canvas = $('view');
// Antialiasing (Settings, applied on reload). MSAA made objects vanish for single frames on
// a user's laptop (Firefox and Chrome), so 'auto' leaves it off on high-density screens,
// whose extra pixels smooth edges anyway, and on elsewhere.
const AA_KEY = 'chambana-cruiser-aa';
let aaSetting = 'auto';
try { aaSetting = localStorage.getItem(AA_KEY) || 'auto'; } catch (e) { /* no storage */ }
const AA = aaSetting === 'auto' ? window.devicePixelRatio < 1.5 : aaSetting === 'on';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: AA });
const MOBILE = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
// resolution (Settings): 'auto' draws at up to 2x and lowers it while the frame rate is low;
// a number is a fixed pixel ratio, never above the screen's own
const RES_KEY = 'chambana-cruiser-resolution';
let resSetting = 'auto';
try { resSetting = localStorage.getItem(RES_KEY) || 'auto'; } catch (e) { /* no storage */ }
let MAX_RATIO = Math.min(window.devicePixelRatio, resSetting === 'auto' ? 2 : +resSetting || 2);
renderer.setPixelRatio(MAX_RATIO);
// view distance: everything beyond it is hidden (fog fades it out first)
const VIEW = MOBILE ? 600 : 1000;
const TREE_VIEW = MOBILE ? 260 : 420;
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
// Phones blend the 4 nearest texels of the shadow map; three's own PCF reads it 17 times per
// pixel, which was a quarter of the GPU's work.
if (MOBILE) {
  const c = THREE.ShaderChunk, from = '#if defined( SHADOWMAP_TYPE_PCF )', to = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
  const src = c.shadowmap_pars_fragment, i = src.indexOf(from), j = src.indexOf(to);
  if (i > 0 && j > i) {
    c.shadowmap_pars_fragment = `${src.slice(0, i + from.length)}
      vec2 st = shadowCoord.xy * shadowMapSize - 0.5, f = fract(st), px = 1.0 / shadowMapSize;
      vec2 uv = (floor(st) + 0.5) * px;
      shadow = mix(
        mix(texture2DCompare(shadowMap, uv, shadowCoord.z), texture2DCompare(shadowMap, uv + vec2(px.x, 0.0), shadowCoord.z), f.x),
        mix(texture2DCompare(shadowMap, uv + vec2(0.0, px.y), shadowCoord.z), texture2DCompare(shadowMap, uv + px, shadowCoord.z), f.x), f.y);
    ${src.slice(j)}`;
  }
}
renderer.shadowMap.autoUpdate = !MOBILE;
renderer.shadowMap.type = MOBILE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

const SKY = new THREE.Color('#a9cdea');
const scene = new THREE.Scene();
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, VIEW * 0.3, VIEW);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 3000);

const hemi = new THREE.HemisphereLight('#dfeeff', '#7d8a5a', 1.25);
scene.add(hemi);
const SEASON_KEY = 'chambana-cruiser-season';
let seasonSetting = 'auto';
try { seasonSetting = localStorage.getItem(SEASON_KEY) || 'auto'; } catch (e) { /* no storage */ }
if (!SEASONS.includes(seasonSetting)) seasonSetting = 'auto';
showSeason(seasonFor(seasonSetting), hemi);
const NIGHT = { value: 0 };  // 0 = day, 1 = night; shared by sky and facade shaders
const sun = new THREE.DirectionalLight('#fff4dd', 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
const SH = 90;
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 600 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.45, 0.8, 0.35).normalize();

// sky dome: vertical gradient plus a soft sun glow; follows the camera
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sunDir: { value: SUN_DIR }, uNight: NIGHT },
  vertexShader: `varying vec3 vDir;
    void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec3 vDir; uniform vec3 sunDir; uniform float uNight;
    void main() {
      float h = clamp(vDir.y, 0.0, 1.0);
      vec3 col = mix(vec3(0.70, 0.82, 0.92), vec3(0.30, 0.52, 0.82), pow(h, 0.6));
      float s = max(dot(normalize(vDir), sunDir), 0.0);
      col += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 1.5 + pow(s, 12.0) * 0.18);
      vec3 night = mix(vec3(0.06, 0.08, 0.15), vec3(0.01, 0.02, 0.06), pow(h, 0.5));
      float star = step(0.9985, fract(sin(dot(floor(vDir * 400.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453));
      night += star * smoothstep(0.05, 0.3, h) * 0.8;
      gl_FragColor = vec4(mix(col, night, uNight), 1.0);
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), skyMat);
sky.renderOrder = -1;
scene.add(sky);
scene.fog.color.setRGB(0.70, 0.82, 0.92, THREE.SRGBColorSpace);
scene.background = scene.fog.color;

let cloudMat = null;
function makeClouds(bounds) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = rng(99);
  for (let i = 0; i < 14; i++) {
    const x = 30 + r() * 68, y = 50 + r() * 30, rad = 14 + r() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = cloudMat = new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true, opacity: 0.85 });
  const [x0, y0, x1, y1] = bounds;
  for (let i = 0; i < 45; i++) {
    const sp = new THREE.Sprite(mat);
    const sc = 250 + r() * 350;
    sp.scale.set(sc, sc * 0.45, 1);
    sp.position.set(x0 - 800 + r() * (x1 - x0 + 1600), 380 + r() * 220, -(y0 - 800 + r() * (y1 - y0 + 1600)));
    scene.add(sp);
  }
}

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// --------------------------------------------------------------------------
// helpers
// --------------------------------------------------------------------------
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const rand = rng(12345);

function ring2(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i] / 10, flat[i + 1] / 10));
  return pts;
}

// The terrain (a TIN), gy(x, z) and the ground layers' geometry live in ground.js.

const TILE = 250;
const bigTileKey = (x, z) => `${Math.floor(x / 600)},${Math.floor(z / 600)}`;
const tileKey = (x, z) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;

const PLAIN = [0, -1, 0, 0];  // facade parameters for roofs and other undecorated faces
const NOFW = [3.4, 0, 0];
const NOFX = [-1, 0, 0, 0];   // no photo-derived facade measurements
class GeoBuilder {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.uv = []; this.fac = []; this.fx = []; this.fw = []; }
  // uvs, fac, fx, fw: facade attributes fuv, fac, fac2, fac3 (see facade.js)
  tri(a, b, c, n, col, uvs, fac = PLAIN, fx = NOFX, fw = NOFW) {
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      this.nrm.push(...n); this.col.push(col.r, col.g, col.b); this.fac.push(...fac); this.fx.push(...fx); this.fw.push(...fw);
    }
    this.uv.push(...(uvs || [0, 0, 0, 0, 0, 0]));
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('fuv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('fac', new THREE.Float32BufferAttribute(this.fac, 4));
    g.setAttribute('fac2', new THREE.Float32BufferAttribute(this.fx, 4));
    g.setAttribute('fac3', new THREE.Float32BufferAttribute(this.fw, 3));
    g.computeBoundingSphere();
    return g;
  }
}

// Spatial hash for collision primitives (segments and circles) on the x/z plane.
class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  addBox(x0, z0, x1, z1, item) {
    const c = this.cell;
    for (let ix = Math.floor(x0 / c); ix <= Math.floor(x1 / c); ix++) {
      for (let iz = Math.floor(z0 / c); iz <= Math.floor(z1 / c); iz++) {
        const k = this.key(ix, iz);
        let a = this.map.get(k);
        if (!a) this.map.set(k, (a = []));
        a.push(item);
      }
    }
  }
  query(x, z) { return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || []; }
}

const wallGrid = new Grid(12);   // building edges: [ax, az, bx, bz, roof record]
const treeGrid = new Grid(12);   // tree trunks and headstones: [x, z, r, height]
const bldGrid = new Grid(40);    // building index for point-in-building tests
const roofGrid = new Grid(40);   // roof records (roofs.js)
const solids = new Solids();     // landmarks, vaults and shaped roofs, as triangles
const ON_SOLID = {};             // stands for a roof record when that is what the rider is on
const nameGrid = new Grid(30);   // named road segments
const roadGrid = new Grid(30);   // every road/path segment, for snapping landmarks
let buildings = [];

function pointInRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, zi = -ring[i].y, xj = ring[j].x, zj = -ring[j].y;
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function insideBuilding(x, z) {
  for (const b of bldGrid.query(x, z)) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (pointInRing(x, z, b.outer) && !b.holes.some((h) => pointInRing(x, z, h))) return b;
  }
  return null;
}

const within = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
  && pointInRing(x, z, r.outer) && !r.holes.some((h) => pointInRing(x, z, h));
// The highest roof at (x, z) that feet at height y are on or above (or only just below), and
// its height in roofTop; the roof `on`, which they already stand on, counts at any height.
const STEP_UP = 0.4;
let roofTop = 0;
function roofUnder(x, z, y, on = null) {
  let best = null;
  roofTop = -Infinity;
  for (const r of roofGrid.query(x, z)) {
    if ((r !== on && r.eave > y + STEP_UP) || !within(r, x, z)) continue;
    const h = roofY(r, x, z);
    if (h > roofTop && (r === on || h <= y + STEP_UP)) { best = r; roofTop = h; }
  }
  const h = solids.top(x, z, y + STEP_UP);
  if (h > roofTop) { best = ON_SOLID; roofTop = h; }
  return best;
}
// is the point (x, y, z) inside a building, between the foot of its walls and its roof?
const walled = (x, y, z) => roofGrid.query(x, z).some((r) => !r.open && y > r.bottom && within(r, x, z)
  && y < roofY(r, x, z));

function facadeStyle(b, h, area) {
  if (b.c === 'std') return -1;
  if (area < 60 && h < 5.5 && b.c !== 'uni' && b.c !== 'com') return FAMILY.garage;
  if (b.k === '#7f99ad' || h > 48) return 2;
  if (b.c === 'uni') return h > 30 ? 0 : 3;
  if (b.c === 'res') return h < 12 ? 1 : 0;
  if (b.c === 'com') return h < 7 ? 4 : 5;
  if (b.c === 'rel') return 6;
  if (h < 9 && area > 1500) return 7;
  return h < 8 ? 1 : 0;
}

// --------------------------------------------------------------------------
// world construction
// --------------------------------------------------------------------------
const PALETTE = {
  uni: ['#b6603f', '#c27a55', '#a95a3e', '#d8c7a3', '#cdb68c', '#9e5a44'],
  res: ['#ece4d4', '#d9c7a7', '#b9c4cf', '#c9a98a', '#f2efe6', '#a7b59a', '#d6b8a0'],
  com: ['#a9aeb3', '#8f9ca8', '#c3b291', '#b8876a', '#d1cdc4', '#7f8b94'],
  rel: ['#b9a07a', '#a88d68', '#c5b08f'],
  oth: ['#bdb5a8', '#a8a49c', '#c9bfae', '#9da3a6'],
  std: ['#bdb8ae'],
};
const ROOF = new THREE.Color('#6f7378');
const SHINGLE = ['#57524e', '#6b4f45', '#4c5156', '#776656', '#844a3b', '#5f5a50', '#3f4347'];

const OVERHANG = 0.45;
const CORNICE = new THREE.Color('#b5ab98');
const SOFFIT = new THREE.Color('#d8d4ca');
// order a horizontal triangle's corners so that it faces the ground
function faceDown([a, b, c]) {
  const y = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  return y > 0 ? [a, c, b] : [a, b, c];
}

// projecting cornice around a flat roof
function cornice(gb, ring, top, col, out = 0.28, drop = 0.5) {
  const N = ring.length;
  const nrm = ring.map((a, i) => {
    const c = ring[(i + 1) % N], l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    return [(c.y - a.y) / l, -(c.x - a.x) / l];
  });
  // mitred offset of each corner
  const off = ring.map((a, i) => {
    const p = nrm[(i + N - 1) % N], n = nrm[i];
    const k = out / Math.max(0.35, 1 + p[0] * n[0] + p[1] * n[1]);
    return [a.x + (p[0] + n[0]) * k, a.y + (p[1] + n[1]) * k];
  });
  const quad = (a, b, c, d, n) => { gb.tri(a, b, c, n, col); gb.tri(a, c, d, n, col); };
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, a = ring[i], c = ring[j], A = off[i], C = off[j];
    const lo = top - drop, hi = top + 0.04, n = [nrm[i][0], 0, -nrm[i][1]];
    quad([A[0], lo, -A[1]], [C[0], lo, -C[1]], [C[0], hi, -C[1]], [A[0], hi, -A[1]], n);
    quad([A[0], hi, -A[1]], [C[0], hi, -C[1]], [c.x, hi, -c.y], [a.x, hi, -a.y], [0, 1, 0]);
    quad([a.x, lo, -a.y], [c.x, lo, -c.y], [C[0], lo, -C[1]], [A[0], lo, -A[1]], [0, -1, 0]);
  }
}

// index of the wall most squarely facing the nearest street (longest wall if none is near)
function frontWall(ring) {
  let x = 0, z = 0;
  for (const v of ring) { x += v.x / ring.length; z -= v.y / ring.length; }
  let best = 70, tx = 0, tz = 0;
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      for (const [ax, az, bx, bz] of nameGrid.query(x + i * 30, z + j * 30)) {
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const px = ax + t * dx - x, pz = az + t * dz - z, d = Math.hypot(px, pz);
        if (d < best) { best = d; tx = px / d; tz = pz / d; }
      }
    }
  }
  let wall = 0, score = -Infinity;
  ring.forEach((a, i) => {
    const c = ring[(i + 1) % ring.length], dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy) || 1;
    const sc = Math.min(l, 25) * (0.15 + (dy * tx + dx * tz) / l);
    if (sc > score) { score = sc; wall = i; }
  });
  return wall;
}

// Gabled or hipped roof over the building's fitted rectangle (b.ob = centre, ridge axis, half sizes).
function pitchedRoof(gb, b, E, H, roofCol, wallCol) {
  const [cx, cy, ux, uy, L, W] = b.ob;
  const vx = -uy, vy = ux;
  const at = (l, w, y) => [cx + l * ux + w * vx, y, -(cy + l * uy + w * vy)];
  const P = (su, sv, y) => at(su * (L + OVERHANG), sv * (W + OVERHANG), y);
  const r = b.rf === 'h' ? Math.max(L - W, 0) / (L + OVERHANG) : 1;
  const E0 = E;
  E -= OVERHANG * Math.min(1, (H - E) / Math.max(W, 0.5));
  const R1 = P(-r, 0, H), R2 = P(r, 0, H);
  const ctr = [cx, (E + H) / 2, -cy];
  const uv = [0.5, 0.95, 0.5, 0.95, 0.5, 0.95];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  function tri(a, bb, c, col, up) {
    e1.set(bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]);
    e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    n.crossVectors(e1, e2).normalize();
    const mx = (a[0] + bb[0] + c[0]) / 3 - ctr[0], mz = (a[2] + bb[2] + c[2]) / 3 - ctr[2];
    const out = up ? n.y : n.x * mx + n.z * mz;
    if (out < 0) { n.negate(); gb.tri(a, c, bb, [n.x, n.y, n.z], col, uv); } else gb.tri(a, bb, c, [n.x, n.y, n.z], col, uv);
  }
  const a = P(-1, 1, E), bq = P(1, 1, E), c = P(1, -1, E), d = P(-1, -1, E);
  tri(a, bq, R2, roofCol, true); tri(a, R2, R1, roofCol, true);
  tri(c, d, R1, roofCol, true); tri(c, R1, R2, roofCol, true);
  if (b.rf === 'h') {
    tri(d, a, R1, roofCol, true); tri(bq, c, R2, roofCol, true);
  } else {
    for (const e of [-L, L]) tri(at(e, W, E0), at(e, -W, E0), at(e, 0, H - 0.02), wallCol, false);
  }
  // soffit
  for (const t of [[a, bq, c], [a, c, d]]) gb.tri(...faceDown(t), [0, -1, 0], SOFFIT, uv);
}

// takes the place of a GeoBuilder for buildings that aren't drawn
const UNSEEN = { tri() {} };
// move a counter-clockwise ring's walls inwards
function shrink(ring, d) {
  const N = ring.length;
  const nrm = ring.map((a, i) => {
    const c = ring[(i + 1) % N], l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    return [(c.y - a.y) / l, -(c.x - a.x) / l];
  });
  ring.forEach((a, i) => {
    const p = nrm[(i + N - 1) % N], n = nrm[i], k = d / Math.max(0.35, 1 + p[0] * n[0] + p[1] * n[1]);
    a.x -= (p[0] + n[0]) * k; a.y -= (p[1] + n[1]) * k;
  });
}

function buildBuildings(list, custom) {
  const tiles = new Map();
  const tmp = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const b of list) {
    if (b.x) continue;  // see pipeline/map/fix_overlaps.py
    // walls assume a counter-clockwise outer ring (seen from above, north up) and clockwise holes
    const outer = ring2(b.p);
    if (THREE.ShapeUtils.isClockWise(outer)) outer.reverse();
    if (b.s) shrink(outer, 0.12);
    const holes = (b.q || []).map(ring2);
    for (const hl of holes) if (!THREE.ShapeUtils.isClockWise(hl)) hl.reverse();
    const spec = b.m && !b.key ? null : custom.get(b.key || `${b.p[0]},${b.p[1]}`);
    // houses keep their LiDAR-fitted roofs; elsewhere the design sets the height, within reason
    const keepRoof = b.rf && b.ob && Math.abs(THREE.ShapeUtils.area(outer)) < 600;
    const h = spec && !keepRoof ? Math.min(b.h * 0.12, Math.max(b.h * 0.05, spec.wallH)) : b.h / 10;
    const m0 = (b.m || 0) / 10;
    const solid = m0 < 2 && !b.loose;
    const pal = PALETTE[b.c] || PALETTE.oth;
    const fxv = b.fx ? [b.fx[0] / 100, b.fx[1] / 100, b.fx[2], b.fx[3]] : NOFX;
    const style = spec ? FAMILY.block : b.fx && (b.fx[3] & 8) ? 2 : facadeStyle(b, h, Math.abs(THREE.ShapeUtils.area(outer)));
    const col = wallColour(new THREE.Color(style === 2 && !b.fx ? '#c9d3dc'
      : b.k || pal[Math.floor(rand() * pal.length)]), rand() - 0.5);
    if (spec) col.copy(spec.storeys[spec.storeys.length >> 1].col);
    const wmat = wallMaterial(col, style);
    const roofCol = spec ? spec.roof.col : b.r ? new THREE.Color(b.r) : col.clone().lerp(ROOF, 0.6).multiplyScalar(0.92);
    const pitched = spec ? keepRoof : b.rf && b.ob;
    const specFront = spec && new Front(spec, outer);
    // roof heights were measured from the ground around a building, so a dip under one
    // corner (a loading dock, a creek bank) lowers the walls' foot but not the roof
    const corner = (b.on ? ring2(b.on) : outer).map((v) => gy(v.x, -v.y)).sort((a, b) => a - b);
    const low = corner[0], base = Math.max(low, corner[corner.length >> 1] - 1);
    const wallTop = base + (pitched ? b.e / 10 : h);
    const top = base + h;
    const bottom = m0 > 0 ? base + m0 : Math.min(base - 1.5, low - 0.3);
    const wallH = wallTop - base;
    const storey = style === FAMILY.house || style === FAMILY.garage ? 2.8
      : style === FAMILY.church ? 7 : style === FAMILY.industrial ? 6 : 3.6;
    const fh = wallH / Math.max(1, Math.round(wallH / storey));
    const seed = Math.floor(rand() * 1000);
    const front = frontWall(outer);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const v of outer) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, -v.y); z1 = Math.max(z1, -v.y); }
    const skirt = spec && !pitched && spec.roof.sloped;
    // open: a roof on posts or the floors over a passage; blocks raised on a roof and the parts
    // of a building (b.key, custom.js) have walls
    const open = !solid && !b.key;
    const rec = { outer, holes, x0, x1, z0, z1, name: b.n, h, top,
      roof: { outer, holes, x0, x1, z0, z1, bottom, eave: wallTop, top: skirt ? top + spec.roof.h : top,
        ob: pitched ? b.ob : null, hip: b.rf === 'h', over: OVERHANG,
        inset: skirt ? skirtWidth(outer, spec.roof) : 0, open } };
    if (!b.bare) roofGrid.addBox(x0, z0, x1, z1, rec.roof);
    const tk = tileKey(outer[0].x, -outer[0].y);
    let gb = b.bare ? UNSEEN : tiles.get(tk);
    if (!gb) tiles.set(tk, (gb = new GeoBuilder()));
    const both = { tri(a, c, d, ...look) { gb.tri(a, c, d, ...look); solids.tri(a, c, d); } };
    if (b.t === 'bus') {
      for (const s of drawShelter(gb, outer, b.o, base, h)) {
        wallGrid.addBox(Math.min(s[0], s[2]) - 1, Math.min(s[1], s[3]) - 1, Math.max(s[0], s[2]) + 1, Math.max(s[1], s[3]) + 1, [...s, rec.roof]);
      }
      continue;
    }
    if (b.t === 'open') drawPosts(gb, outer, base, bottom);

    // walls
    for (const ring of [outer, ...holes]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const dx = c.x - a.x, dy = c.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        const n = [dy / len, 0, dx / len];
        const A0 = [a.x, bottom, -a.y], C0 = [c.x, bottom, -c.y], C1 = [c.x, wallTop, -c.y], A1 = [a.x, wallTop, -a.y];
        const f0 = bottom - base;
        const uvA0 = [0, f0], uvC0 = [len, f0], uvC1 = [len, wallH], uvA1 = [0, wallH];
        const fac = style < 0 ? PLAIN : [seed, style, wallH, len];
        const fx = spec ? [-2 - specFront.row(spec, a, c), ring === outer ? specFront.doorOn(spec, a, c) : -1, 0, 0] : fxv;
        const fw = [fh, wmat, ring === outer && i === front ? 1 : 0];
        e1.set(C0[0] - A0[0], 0, C0[2] - A0[2]);
        e2.set(0, 1, 0);
        tmp.crossVectors(e1, e2);
        const flip = tmp.x * n[0] + tmp.z * n[2] < 0;
        if (!flip) {
          gb.tri(A0, C0, C1, n, col, [...uvA0, ...uvC0, ...uvC1], fac, fx, fw);
          gb.tri(A0, C1, A1, n, col, [...uvA0, ...uvC1, ...uvA1], fac, fx, fw);
        } else {
          gb.tri(A0, C1, C0, n, col, [...uvA0, ...uvC1, ...uvC0], fac, fx, fw);
          gb.tri(A0, A1, C1, n, col, [...uvA0, ...uvA1, ...uvC1], fac, fx, fw);
        }
        // collision segment
        if (rec.roof.open || b.bare) continue;
        const seg = [a.x, -a.y, c.x, -c.y, rec.roof];
        wallGrid.addBox(Math.min(seg[0], seg[2]) - 1, Math.min(seg[1], seg[3]) - 1,
          Math.max(seg[0], seg[2]) + 1, Math.max(seg[1], seg[3]) + 1, seg);
      }
    }

    if (pitched) {
      const rc = spec ? spec.roof.col : b.r ? new THREE.Color(b.r) : new THREE.Color(SHINGLE[Math.floor(rand() * SHINGLE.length)]);
      pitchedRoof(gb, b, wallTop, top, rc, col);
    }
    if (spec) {
      if (!pitched && spec.cornice.h > 0.05) cornice(gb, outer, top, spec.cornice.col, spec.cornice.out, spec.cornice.h);
      if (!pitched && spec.roof.sloped) slopedRoof(gb, outer, top, spec);
      if (!pitched && spec.roof.shape) shapedRoof(both, outer, top, spec);
      addFeatures(gb, specFront, spec, base, wallTop, gy, both);
    } else if (!pitched && style >= 0 && style !== FAMILY.glass && style !== FAMILY.garage) {
      cornice(gb, outer, top, col.clone().lerp(CORNICE, 0.5));
    }
    // roof
    let faces = [];
    if (!pitched) {
      try { faces = THREE.ShapeUtils.triangulateShape(outer, holes); } catch (err) { faces = []; }
    }
    const all = outer.concat(...holes);
    const roofUV = [0.5, 0.95, 0.5, 0.95, 0.5, 0.95];
    for (const f of faces) {
      const p = f.map((i) => [all[i].x, top, -all[i].y]);
      e1.set(p[1][0] - p[0][0], 0, p[1][2] - p[0][2]);
      e2.set(p[2][0] - p[0][0], 0, p[2][2] - p[0][2]);
      tmp.crossVectors(e1, e2);
      if (tmp.y >= 0) gb.tri(p[0], p[1], p[2], [0, 1, 0], roofCol, roofUV);
      else gb.tri(p[0], p[2], p[1], [0, 1, 0], roofCol, roofUV);
      if (m0 > 0) {
        const q = p.map((v) => [v[0], bottom, v[2]]);
        if (tmp.y >= 0) gb.tri(q[0], q[2], q[1], [0, -1, 0], roofCol, roofUV);
        else gb.tri(q[0], q[1], q[2], [0, -1, 0], roofCol, roofUV);
      }
    }
    if (!solid) continue;

    // index for point-in-building queries
    bldGrid.addBox(x0, z0, x1, z1, rec);
    buildings.push(rec);
  }
  const mat = facadeMaterial(NIGHT, SUN_DIR, customTexture, MOBILE);
  for (const gb of tiles.values()) {
    const mesh = new THREE.Mesh(gb.build(), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

// tileable value-noise texture, sampled in world space at two scales
const detailTex = (() => {
  const N = 128, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), img = g.createImageData(N, N), r = rng(7);
  const grid = Array.from({ length: 16 * 16 }, () => r());
  const at = (i, j) => grid[((i + 16) % 16) * 16 + ((j + 16) % 16)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = x / 8, fy = y / 8, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      const sm = (t) => t * t * (3 - 2 * t);
      const n = (at(i, j) * (1 - sm(u)) + at(i + 1, j) * sm(u)) * (1 - sm(v))
        + (at(i, j + 1) * (1 - sm(u)) + at(i + 1, j + 1) * sm(u)) * sm(v);
      const val = Math.round(255 * (0.55 * n + 0.45 * r()));
      const k = (y * N + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = val; img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
})();

function addDetail(mat, strength, level) {
  const snow = groundSeason(mat, level);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: detailTex };
    sh.uniforms.uSnow = snow;
    sh.vertexShader = 'varying vec2 vWorldXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = 'uniform sampler2D detailMap; uniform float uSnow;\nvarying vec2 vWorldXZ;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>', `#include <map_fragment>
      float dn = texture2D(detailMap, vWorldXZ / 3.0).r * 0.6 + texture2D(detailMap, vWorldXZ / 23.0).r * 0.4;
      diffuseColor.rgb *= 1.0 + ${strength.toFixed(2)} * (dn - 0.5) * 2.0;
      ${GROUND_SNOW}`);
  };
  return mat;
}

// Ground layers are painted in order straight after the terrain and write no depth:
// the polygon offset only has to beat the terrain, and can't hide objects' feet.
const GROUND_ORDER = -0.9;
function flatMaterial(color, level) {
  return addDetail(new THREE.MeshLambertMaterial({
    color, polygonOffset: true, polygonOffsetFactor: -level, polygonOffsetUnits: -level * 4,
    depthWrite: false,
  }), 0.16, level);
}

const AREA_STYLE = {
  farm: ['#c8bb7c', 1], grass: ['#86b45c', 2], wood: ['#5f8f45', 3], pitch: ['#6fae4f', 4],
  park_lot: ['#a3a5a8', 5], water: ['#4f91c9', 6],
};

// Ground layers (areas, roads, paths, rails, streams) are queued here, then cut to lie on
// the TIN in a worker while the rest of the city is built (buildLayersAsync).
const layerJobs = [];
function buildAreas(list) {
  const groups = {};
  for (const a of list) (groups[a.c] ||= []).push(a);
  for (const [cls, items] of Object.entries(groups)) {
    const [color, level] = AREA_STYLE[cls];
    let n = 0;
    for (const a of items) n += a.p.length / 2;
    const xy = new Float64Array(2 * n), starts = new Uint32Array(items.length + 1);
    let i = 0;
    items.forEach((a, k) => {
      starts[k] = i;
      for (let j = 0; j < a.p.length; j++) xy[2 * i + j] = a.p[j] / 10;
      i += a.p.length / 2;
    });
    starts[items.length] = i;
    layerJobs.push({ job: { kind: 'area', xy, starts, lift: 0.1 + 0.01 * level }, level, color });
  }
}

// Ribbons along polylines {pts: [[x, z], ...], w} (roads, rails, streams)
function ribbons(lines, level, color) {
  let n = 0;
  for (const l of lines) n += l.pts.length;
  const xz = new Float64Array(2 * n), starts = new Uint32Array(lines.length + 1);
  const w = new Float32Array(lines.length);
  let i = 0;
  lines.forEach((l, k) => {
    starts[k] = i;
    w[k] = l.w;
    for (const [x, z] of l.pts) { xz[2 * i] = x; xz[2 * i + 1] = z; i++; }
  });
  starts[lines.length] = i;
  layerJobs.push({ job: { kind: 'ribbon', xz, starts, w, lift: 0.08 + 0.01 * level }, level, color });
}

function startLayerWorker() {
  try {
    return new Worker(new URL('ground.js?v=1', import.meta.url), { type: 'module' });
  } catch (e) {
    return null;
  }
}

// Build the queued layers (in the worker if it works, else here) and add them to the scene.
// tin is terrain.bin's contents, handed over to the worker.
async function buildLayersAsync(worker, tin) {
  const queued = layerJobs.splice(0), jobs = queued.map((q) => q.job);
  const layers = await new Promise((resolve) => {
    if (!worker || !tin) { resolve(buildLayers(jobs)); return; }
    const fail = () => { clearTimeout(timer); worker.terminate(); resolve(buildLayers(jobs)); };
    const timer = setTimeout(fail, 20000);
    worker.onmessage = (e) => { clearTimeout(timer); worker.terminate(); resolve(e.data); };
    worker.onerror = worker.onmessageerror = (e) => { e.preventDefault(); fail(); };
    worker.postMessage({ tin, jobs }, [tin]);
  });
  layers.forEach((tiles, k) => {
    const { level, color } = queued[k], mat = flatMaterial(color, level);
    for (const { pos, nrm } of tiles) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = GROUND_ORDER + 0.01 * level;
      m.receiveShadow = true;
      scene.add(m);
    }
  });
}

const ROAD_STYLE = {
  f: ['#d9cfb4', 7], s: ['#cfcbc2', 8], c: ['#b4574a', 9], r: ['#53585e', 10], p: ['#cbbfa9', 11],
};

function polyXZ(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i] / 10, -flat[i + 1] / 10]);
  return pts;
}

function buildRoads(roads) {
  const groups = {};
  const marks = [];
  for (const r of roads) {
    const pts = polyXZ(r.p);
    const w = r.w / 10;
    (groups[r.c] ||= []).push({ pts, w });
    if (r.c === 'r' && w >= 6.5) addLane(carNet, pts, w);
    // short pieces (crossings, junction stubs) are what joins footpaths together
    if (r.c === 'f' || r.c === 's' || r.c === 'p') addLane(walkNet, pts, w, 0.2);
    for (let i = 0; i + 1 < pts.length; i++) {
      const s = [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]];
      roadGrid.addBox(Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3]), s);
    }
    if (r.n) {
      for (let i = 0; i + 1 < pts.length; i++) {
        const s = [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r.n, w];
        nameGrid.addBox(Math.min(s[0], s[2]) - 10, Math.min(s[1], s[3]) - 10,
          Math.max(s[0], s[2]) + 10, Math.max(s[1], s[3]) + 10, s);
      }
    }
    if (r.c === 'r' && w >= 9.5) {
      // dashed centre line
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const L = Math.hypot(bx - ax, bz - az);
        for (let s = 2; s + 3 < L; s += 9) {
          const f0 = s / L, f1 = (s + 3) / L;
          marks.push({ pts: [[ax + (bx - ax) * f0, az + (bz - az) * f0], [ax + (bx - ax) * f1, az + (bz - az) * f1]], w: 0.18 });
        }
      }
    }
  }
  for (const cls of ['f', 's', 'c', 'r', 'p']) {
    if (groups[cls]) ribbons(cutLines(groups[cls], ROAD_STYLE[cls][0]), ROAD_STYLE[cls][1], ROAD_STYLE[cls][0]);
  }
  if (marks.length) ribbons(cutLines(marks, '#f2c94c'), 12, '#f2c94c');
}

// three storeys: taller LiDAR "trees" are mostly misread roofs, poles and cranes
const TREE_TOP = 10.5;
// crown radius before thinning: crowns over 2.5 m are drawn smaller, the largest by 25%
const CROWN_MAX = TREE_TOP * 0.45;
let treesDropped = 0;
function buildTrees(flat, lidar) {
  // trunk: open 4-sided prism; crown: icosahedron (20 faces)
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1, 4, 1, true);
  trunkGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b4f36' });
  const crownMat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
  const tiles = new Map();
  indexCarriageways();
  const add = (x, z, h, r) => {
    if (insideBuilding(x, z) || onCarriageway(x, z, 0.5)) { treesDropped++; return; }
    h = Math.min(h, TREE_TOP);
    r = Math.min(r, CROWN_MAX);
    r *= 1 - 0.25 * Math.max(0, (r - 2.5) / (CROWN_MAX - 2.5));
    const tk = tileKey(x, z);
    if (!tiles.has(tk)) tiles.set(tk, []);
    tiles.get(tk).push([x, z, h, r]);
  };
  for (let i = 0; i < flat.length; i += 2) add(flat[i] / 10, -flat[i + 1] / 10, 5 + rand() * 7, 2 + rand() * 2.2);
  if (lidar) {
    const dec = (b64) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const xy = new Int16Array(dec(lidar.xy).buffer), hr = dec(lidar.hr);
    const step = MOBILE ? 2 : 1;
    for (let i = 0; i < lidar.n; i += step) {
      const h = hr[2 * i] / 4, r = Math.max(1.8, Math.min(6, (hr[2 * i + 1] / 10) * 1.5));
      add(xy[2 * i] / 10, -xy[2 * i + 1] / 10, h, Math.min(r, h * 0.45));
    }
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const e = new THREE.Euler();
  for (const list of tiles.values()) {
    const picks = new Float32Array(2 * list.length);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
    list.forEach(([x, z, h, r], k) => {
      const g0 = gy(x, z);
      const cy = Math.max(h - r * 0.9, r * 0.8 + 1.2);
      m.compose(p.set(x, g0 - 0.3, z), q.identity(), sc.set(1, cy + 0.3, 1));
      trunks.setMatrixAt(k, m);
      q.setFromEuler(e.set(rand() * 0.5, rand() * 6.28, 0));
      m.compose(p.set(x, g0 + cy, z), q, sc.set(r, r * (0.9 + rand() * 0.3), r));
      crowns.setMatrixAt(k, m);
      picks[2 * k] = rand(); picks[2 * k + 1] = rand();   // colour and shade
      treeGrid.addBox(x - 1, z - 1, x + 1, z + 1, [x, z, 0.35, 3]);
    });
    trunks.castShadow = crowns.castShadow = true;
    trunks.userData.cullDist = crowns.userData.cullDist = TREE_VIEW;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    treeSeason(crowns, picks);
    scene.add(trunks, crowns);
  }
}

function buildGround(bounds) {
  const mat = addDetail(new THREE.MeshLambertMaterial({ color: '#b3bf8f' }), 0.2, 0);
  // far skirt below everything, then the TIN in square tiles that can be culled
  const [x0, y0, x1, y1] = bounds;
  const skirt = new THREE.PlaneGeometry(x1 - x0 + 6000, y1 - y0 + 6000);
  skirt.rotateX(-Math.PI / 2);
  const sk = new THREE.Mesh(skirt, mat);
  sk.position.set((x0 + x1) / 2, -0.5, -(y0 + y1) / 2);
  sk.renderOrder = GROUND_ORDER;
  scene.add(sk);
  if (!terrain.ok) return;
  const { nv, nt, pos, tri } = terrain;
  // area-weighted vertex normals over the whole TIN, so that tiles meet without a seam
  const nrm = new Float64Array(nv * 3);
  for (let t = 0; t < 3 * nt; t += 3) {
    const A = 3 * tri[t], B = 3 * tri[t + 1], C = 3 * tri[t + 2];
    const bx = pos[B] - pos[A], by = pos[B + 1] - pos[A + 1], bh = pos[B + 2] - pos[A + 2];
    const cx = pos[C] - pos[A], cy = pos[C + 1] - pos[A + 1], ch = pos[C + 2] - pos[A + 2];
    // (x, height, -y) world axes
    const nx = -(bh * cy - by * ch), ny = bx * cy - by * cx, nz = -(bh * cx - bx * ch);
    for (const v of [A, B, C]) { nrm[v] += nx; nrm[v + 1] += ny; nrm[v + 2] += nz; }
  }
  const T = 600, tw = Math.ceil(terrain.w / T), th = Math.ceil(terrain.h / T);
  const lists = Array.from({ length: tw * th }, () => []);
  for (let t = 0; t < nt; t++) {
    const A = 3 * tri[3 * t], B = 3 * tri[3 * t + 1], C = 3 * tri[3 * t + 2];
    const i = Math.min(tw - 1, Math.floor((pos[A] + pos[B] + pos[C]) / 3 / T));
    const j = Math.min(th - 1, Math.floor((pos[A + 1] + pos[B + 1] + pos[C + 1]) / 3 / T));
    lists[i * th + j].push(t);
  }
  const local = new Int32Array(nv).fill(-1), owner = new Int32Array(nv).fill(-1);
  lists.forEach((list, li) => {
    if (!list.length) return;
    const verts = [], idx = [];
    for (const t of list) {
      for (let k = 0; k < 3; k++) {
        const v = tri[3 * t + k];
        if (owner[v] !== li) { owner[v] = li; local[v] = verts.length; verts.push(v); }
        idx.push(local[v]);
      }
    }
    const P = new Float32Array(verts.length * 3), N = new Float32Array(verts.length * 3);
    verts.forEach((v, k) => {
      P[3 * k] = terrain.x0 + pos[3 * v]; P[3 * k + 1] = pos[3 * v + 2]; P[3 * k + 2] = -(terrain.y0 + pos[3 * v + 1]);
      const l = Math.hypot(nrm[3 * v], nrm[3 * v + 1], nrm[3 * v + 2]) || 1;
      N[3 * k] = nrm[3 * v] / l; N[3 * k + 1] = nrm[3 * v + 1] / l; N[3 * k + 2] = nrm[3 * v + 2] / l;
    });
    const g = new THREE.BufferGeometry();
    g.setIndex(verts.length < 65536 ? new THREE.Uint16BufferAttribute(idx, 1) : new THREE.Uint32BufferAttribute(idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = GROUND_ORDER;
    m.receiveShadow = true;
    scene.add(m);
  });
}

// --------------------------------------------------------------------------
// minimap
// --------------------------------------------------------------------------
const MM_SCALE = 0.4; // px per metre in the pre-rendered map
let mmImage = null, mmX0 = 0, mmY1 = 0;
function buildMinimap(data) {
  const [x0, y0, x1, y1] = data.bounds;
  const pad = 200;
  mmX0 = x0 - pad; mmY1 = y1 + pad;
  const W = Math.ceil((x1 - x0 + 2 * pad) * MM_SCALE), H = Math.ceil((y1 - y0 + 2 * pad) * MM_SCALE);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = (x) => (x / 10 - mmX0) * MM_SCALE, Y = (y) => (mmY1 - y / 10) * MM_SCALE;
  g.fillStyle = '#cdd5b4'; g.fillRect(0, 0, W, H);
  const AC = { farm: '#d8cf9a', grass: '#a7cd83', wood: '#7fae62', pitch: '#90c66f', park_lot: '#c3c4c6', water: '#7cb4e0' };
  for (const a of data.areas) {
    g.fillStyle = AC[a.c]; g.beginPath();
    for (let i = 0; i < a.p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(a.p[i]), Y(a.p[i + 1]));
    g.fill();
  }
  const RC = { f: '#efe6cc', s: '#e5e1d8', c: '#d0786a', r: '#ffffff', p: '#e8dcc2' };
  g.lineCap = g.lineJoin = 'round';
  for (const cls of ['f', 's', 'c', 'p', 'r']) {
    for (const r of data.roads) {
      if (r.c !== cls) continue;
      g.strokeStyle = RC[cls];
      g.lineWidth = Math.max(1, (r.w / 10) * MM_SCALE * (cls === 'r' ? 1.3 : 1));
      g.beginPath();
      for (let i = 0; i < r.p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(r.p[i]), Y(r.p[i + 1]));
      g.stroke();
    }
  }
  g.fillStyle = '#9a8f86';
  for (const b of data.buildings) {
    g.beginPath();
    for (let i = 0; i < b.p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(b.p[i]), Y(b.p[i + 1]));
    g.fill();
  }
  mmImage = c;
}

const mm = $('minimap');
const mmCtx = mm.getContext('2d');
let mmHeading = 0;
// A dot of radius r (canvas px) at (x, y), or, beyond `lim` from the centre, the compass
// arrow at the rim pointing towards it, `big` times the size of the dot.
const MM_ARROW = new Path2D('M0,-14 L10,11 L0,5 L-10,11 Z');
function mmPin(x, y, lim, r, color, lw, zoom, big) {
  const d = Math.hypot(x, y);
  mmCtx.fillStyle = color; mmCtx.strokeStyle = '#fff'; mmCtx.lineJoin = 'round';
  mmCtx.save();
  if (d > lim) {
    mmCtx.translate(x * lim / d, y * lim / d);
    mmCtx.rotate(Math.atan2(y, x) + Math.PI / 2);
    const k = big * r / 12;
    mmCtx.scale(k / zoom, k / zoom);
    mmCtx.lineWidth = lw / k;
    mmCtx.fill(MM_ARROW); mmCtx.stroke(MM_ARROW);
  } else {
    mmCtx.lineWidth = lw / zoom;
    mmCtx.beginPath(); mmCtx.arc(x, y, r / zoom, 0, Math.PI * 2); mmCtx.fill(); mmCtx.stroke();
  }
  mmCtx.restore();
}
function drawMinimap(px, pz, target) {
  const others = [...mp.peers.values()].filter((p) => p.bike);
  if (!mmImage) return;
  const S = mm.width, zoom = 1.6; // canvas px per minimap-image px
  const cx = (px - mmX0) * MM_SCALE, cy = (mmY1 + pz) * MM_SCALE;
  mmCtx.save();
  mmCtx.clearRect(0, 0, S, S);
  mmCtx.beginPath(); mmCtx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); mmCtx.clip();
  mmCtx.fillStyle = '#cdd5b4'; mmCtx.fillRect(0, 0, S, S);
  mmCtx.translate(S / 2, S / 2);
  mmCtx.scale(zoom, zoom);
  mmCtx.drawImage(mmImage, -cx, -cy);
  // coffee cups: small dots, without arrows at the rim
  mmCtx.fillStyle = '#7a4a24'; mmCtx.strokeStyle = '#fff'; mmCtx.lineWidth = 1.5 / zoom;
  for (const s of coffee ? coffee.near : []) {
    mmCtx.beginPath();
    mmCtx.arc((s.x - mmX0) * MM_SCALE - cx, (mmY1 + s.z) * MM_SCALE - cy, 4.5 / zoom, 0, Math.PI * 2);
    mmCtx.fill(); mmCtx.stroke();
  }
  for (const p of others) {
    const ox = (p.x - mmX0) * MM_SCALE - cx, oy = (mmY1 + p.z) * MM_SCALE - cy;
    mmPin(ox, oy, (S / 2 - 20) / zoom, 7, p.color, 1.5, zoom, 2);
  }
  if (target) {
    const tx = (target.x - mmX0) * MM_SCALE - cx, ty = (mmY1 + target.z) * MM_SCALE - cy;
    mmPin(tx, ty, (S / 2 - 29) / zoom, 14, '#e84a27', 4, zoom, 1.5);
  }
  mmCtx.restore();
  // north tick
  mmCtx.save();
  mmCtx.translate(S / 2, S / 2);
  mmCtx.fillStyle = '#e84a27'; mmCtx.font = 'bold 26px system-ui'; mmCtx.textAlign = 'center';
  mmCtx.fillText('N', 0, -S / 2 + 30);
  mmCtx.restore();
}

// --------------------------------------------------------------------------
// state, input
// --------------------------------------------------------------------------
const keys = new Set();
const touch = { x: 0, throttle: 0, jump: false };  // x: sideways position of the joystick
// Joystick position to steering: a small dead centre, then rising from zero, gently at first,
// so that slight turns are possible at speed
const touchSteer = (x) => Math.sign(x) * Math.max(0, (Math.abs(x) - 0.03) / 0.97) ** 1.7;
const VMAX = 120 / 3.6;
// menu: up/down arrows move between the visible controls (left/right change a
// dropdown or move along the vehicles);
// Enter presses buttons natively
const menuOpen = () => $('menu').style.display !== 'none';
function menuControls() {
  return [...$('menu').querySelectorAll('input, select, button, summary, a')]
    .filter((el) => el.offsetParent !== null && el.style.display !== 'none'
      && (el.tagName === 'SUMMARY' || !el.closest('details:not([open])')));
}
function menuNav(e) {
  if (!menuOpen() || !$('help').hidden) return false;
  const sel = e.target.closest?.('select');
  if (sel && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const i = sel.selectedIndex + (e.key === 'ArrowRight' ? 1 : -1);
    if (i >= 0 && i < sel.options.length) {
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('change'));
    }
    e.preventDefault();
    return true;
  }
  const side = e.target.closest?.('#rides button');
  if (side && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    (e.key === 'ArrowRight' ? side.nextElementSibling : side.previousElementSibling)?.focus();
    e.preventDefault();
    return true;
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
  const list = menuControls();
  if (!list.length) return false;
  const i = list.indexOf(document.activeElement);
  const j = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
  list[j].focus();
  e.preventDefault();
  return true;
}
function focusMenu() {
  const first = [$('resume'), document.querySelector('#menu button[data-mode="free"]')]
    .find((el) => el && el.offsetParent !== null && el.style.display !== 'none');
  first?.focus({ preventScroll: true });
}
window.addEventListener('keydown', (e) => {
  if (menuNav(e)) return;
  if (e.target.closest?.('input, select, textarea')) return;
  const button = e.target.closest?.('button, summary, a');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || (e.key === ' ' && !button)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  if (e.code === 'KeyB') ringBell();
  if (e.key === 'Shift' && !e.repeat) drinkCoffee();
  if (e.code === 'KeyN') toggleNight();
  if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey) {
    if (race.waiting) race.toggleReady();
    else if (playing) (race.st === 'race' ? unstick : respawn)();
  }
  if (e.key === '?') toggleHelp();
  if (e.code === 'Escape') { if ($('help').hidden) showMenu(); else toggleHelp(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
if (isTouch) document.body.classList.add('touch');

// floating joystick: drag anywhere on the left part of the screen
(() => {
  const zone = $('stick-zone'), base = $('stick'), knob = $('stick-knob');
  const R = 56;
  let id = null, ox = 0, oy = 0;
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null; touch.x = 0; touch.throttle = 0;
    base.style.display = 'none';
  };
  zone.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    e.preventDefault();
    id = e.pointerId; ox = e.clientX; oy = e.clientY;
    zone.setPointerCapture(id);
    base.style.display = 'block';
    base.style.left = `${ox}px`; base.style.top = `${oy}px`;
    knob.style.transform = 'translate(-50%, -50%)';
    $('stick-hint').style.display = 'none';
  });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    let dx = e.clientX - ox, dy = e.clientY - oy;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    const sx = dx / R, sy = -dy / R;
    touch.x = sx;
    touch.throttle = sy;
  });
  zone.addEventListener('pointerup', end);
  zone.addEventListener('pointercancel', end);
})();
function tap(id, fn) {
  $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(true); $(id).classList.add('on'); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
    $(id).addEventListener(ev, (e) => { e.preventDefault(); fn(false); $(id).classList.remove('on'); });
  }
}
tap('t-jump', (on) => { touch.jump = on; });
tap('t-boost', (on) => on && drinkCoffee());
tap('t-cam', (on) => on && (camMode = (camMode + 1) % 3));
tap('t-bell', (on) => on && ringBell());
tap('t-night', (on) => on && toggleNight());
tap('t-menu', (on) => on && showMenu());

let audio = null;
function unlockAudio() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
  } catch (e) { /* audio unavailable */ }
}
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlockAudio, { capture: true, passive: true });
// Bells are struck metal domes: inharmonic partials, each with a slightly detuned twin that
// beats against it, plus a short metallic click. A bell is a list of strikes [time, pitch,
// loudness]; `horn` and `chirp` are simple oscillator notes [pitch, time, type, length].
const DOME = [[1, 1, 1.5], [2.43, 0.55, 0.8], [4.17, 0.3, 0.4], [6.39, 0.15, 0.22]];
const BELLS = {
  classic: { label: 'Classic ding-ding', strikes: [[0, 2900, 1], [0.16, 2900, 0.85]] },
  single: { label: 'Single ding', strikes: [[0, 2350, 1]] },
  trill: { label: 'Brrring', strikes: Array.from({ length: 12 },
    (_, i) => [i * 0.038, i % 2 ? 3350 : 3100, 0.5 + 0.1 * (i % 3)]) },
  horn: { label: 'Squeeze horn', notes: [[330, 0, 'sawtooth', 0.28], [262, 0.3, 'sawtooth', 0.35]] },
  chirp: { label: 'Chirp', notes: [[1400, 0, 'triangle', 0.08], [2100, 0.07, 'triangle', 0.08], [2800, 0.14, 'triangle', 0.12]] },
};
let clickNoise = null;
function strike(out, t, f0, loud, twins) {
  for (const [ratio, amp, decay] of DOME) {
    for (const detune of twins ? [0, 0.0035] : [0]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f0 * ratio * (1 + detune);
      const peak = 0.12 * amp * loud * (twins ? 0.6 : 1);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + decay + 0.05);
    }
  }
  if (!clickNoise) {
    clickNoise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.02), audio.sampleRate);
    const d = clickNoise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length / 6));
  }
  const n = audio.createBufferSource(), bp = audio.createBiquadFilter(), g = audio.createGain();
  n.buffer = clickNoise; bp.type = 'bandpass'; bp.frequency.value = f0 * 2.4; bp.Q.value = 3;
  g.gain.value = 0.25 * loud;
  n.connect(bp).connect(g).connect(out);
  n.start(t);
}
function playBell(id, volume = 1) {
  const bell = BELLS[id] || BELLS.classic;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime, out = audio.createGain();
    out.gain.value = volume;
    out.connect(audio.destination);
    for (const [d, f, loud] of bell.strikes || []) strike(out, t + d, f, loud, bell.strikes.length < 4);
    for (const [f, d, type, len] of bell.notes || []) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(type === 'sine' ? 0.25 : 0.08, t + d + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + len);
      o.connect(g).connect(out);
      o.start(t + d); o.stop(t + d + len + 0.05);
    }
  } catch (e) { /* audio unavailable */ }
}
let lastBell = 0;
function ringBell() {
  const now = performance.now();
  if (now - lastBell < 300) return;
  lastBell = now;
  playBell(mp.bell);
  if (mp.ring) mp.ring({ b: mp.bell });
}
// short rising notes, `gap` seconds apart
function blip(notes, gap) {
  unlockAudio();
  if (!audio) return;
  notes.forEach((f, i) => {
    const t = audio.currentTime + i * gap, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.1, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.2);
  });
}
function chime() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.08 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.08 + 0.4);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.5);
    });
  } catch (e) { /* audio unavailable */ }
}

let bike = makeVehicle('bike', undefined, undefined, HAT);
scene.add(bike.root);
bike.root.rotation.order = 'YXZ';
const state = { x: 0, z: 0, y: 0, vy: 0, gv: 0, h: Math.PI, v: 0, steer: 0, lean: 0, phase: 0, roll: 0, dist: 0,
  deck: -1,    // bridge deck ridden on (bridges.js), -1 on the ground
  roof: null,  // roof under the rider (roofs.js)
  alt: 0,      // height of the feet or tyres, which decides which roofs are underneath
  cup: false, boost: 0 };  // carrying a coffee; seconds of its boost left
// after a jump to another place: onto the ground, or the bridge running along there
const settle = () => {
  state.deck = levelAlong(state.x, state.z, -Math.sin(state.h), -Math.cos(state.h));
  state.roof = null;
  state.alt = surface(state.deck, state.x, state.z);
};
// height of the surface under the rider at (x, z): a roof, a bridge deck or the ground
const riderGround = (x, z) => {
  const g = surface(state.deck, x, z);
  return state.deck < 0 && roofUnder(x, z, state.alt, state.roof) ? Math.max(g, roofTop) : g;
};
// the same, but level with `here` where the surface breaks off (a roof's edge)
const riderSlope = (here, x, z) => { const g = riderGround(x, z); return Math.abs(g - here) > 1.5 ? here : g; };
let spawn = { x: 0, z: 0, h: Math.PI };

let coffee = null;
let screen = null;   // the stadium's video board, which fetches its clip on its own
// one cup on a street or path in every 100 m square that has a good spot, the same for everyone
function placeCoffee() {
  const r = rng(777), cells = new Map(), spots = [];
  for (const net of [walkNet, carNet]) {
    for (const lane of net.lanes) {
      if (!walkable(lane)) continue;
      for (let s = r() * 25; s < lane.len; s += 25) {
        const p = laneAt(lane, s, { seg: 0 }), off = net === carNet ? lane.w * 0.3 : 0;
        const x = p.x - p.dz * off, z = p.z + p.dx * off;
        const k = `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([r(), x, z]);
      }
    }
  }
  for (const list of cells.values()) {
    const at = list.sort((a, b) => a[0] - b[0]).find(([, x, z]) => deckAt(x, z) < 0
      && !insideBuilding(x, z) && clearance(x, z) > 2);
    if (at) spots.push({ x: at[1], y: gy(at[1], at[2]), z: at[2] });
  }
  coffee = new Coffee(scene, spots);
}
function showCup() {
  $('cup').hidden = $('t-boost').hidden = !state.cup;
  $('t-boost').classList.remove('on');
}
function updateCoffee(dt) {
  if (!coffee) return;
  if (coffee.update(dt, state.x, state.alt, state.z, playing && !state.cup)) {
    state.cup = true;
    showCup();
    blip([523, 784], 0.09);
    flash('☕', 600);
  }
  const left = `scaleX(${(state.boost / BOOST_SECS).toFixed(2)})`;
  if ($('boost-left').style.transform !== left) $('boost-left').style.transform = left;
}
function drinkCoffee() {
  if (!playing || !state.cup || state.boost > 0 || (delivery && delivery.hold > 0)) return;
  state.cup = false;
  state.boost = BOOST_SECS;
  showCup();
  blip([392, 523, 659, 880], 0.06);
}
// everyone starts a delivery round with a coffee in hand and all cups in place
function dealCoffee() {
  state.cup = true;
  state.boost = 0;
  coffee?.reset();
  showCup();
}
let camMode = 0;
let playing = false;
let bounds = [-2000, -2000, 2000, 2000];

function respawn() {
  Object.assign(state, { x: spawn.x, z: spawn.z, h: spawn.h, v: 0, vy: 0, gv: 0, y: 0, steer: 0, lean: 0 });
  settle();
  camInit = false;
}

// --------------------------------------------------------------------------
// traffic: cars on the street network, pedestrians on paths
// --------------------------------------------------------------------------
function makeNet() { return { lanes: [], ends: new Map() }; }
const carNet = makeNet(), walkNet = makeNet();
const nodeKey = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
function addLane(net, pts, w, minLen = 3) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  if (len < minLen) return;
  const li = net.lanes.length;
  net.lanes.push({ pts, w, cum, len });
  for (const [end, p] of [[0, pts[0]], [1, pts[pts.length - 1]]]) {
    const k = nodeKey(p);
    if (!net.ends.has(k)) net.ends.set(k, []);
    net.ends.get(k).push({ li, end });
  }
}

// position and direction at distance s along lane
function laneAt(lane, s, out) {
  const { pts, cum } = lane;
  let i = out.seg ?? 0;
  while (i < cum.length - 2 && cum[i + 1] < s) i++;
  while (i > 0 && cum[i] > s) i--;
  out.seg = i;
  const L = cum[i + 1] - cum[i] || 1;
  const f = Math.max(0, Math.min(1, (s - cum[i]) / L));
  const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
  out.x = ax + (bx - ax) * f; out.z = az + (bz - az) * f;
  out.dx = (bx - ax) / L; out.dz = (bz - az) / L;
  return out;
}

function spawnAgents(net, n, speed, r) {
  const total = net.lanes.reduce((a, l) => a + (walkable(l) ? l.len : 0), 0);
  const agents = [];
  for (let k = 0; k < n && total > 0; k++) {
    let t = r() * total, li = 0;
    while (!walkable(net.lanes[li]) || t > net.lanes[li].len) { t -= walkable(net.lanes[li]) ? net.lanes[li].len : 0; li++; }
    agents.push({ li, s: t, dir: r() < 0.5 ? 1 : -1, v: speed[0] + r() * (speed[1] - speed[0]),
      vmax: 0, seg: 0, x: 0, z: 0, dx: 0, dz: 0, h: 0, wait: 0, side: 0.2 + r() * 0.6, deck: -1, ay: 0 });
    agents[k].vmax = agents[k].v;
  }
  return agents;
}

// Agents chase a "carrot": the point `s` along the lane, pushed to the agent's side of it,
// kept a fixed distance ahead. The carrot may jump at corners; the agent itself only ever
// moves along its own heading, with bounded curvature, so it drives a rounded turn.
const CAR = { look: 6, bend: 1 / 3, axle: 1.3, tau: 0.12 };
const PED = { look: 1.3, bend: 1.6, axle: 0, tau: 0.08 };
const TURN_G = 3.5, BRAKE = 3, CREEP2 = 6; // m/s², m/s², lowest cornering speed squared
const cornerV2 = (turn) => Math.max(CREEP2, TURN_G * 8 / Math.max(turn, 0.05));

// direction of travel over the 4 m of lane leaving `s` in direction `dir`
function leaving(lane, s, dir) {
  const p = laneAt(lane, s, { seg: 0 });
  const q = laneAt(lane, Math.max(0, Math.min(lane.len, s + 4 * dir)), { seg: 0 });
  const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
  return [(q.x - p.x) / d, (q.z - p.z) / d];
}
const turnAngle = (u, v) => Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0],
  u[0] * v[0] + u[1] * v[1]));

// after all lanes are added: cornering speeds along each lane, and where each end leads
// (lane ends and mid-lane T junctions, without hairpins if there is another way)
function linkNet(net) {
  const mids = new Map();
  net.lanes.forEach((lane, li) => {
    const { pts, cum, len } = lane, n = pts.length;
    const bend = pts.map(() => 1e6);
    for (let i = 1; i < n - 1; i++) {
      if (net === carNet) {
        const u = leaving(lane, cum[i], -1), v = leaving(lane, cum[i], 1);
        bend[i] = cornerV2(turnAngle([-u[0], -u[1]], v));
      }
      const k = nodeKey(pts[i]);
      if (!net.ends.has(k)) continue;
      if (!mids.has(k)) mids.set(k, []);
      mids.get(k).push({ li, s: cum[i], seg: i });
    }
    // greatest speed squared at each vertex from which the bends ahead can be braked for
    const fwd = bend.slice(), back = bend.slice();
    for (let i = n - 2; i >= 0; i--) {
      fwd[i] = Math.min(fwd[i], fwd[i + 1] + 2 * BRAKE * (cum[i + 1] - cum[i]));
    }
    for (let i = 1; i < n; i++) {
      back[i] = Math.min(back[i], back[i - 1] + 2 * BRAKE * (cum[i] - cum[i - 1]));
    }
    lane.fwd = fwd; lane.back = back;
  });
  net.lanes.forEach((lane, li) => {
    lane.exits = [0, 1].map((end) => {
      const u = leaving(lane, end * lane.len, end ? -1 : 1), k = nodeKey(
        lane.pts[end * (lane.pts.length - 1)]);
      const at = net.ends.get(k).filter((o) => o.li !== li || o.end !== end).map((o) => {
        const l = net.lanes[o.li];
        return { li: o.li, s: o.end * l.len, seg: o.end * (l.cum.length - 1) };
      }).concat(mids.get(k) || []);
      const outs = [];
      for (const { li: to, s, seg } of at) {
        const l = net.lanes[to];
        for (const dir of [1, -1]) {
          if (dir > 0 ? s >= l.len : s <= 0) continue;
          const turn = turnAngle([-u[0], -u[1]], leaving(l, s, dir));
          outs.push({ li: to, s, seg: Math.max(0, dir > 0 ? seg : seg - 1), dir, turn,
            v2: Math.min(cornerV2(turn), dir > 0 ? l.fwd[seg] : l.back[seg]) });
        }
      }
      const easy = outs.filter((o) => o.turn < 2.2);
      return easy.length ? easy : outs;
    });
  });
}

// where the agent leaves its lane; undefined at a dead end
function exitOf(lane, a) {
  const outs = lane.exits[a.dir > 0 ? 1 : 0];
  return outs[Math.floor(a.pick * outs.length)];
}

// move the carrot `ds` along the lane, onto the next lane at its end
function advance(net, a, ds) {
  const lane = net.lanes[a.li];
  a.s += a.dir * ds;
  if (a.s >= 0 && a.s <= lane.len) return;
  const o = exitOf(lane, a);
  a.pick = trand();
  if (o) {
    a.li = o.li; a.dir = o.dir; a.s = o.s; a.seg = o.seg;
  } else {
    a.dir = -a.dir;
    a.s = Math.max(0, Math.min(lane.len, a.s));
  }
}

// carrot position (cx, cz)
function carrot(net, a) {
  const lane = net.lanes[a.li];
  laneAt(lane, a.s, a);
  const off = a.lat * lane.w * a.dir;
  a.cx = a.x - a.dz * off; a.cz = a.z + a.dx * off;
}

// Put a new or recycled agent straight onto its lane.
function placeAgent(net, a) {
  a.pick = trand();
  carrot(net, a);
  a.px = a.cx; a.pz = a.cz;
  a.h = Math.atan2(-a.dx * a.dir, -a.dz * a.dir);
  a.fx = -Math.sin(a.h); a.fz = -Math.cos(a.h);
  a.bend = a.want = 0; a.face = 1;
  a.deck = levelAlong(a.px, a.pz, a.fx, a.fz);
  a.ay = surface(a.deck, a.px, a.pz);
}
// keep an agent on the bridge deck or the ground it is on; its feet height in a.ay
function levelAgent(a) {
  a.deck = level(a.deck, a.px, a.pz, a.ay);
  a.ay = surface(a.deck, a.px, a.pz);
}

// Aim: wanted curvature (+ left) in a.want, cosine of the angle to the carrot in a.face.
// Curvature is that of the arc from the rear axle through the carrot.
function aimAgent(net, a, kind) {
  const bx = a.px - a.fx * kind.axle, bz = a.pz - a.fz * kind.axle;
  let gx = 0, gz = 0, d = 0;
  for (let k = 0; k < 8; k++) {
    carrot(net, a);
    gx = a.cx - bx; gz = a.cz - bz;
    d = Math.hypot(gx, gz);
    if (d > kind.look - 0.02) break;
    advance(net, a, kind.look - d);
  }
  d = Math.max(d, 0.1);
  const left = (gx * a.fz - gz * a.fx) / d;
  a.face = (gx * a.fx + gz * a.fz) / d;
  const k = a.face > 0 ? 2 * left / d : Math.sign(left) * kind.bend;
  a.want = Math.max(-kind.bend, Math.min(kind.bend, k));
}

// Roll the rear axle forward along the heading (pedestrians: the body itself).
function moveAgent(a, kind, dt) {
  const ds = a.v * dt, bx = a.px - a.fx * kind.axle, bz = a.pz - a.fz * kind.axle;
  a.bend += (a.want - a.bend) * (1 - Math.exp(-dt / kind.tau));
  const turn = a.bend * ds, mid = a.h + turn / 2;
  a.h += turn;
  a.fx = -Math.sin(a.h); a.fz = -Math.cos(a.h);
  a.px = bx - Math.sin(mid) * ds + a.fx * kind.axle;
  a.pz = bz - Math.cos(mid) * ds + a.fz * kind.axle;
}

// greatest speed at which a car can still brake for the corners ahead of its carrot
function cornerSpeed(lane, a) {
  const i = a.seg, o = exitOf(lane, a), fwd = a.dir > 0;
  const bend = fwd ? lane.fwd[i + 1] + 2 * BRAKE * (lane.cum[i + 1] - a.s)
    : lane.back[i] + 2 * BRAKE * (a.s - lane.cum[i]);
  const end = (o ? o.v2 : CREEP2) + 2 * BRAKE * (fwd ? lane.len - a.s : a.s);
  const now = Math.max(CREEP2, TURN_G / Math.max(Math.abs(a.want), Math.abs(a.bend), 1e-3));
  return Math.sqrt(Math.max(CREEP2, Math.min(bend, end, now)));
}

// street lamps every ~35 m along streets, on the right-hand edge; their light is faked with
// additive ground discs and emissive heads that fade in at night
let lampHeadMat = null, lampGlowMat = null;
// true if (x, z) is on a street's pavement (plus a margin)
const carSegGrid = new Grid(20);
function indexCarriageways() {
  if (carSegGrid.map.size) return;
  for (const lane of carNet.lanes) {
    const hw = lane.w / 2;
    for (let i = 0; i + 1 < lane.pts.length; i++) {
      const [ax, az] = lane.pts[i], [bx, bz] = lane.pts[i + 1];
      carSegGrid.addBox(Math.min(ax, bx) - hw - 2, Math.min(az, bz) - hw - 2, Math.max(ax, bx) + hw + 2, Math.max(az, bz) + hw + 2, [ax, az, bx, bz, hw]);
    }
  }
}
function onCarriageway(x, z, margin) {
  for (const [ax, az, bx, bz, hw] of carSegGrid.query(x, z)) {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0));
    if (Math.hypot(x - ax - t * dx, z - az - t * dz) < hw + margin) return true;
  }
  return false;
}

function buildLamps() {
  indexCarriageways();
  const spots = [];
  for (const lane of carNet.lanes) {
    const off = lane.w / 2 + 1.5;
    for (let s = 12; s < lane.len; s += 40) {
      const p = laneAt(lane, s, { seg: 0 });
      const x = p.x - p.dz * off, z = p.z + p.dx * off;
      if (!insideBuilding(x, z) && !onCarriageway(x, z, 1.0)) spots.push([x, z, Math.atan2(p.dz, -p.dx)]);
    }
  }
  const n = spots.length;
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 6, 4, 1, true); pole.translate(0, 3, 0);
  const head = new THREE.BoxGeometry(0.5, 0.18, 0.9); head.translate(0, 6.0, 0.6);
  const glow = new THREE.CircleGeometry(6, 12); glow.rotateX(-Math.PI / 2); glow.translate(0, 0.55, 2.4);
  lampHeadMat = new THREE.MeshLambertMaterial({ color: '#d9d4c5', emissive: '#ffd89a', emissiveIntensity: 0 });
  const gc = document.createElement('canvas'); gc.width = gc.height = 64;
  const gg = gc.getContext('2d'), gr = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,214,150,1)'); gr.addColorStop(1, 'rgba(255,214,150,0)');
  gg.fillStyle = gr; gg.fillRect(0, 0, 64, 64);
  lampGlowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const poleMat = new THREE.MeshLambertMaterial({ color: '#3d4247' });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tiles = new Map();
  for (const sp of spots) {
    const k = `${Math.floor(sp[0] / 500)},${Math.floor(sp[1] / 500)}`;
    if (!tiles.has(k)) tiles.set(k, []);
    tiles.get(k).push(sp);
  }
  lampGlowMat.userData.meshes = [];
  for (const list of tiles.values()) {
    const meshes = [new THREE.InstancedMesh(pole, poleMat, list.length),
      new THREE.InstancedMesh(head, lampHeadMat, list.length), new THREE.InstancedMesh(glow, lampGlowMat, list.length)];
    list.forEach(([x, z, h], i) => {
      m.compose(p.set(x, gy(x, z) - 0.2, z), q.setFromAxisAngle(up, h), one);
      for (const mesh of meshes) mesh.setMatrixAt(i, m);
    });
    meshes[2].visible = false;
    meshes[2].userData.noCull = true;
    for (const mesh of meshes) { mesh.computeBoundingSphere(); scene.add(mesh); }
    lampGlowMat.userData.meshes.push(meshes[2]);
  }
}

let carLightMats = null;
const traffic = { cars: [], peds: [], carBody: null, carTop: null, pedMesh: null, timer: 0 };

// keep agents near the rider: anything far away is moved to a lane nearby (but out of reach)
// OSM footpaths often stop a few metres short of the path they meet: add a short link from
// each loose end to the nearest vertex of another path, if there is one close enough
function joinPaths(net, reach) {
  const cell = reach, grid = new Map(), key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  net.lanes.forEach((l, li) => l.pts.forEach((p, i) => {
    const k = key(p[0], p[1]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push([p, li, i]);
  }));
  const links = [];
  for (const [k, ends] of net.ends) {
    if (ends.length !== 1) continue;
    const { li, end } = ends[0], lane = net.lanes[li], p = lane.pts[end * (lane.pts.length - 1)];
    let best = null, bd = reach;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const [q, lj] of grid.get(`${Math.floor(p[0] / cell) + i},${Math.floor(p[1] / cell) + j}`) || []) {
          const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (lj !== li && d > 0.3 && d < bd) { bd = d; best = q; }
        }
      }
    }
    if (best) links.push([p, best]);
  }
  // a link's own ends make the vertex it reaches a junction (see linkNet)
  for (const [p, q] of links) addLane(net, [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], q], 2, 0.1);
  return links.length;
}
// Walkers only change path where a path ends, so cut paths wherever another one meets or
// crosses them
function splitAtJunctions(net) {
  const uses = new Map();
  for (const l of net.lanes) for (const k of new Set(l.pts.map(nodeKey))) uses.set(k, (uses.get(k) || 0) + 1);
  const old = net.lanes;
  net.lanes = []; net.ends = new Map();
  for (const l of old) {
    let from = 0;
    for (let i = 1; i < l.pts.length; i++) {
      if (i === l.pts.length - 1 || uses.get(nodeKey(l.pts[i])) > 1) {
        addLane(net, l.pts.slice(from, i + 1), l.w, 0.2);
        from = i;
      }
    }
  }
}
// size of the connected piece of network each lane belongs to
function markComponents(net) {
  const up = net.lanes.map((_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  net.lanes.forEach((l, li) => { for (const out of l.exits) for (const o of out) up[find(o.li)] = find(li); });
  const size = new Map();
  net.lanes.forEach((l, li) => size.set(find(li), (size.get(find(li)) || 0) + l.len));
  net.lanes.forEach((l, li) => { l.reach = size.get(find(li)); });
}
// enough path to wander along without piling up
const walkable = (lane) => !(lane.reach < 250);
function recycle(net, agents, rmax) {
  const near = [];
  for (let li = 0; li < net.lanes.length; li++) {
    const l = net.lanes[li], m = l.pts[Math.floor(l.pts.length / 2)];
    const d = Math.hypot(m[0] - state.x, m[1] - state.z);
    const island = !walkable(l) || (l.len < 20 && !l.exits[0].length && !l.exits[1].length);
    if (d < rmax * 0.8 && d > 40 && !island) near.push(li);
  }
  if (!near.length) return;
  for (const a of agents) {
    const d = a.px === undefined ? Infinity : Math.hypot(a.px - state.x, a.pz - state.z);
    if (d < rmax) continue;
    a.li = near[Math.floor(trand() * near.length)];
    a.s = trand() * net.lanes[a.li].len;
    a.seg = 0;
    a.px = undefined;
  }
}
const trand = rng(4242);
function buildTraffic() {
  splitAtJunctions(walkNet);
  joinPaths(walkNet, 8);
  linkNet(carNet); linkNet(walkNet);
  markComponents(walkNet);
  traffic.cars = spawnAgents(carNet, MOBILE ? 50 : 90, [7, 12], trand);
  traffic.peds = spawnAgents(walkNet, MOBILE ? 90 : 180, [1.0, 1.6], trand);
  // sideways place on the lane, as a fraction of its width (+ right)
  for (const a of traffic.cars) a.lat = 0.25;
  for (const a of traffic.peds) a.lat = (a.side - 0.5) * 0.6;
  const body = new THREE.BoxGeometry(1.8, 0.9, 4.3); body.translate(0, 0.75, 0);
  const top = new THREE.BoxGeometry(1.6, 0.6, 2.2); top.translate(0, 1.5, 0.2);
  traffic.carBody = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: '#ffffff' }), traffic.cars.length);
  traffic.carTop = new THREE.InstancedMesh(top, new THREE.MeshLambertMaterial({ color: '#2b3540' }), traffic.cars.length);
  const colors = ['#c0392b', '#ecf0f1', '#2c3e50', '#7f8c8d', '#2980b9', '#bdc3c7', '#16a085', '#f1c40f', '#1d1d1d', '#8e44ad'];
  const c = new THREE.Color();
  traffic.cars.forEach((a, i) => traffic.carBody.setColorAt(i, c.set(colors[Math.floor(trand() * colors.length)])));
  // head- and taillights: one instanced mesh each, glowing only at night
  const hl = new THREE.BoxGeometry(1.5, 0.16, 0.05); hl.translate(0, 0.85, -2.17);
  const tl = new THREE.BoxGeometry(1.5, 0.14, 0.05); tl.translate(0, 0.9, 2.17);
  carLightMats = [new THREE.MeshBasicMaterial({ color: '#fff6d8' }), new THREE.MeshBasicMaterial({ color: '#ff2a1a' })];
  traffic.carHL = new THREE.InstancedMesh(hl, carLightMats[0], traffic.cars.length);
  traffic.carTL = new THREE.InstancedMesh(tl, carLightMats[1], traffic.cars.length);
  for (const m of [traffic.carHL, traffic.carTL]) { m.frustumCulled = false; scene.add(m); }
  // pedestrian parts; limbs hang from their joint (geometry top at the origin)
  const n = traffic.peds.length, white = () => new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const torso = new THREE.BoxGeometry(0.4, 0.58, 0.24); torso.translate(0, 1.18, 0);
  const head = new THREE.SphereGeometry(0.12, 10, 8); head.translate(0, 1.62, 0);
  const hair = new THREE.SphereGeometry(0.128, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55); hair.translate(0, 1.64, 0.01);
  const leg = new THREE.BoxGeometry(0.15, 0.86, 0.17); leg.translate(0, -0.43, 0);
  const arm = new THREE.BoxGeometry(0.1, 0.56, 0.12); arm.translate(0, -0.28, 0);
  traffic.ped = {
    torso: new THREE.InstancedMesh(torso, white(), n), head: new THREE.InstancedMesh(head, white(), n),
    hair: new THREE.InstancedMesh(hair, white(), n),
    legL: new THREE.InstancedMesh(leg, white(), n), legR: new THREE.InstancedMesh(leg, white(), n),
    armL: new THREE.InstancedMesh(arm, white(), n), armR: new THREE.InstancedMesh(arm, white(), n),
  };
  const shirts = ['#e84a27', '#13294b', '#f5f5f5', '#3a7d44', '#7b2cbf', '#d4a017', '#555', '#c2185b', '#1e88e5', '#8d6e63'];
  const pants = ['#2b3a55', '#3b3b3b', '#1f2a36', '#6b5b45', '#4a5a3a', '#202020', '#5c6f8a'];
  const skins = ['#f1c9a5', '#e0ac85', '#c68b62', '#8d5a3b', '#5e3b28', '#f5d6bd'];
  const hairs = ['#2b1d14', '#4a3222', '#1a1a1a', '#8a6a3c', '#c9a46a', '#6b3a22'];
  const pick = (a) => c.set(a[Math.floor(trand() * a.length)]);
  for (let i = 0; i < n; i++) {
    const shirt = pick(shirts).clone(), pant = pick(pants).clone();
    traffic.ped.torso.setColorAt(i, shirt); traffic.ped.armL.setColorAt(i, shirt); traffic.ped.armR.setColorAt(i, shirt);
    traffic.ped.legL.setColorAt(i, pant); traffic.ped.legR.setColorAt(i, pant);
    traffic.ped.head.setColorAt(i, pick(skins)); traffic.ped.hair.setColorAt(i, pick(hairs));
    traffic.peds[i].scale = 0.92 + trand() * 0.16;
  }
  for (const m of [traffic.carBody, traffic.carTop, ...Object.values(traffic.ped)]) {
    m.castShadow = true;
    m.frustumCulled = false;
    scene.add(m);
  }
}

const _jm = new THREE.Matrix4(), _lm = new THREE.Matrix4();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
// pose a pedestrian's limb: hung from (jx, jy) on the body placed by _m
function setLimb(mesh, i, jx, jy, ang) {
  _jm.makeRotationX(ang).setPosition(jx, jy, 0);
  _lm.multiplyMatrices(_m, _jm);
  mesh.setMatrixAt(i, _lm);
}
// slow down to keep a gap behind the nearest car ahead going the same way
const CAR_HL = 2.15, CAR_GAP = 3;
function followSpeed(a, i) {
  let best = Infinity;
  for (let j = 0; j < traffic.cars.length; j++) {
    const b = traffic.cars[j];
    if (j === i || b.px === undefined || a.fx * b.fx + a.fz * b.fz < 0.5) continue;
    const rx = b.px - a.px, rz = b.pz - a.pz, ahead = rx * a.fx + rz * a.fz;
    if (ahead > 0 && ahead < best && Math.abs(rz * a.fx - rx * a.fz) < 1.5) best = ahead;
  }
  return Math.sqrt(8 * Math.max(0, best - 2 * CAR_HL - CAR_GAP));
}
// place a new or recycled car on its lane, away from the cars already on the road
function placeCar(a, i) {
  const lane = carNet.lanes[a.li];
  for (let k = 0; k < 6; k++) {
    placeAgent(carNet, a);
    const clear = traffic.cars.every((b, j) => j === i || b.px === undefined
      || Math.hypot(b.px - a.px, b.pz - a.pz) > 2 * CAR_HL + CAR_GAP);
    if (clear || k === 5) break;
    a.s = trand() * lane.len; a.seg = 0;
  }
}

function updateTraffic(dt) {
  if (!traffic.carBody) return;
  traffic.timer -= dt;
  if (traffic.timer <= 0) {
    traffic.timer = 1;
    recycle(carNet, traffic.cars, 450);
    recycle(walkNet, traffic.peds, 260);
  }
  traffic.cars.forEach((a, i) => {
    const fresh = a.px === undefined;
    if (fresh) placeCar(a, i);
    aimAgent(carNet, a, CAR);
    if (fresh) a.v = Math.min(a.vmax, cornerSpeed(carNet.lanes[a.li], a));
    // stop for the rider if they are in the lane ahead
    const rx = state.x - a.px, rz = state.z - a.pz;
    const ahead = rx * a.fx + rz * a.fz, lat = Math.abs(rz * a.fx - rx * a.fz);
    const blocked = ahead > 0 && ahead < 11 && lat < 2.2 && state.alt - a.ay < 1.5 && a.deck === state.deck;
    const vf = followSpeed(a, i);
    const v = blocked ? 0 : Math.min(a.vmax, cornerSpeed(carNet.lanes[a.li], a), vf);
    const dv = (v - a.v) * Math.min(1, dt * (v < a.v ? 4 : 0.8));
    a.v = Math.min(a.v + (blocked ? dv : Math.max(dv, -6 * dt)), vf);
    a.wait = blocked ? a.wait + dt : 0;
    if (a.wait > 1.6 && Math.hypot(rx, rz) < 25) { honk(); a.wait = -4; }
    moveAgent(a, CAR, dt);
    levelAgent(a);
    _p.set(a.px, a.ay + 0.05, a.pz);
    _q.setFromAxisAngle(_up, a.h);
    _m.compose(_p, _q, _s);
    traffic.carBody.setMatrixAt(i, _m);
    traffic.carTop.setMatrixAt(i, _m);
    traffic.carHL.setMatrixAt(i, _m);
    traffic.carTL.setMatrixAt(i, _m);
  });
  traffic.peds.forEach((a, i) => {
    if (a.px === undefined) placeAgent(walkNet, a);
    aimAgent(walkNet, a, PED);
    const d = Math.hypot(state.x - a.px, state.z - a.pz);
    const v = d < 2.2 && state.alt - a.ay < 2.2 && a.deck === state.deck ? 0 : a.vmax * Math.max(0.35, a.face);
    a.v += (v - a.v) * Math.min(1, dt * 3);
    moveAgent(a, PED, dt);
    a.walk = (a.walk || 0) + a.v * dt;
    const swing = Math.sin(a.walk * 3.6) * Math.min(1, a.v / 1.2) * 0.55;
    const bob = Math.abs(Math.cos(a.walk * 3.6)) * 0.03 * Math.min(1, a.v);
    levelAgent(a);
    _p.set(a.px, a.ay + 0.05 + bob, a.pz);
    _q.setFromAxisAngle(_up, a.h);
    _s.setScalar(a.scale);
    _m.compose(_p, _q, _s);
    const P = traffic.ped;
    P.torso.setMatrixAt(i, _m); P.head.setMatrixAt(i, _m); P.hair.setMatrixAt(i, _m);
    setLimb(P.legL, i, -0.1, 0.88, swing); setLimb(P.legR, i, 0.1, 0.88, -swing);
    setLimb(P.armL, i, -0.26, 1.44, -swing * 0.8); setLimb(P.armR, i, 0.26, 1.44, swing * 0.8);
  });
  _s.setScalar(1);
  traffic.carBody.instanceMatrix.needsUpdate = true;
  traffic.carTop.instanceMatrix.needsUpdate = true;
  traffic.carHL.instanceMatrix.needsUpdate = true;
  traffic.carTL.instanceMatrix.needsUpdate = true;
  for (const m of Object.values(traffic.ped)) m.instanceMatrix.needsUpdate = true;
}

// push the rider out of cars (two circles each) and pedestrians
function collideTraffic() {
  let hit = 0;
  for (const a of traffic.cars) {
    if (a.px === undefined || Math.abs(a.px - state.x) > 6 || Math.abs(a.pz - state.z) > 6) continue;
    for (const k of [-1.2, 0, 1.2]) {
      const cx = a.px + a.fx * k, cz = a.pz + a.fz * k;
      const ox = state.x - cx, oz = state.z - cz, d = Math.hypot(ox, oz), r = 1.05 + BIKE_R;
      if (d < r && d > 1e-6 && state.alt - a.ay < 1.4 && a.deck === state.deck) {
        state.x = cx + (ox / d) * r; state.z = cz + (oz / d) * r;
        hit = Math.max(hit, 1);
      }
    }
  }
  for (const a of traffic.peds) {
    if (a.px === undefined || Math.abs(a.px - state.x) > 2 || Math.abs(a.pz - state.z) > 2) continue;
    const ox = state.x - a.px, oz = state.z - a.pz, d = Math.hypot(ox, oz), r = 0.3 + BIKE_R;
    if (d < r && d > 1e-6 && state.alt - a.ay < 1.6 && a.deck === state.deck) {
      state.x = a.px + (ox / d) * r; state.z = a.pz + (oz / d) * r;
      hit = Math.max(hit, 0.6);
    }
  }
  return hit;
}

let lastHonk = 0;
function honk() {
  const now = performance.now();
  if (now - lastHonk < 2500) return;
  lastHonk = now;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t = audio.currentTime;
    for (const f of [370, 466]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
      g.gain.setValueAtTime(0.06, t + 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(audio.destination);
      o.start(t); o.stop(t + 0.5);
    }
  } catch (e) { /* audio unavailable */ }
}

// --------------------------------------------------------------------------
// physics
// --------------------------------------------------------------------------
const BIKE_R = 0.45;
function collide() {
  let hit = 0;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const s of wallGrid.query(state.x, state.z)) {
      const [ax, az, bx, bz, roof] = s;
      // over the roof, or under a block that starts higher up
      if (roof === state.roof || state.alt + 1.8 < roof.bottom) continue;
      const dx = bx - ax, dz = bz - az;
      const L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((state.x - ax) * dx + (state.z - az) * dz) / L2 : 0;
      t = Math.max(0, Math.min(1, t));
      const cx = ax + t * dx, cz = az + t * dz;
      let ox = state.x - cx, oz = state.z - cz;
      const d = Math.hypot(ox, oz);
      if (d < BIKE_R && state.alt < roofY(roof, cx, cz) - STEP_UP) {
        if (d < 1e-6) { ox = -dz; oz = dx; } // push along the edge normal
        const n = Math.hypot(ox, oz);
        state.x = cx + (ox / n) * BIKE_R;
        state.z = cz + (oz / n) * BIKE_R;
        const fx = -Math.sin(state.h), fz = -Math.cos(state.h);
        // moving away from the wall (just off the roof's edge) is no collision
        hit = Math.max(hit, -Math.sign(state.v) * (fx * ox / n + fz * oz / n));
        moved = true;
      }
    }
    const away = solids.push(state, state.alt, BIKE_R);
    if (away) {
      hit = Math.max(hit, Math.sign(state.v) * (Math.sin(state.h) * away[0] + Math.cos(state.h) * away[1]));
      moved = true;
    }
    for (const t of treeGrid.query(state.x, state.z)) {
      const [tx, tz, tr, height] = t;
      const ox = state.x - tx, oz = state.z - tz, d = Math.hypot(ox, oz), r = tr + BIKE_R;
      if (d < r && d > 1e-6 && state.alt - gy(tx, tz) < height) {
        state.x = tx + (ox / d) * r; state.z = tz + (oz / d) * r;
        const fx = -Math.sin(state.h), fz = -Math.cos(state.h);
        hit = Math.max(hit, Math.abs(fx * ox / d + fz * oz / d));
        moved = true;
      }
    }
    if (!moved) break;
  }
  return hit;
}

// Bridge decks: step on or off at their ends; their sides, piers and low headroom under
// them stop the rider, who slides along them where one axis of the move is still free.
function riderTo(x, z, feet) {
  const d = bridgeMove(state.deck, x, z, feet, BIKE_R);
  if (d === BLOCKED) return false;
  state.x = x; state.z = z; state.deck = d;
  return true;
}
function levelRider(px, pz, feet) {
  const nx = state.x, nz = state.z;
  if (riderTo(nx, nz, feet)) return 0;
  if (riderTo(nx, pz, feet) || riderTo(px, nz, feet)) return 0.2;
  state.x = px; state.z = pz;
  if (state.deck >= 0) offParapet(state.deck, state, BIKE_R);
  return 1;
}

let bumpCooldown = 0;
const GRAVITY = 9.81;
const BOOST = 4.5, BOOST_SECS = 5, VBOOST = 150 / 3.6;  // coffee: extra thrust (m/s²), for how long, up to
function step(dt) {
  const keyUp = keys.has('KeyW') || keys.has('ArrowUp');
  const pedal = keyUp ? 1 : Math.max(0, Math.min(1, (touch.throttle - 0.15) / 0.6));
  const up = pedal > 0;
  const down = keys.has('KeyS') || keys.has('ArrowDown') || touch.throttle < -0.35;
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const jump = keys.has('Space') || touch.jump;
  const grounded = state.y <= 0.0001;

  // pedalling force fades out towards a spin-out speed
  // 0-20 km/h in 2.6 s, 100 in 17 s, ~120 after 30 s (drag balances it)
  const vg = 46.5, ag = 2.28;
  const vf = Math.max(0, state.v);
  let a = 0;
  if (up && state.y < 0.3) a += pedal * Math.max(0, ag * (1 - (vf / vg) ** 3));
  if (state.boost > 0 && !down && state.y < 0.3) a += BOOST * Math.max(0, 1 - (vf / VBOOST) ** 3);
  const here = riderGround(state.x, state.z);
  const slope = riderSlope(here, state.x - Math.sin(state.h), state.z - Math.cos(state.h)) - here;
  if (grounded) a -= 9.81 * slope;
  if (down) a += state.v > 0.2 ? -7 : -1.6;
  a -= Math.sign(state.v) * (0.1 + 0.0012 * state.v * state.v);
  if (!up && !down && Math.abs(state.v) < 0.25) state.v = 0;
  // what the coffee added beyond the usual top speed fades away after it
  const vmax = state.boost > 0 ? VBOOST : Math.max(VMAX, state.v - 3 * dt);
  state.v = Math.max(-2.5, Math.min(vmax, state.v + a * dt));
  state.boost = Math.max(0, state.boost - dt);

  const sIn = Math.max(-1, Math.min(1, (right ? 1 : 0) - (left ? 1 : 0) + touchSteer(touch.x)));
  state.steer += (sIn - state.steer) * Math.min(1, dt * 6);
  const maxAngle = 0.55 / (1 + Math.abs(state.v) * 0.16);
  const omega = (state.v * Math.tan(state.steer * maxAngle)) / 1.04;
  state.h -= omega * dt;

  // height is ballistic: the rider leaves the ground wherever it falls away faster than
  // gravity can follow (crests, ramp ends), keeping the climb rate of the slope just ridden
  const g0 = riderGround(state.x, state.z), top = g0 + state.y;
  // about 2.2 m up, which clears a car, and more off a ramp
  if (jump && grounded) state.vy = Math.max(0, state.gv) + 6.57;

  // move in sub-steps so we never tunnel through thin walls
  const dist = state.v * dt;
  const n = Math.max(1, Math.ceil(Math.abs(dist) / 0.25));
  let hit = 0;
  for (let i = 0; i < n; i++) {
    const px = state.x, pz = state.z, feet = state.alt = Math.max(top, riderGround(px, pz));
    state.x += (-Math.sin(state.h) * dist) / n;
    state.z += (-Math.cos(state.h) * dist) / n;
    hit = Math.max(hit, collide(), collideTraffic(), levelRider(px, pz, feet));
  }
  const g1 = riderGround(state.x, state.z), climb = Math.abs(state.v) * 0.7;
  if (grounded && !jump) {
    // still on the ground unless it drops away below the arc launched at the slope's rate
    const arc = top + state.gv * dt - 0.5 * GRAVITY * dt * dt;
    if (g1 < arc - 0.04) { state.vy = state.gv - GRAVITY * dt; state.y = arc - g1; }
    else { state.vy = 0; state.y = 0; }
  } else {
    state.vy -= GRAVITY * dt;
    const h = top + state.vy * dt;
    if (h <= g1) { state.y = 0; state.vy = 0; } else state.y = h - g1;
  }
  state.alt = g1 + state.y;
  state.roof = state.deck < 0 ? roofUnder(state.x, state.z, state.alt, state.roof) : null;
  // a drop or rise of this size in one step is an edge, not a slope
  const rate = Math.abs(g1 - g0) > 1 ? 0 : (g1 - g0) / dt;
  state.gv += (Math.max(-climb, Math.min(climb, rate)) - state.gv) * Math.min(1, dt * 12);
  if (hit > 0.35 && Math.abs(state.v) > 2) {
    state.v *= 0.35;
    if (bumpCooldown <= 0) { flash('Bonk!', 500); bumpCooldown = 1; }
  } else if (hit > 0) {
    state.v *= 1 - 0.8 * dt;
  }
  bumpCooldown -= dt;
  state.x = Math.max(bounds[0] - 150, Math.min(bounds[2] + 150, state.x));
  state.z = Math.max(-bounds[3] - 150, Math.min(-bounds[1] + 150, state.z));

  state.dist += Math.abs(dist);
  state.roll += dist / bike.R;
  if (up && grounded) state.phase += dt * Math.max(2, Math.abs(state.v) * 1.7);
  const targetLean = Math.atan2(state.v * omega, 9.81);
  state.lean += (Math.max(-0.6, Math.min(0.6, targetLean)) - state.lean) * Math.min(1, dt * 5);
}

// --------------------------------------------------------------------------
// camera
// --------------------------------------------------------------------------
let camInit = false;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function updateCamera(dt) {
  const fx = -Math.sin(state.h), fz = -Math.cos(state.h);
  const bx = state.x, bz = state.z, by = state.y + riderGround(state.x, state.z);
  let want, look;
  if (camMode === 0) {
    want = new THREE.Vector3(bx - fx * 4.3, by + 1.95, bz - fz * 4.3);
    look = new THREE.Vector3(bx + fx * 4, by + 1.1, bz + fz * 4);
  } else if (camMode === 1) {
    want = new THREE.Vector3(bx - fx * 16, by + 11, bz - fz * 16);
    look = new THREE.Vector3(bx + fx * 6, by, bz + fz * 6);
  } else if (camMode === 3) {
    want = new THREE.Vector3(bx - fx * 120, by + 110, bz - fz * 120);
    look = new THREE.Vector3(bx, by, bz);
  } else {
    want = new THREE.Vector3(bx + fx * 0.05, by + 1.7, bz + fz * 0.05);
    look = new THREE.Vector3(bx + fx * 10, by + 1.3, bz + fz * 10);
  }
  if (!camInit) { camPos.copy(want); camLook.copy(look); camInit = true; }
  const k = camMode === 2 ? 1 : 1 - Math.exp(-dt * 6);
  camPos.lerp(want, k);
  camLook.lerp(look, camMode === 2 ? 1 : 1 - Math.exp(-dt * 10));
  // keep the chase camera out of walls
  if (camMode !== 2) {
    const dx = camPos.x - bx, dz = camPos.z - bz, L = Math.hypot(dx, dz);
    for (let s = 0.15; s <= 1.0001 && L > 0.5; s += 0.08) {
      if (walled(bx + dx * s, by + 1 + (camPos.y - by - 1) * s, bz + dz * s)) {
        const f = Math.max(0.12, s - 0.1);
        camPos.x = bx + dx * f; camPos.z = bz + dz * f;
        break;
      }
    }
  }
  if (camMode !== 2) {
    const f = solids.sight([bx, by + 1, bz], [camPos.x, camPos.y, camPos.z]);
    if (f < 1) {
      const k = Math.max(0.12, f - 0.1);
      camPos.x = bx + (camPos.x - bx) * k; camPos.z = bz + (camPos.z - bz) * k;
    }
  }
  // above the ground or the rider's deck, and out of every deck slab
  const camDeck = deckAt(camPos.x, camPos.z), sameDeck = camDeck >= 0 && camDeck === state.deck;
  camPos.y = Math.max(camPos.y, (sameDeck ? riderGround(camPos.x, camPos.z) : gy(camPos.x, camPos.z)) + 0.6);
  if (roofUnder(camPos.x, camPos.z, camPos.y)) camPos.y = Math.max(camPos.y, roofTop + 0.6);
  if (camDeck >= 0) camPos.y = clearCamera(camPos.x, camPos.z, camPos.y, sameDeck ? Infinity : by);
  camera.position.copy(camPos);
  const shake = Math.max(0, Math.abs(state.v) - 7) * 0.004 * (state.y > 0 ? 0 : 1);
  camera.position.x += (Math.random() - 0.5) * shake;
  camera.position.y += (Math.random() - 0.5) * shake;
  camera.lookAt(camLook);
  bike.root.visible = camMode !== 2;
}

// --------------------------------------------------------------------------
// tour mode
// --------------------------------------------------------------------------
const TOURS = {
  quad: ['ECEB', 'Siebel Center', 'Beckman Institute', 'Grainger Library', 'Illini Union', 'Alma Mater',
    'Altgeld Hall', 'Foellinger Auditorium', 'Main Library', 'Krannert Center', 'ECEB'],
  twin: ['ECEB', 'Illinois Terminal', 'Virginia Theater', 'Orpheum Champaign', 'Alma Mater', 'Illini Union',
    'Champaign County Courthouse', 'Lincoln Square', 'Krannert Center', 'ARC', 'State Farm Center',
    'Memorial Stadium', 'Main Library', 'ECEB'],
};
let landmarks = {};
let tour = null;

// a reachable point near a building centroid: the closest point on any road or path
function freeSpotNear(x, z) {
  return spotNear(x, z, 6) || spotNear(x, z, 1.5) || { x, z };
}
function spotNear(x, z, minClear) {
  let best = null, bd = Infinity;
  const c = roadGrid.cell;
  for (let ix = -6; ix <= 6; ix++) {
    for (let iz = -6; iz <= 6; iz++) {
      for (const s of roadGrid.query(x + ix * c, z + iz * c)) {
        const [ax, az, bx, bz] = s;
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        const t = Math.max(0, Math.min(1, L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0));
        const px = ax + t * dx, pz = az + t * dz;
        const d = Math.hypot(px - x, pz - z);
        if (d < bd && !insideBuilding(px, pz) && clearance(px, pz) > minClear) { bd = d; best = { x: px, z: pz }; }
      }
    }
  }
  return best;
}
function clearance(x, z) {
  let best = 99;
  for (const s of wallGrid.query(x, z)) {
    const [ax, az, bx, bz] = s;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

// Can a bike get out of here? Flood-fills on a 1 m grid until well clear; courtyards ringed
// by buildings run out of cells first.
function reachable(x, z, far = 90) {
  const seen = new Set(), todo = [[0, 0]];
  while (todo.length) {
    const [i, j] = todo.pop(), key = i * 1000 + j;
    if (seen.has(key)) continue;
    seen.add(key);
    const px = x + i, pz = z + j;
    if (insideBuilding(px, pz) || clearance(px, pz) <= BIKE_R) continue;
    if (Math.hypot(i, j) > far) return true;
    const a = [[i + 1, j], [i, j + 1], [i - 1, j], [i, j - 1]];
    // outward steps last, so that they are tried first
    a.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    todo.push(...a);
  }
  return false;
}

const beacon = (() => {
  const g = new THREE.Group();
  const col = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 700, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ff7a45', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  col.position.y = 350;
  const ringM = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.35, 8, 40),
    new THREE.MeshBasicMaterial({ color: '#e84a27' }));
  ringM.rotation.x = Math.PI / 2;
  ringM.position.y = 0.25;
  g.add(col, ringM);
  g.visible = false;
  scene.add(g);
  return g;
})();

function startTour(mode) {
  $('tour-time').classList.remove('low');
  const stops = TOURS[mode].filter((n) => landmarks[n]).map((n) => ({ name: n, ...landmarks[n] }));
  tour = { mode, stops, idx: 1, t: 0, done: false };
  const s0 = stops[0];
  spawn = { x: s0.x, z: s0.z, h: Math.atan2(-(stops[1].x - s0.x), -(stops[1].z - s0.z)) };
  respawn();
  $('hud-tour').style.display = 'block';
  beacon.visible = true;
  flash(`Ride to ${stops[1].name}`, 1800);
}

// back onto the nearest road or path, without going anywhere else
function unstick() {
  const s = freeSpotNear(state.x, state.z);
  Object.assign(state, { x: s.x, z: s.z, v: 0, vy: 0, gv: 0, y: 0, steer: 0, lean: 0 });
  settle();
  camInit = false;
}
function toggleHelp() { $('help').hidden = !$('help').hidden; }
$('help-close')?.addEventListener('click', toggleHelp);
function freeSpawn() {
  const at = new URLSearchParams(location.search).get('at');
  const xy = new URLSearchParams(location.search).get('xy');
  if (xy) { const [px, py] = xy.split(',').map(Number); return { x: px, z: -py, h: +(new URLSearchParams(location.search).get('h') || 0) }; }
  const a = landmarks[at] || landmarks['ECEB'] || { x: 0, z: 0 };
  const u = landmarks['Grainger Library'] || { x: a.x + 10, z: a.z };
  const h = at && landmarks[at] ? +(new URLSearchParams(location.search).get('h') || 0)
    : Math.atan2(-(u.x - a.x), -(u.z - a.z));
  return { x: a.x, z: a.z, h };
}

function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function bestKey(mode) { return `chambana-cruiser-best-${mode}`; }
function getBest(mode) { try { return parseFloat(localStorage.getItem(bestKey(mode))) || null; } catch (e) { return null; } }
function setBest(mode, t) { try { localStorage.setItem(bestKey(mode), String(t)); } catch (e) { /* storage unavailable */ } }

function updateTour(dt) {
  if (!tour) return null;
  const tgt = tour.stops[tour.idx];
  if (!tour.done) tour.t += dt;
  beacon.position.set(tgt.x, gy(tgt.x, tgt.z), tgt.z);
  beacon.children[1].rotation.z += dt;
  const dx = tgt.x - state.x, dz = tgt.z - state.z, d = Math.hypot(dx, dz);
  if (!tour.done && d < 7) {
    chime();
    spawn = { x: tgt.x, z: tgt.z, h: state.h };
    if (tour.idx === tour.stops.length - 1) {
      tour.done = true;
      const best = getBest(tour.mode);
      const rec = !best || tour.t < best;
      if (rec) setBest(tour.mode, tour.t);
      flash(`Tour complete! ${fmtTime(tour.t)}${rec ? '<br><span style="font-size:20px">New best time</span>' : ''}`, 5000);
      beacon.visible = false;
    } else {
      flash(`${tgt.name} ✓`, 1400);
      tour.idx++;
    }
  }
  const cur = tour.stops[tour.idx];
  setText('tour-next', tour.done ? 'Tour complete' : cur.name);
  setText('tour-dist', tour.done ? fmtTime(tour.t) : `${Math.round(Math.hypot(cur.x - state.x, cur.z - state.z))} m`);
  setText('tour-idx', `stop ${Math.min(tour.idx, tour.stops.length - 1)}/${tour.stops.length - 1}`);
  setText('tour-time', fmtTime(tour.t));
  // arrow relative to heading: target bearing in screen space
  const bearing = Math.atan2(cur.x - state.x, -(cur.z - state.z)); // 0 = north, clockwise
  const headingBearing = Math.atan2(-Math.sin(state.h), Math.cos(state.h));
  $('arrow').style.transform = `rotate(${bearing - headingBearing}rad)`;
  return tour.done ? null : cur;
}

// --------------------------------------------------------------------------
// HUD
// --------------------------------------------------------------------------
let toastTimer = null;
function flash(html, ms) {
  const el = $('toast');
  el.innerHTML = html;
  el.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = 0; }, ms);
}

let named = [];
let whereTimer = 0;
function updateWhere() {
  let road = null, rd = 14;
  for (const s of nameGrid.query(state.x, state.z)) {
    const [ax, az, bx, bz, name, w] = s;
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, L2 > 0 ? ((state.x - ax) * dx + (state.z - az) * dz) / L2 : 0));
    const d = Math.hypot(state.x - ax - t * dx, state.z - az - t * dz) - w / 2;
    if (d < rd) { rd = d; road = name; }
  }
  let near = null, nd = 70;
  for (const b of named) {
    const d = Math.hypot(b.x - state.x, b.z - state.z) - Math.sqrt(b.a) / 2;
    if (d < nd) { nd = d; near = b.n; }
  }
  const parts = [];
  if (road) parts.push(`On ${road}`);
  if (near) parts.push(`near ${near}`);
  $('hud-where').textContent = parts.length ? parts.join(' · ') : 'Champaign–Urbana';
}

// --------------------------------------------------------------------------
// menu
// --------------------------------------------------------------------------
// --------------------------------------------------------------------------
// delivery mode: five orders to random named buildings, each against the clock
// --------------------------------------------------------------------------
let delivery = null;
const ORDERS = 5, TOP_TIP = 10;
// Seconds a quick rider needs to cover d metres (straight line), from timed test shifts. Taking
// exactly that long earns 85 points of 100, and a point is lost per 1% longer. At twice that
// the order is late and earns nothing.
const parTime = (d) => 3 + d / 17.5;
const orderPoints = (d, t) => Math.max(10, Math.min(100, 185 - (100 * t) / parTime(d)));
const FAST = 60;
// ?timing=1: orders never run out, and the summary lists how long each one took
const TIMING = !!new URLSearchParams(location.search).get('timing');
// the orders of a round: each stop some way from the one before, starting at ECEB
function makeStops() {
  let { x, z } = landmarks['ECEB'] || spawn, last = null;
  const stops = [];
  while (stops.length < ORDERS) {
    const cands = named.filter((b) => {
      const d = Math.hypot(b.x - x, b.z - z);
      return b.a > 250 && d > 250 && d < 1000 && !stops.some((s) => s.name === b.n);
    });
    let b, spot, tries = 0;
    do {
      [b] = cands.splice(Math.floor(Math.random() * cands.length), 1);
      b ||= named[stops.length];
      spot = freeSpotNear(b.x, b.z);
    } while (!reachable(spot.x, spot.z) && cands.length && ++tries < 40);
    const order = food && food.randomOrder(x, z, last);
    last = order && order.model;
    stops.push({ name: b.n.slice(0, 60), x: +spot.x.toFixed(1), z: +spot.z.toFixed(1), order: order || null });
    ({ x, z } = spot);
  }
  return stops;
}
// Longest a round may take: every order's time limit, measured from stop to stop, the
// countdown and some slack (limits start from wherever a late rider happens to be).
function roundTime(stops) {
  let { x, z } = landmarks['ECEB'] || spawn, t = 3 + 30;
  for (const s of stops) {
    t += 2 * parTime(Math.hypot(s.x - x, s.z - z));
    ({ x, z } = s);
  }
  return t;
}
// the round's time is up: whatever is left is late
function expireRound() {
  while (delivery && !delivery.over) {
    delivery.log.push('🟥');
    finishOrder('Time is up!', true);
  }
}
// a round announced by another rider
function checkStops(stops) {
  if (!Array.isArray(stops) || stops.length !== ORDERS) return null;
  const str = (v) => String(v ?? '').slice(0, 60);
  const ok = stops.every((s) => s && s.x >= bounds[0] && s.x <= bounds[2] && s.z >= -bounds[3] && s.z <= -bounds[1]);
  return ok ? stops.map((s) => ({ name: str(s.name), x: +s.x, z: +s.z,
    order: s.order && Object.hasOwn(FOOD_EMOJI, s.order.model)
      ? { dish: str(s.order.dish), from: str(s.order.from), model: s.order.model } : null })) : null;
}
function nextDelivery(news = '') {
  const s = delivery.stops[delivery.log.length];
  const d = Math.hypot(s.x - state.x, s.z - state.z);
  const limit = Math.round(2 * parTime(d));
  Object.assign(delivery, { name: s.name, x: s.x, z: s.z, order: s.order, d, limit, left: limit });
  beacon.visible = true;
  newOrder(news);
}
// what is being delivered: food.js and its list of businesses load with the first shift,
// and without them deliveries just have no food
let food = null, foodMesh = null, foodLoading = null;
function loadFood() {
  foodLoading ||= import('./food.js?v=3').then(async (m) => {
    await m.loadShops('data/food.json?v=2');
    food = m;
    foodMesh = m.foodMesh();
    beacon.add(foodMesh);
    foodMesh.visible = false;
    if (delivery && !delivery.over) newOrder('');
  }).catch((e) => console.warn('food', e));
}
function showOrder(order) {
  // the page may be an older cached copy without this line
  const line = $('tour-order');
  if (line) line.textContent = order ? `${order.dish} from ${order.from}` : '';
  if (!foodMesh) return;
  foodMesh.visible = !!order;
  if (order && food) foodMesh.geometry = food.foodGeometry(order.model);
}
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function newOrder(news) {
  const o = delivery.order;
  showOrder(o);
  const to = escapeHtml(delivery.name);
  const what = o ? `${escapeHtml(o.dish)} from ${escapeHtml(o.from)}<br>→ ${to}`
    : `Deliver to ${to}`;
  flash(`${news && `${news}<br>`}<span class="sub">${what}</span>`, news ? 2800 : 2200);
}
function startRound(stops) {
  loadFood();
  tour = null;
  delivery = { count: 0, tips: 0, over: false, name: null, log: [], foods: [], times: [], stops, hold: 3 };
  hideSummary();
  hideMenu();
  $('help').hidden = true;
  const e = landmarks['ECEB'] || spawn;
  spawn = { x: e.x, z: e.z, h: Math.atan2(-(stops[0].x - e.x), -(stops[0].z - e.z)) };
  respawn();
  dealCoffee();
  $('hud-tour').style.display = 'block';
  nextDelivery();
}
const race = new Race({
  send: (m, id) => { if (mp.race) mp.race(m, id); },
  nameOf: (id) => (mp.peers.get(id) || {}).name || 'Someone',
  makeStops, checkStops, roundTime, onGo: startRound, onExpire: expireRound, onChange: showLobby,
  onNews: showNews,
}, ORDERS);
function enterLobby() {
  loadFood();
  tour = null;
  delivery = null;
  beacon.visible = false;
  $('hud-tour').style.display = 'block';
  race.name = mp.name;
  if (TIMING) startRound(makeStops()); else race.join();
}
// lobby panel and scoreboard
function showLobby() {
  race.name = mp.name;
  const { size, ready, busy } = race.count(), board = race.standings();
  const on = race.waiting;
  $('hud-tour').classList.toggle('lobby', on);
  for (const id of ['ready', 'shift-ready']) {
    $(id).querySelector('.text').textContent = busy ? 'Round in progress' : 'Ready';
    $(id).querySelector('.count').textContent = busy ? ''
      : `${ready}/${size} player${size === 1 ? '' : 's'} ready`;
    $(id).disabled = busy;
    $(id).setAttribute('aria-checked', race.ready);
  }
  if (on) {
    $('tour-next').textContent = busy ? 'Next round soon' : 'Delivery lobby';
    $('tour-order').textContent = busy ? board.map((e) => `${e.name} $${e.tips}`).join(', ')
      : '';
  }
  const table = $('shift-board');
  table.replaceChildren();
  if (race.st !== 'done') return;
  const row = (tag, ...cells) => {
    const tr = table.insertRow();
    for (const c of cells) tr.append(Object.assign(document.createElement(tag), { textContent: c }));
  };
  row('th', 'Rider', 'Round', 'Session avg');
  for (const e of board) {
    row('td', e.id === race.id ? `${e.name} (you)` : e.name, e.done ? `$${e.tips}`
      : e.gone ? 'left' : `$${e.tips}, ${e.n} of ${ORDERS}`,
    e.played ? `$${Math.round(e.avg)}${e.played > 1 ? ` over ${e.played}` : ''}` : '—');
  }
}
for (const id of ['ready', 'shift-ready']) $(id)?.addEventListener('click', (e) => { race.toggleReady(); e.currentTarget.blur(); });
// end-of-shift summary, as text to paste elsewhere
const FOOD_EMOJI = {
  pizza: '🍕', burger: '🍔', taco: '🌮', sushi: '🍣', noodles: '🍜', curry: '🍛', coffee: '☕',
  cone: '🍦', donut: '🍩', bagel: '🥯', sandwich: '🥪', boba: '🧋', drumstick: '🍗', cookie: '🍪',
  pancakes: '🥞', fries: '🍟', hotdog: '🌭', corndog: '🍢', burrito: '🌯', quesadilla: '🫓',
  nachos: '🧀', gyro: '🥙', falafel: '🧆', kebab: '🍢', samosa: '🥟', ramen: '🍜', pho: '🍜',
  soup: '🍲', salad: '🥗', bibimbap: '🥘', poke: '🥗', acai: '🫐', dumplings: '🥟', springroll: '🥢',
  takeout: '🥡', friedrice: '🍚', onigiri: '🍙', maki: '🍣', shrimp: '🍤', fish: '🐟', steak: '🥩',
  ribs: '🍖', wings: '🍗', spaghetti: '🍝', calzone: '🥟', wholepizza: '🍕', club: '🥪', croissant: '🥐',
  muffin: '🧁', cupcake: '🧁', cake: '🍰', pie: '🥧', waffle: '🧇', crepe: '🥞', eggs: '🍳',
  pretzel: '🥨', sundae: '🍨', froyo: '🍧', shake: '🥤', smoothie: '🍓', icedcoffee: '🧊', tea: '🫖',
  matcha: '🍵', soda: '🥤', corn: '🌽', churro: '🥖', cinnamon: '🍥', macaron: '🍬', brownie: '🍫',
  chocolates: '🍫', watermelon: '🍉', apple: '🍎', popcorn: '🍿', roast: '🍗',
};
const SHIFTS_KEY = 'chambana-cruiser-shifts-v2';
function shiftHistory() {
  try {
    const a = JSON.parse(localStorage.getItem(SHIFTS_KEY));
    return Array.isArray(a) ? a.filter(Number.isFinite) : [];
  } catch (e) { return []; }
}
function summaryText(history, rec) {
  const lines = [`🚲 Chambana Cruiser $${delivery.tips}/$${ORDERS * TOP_TIP}${rec ? ' 🏆' : ''}`, delivery.log.join('')];
  lines.push(`📦 ${delivery.count}/${ORDERS} delivered ${delivery.foods.join('')}`.trim());
  if (history.length > 1) {
    const last = history.slice(-8), top = Math.max(1, ...last);
    const spark = last.map((v) => '▁▂▃▄▅▆▇█'[Math.round((v / top) * 7)]).join('');
    const avg = Math.round(history.reduce((a, b) => a + b, 0) / history.length);
    lines.push(`📈 Avg $${avg} over ${history.length} shifts ${spark}`);
  }
  lines.push(location.origin + location.pathname);
  return lines.join('\n');
}
function finishOrder(news, late) {
  if (race.st === 'race') race.progress(delivery.log.length - 1, delivery.tips, late);
  if (delivery.log.length < ORDERS) { nextDelivery(news); return; }
  delivery.over = true;
  showOrder(null);
  beacon.visible = false;
  const best = getBest('deliver-v2'), rec = !TIMING && delivery.tips > (best || 0);
  if (rec) setBest('deliver-v2', delivery.tips);
  showSummary(rec);
}
function timingText() {
  return ['order, metres, seconds, limit', ...delivery.times.map((o, i) => `${i + 1}, ${Math.round(o.d)}, `
    + `${o.t.toFixed(1)}, ${o.limit}`)].join('\n');
}
function showSummary(rec) {
  const history = TIMING ? [] : [...shiftHistory(), delivery.tips].slice(-500);
  if (!TIMING) try { localStorage.setItem(SHIFTS_KEY, JSON.stringify(history)); } catch (e) { /* no storage */ }
  $('toast').style.opacity = 0;
  $('shift-title').textContent = rec ? 'Round over: new record' : 'Round over';
  $('shift-ready').hidden = TIMING;
  showLobby();
  $('shift-text').textContent = TIMING ? timingText() : summaryText(history, rec);
  $('shift-copy').textContent = 'Copy result';
  $('shift').hidden = false;
}
function hideSummary() { if ($('shift')) $('shift').hidden = true; }
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // older or embedded browsers
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}
$('shift-copy')?.addEventListener('click', async (e) => {
  const ok = await copyText($('shift-text').textContent);
  e.target.textContent = ok ? 'Copied' : 'Select the text above to copy it';
});
$('shift-close')?.addEventListener('click', hideSummary);

function updateDelivery(dt) {
  if (!delivery || delivery.over) return null;
  if (delivery.hold > 0) {
    const before = Math.ceil(delivery.hold);
    delivery.hold -= dt;
    const now = Math.ceil(delivery.hold);
    if (now !== before || dt === 0) flash(now > 0 ? `${now}` : 'Go!', 900);
    if (now <= 0) newOrder('Go!');
    state.v = 0;
  } else {
    delivery.left -= dt;
  }
  beacon.position.set(delivery.x, gy(delivery.x, delivery.z), delivery.z);
  beacon.children[1].rotation.z += dt;
  if (foodMesh) {
    foodMesh.rotation.y += dt * 1.2;
    foodMesh.position.y = 3 + 0.2 * Math.sin(foodMesh.rotation.y * 2);
  }
  const d = Math.hypot(delivery.x - state.x, delivery.z - state.z);
  if (d < 7 && !(delivery.hold > 0)) {
    const took = delivery.limit - delivery.left, late = delivery.left <= 0;
    const points = late ? 0 : orderPoints(delivery.d, took), fast = points >= FAST;
    const tip = Math.round((points / 100) * TOP_TIP);
    delivery.count++;
    delivery.tips += tip;
    delivery.log.push(late ? '🟥' : fast ? '🟩' : '🟨');
    delivery.times.push({ d: delivery.d, t: took, limit: delivery.limit });
    if (delivery.order) delivery.foods.push(FOOD_EMOJI[delivery.order.model] || '🍽️');
    chime();
    finishOrder(`${fast ? 'Fast!' : 'Delivered'} +$${tip}`, late);
  } else if (delivery.left <= 0 && !TIMING) {
    delivery.log.push('🟥');
    finishOrder('Too late!', true);
  }
  if (delivery.over) return null;
  setText('tour-next', delivery.name);
  setText('tour-dist', delivery.over ? `$${delivery.tips}` : `${Math.round(d)} m`);
  setText('tour-idx', delivery.over ? `${delivery.count} of ${ORDERS} delivered`
    : `${delivery.log.join('')}${'⬜'.repeat(ORDERS - delivery.log.length)} $${delivery.tips}`);
  setText('tour-time', delivery.over ? '' : `${Math.max(0, Math.ceil(delivery.left))} s`);
  $('tour-time').classList.toggle('low', !delivery.over && delivery.left < 10);
  const bearing = Math.atan2(delivery.x - state.x, -(delivery.z - state.z));
  $('arrow').style.transform = `rotate(${bearing + state.h}rad)`;
  return delivery.over ? null : delivery;
}

function showMenu() {
  playing = false;
  $('menu').style.display = 'flex';
  $('resume').style.display = started ? 'block' : 'none';
  saveSpot();
  const bd = getBest('deliver-v2');
  $('best').textContent = bd ? `Best deliveries: $${bd}` : '';
  focusMenu();
}
let started = false;
function hideMenu() { document.activeElement?.blur?.(); $('menu').style.display = 'none'; playing = true; started = true; frameDue = 0; }

// --------------------------------------------------------------------------
// multiplayer: browsers connect directly over WebRTC; public Nostr relays (via Trystero) are
// only used so peers can find each other. Each rider broadcasts its state ~10 times a second.
// --------------------------------------------------------------------------
const MP_COLORS = ['#e84a27', '#1e88e5', '#43a047', '#8e24aa', '#fdd835', '#00acc1', '#f06292', '#6d4c41'];
const SHIRTS = ['#13294b', '#e84a27', '#f5f5f5', '#2e7d32', '#6a1b9a', '#f9a825', '#212121', '#c2185b'];
const mp = { room: null, peers: new Map(), send: null, hello: null, ring: null, status: 'off', color: null,
  shirt: SHIRTS[0], bell: 'classic', ride: 'bike', name: '' };
function cleanName(n) { return String(n || '').replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 16) || 'Rider'; }
function myProfile() { return { name: mp.name, color: mp.color, shirt: mp.shirt, bell: mp.bell, ride: mp.ride }; }

// Riders find each other through these Nostr relays; any one that both can reach will do.
// They are run by volunteers and come and go.
const RELAYS = ['nostr.mom', 'relay.snort.social', 'purplerelay.com', 'nos.lol', 'relay.nostr.net'].map((r) => `wss://${r}`);
// Riders connect directly where their networks allow it (Trystero); the rest are reached
// through public brokers (relay.js). ?room=name is a separate world, ?direct=0 only relays.
async function startMultiplayer() {
  if (mp.started) return;
  mp.started = true;
  mp.timers = [];
  mp.status = 'connecting';
  updateOnline();
  const qs = new URLSearchParams(location.search), direct = new Set(), out = {};
  const world = (qs.get('room') || '').replace(/[^\w-]/g, '').slice(0, 30);
  const on = {
    ring(d, id) {
      if (qs.get('debug')) console.log('ring received', d && d.b);
      const p = peerOf(id);
      const dist = p.bike ? Math.hypot(p.x - state.x, p.z - state.z) : 60;
      if (dist > 150) return;
      playBell(BELLS[d && d.b] ? d.b : 'classic', Math.max(0.15, 1 / (1 + dist / 15)));
      p.rangAt = performance.now();
      showBellNote(p.name || 'Someone', dist);
    },
    dlv: (m, id) => race.receive(m, id),
    hello(d, id) {
      const p = peerOf(id), look = () => `${p.name}${p.color}${p.shirt}${p.ride}`, was = look();
      p.name = cleanName(d && d.name);
      p.color = MP_COLORS.includes(d && d.color) ? d.color : MP_COLORS[0];
      p.shirt = SHIRTS.includes(d && d.shirt) ? d.shirt : '#2a2f3a';
      p.ride = Object.hasOwn(VEHICLES, String(d && d.ride)) ? d.ride : 'bike';
      if (p.bike && was !== look()) {
        scene.remove(p.bike.root);
        disposeVehicle(p.bike);
        scene.remove(p.label);
        p.bike = null;
      }
      updateOnline();
    },
    state(d, id) {
      if (!d || !isFinite(d.x) || !isFinite(d.z)) return;
      const p = peerOf(id);
      Object.assign(p, { tx: +d.x, tz: +d.z, ty: +d.y || 0, th: +d.h || 0, tv: +d.v || 0,
        lean: +d.l || 0, phase: +d.p || 0, night: !!d.n, seen: performance.now() });
      if (!p.bike && p.name) spawnPeerBike(p);
    },
  };
  const meet = (id) => {
    if (!mp.hello) return;
    peerOf(id); mp.hello(myProfile(), id); race.tell(id); updateOnline();
  };
  const part = (id) => { race.drop(id); dropPeer(id); updateOnline(); };

  let id = Array.from(crypto.getRandomValues(new Uint8Array(10)), (v) => (v % 36).toString(36)).join('');
  let sockets = () => ({});
  // Offline: served by serve.py (riders on the same network), or ?offline=1 (tabs of one
  // browser). Nothing then leaves the local network.
  const local = await findLocalServer();
  const offline = !!local || qs.get('offline') === '1';
  const makeBrokers = offline ? (topic, onText) => [new ChannelBroker(topic, onText),
    ...(local ? [new LocalBroker(local, topic, onText)] : [])] : undefined;
  if (qs.get('direct') !== '0' && !offline) {
    try {
      const t = await import('https://cdn.jsdelivr.net/npm/trystero@0.21.8/+esm');
      const room = mp.room = t.joinRoom({ appId: 'chambana-cruiser-uiuc', relayUrls: RELAYS }, world ? `room-${world}` : 'world-v1');
      id = t.selfId;
      if (t.getRelaySockets) sockets = t.getRelaySockets;
      for (const [name, fn] of Object.entries(on)) {
        const [send, get] = room.makeAction(name);
        out[name] = send;
        get(fn);
      }
      room.onPeerJoin((p) => { direct.add(p); meet(p); });
      room.onPeerLeave((p) => { direct.delete(p); part(p); });
    } catch (e) { console.warn('direct connections', e); }
  }
  race.id = id;
  // Trystero rejects a send to a peer it doesn't have
  const send = (name) => (d, to) => {
    if (out[name] && (!to || direct.has(to))) out[name](d, to);
    relay.send(name, d, to);
  };
  mp.hello = send('hello'); mp.ring = send('ring'); mp.race = send('dlv');
  const relay = mp.relay = new Relay({ id, world: world ? `room-${world}` : 'world-v1', on, onJoin: meet, onLeave: part,
    isDirect: (p) => direct.has(p), makeBrokers });
  mp.direct = direct;

  const every = (fn, ms) => mp.timers.push(setInterval(fn, ms));
  every(() => race.tick(), 500);
  every(() => { if (race.st !== 'out') race.tell(); }, 4000);
  every(() => mp.hello(myProfile()), 15000);
  let n = 0;
  every(() => {
    const s = { x: +state.x.toFixed(2), z: +state.z.toFixed(2), y: +(state.alt - surface(state.deck, state.x, state.z)).toFixed(2), h: +state.h.toFixed(3),
      v: +state.v.toFixed(2), l: +state.lean.toFixed(3), p: +state.phase.toFixed(2) };
    if (out.state && direct.size) out.state(s);
    // the brokers are shared with the world: a few updates a second, and only if someone needs them
    if (n++ % 3 === 0 || offline) relay.send('state', s);
  }, 100);
  const check = () => {
    const up = relay.up || direct.size || Object.values(sockets()).some((s) => s.readyState === 1);
    mp.status = up ? 'on' : mp.status === 'connecting' && n < 100 ? 'connecting' : 'failed';
    updateOnline();
  };
  every(check, 3000);
  mp.timers.push(setTimeout(check, 1000));
}
// Leave the multiplayer world; startMultiplayer joins it again. status: what to show meanwhile.
function stopMultiplayer(status) {
  if (!mp.started || !mp.relay) return;
  if (race.st === 'race') expireRound();
  mp.timers.forEach(clearTimeout);
  try { mp.room?.leave(); } catch (e) { console.warn('leaving', e); }
  mp.relay.close();
  mp.hello = mp.ring = mp.race = mp.room = mp.relay = null;
  for (const id of [...mp.peers.keys()]) { race.drop(id); dropPeer(id); }
  mp.started = false;
  mp.status = status;
  updateOnline();
}
// Riders who touch nothing for this long are taken offline, until they do again.
const IDLE = 10 * 60e3;
let lastInput = Date.now();
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) {
  window.addEventListener(ev, () => {
    lastInput = Date.now();
    if (mp.status === 'idle') startMultiplayer();
  }, { capture: true, passive: true });
}
setInterval(() => { if (Date.now() - lastInput > IDLE) stopMultiplayer('idle'); }, 10e3);

let bellNoteTimer = null;
function showBellNote(name, dist) {
  const el = $('bell-note');
  el.textContent = `🔔 ${name} rang their bell${dist < 60 ? '' : ' nearby'}`;
  el.style.opacity = 1;
  clearTimeout(bellNoteTimer);
  bellNoteTimer = setTimeout(() => { el.style.opacity = 0; }, 1600);
}
function peerOf(id) {
  if (!mp.peers.has(id)) mp.peers.set(id, { id, name: '', color: MP_COLORS[0], bike: null, label: null, x: 0, z: 0 });
  return mp.peers.get(id);
}
function dropPeer(id) {
  const p = mp.peers.get(id);
  if (p && p.bike) scene.remove(p.bike.root);
  if (p && p.label) scene.remove(p.label);
  mp.peers.delete(id);
}
function spawnPeerBike(p) {
  p.bike = makeVehicle(p.ride, p.color, p.shirt || '#2a2f3a', HAT);
  p.x = p.tx; p.z = p.tz; p.y = p.ty; p.h = p.th; p.roll = 0;
  scene.add(p.bike.root);
  if (p.label) scene.remove(p.label);
  p.label = makeLabel(p.name);
  p.label.renderOrder = 11;
  scene.add(p.label);
}
function showNews(text) {
  const el = $('feed');
  el.textContent = text;
  el.style.opacity = 1;
  clearTimeout(feedTimer);
  feedTimer = setTimeout(() => { el.style.opacity = 0; }, 9000);
}
let feedTimer = null;
function updatePeers(dt) {
  const now = performance.now();
  for (const p of mp.peers.values()) {
    if (!p.bike) continue;
    if (now - p.seen > 8000) { scene.remove(p.bike.root); scene.remove(p.label); p.bike = null; continue; }
    // dead-reckon from the last update, then ease toward it
    const age = Math.min((now - p.seen) / 1000, 0.5);
    const ex = p.tx - Math.sin(p.th) * p.tv * age, ez = p.tz - Math.cos(p.th) * p.tv * age;
    const k = 1 - Math.exp(-dt * 10);
    p.x += (ex - p.x) * k; p.z += (ez - p.z) * k; p.y += (p.ty - p.y) * k;
    let dh = p.th - p.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); p.h += dh * k;
    p.roll += p.tv * dt / p.bike.R;
    // which level the peer is on is not sent: follow it the way agents are followed
    p.deck = level(p.deck ?? -1, p.x, p.z, p.ay ?? gy(p.x, p.z));
    p.ay = surface(p.deck, p.x, p.z);
    p.bike.root.position.set(p.x, p.y + p.ay + 0.05, p.z);
    p.bike.root.rotation.y = p.h;
    p.bike.lean.rotation.z = -p.lean;
    p.bike.rear.rotation.x = p.bike.front.rotation.x = -p.roll;
    p.bike.pose(p.phase);
    const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z);
    p.label.position.set(p.x, p.y + p.ay + 2.6, p.z);
    const pulse = p.rangAt ? Math.max(0, 1 - (now - p.rangAt) / 600) : 0;
    const s2 = (0.5 + d * 0.02) * (1 + 0.5 * pulse);
    p.label.scale.set(s2 * p.label.userData.aspect, s2, 1);
    p.label.visible = d < 600;
  }
}
function updateOnline() {
  const n = [...mp.peers.values()].filter((p) => p.name).length;
  const el = $('online');
  el.textContent = mp.status === 'on' ? `${n} other rider${n === 1 ? '' : 's'} online`
    : mp.status === 'connecting' ? 'Connecting…' : mp.status === 'failed' ? 'Offline (could not connect)'
    : mp.status === 'idle' ? 'Offline while idle: touch any key to reconnect' : '';
  el.style.display = mp.status === 'off' ? 'none' : 'block';
}

function initProfile() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('chambana-cruiser-profile')) || {}; } catch (e) { /* no storage */ }
  mp.name = cleanName(saved.name || `Rider ${Math.floor(Math.random() * 900 + 100)}`);
  mp.color = MP_COLORS.includes(saved.color) ? saved.color : MP_COLORS[Math.floor(Math.random() * MP_COLORS.length)];
  mp.shirt = SHIRTS.includes(saved.shirt) ? saved.shirt : SHIRTS[0];
  mp.bell = BELLS[saved.bell] ? saved.bell : 'classic';
  mp.ride = Object.hasOwn(VEHICLES, String(saved.ride)) ? saved.ride : 'bike';
  $('mp-name').value = mp.name;
  const store = () => {
    try {
      localStorage.setItem('chambana-cruiser-profile', JSON.stringify({ name: mp.name, color: mp.color,
        shirt: mp.shirt, bell: mp.bell, ride: mp.ride }));
    } catch (e) { /* no storage */ }
  };
  const applyLook = () => {
    $('rides').style.setProperty('--paint', mp.color);
    for (const el of $('rides').children) el.setAttribute('aria-pressed', el.dataset.ride === mp.ride);
    bike.mats.frame.color.set(mp.color); bike.mats.helmet.color.set(mp.color); bike.mats.shirt.color.set(mp.shirt);
    for (const el of document.querySelectorAll('.swatch')) {
      el.classList.toggle('on', (el.dataset.kind === 'frame' ? mp.color : mp.shirt) === el.dataset.c);
    }
  };
  for (const [kind, list, box] of [['frame', MP_COLORS, 'sw-frame'], ['shirt', SHIRTS, 'sw-shirt']]) {
    for (const c of list) {
      const el = document.createElement('button');
      el.className = 'swatch'; el.dataset.kind = kind; el.dataset.c = c; el.style.background = c;
      el.setAttribute('aria-label', `${kind} colour ${c}`);
      el.addEventListener('click', () => {
        if (kind === 'frame') mp.color = c; else mp.shirt = c;
        applyLook(); store();
        if (mp.hello) mp.hello(myProfile());
      });
      $(box).append(el);
    }
  }
  for (const [id, v] of Object.entries(VEHICLES)) {
    const el = document.createElement('button');
    el.type = 'button'; el.dataset.ride = id;
    el.innerHTML = `<svg viewBox="0 0 64 42" aria-hidden="true">${v.icon}</svg>${v.label}`;
    el.addEventListener('click', () => {
      if (mp.ride === id) return;
      mp.ride = id;
      setVehicle(id); applyLook(); store();
      if (mp.hello) mp.hello(myProfile());
    });
    $('rides').append(el);
  }
  if (mp.ride !== 'bike') setVehicle(mp.ride);
  for (const [id, b] of Object.entries(BELLS)) $('bell-pick').add(new Option(b.label, id, false, id === mp.bell));
  $('bell-pick').addEventListener('change', () => {
    mp.bell = $('bell-pick').value; store(); playBell(mp.bell);
    if (mp.hello) mp.hello(myProfile());
  });
  $('bell-test').addEventListener('click', () => playBell(mp.bell));
  $('res-pick').value = resSetting;
  if ($('res-pick').value !== resSetting) $('res-pick').value = 'auto';
  $('res-pick').addEventListener('change', () => setResolution($('res-pick').value));
  $('season-pick').value = seasonSetting;
  $('season-pick').addEventListener('change', () => {
    seasonSetting = $('season-pick').value;
    try { localStorage.setItem(SEASON_KEY, seasonSetting); } catch (e) { /* no storage */ }
    showSeason(seasonFor(seasonSetting), hemi);
  });
  $('lock30').checked = lock30;
  $('lock30').addEventListener('change', () => setLock30($('lock30').checked));
  $('lock30').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('lock30').click(); });
  $('aa-pick').value = aaSetting;
  $('aa-pick').addEventListener('change', () => {
    try { localStorage.setItem(AA_KEY, $('aa-pick').value); } catch (e) { /* no storage */ }
    location.reload();
  });
  applyLook();
  $('mp-name').addEventListener('change', () => {
    mp.name = cleanName($('mp-name').value);
    $('mp-name').value = mp.name;
    store();
    if (mp.hello) mp.hello(myProfile());
  });
  store();
  startMultiplayer();
}

// free ride remembers where you were, across reloads
function saveSpot() {
  if (!started || tour || delivery) return;
  try { localStorage.setItem('chambana-cruiser-spot', JSON.stringify({ x: state.x, z: state.z, h: state.h,
    alt: state.alt })); } catch (e) { /* no storage */ }
}
function savedSpot() {
  try { const v = JSON.parse(localStorage.getItem('chambana-cruiser-spot')); return v && isFinite(v.x) ? v : null; } catch (e) { return null; }
}
setInterval(saveSpot, 5000);
$('resume').addEventListener('click', () => { hideMenu(); });
$('version').textContent = 'v81 · 2026-12-15';

for (const btn of document.querySelectorAll('#menu button[data-mode]')) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    delivery = null;
    hideSummary();
    showOrder(null);
    if (mode !== 'deliver') race.leave();
    if (mode === 'deliver') {
      enterLobby();
    } else if (mode === 'free') {
      const wasFree = started && !tour && !delivery;
      tour = null;
      $('hud-tour').style.display = 'none';
      beacon.visible = false;
      if (!wasFree) {
        const sv = savedSpot();
        spawn = freeSpawn();
        if (sv && !new URLSearchParams(location.search).get('at') && !new URLSearchParams(location.search).get('xy')) {
          Object.assign(state, { x: sv.x, z: sv.z, h: sv.h, v: 0 });
          settle();
          if (isFinite(sv.alt)) state.alt = sv.alt;   // perhaps on a roof
          camInit = false;
        } else {
          respawn();
        }
      }
    } else {
      startTour(mode);
    }
    hideMenu();
    ringBell();
  });
}

// --------------------------------------------------------------------------
// load + loop
// --------------------------------------------------------------------------
// map.json.gz is about a third of the size; fall back to plain JSON where streams are unsupported
async function loadMap() {
  if ('DecompressionStream' in window) {
    try {
      const res = await fetch('data/map.json.gz?v=7');
      if (res.ok) {
        const ds = res.body.pipeThrough(new DecompressionStream('gzip'));
        return JSON.parse(await new Response(ds).text());
      }
    } catch (e) { /* fall through */ }
  }
  return (await fetch('data/map.json?v=7')).json();
}

// binary data file, gzipped where streams are supported
async function loadBinary(name) {
  if ('DecompressionStream' in window) {
    try {
      const res = await fetch(name.replace('?', '.gz?'));
      if (res.ok) return await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    } catch (e) { /* fall through */ }
  }
  const res = await fetch(name);
  return res.ok ? res.arrayBuffer() : null;
}

async function load() {
  const layerWorker = startLayerWorker();
  const tinFile = loadBinary('data/terrain.bin?v=3').catch(() => null);
  const deckFile = fetch('data/bridges.json?v=1').then((r) => r.json()).catch(() => null);
  const data = await loadMap();
  bounds = data.bounds;
  $('loading').textContent = 'Building the city…';
  await new Promise((r) => setTimeout(r, 30));
  const tin = await tinFile;
  loadTerrain(tin);
  loadBridges(await deckFile, gy);
  buildGround(data.bounds);
  makeClouds(data.bounds);
  buildAreas(data.areas);
  buildRoads(data.roads);
  ribbons(cutLines(data.rails.map((p) => ({ pts: polyXZ(p), w: 2.6 })), '#6d5a4b'), 11.5, '#6d5a4b');
  ribbons(data.waterways.map((p) => ({ pts: polyXZ(p), w: 3.2 })), 6.5, '#4f91c9');
  const layersDone = buildLayersAsync(layerWorker, tin);
  // building designs; ?specs=name previews another set, ?specs=none turns them off
  const specs = (new URLSearchParams(location.search).get('specs') || '').replace(/[^\w-]/g, '');
  const designs = specs === 'none' ? '' : specs ? `data/designs/${specs}.json`
    : 'DecompressionStream' in window ? 'data/designs/live.json.gz' : 'data/designs/live.json';
  buildBuildings(data.buildings, await loadCustom(designs, prepareLandmarks(data.buildings), data.buildings));
  buildLandmarks(scene, gy, solids);
  screen = buildScreen(scene);
  startSigns(scene, MOBILE ? 5 : 12);
  buildTrees(data.trees, data.ltrees);
  buildTraffic();
  placeCoffee();
  buildLamps();
  buildTombs(scene, data, { gy, insideBuilding, onCarriageway, treeGrid, mobile: MOBILE });
  buildBridges(scene);
  buildLabels(data);
  await layersDone;
  initProfile();
  registerCulling();
  buildMinimap(data);
  named = data.named.map((b) => ({ n: b.n, x: b.x, z: -b.y, a: b.a }));
  for (const l of data.landmarks) landmarks[l.n] = freeSpotNear(l.x, -l.y);
  spawn = freeSpawn();
  respawn();
  $('loading').style.display = 'none';
  $('buttons').style.display = 'block';
  if (menuOpen()) focusMenu();
  showMenu();
  const auto = new URLSearchParams(location.search).get('auto');
  if (auto) {
    document.querySelector(`#menu button[data-mode="${auto}"]`)?.click();
    const qs = new URLSearchParams(location.search);
    if (qs.get('pedal')) keys.add('KeyW');
    if (qs.get('steer')) keys.add(qs.get('steer') === 'l' ? 'KeyA' : 'KeyD');
    if (qs.get('cam')) camMode = +qs.get('cam');
    if (qs.get('night')) { nightTarget = 1; NIGHT.value = 1; }
    if (qs.get('debug')) window.__dbg = { buildings, solids, step, keys, treeGrid, coffee: () => coffee, screen: () => screen, surface, treesDropped: () => treesDropped, walkNet, mp, race, unreachable: () => named.filter((b) => b.a > 250)
      .filter((b) => { const s = freeSpotNear(b.x, b.z); return !reachable(s.x, s.z); }).map((b) => b.n), delivery: () => delivery, traffic, renderer, culled, camera, state, studio: (s) => { studio = s; } };
    if (qs.get('debug')) setTimeout(() => console.log('tris', renderer.info.render.triangles, 'calls', renderer.info.render.calls), 3000);
    if (qs.get('debug')) setTimeout(() => {
      const by = {};
      scene.traverse((o) => { if (o.isMesh && o.geometry) { const g = o.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); const k = (o.material.color ? o.material.color.getHexString() : 'x') + (o.isInstancedMesh ? 'I' : ''); by[k] = (by[k] || 0) + n; } });
      console.log('culled', culled.length, culled.filter((c) => c.o.visible).length);
      console.log('bymat', JSON.stringify(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 10)));
    }, 3500);
    const simT = +(qs.get('sim') || 0);
    for (let i = 0; i < simT * 60; i++) {
      if (qs.get('autopilot') && tour && !tour.done) {
        const t = tour.stops[tour.idx];
        const want = Math.atan2(-(t.x - state.x), -(t.z - state.z));
        let d = want - state.h;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        keys.delete('KeyA'); keys.delete('KeyD');
        if (d > 0.08) keys.add('KeyA'); else if (d < -0.08) keys.add('KeyD');
      }
      step(1 / 60); updateTour(1 / 60);
    }
    if (qs.get('debug')) console.log('speed km/h', (state.v * 3.6).toFixed(1));
    if (qs.get('autopilot')) console.log('tour idx', tour && tour.idx, 'pos', state.x.toFixed(1), state.z.toFixed(1));
    if (qs.get('steer')) keys.delete(qs.get('steer') === 'l' ? 'KeyA' : 'KeyD');
  }
}

// name tag over another rider
function makeLabel(text) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = '600 44px system-ui, sans-serif';
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w; c.height = 72;
  g.font = '600 44px system-ui, sans-serif';
  g.fillStyle = 'rgba(19,41,75,0.82)';
  g.beginPath(); g.roundRect(0, 0, w, 72, 20); g.fill();
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.fillText(text, 20, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, fog: false, transparent: true }));
  sp.userData.aspect = w / 72;
  sp.renderOrder = 10;
  return sp;
}
// Floating names.  Landmarks and big buildings sit above their roofs; businesses
// (places.json) hang in front of the wall facing the nearest street.  A few sprites with
// their own canvases are shared among whichever names are near, in view and not hidden.
const places = [];
const LABEL_W = 640, LABEL_H = 64, LABEL_EM = 36, LABEL_FONT = `600 ${LABEL_EM}px system-ui, sans-serif`;
const LABEL_KINDS = {   // range (m), text size (px), opacity, colour, rank (low wins)
  landmark: { range: 260, px: 16, alpha: 0.85, color: '#fff3cf', rank: 0.3 },
  big: { range: 200, px: 14, alpha: 0.75, color: '#ffffff', rank: 0.6 },
  place: { range: 120, px: 13, alpha: 0.72, color: '#ffffff', rank: 1 },
};
const labelSlots = Array.from({ length: MOBILE ? 9 : 14 }, () => {
  const c = document.createElement('canvas');
  c.width = LABEL_W; c.height = LABEL_H;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, depthTest: false, depthWrite: false, fog: false, transparent: true, toneMapped: false,
  }));
  sp.renderOrder = 10;
  sp.visible = false;
  scene.add(sp);
  return { sp, tex, g: c.getContext('2d'), place: null, on: false, a: 0, row: 0, rise: 0, dim: 1, seen: 1 };
});
function drawLabel(slot, p) {
  const { g, tex, sp } = slot;
  g.clearRect(0, 0, LABEL_W, LABEL_H);
  g.font = LABEL_FONT;
  g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.shadowColor = 'rgba(12,20,36,0.9)'; g.shadowBlur = 8;
  g.strokeStyle = 'rgba(16,26,46,0.6)'; g.lineWidth = 6;
  g.strokeText(p.name, 16, LABEL_H / 2, LABEL_W - 32);
  g.shadowBlur = 0;
  g.fillStyle = p.kind.color;
  g.fillText(p.name, 16, LABEL_H / 2, LABEL_W - 32);
  tex.repeat.x = p.w / LABEL_W;
  tex.needsUpdate = true;
  slot.place = p; slot.a = 0; slot.dim = 1; slot.row = slot.rise = p.row;
  sp.position.set(p.x, p.y, p.z);
}
function addLabel(name, x, y, z, kind, rank, own) {
  const g = labelSlots[0].g;
  g.font = LABEL_FONT;
  const w = Math.min(LABEL_W, Math.ceil(g.measureText(name).width) + 32);
  places.push({ name, x, y, z, kind, rank, own, w, row: 0, score: 0, slot: null });
}
// where a sign for a business at (x, z) would hang: just outside, towards its street
function signSpot(x, z) {
  let rx = x, rz = z, best = 120;
  for (let i = -3; i <= 3; i++) {
    for (let j = -3; j <= 3; j++) {
      for (const [ax, az, bx, bz] of nameGrid.query(x + i * nameGrid.cell, z + j * nameGrid.cell)) {
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
        if (d < best) { best = d; rx = ax + t * dx; rz = az + t * dz; }
      }
    }
  }
  const L = Math.hypot(rx - x, rz - z) || 1, ux = (rx - x) / L, uz = (rz - z) / L;
  let s = 0;
  while (s < L && insideBuilding(x + ux * s, z + uz * s)) s += 0.5;
  s = Math.min(s + 1.8, L);
  return { x: x + ux * s, z: z + uz * s };
}
function buildLabels(data) {
  const seen = new Set();
  const overRoof = (name, x, z, kind) => {
    if (seen.has(name)) return;
    seen.add(name);
    const b = insideBuilding(x, z);
    addLabel(name, x, Math.max(gy(x, z) + 8, b ? b.top : 0) + 3, z, kind, kind.rank, b);
  };
  for (const l of data.landmarks) overRoof(l.n, l.x, -l.y, LABEL_KINDS.landmark);
  for (const n of data.named) if (n.a > 2500) overRoof(n.n, n.x, -n.y, LABEL_KINDS.big);
  fetch('data/places.json?v=3').then((r) => r.json()).then((list) => {
    for (const [name, x, y, pri] of list) {
      const b = insideBuilding(x, -y), s = signSpot(x, -y), g = gy(s.x, s.z);
      const top = b ? Math.max(g + 3, Math.min(g + 4.5, b.top)) : g + 4;
      addLabel(name, s.x, top, s.z, LABEL_KINDS.place, 1 + (2 - pri) * 0.4, null);
    }
  }).catch((e) => console.warn('places', e));
}
// is the straight line from the camera to the label clear of (other) buildings?
function labelInSight(p) {
  const c = camera.position, dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
  const step = 2 / Math.hypot(dx, dz);
  for (let t = step; t < 1; t += step) {
    const b = insideBuilding(c.x + dx * t, c.z + dz * t);
    if (b && b !== p.own && b.top > c.y + dy * t) return false;
  }
  return true;
}
const labelCand = [], labelV = new THREE.Vector3();
const labelBoxes = new Float32Array(labelSlots.length * 3);   // screen x, y, half width (px)
const byScore = (a, b) => a.score - b.score;
function chooseLabels() {
  const W = window.innerWidth / 2, H = window.innerHeight / 2;
  labelCand.length = 0;
  for (const p of places) {
    const d = Math.hypot(p.x - state.x, p.z - state.z);
    if (d > p.kind.range) continue;
    labelV.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
    if (labelV.z > -5) continue;
    labelV.applyMatrix4(camera.projectionMatrix);
    if (Math.abs(labelV.x) > 1.05 || Math.abs(labelV.y) > 1) continue;
    p.score = d * p.rank * (p.slot ? 0.7 : 1);
    p.sx = labelV.x * W; p.sy = labelV.y * H;
    labelCand.push(p);
  }
  labelCand.sort(byScore);
  for (const s of labelSlots) s.on = false;
  let n = 0, drawn = 0;
  for (const p of labelCand) {
    if (n === labelSlots.length) break;
    // names that would collide stack up to two lines higher
    const hw = p.w * p.kind.px / LABEL_EM / 2 + 3, line = p.kind.px * 1.5;
    let row = -1;
    for (let k = 0; k < 3 && row < 0; k++) {
      const r = (p.row + k) % 3, y = p.sy + r * line;
      let free = true;
      for (let i = 0; i < n * 3 && free; i += 3) {
        free = Math.abs(labelBoxes[i] - p.sx) > labelBoxes[i + 2] + hw
          || Math.abs(labelBoxes[i + 1] - y) > 18;
      }
      if (free) row = r;
    }
    if (row < 0) continue;
    // landmarks stay faintly visible through buildings, to ride towards
    const seen = labelInSight(p);
    if (!seen && p.kind !== LABEL_KINDS.landmark) continue;
    p.row = row;
    labelBoxes[n * 3] = p.sx; labelBoxes[n * 3 + 1] = p.sy + row * line; labelBoxes[n * 3 + 2] = hw;
    n++;
    if (!p.slot && drawn < 3) {
      const s = labelSlots.find((q) => !q.place);
      if (s) { drawLabel(s, p); p.slot = s; drawn++; }
    }
    if (p.slot) { p.slot.on = true; p.slot.row = row; p.slot.seen = seen ? 1 : 0.5; }
  }
}
let labelT = 0, labelNext = 0;
function updateLabels() {
  const now = performance.now(), dt = Math.min(0.1, (now - labelT) / 1000);
  labelT = now;
  if (now > labelNext) { labelNext = now + 200; chooseLabels(); }
  // metres per pixel at 1 m from the camera
  const mpp = 2 / (window.innerHeight * camera.projectionMatrix.elements[5]);
  for (const s of labelSlots) {
    const p = s.place, sp = s.sp;
    sp.visible = false;
    if (!p) continue;
    s.a = Math.max(0, Math.min(1, s.a + (s.on ? 3 : -4) * dt));
    if (!s.on && s.a === 0) { p.slot = s.place = null; p.row = 0; continue; }
    const d = Math.hypot(p.x - state.x, p.z - state.z);
    const depth = -labelV.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse).z;
    if (depth < 1) continue;
    const far = Math.max(0, Math.min(1, (p.kind.range - d) / (p.kind.range * 0.5)));
    const m = p.kind.px * depth * mpp;   // height of the letters in metres
    s.rise += (s.row - s.rise) * Math.min(1, dt * 8);
    s.dim += (s.seen - s.dim) * Math.min(1, dt * 4);
    sp.position.y = p.y + s.rise * 1.5 * m;
    sp.scale.set(m * p.w / LABEL_EM, m * LABEL_H / LABEL_EM, 1);
    sp.material.opacity = p.kind.alpha * s.a * s.dim * (0.25 + 0.75 * far);
    sp.visible = s.a > 0.01;
  }
}

// wind noise grows with speed
let wind = null;
function updateWind() {
  if (!audio || audio.state !== 'running') return;
  if (!wind) {
    const len = audio.sampleRate * 2, buf = audio.createBuffer(1, len, audio.sampleRate), ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const src = audio.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = audio.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const g = audio.createGain(); g.gain.value = 0;
    src.connect(lp).connect(g).connect(audio.destination); src.start();
    wind = { g, lp };
  }
  const v = Math.abs(state.v);
  wind.g.gain.setTargetAtTime(playing ? Math.min(0.25 / 3, 0.0004 * v * v) : 0, audio.currentTime, 0.2);
  wind.lp.frequency.setTargetAtTime(300 + v * 60, audio.currentTime, 0.2);
}

let nightTarget = 0;
const headlight = new THREE.SpotLight('#fff3d6', 0, 45, 0.5, 0.5, 1.2);
headlight.position.set(0, 1.1, -0.4);
headlight.target.position.set(0, 0, -12);
bike.root.add(headlight, headlight.target);
// put the rider on another kind of vehicle
function setVehicle(kind) {
  const old = bike;
  bike = makeVehicle(kind, mp.color, mp.shirt, HAT);
  bike.root.rotation.order = 'YXZ';
  bike.root.add(headlight, headlight.target);
  scene.remove(old.root);
  scene.add(bike.root);
  disposeVehicle(old);
}
function toggleNight() {
  nightTarget = nightTarget ? 0 : 1;
  flash(nightTarget ? 'Night' : 'Day', 800);
}
const DAY_SKY = new THREE.Color().setRGB(0.70, 0.82, 0.92, THREE.SRGBColorSpace);
const NIGHT_SKY = new THREE.Color().setRGB(0.05, 0.07, 0.13, THREE.SRGBColorSpace);
function updateDayNight(dt) {
  const n = NIGHT.value += (nightTarget - NIGHT.value) * Math.min(1, dt * 1.5);
  sun.intensity = 2.1 * (1 - n) + 0.25 * n;
  sun.color.setRGB(1, 0.96 - 0.1 * n, 0.87 + 0.13 * n);
  hemi.intensity = 1.25 * (1 - n) + 0.35 * n;
  hemi.color.setRGB(0.87 - 0.6 * n, 0.93 - 0.6 * n, 1 - 0.5 * n);
  scene.fog.color.copy(DAY_SKY).lerp(NIGHT_SKY, n);
  headlight.intensity = 60 * n;
  if (cloudMat) cloudMat.color.setScalar(1 - 0.88 * n);
  if (carLightMats) {
    carLightMats[0].color.setRGB(0.55 + 0.45 * n, 0.55 + 0.42 * n, 0.5 + 0.35 * n);
    carLightMats[1].color.setRGB(0.45 + 0.55 * n, 0.08 + 0.1 * n, 0.06 + 0.06 * n);
  }
  if (lampHeadMat) {
    lampHeadMat.emissiveIntensity = 1.4 * n;
    lampGlowMat.opacity = 0.55 * n;
    for (const g of lampGlowMat.userData.meshes) g.visible = n > 0.02;
  }
}

const culled = [];
function registerCulling() {
  // an auto-updating scene marks itself changed every frame, and with it everything inside
  scene.matrixAutoUpdate = false;
  for (const o of scene.children) {
    if (!o.isMesh || !o.frustumCulled || o.userData.noCull) continue;
    const bs = o.isInstancedMesh ? o.boundingSphere : o.geometry.boundingSphere;
    if (!bs || bs.radius > 1500) continue;
    // these never move: three need not walk them every frame
    o.updateMatrix();
    o.updateMatrixWorld();
    o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false;
    o.isStatic = true;
    culled.push({ o, x: bs.center.x + o.position.x, z: bs.center.z + o.position.z, r: bs.radius, d: o.userData.cullDist || VIEW });
  }
}
let cullTimer = 0;
function updateCulling(dt) {
  cullTimer -= dt;
  if (cullTimer > 0) return;
  cullTimer = 0.3;
  const cx = camera.position.x, cz = camera.position.z;
  let changed = false;
  for (const c of culled) {
    const on = Math.hypot(c.x - cx, c.z - cz) - c.r < c.d;
    changed ||= on !== c.on;
    c.on = c.o.visible = on;
  }
  // what is out of range leaves the scene's list, which three walks twice a frame
  if (changed) scene.children = scene.children.filter((o) => !o.isStatic).concat(culled.filter((c) => c.on).map((c) => c.o));
}

// fixed camera for comparing buildings with photos: {x, z, eye, bearing, pitch, fov} (?debug=1)
let studio = null;
function applyStudio() {
  const { x, z, eye, bearing, pitch, fov } = studio;
  state.x = x; state.z = z; state.v = 0; state.deck = -1;
  for (const o of scene.children) if (o.isInstancedMesh || o.isSprite) o.visible = false;
  bike.root.visible = false;
  beacon.visible = false;
  const b = bearing * Math.PI / 180, p = pitch * Math.PI / 180, y = gy(x, z) + eye;
  camera.position.set(x, y, z);
  camera.lookAt(x + Math.sin(b) * Math.cos(p), y + Math.sin(p), z - Math.cos(b) * Math.cos(p));
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

// Keep the frame rate up by trading resolution: judged over a second at a time, quick to drop
// and slow to recover. A step up that has to be undone is not tried again for a minute.
let MIN_RATIO = Math.min(MAX_RATIO, 0.6);
let ratio = MAX_RATIO, slowTime = 0, slowFrames = 0, goodSecs = 0, holdSecs = 0, wentUp = false;
function setResolution(v) {
  resSetting = v;
  try { localStorage.setItem(RES_KEY, v); } catch (e) { /* no storage */ }
  MAX_RATIO = Math.min(window.devicePixelRatio, v === 'auto' ? 2 : +v || 2);
  MIN_RATIO = Math.min(MAX_RATIO, 0.6);
  ratio = MAX_RATIO; holdSecs = goodSecs = 0; wentUp = false;
  renderer.setPixelRatio(ratio);
}
function adaptResolution(dt) {
  if (!playing || dt > 0.5 || resSetting !== 'auto') { slowTime = slowFrames = 0; return; }
  slowTime += dt; slowFrames++;
  if (slowTime < 1) return;
  const fps = (slowFrames / slowTime) * (lock30 ? 2 : 1);  // as a share of the rate aimed for
  slowTime = slowFrames = 0;
  holdSecs = Math.max(0, holdSecs - 1);
  goodSecs = fps > 55 ? goodSecs + 1 : 0;
  let next = ratio;
  if (fps < 48) {
    next = Math.max(MIN_RATIO, ratio * (fps < 30 ? 0.75 : 0.87));
    if (wentUp) holdSecs = 60;
    wentUp = false;
  } else if (goodSecs >= 8 && holdSecs === 0) {
    next = Math.min(MAX_RATIO, ratio * 1.12);
    wentUp = true; goodSecs = 0;
  }
  if (next === ratio) return;
  ratio = next;
  renderer.setPixelRatio(ratio);
}

// The shadow map follows the rider in whole texels along the light's own axes: sliding it
// continuously makes every shadow edge and distant sunlit surface shimmer.
const sunU = new THREE.Vector3(), sunV = new THREE.Vector3(), sunAt = new THREE.Vector3();
sunU.crossVectors(SUN_DIR, new THREE.Vector3(0, 1, 0)).normalize();
sunV.crossVectors(sunU, SUN_DIR).normalize();
function followSun(x, y, z) {
  const texel = (2 * SH) / sun.shadow.mapSize.x;
  sunAt.set(x, y, z);
  const u = Math.round(sunAt.dot(sunU) / texel) * texel, v = Math.round(sunAt.dot(sunV) / texel) * texel;
  const w = sunAt.dot(SUN_DIR);
  sunAt.copy(sunU).multiplyScalar(u).addScaledVector(sunV, v).addScaledVector(SUN_DIR, w);
  sun.target.position.copy(sunAt);
  sun.position.copy(sunAt).addScaledVector(SUN_DIR, 300);
}

const clock = new THREE.Clock();
let frameNo = 0, frameDue = 0, lastTick = 0, tickMs = 16;
const MENU_PACE = 250;
// Settings: draw 30 frames a second instead of 60, for about half the work. On by default on
// phones.
const LOCK_KEY = 'chambana-cruiser-30fps';
let lock30 = MOBILE;
try { lock30 = (localStorage.getItem(LOCK_KEY) || (MOBILE ? 'on' : 'off')) === 'on'; } catch (e) { /* no storage */ }
function setLock30(on) {
  lock30 = on; frameDue = 0; slowTime = slowFrames = 0;
  try { localStorage.setItem(LOCK_KEY, on ? 'on' : 'off'); } catch (e) { /* no storage */ }
}
function frame(now = performance.now()) {
  requestAnimationFrame(frame);
  // screens well above 60 Hz are held to about 60; others show every frame
  tickMs += (Math.min(50, now - lastTick) - tickMs) * 0.05;
  lastTick = now;
  const pace = started && !playing ? MENU_PACE : lock30 ? 1000 / 30 : tickMs < 12 ? 16 : 0;
  if (now < frameDue - (lock30 ? 4 : 1)) return;   // browsers round their clocks: don't miss a tick
  frameDue = pace === MENU_PACE ? now + pace : Math.max(frameDue, now - pace) + pace;
  const raw = clock.getDelta(), dt = Math.min(raw, 1 / 20);
  adaptResolution(raw);
  // phones redraw the shadow map 30 times a second
  frameNo++;
  if (MOBILE) renderer.shadowMap.needsUpdate = lock30 || frameNo % 2 === 0;
  if (playing && !(delivery && delivery.hold > 0)) step(dt);
  updateTraffic(dt);
  updateCoffee(dt);
  screen?.update(dt, state.x, state.z, state.alt, !!audio && audio.state === 'running');
  const target = delivery ? updateDelivery(raw) : playing ? updateTour(dt)
    : tour && !tour.done ? tour.stops[tour.idx] : null;

  const gHere = riderGround(state.x, state.z);
  bike.root.position.set(state.x, gHere + state.y + 0.05, state.z);
  bike.root.rotation.x = Math.atan2(riderSlope(gHere, state.x - Math.sin(state.h) * 0.6, state.z - Math.cos(state.h) * 0.6)
    - riderSlope(gHere, state.x + Math.sin(state.h) * 0.6, state.z + Math.cos(state.h) * 0.6), 1.2);
  bike.root.rotation.y = state.h;
  bike.lean.rotation.z = -state.lean;
  bike.rear.rotation.x = -state.roll;
  bike.front.rotation.x = -state.roll;
  bike.pose(state.phase);

  updateCamera(dt);
  updateDayNight(dt);
  const fov = studio ? studio.fov : Math.min(84, 62 + Math.max(0, Math.abs(state.v) - 4) * 1.4) + (state.boost > 0 ? 8 : 0);
  if (studio) applyStudio();
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
  updateLabels();
  updateCulling(dt);
  if (frameNo % 30 === 0) updateSigns(camera.position.x, camera.position.z);
  if (studio) applyStudio();
  updatePeers(dt);
  updateWind();
  sky.position.copy(camera.position);
  followSun(state.x, gHere, state.z);

  const kmh = Math.abs(state.v) * 3.6;
  setText('spd', kmh.toFixed(0));
  setText('spd-mph', (kmh / 1.609).toFixed(0));
  setText('dist', (state.dist / 1000).toFixed(2));
  whereTimer -= dt;
  if (whereTimer <= 0 && named.length) { updateWhere(); whereTimer = 0.4; }
  // turning the minimap is left to the compositor; redrawing it is slow in some browsers
  if (state.h !== mmHeading) {
    mmHeading = state.h;
    mm.style.transform = `rotate(${state.h.toFixed(4)}rad)`;
  }
  if (frameNo % (lock30 ? 2 : 4) === 0) drawMinimap(state.x, state.z, target);


  renderer.render(scene, camera);
}

load().catch((e) => { $('loading').textContent = `Failed to load map: ${e}`; console.error(e); });
frame();
