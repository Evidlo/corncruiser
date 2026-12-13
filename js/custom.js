// Hand- or model-designed buildings. A design spec (see pipeline/designs/prompts/) is keyed by
// the building's first map vertex. Walls are drawn by the facade shader from a data texture
// with one row per building; everything that sticks out is ordinary geometry.
import * as THREE from './lib/three.module.min.js';

const MAX_STOREYS = 24, HEAD = 5, WIDTH = HEAD + 4 * MAX_STOREYS;
const MATS = { brick: 0, siding: 1, stone: 2, stucco: 3, concrete: 3, metal: 3, plain: 3, glass: 3 };
const STYLES = { none: 0, rect: 1, arched: 2, ribbon: 3, shopfront: 4, curtain: 5 };
const ROOFS = ['gable', 'arc', 'hip', 'pyramid', 'shed'];
const SURROUND = { none: 0, lintel: 1, full: 2 };

const num = (v, lo, hi, dflt) => (Number.isFinite(+v) && v !== null ? Math.min(hi, Math.max(lo, +v)) : dflt);
const hsl = {};
const colour = (v, dflt) => new THREE.Color(/^#[0-9a-f]{6}$/i.test(v) ? v : dflt);
// the game's warm sun exaggerates saturated walls
const wallColour = (v, dflt) => {
  const c = colour(v, dflt).getHSL(hsl, THREE.SRGBColorSpace) && colour(v, dflt);
  return c.setHSL(hsl.h, Math.min(hsl.s * 0.8, 0.5), hsl.l, THREE.SRGBColorSpace);
};

export const customTexture = { value: new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType) };
customTexture.value.needsUpdate = true;

function normalise(raw, id) {
  const st = (Array.isArray(raw.storeys) && raw.storeys.length ? raw.storeys : [{}])
    .flatMap((s) => Array(Math.round(num(s.count, 1, MAX_STOREYS, 1))).fill(s)).slice(0, MAX_STOREYS);
  const wallH = num(raw.wall_height_m, 3, 120, 10);
  const total = st.reduce((t, s) => t + num(s.height, 0.2, 5, 1), 0);
  let y = 0;
  const storeys = st.map((s) => {
    const w = s.window || {}, y0 = y;
    y += num(s.height, 0.2, 5, 1) / total;
    return { y0, y1: y, style: STYLES[w.style] ?? 1, mat: s.material === 'glass' ? 5 : MATS[s.material] ?? 3, col: wallColour(s.color, '#a08070'),
      w: num(w.width, 0.1, 1, 0.45), h: num(w.height, 0.1, 0.98, 0.55), sill: num(w.sill, 0, 0.8, 0.25),
      group: Math.round(num(w.group, 1, 4, 1)), px: Math.round(num(w.panes_x, 1, 8, 1)),
      py: Math.round(num(w.panes_y, 1, 8, 2)), sur: SURROUND[w.surround] ?? 0, band: s.band ? 1 : 0 };
  });
  const r = raw.roof || {}, c = raw.cornice || {}, e = raw.entrance || null;
  return { id, rows: null, face: raw.face, depth: raw.depth, wallH, storeys, bay: num(raw.bay_width_m, 1.2, 15, 3.6), pilasters: raw.pilasters ? 1 : 0,
    trim: colour(raw.trim_color, '#cfc6b4'), frame: colour(raw.frame_color, '#e8e6e0'),
    roof: { sloped: r.type === 'sloped', shape: ROOFS.includes(r.type) ? r.type : null, ridge: r.ridge, over: num(r.overhang_m, 0, 3, 0.3),
      toward: r.toward, thick: num(r.thick_m, 0.05, 2, 0.35), under: r.under_color, end: r.end_color, mat: r.end_material || 'brick', inset: r.inset_m, h: num(r.height_m, 0.5, ROOFS.includes(r.type) ? 60 : 12, 3), col: colour(r.color, '#6f7378') },
    cornice: { h: num(c.height_m, 0, 3, 0.4), out: num(c.overhang_m, 0, 2, 0.2), col: colour(c.color, '#b5ab98') },
    door: e && { section: e.section, at: num(e.at, 0, 1, 0.5), w: num(e.width_m, 0.8, 14, 2), h: num(e.height_m, 1.9, 12, 2.6),
      arch: e.style === 'arch' ? 1 : 0, slab: e.style === 'door' ? 1 : 0, col: colour(e.color, '#4a3426'), hex: e.color,
      steps: Math.round(num(e.steps, 0, 14, 0)), frame: e.surround && typeof e.surround === 'object' ? e.surround : null },
    features: Array.isArray(raw.features) ? raw.features.slice(0, 80) : [] };
}

// The same design carried on up to `top` metres by repeating its upper storey
function extend(raw, top, rise) {
  const st = (raw.storeys || []).flatMap((s) => Array(Math.max(1, Math.round(s.count || 1))).fill(s));
  const total = st.reduce((t, s) => t + (s.height || 1), 0), wall = raw.wall_height_m;
  const list = st.map((s) => ({ ...s, count: 1, height: ((s.height || 1) * wall) / total }));
  let end = list.length;                                       // keep a plain top band on top
  while (end > 1 && list[end - 1].window?.style === 'none') end--;
  const like = list.slice(0, end).reverse().find((s) => !['none', 'shopfront'].includes(s.window?.style))
    || { ...list[0], window: { style: 'rect', width: 0.4, height: 0.5, sill: 0.25, panes_x: 2, panes_y: 2 } };
  const gap = top - wall, n = Math.min(MAX_STOREYS - list.length, Math.max(1, Math.round(gap / Math.min(5, Math.max(2.7, like.height)))));
  if (n > 0) list.splice(end, 0, ...Array(n).fill({ ...like, band: false, height: gap / n }));
  const walls = raw.walls && Object.fromEntries(Object.entries(raw.walls).map(([w, d]) => [w,
    d && d.storeys ? { ...d, storeys: extend({ ...d, wall_height_m: wall }, top).storeys } : d]));
  return { ...raw, wall_height_m: top, storeys: list, walls,
    roof: { ...raw.roof, type: rise ? 'sloped' : 'flat', height_m: rise || 0.3 } };
}

// Raise designs to the heights in data/designs/towers.json (pipeline/map/build_towers.py): either the whole
// building, or with extra blocks, appended to the list of buildings, that stand on its roof.
function addTowers(towers, data, skip, list) {
  for (const b of [...list]) {
    const k = `${b.p[0]},${b.p[1]}`, raw = data[k], up = towers[k];
    if (!up || !raw || raw.parts || b.m || b.x || skip[k] || Math.abs(raw.wall_height_m - up.w) > 0.11) continue;
    let base = up.w, whole = raw;
    for (const [i, t] of up.t.entries()) {
      if (!t.p) {
        whole = extend(raw, t.h, t.r);
        whole.features = (raw.features || []).map((f) => (f.bottom_m > up.w - 1 ? { ...f, bottom_m: f.bottom_m + t.h - up.w } : f));
        base = t.h;
        continue;
      }
      const key = `${k}#${i}`;
      const up1 = extend(raw, t.h, t.r);
      // section numbers belong to the whole building's front, not this block's
      const walls = up1.walls && { sides: up1.walls.sides, back: up1.walls.back };
      data[key] = { ...up1, walls, entrance: null, features: [], depth: undefined };
      // starts just under the roof it stands on; `on` is the outline that sets the ground level
      list.push({ key, p: t.p, h: t.h * 10, m: (base - 0.4) * 10, on: b.p, c: b.c, k: b.k, r: b.r });
    }
    // a steep roof was the design's guess at what is now the tower
    if (up.t.some((t) => t.p) && whole.roof?.height_m > 4 && base === up.w) whole = { ...whole, roof: { ...whole.roof, type: 'flat' } };
    data[k] = whole;
  }
}

// Buildings put together from parts, each with an outline, height, roof and walls of its own
// (data/designs/handmade.json, written by pipeline/designs/handmade.py). The map's outline stays, unseen, for
// the name.
function addParts(made, data, skip, list) {
  for (const b of [...list]) {
    const k = `${b.p[0]},${b.p[1]}`;
    if (!made[k] || b.m || b.x || b.key || skip[k]) continue;
    b.bare = 1;
    delete data[k];
    made[k].forEach((part, i) => {
      const key = `${k}@${i}`;
      data[key] = part;
      list.push({ key, p: part.p, h: part.wall_height_m * 10, m: (part.from_m || 0) * 10, on: b.p, c: b.c, part: 1, loose: part.solid ? 0 : 1 });
    });
    // canopies, porches and bridges that the map holds as pieces of their own
    const box = (p) => { const x = p.filter((_, i) => !(i % 2)), y = p.filter((_, i) => i % 2); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };
    const boxes = made[k].map((part) => box(part.p));
    for (const o of list) {
      if (o === b || !(o.m || (b.n && o.n === b.n)) || o.part || o.x) continue;
      const q = box(o.p), x = (q[0] + q[1]) / 2, y = (q[2] + q[3]) / 2;
      if (boxes.some((r) => x > r[0] && x < r[1] && y > r[2] && y < r[3])) o.x = 1;
    }
  }
  // blocks that the LiDAR pass put on top of the old design
  for (const b of list) if (b.key && !b.part && made[b.key.split('#')[0]]) b.x = 1;
}

// `extra` holds designs, by key, that take precedence over the file's; `list` is the map's
// buildings, to which towers are added
export async function loadCustom(url, extra = {}, list = []) {
  const specs = new Map();
  let data = {};
  if (url) try {
    // revalidated on every visit: the live set keeps growing
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.ok) data = url.endsWith('.gz')
      ? JSON.parse(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text())
      : await res.json();
  } catch (e) {
    console.warn('designs', e);
  }
  if (url) try {
    const res = await fetch('data/designs/towers.json', { cache: 'no-cache' });
    if (res.ok) addTowers(await res.json(), data, extra, list);
  } catch (e) {
    console.warn('towers', e);
  }
  // designs made of parts: the hand-made ones, and any in the file itself, which go first when
  // another file is being previewed
  if (url) {
    let made = {};
    try {
      const gz = url.endsWith('.gz'), res = await fetch(`data/designs/handmade.json${gz ? '.gz' : ''}`, { cache: 'no-cache' });
      if (res.ok) made = gz ? JSON.parse(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text()) : await res.json();
    } catch (e) {
      console.warn('handmade', e);
    }
    const own = Object.fromEntries(Object.entries(data).filter(([, d]) => Array.isArray(d?.parts)).map(([k, d]) => [k, d.parts]));
    addParts(url.includes('/live.json') ? { ...own, ...made } : { ...made, ...own }, data, extra, list);
  }
  Object.assign(data, extra);
  // walls that differ from the front get designs of their own: {sides, back, "1", "2"...}
  const own = {};
  for (const k of Object.keys(data)) {
    for (const [w, d] of Object.entries(data[k].walls || {})) {
      if (!d || !Array.isArray(d.storeys) || !d.storeys.length) continue;
      const key = `${k}|${w}`;
      data[key] = { ...data[k], ...d, wall_height_m: data[k].wall_height_m, walls: null, entrance: data[k].entrance, features: [] };
      (own[k] ||= []).push([w, key]);
    }
  }
  const keys = Object.keys(data);
  if (!keys.length) return specs;
  const px = new Float32Array(WIDTH * keys.length * 4);
  keys.forEach((k, id) => {
    const s = normalise(data[k], id);
    specs.set(k, s);
    const put = (i, a) => px.set(a, (id * WIDTH + i) * 4);
    const rgb = (c) => [c.r, c.g, c.b];
    const d = s.door || { w: 0, h: 0, arch: 0, slab: 0, col: s.trim };
    put(0, [s.storeys.length, s.bay, 0, s.pilasters]);
    put(1, [...rgb(s.trim), 0]);
    put(2, [...rgb(s.frame), 0]);
    put(3, [d.w, d.h, d.arch, d.slab]);
    put(4, [...rgb(d.col), 0]);
    s.storeys.forEach((t, i) => {
      put(HEAD + 4 * i, [t.y0, t.y1, t.style, t.mat]);
      put(HEAD + 4 * i + 1, [...rgb(t.col), t.group]);
      put(HEAD + 4 * i + 2, [t.w, t.h, t.sill, t.sur]);
      put(HEAD + 4 * i + 3, [t.px, t.py, t.band, 0]);
    });
  });
  for (const [k, list] of Object.entries(own)) specs.get(k).rows = Object.fromEntries(list.map(([w, key]) => [w, specs.get(key).id]));
  const tex = new THREE.DataTexture(px, WIDTH, keys.length, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  customTexture.value = tex;
  return specs;
}

// Coordinates on the designed front: r = metres to the viewer's right, d = metres towards
// the viewer. Map axes are x east, y north; ring is counter-clockwise.
export class Front {
  constructor(spec, ring) {
    const t = (spec.face * Math.PI) / 180;
    this.f = [Math.sin(t), Math.cos(t)];
    this.rt = [-this.f[1], this.f[0]];
    this.ring = ring;
    // without a recorded depth, every wall facing the right way counts
    const on = [];
    ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length], l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      if (((c.y - a.y) * this.f[0] - (c.x - a.x) * this.f[1]) / l > 0.8
        && !(Math.abs(this.d(a) - spec.depth) > 4)) on.push(a, c);
    });
    const rs = (on.length ? on : ring).map((p) => this.r(p));
    this.r0 = Math.min(...rs); this.r1 = Math.max(...rs);
    this.sections = this.split();
  }
  // The front cut, left to right, wherever it steps forward or back by more than 0.8 m
  // (`sections` in the design scripts' lab.py does the same for the prompt)
  split() {
    const cuts = [...new Set(this.ring.map((p) => Math.round(this.r(p) * 10) / 10))].filter((r) => r > this.r0 && r < this.r1).sort((a, b) => a - b);
    const edges = [this.r0, ...cuts, this.r1], out = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const [a, b] = [edges[i], edges[i + 1]];
      if (b - a < 0.05) continue;
      const d0 = this.depth(a + 0.02), d1 = this.depth(b - 0.02), last = out[out.length - 1];
      // a wall running steeply back is the side of a step, not part of the front
      if (Math.abs(d1 - d0) > 1.2 * (b - a)) { if (last) { last.r1 = b; last.end = true; } continue; }
      if (last && !last.end && Math.abs(last.d1 - d0) < 0.8) { last.r1 = b; last.d1 = d1; } else out.push({ r0: last ? last.r1 : this.r0, r1: b, d0, d1 });
    }
    if (!out.length) out.push({ r0: this.r0, r1: this.r1, d0: this.depth((this.r0 + this.r1) / 2), d1: this.depth((this.r0 + this.r1) / 2) });
    // slivers join the neighbour nearest in depth
    for (let i = 0; i < out.length && out.length > 1;) {
      if (out[i].r1 - out[i].r0 > 1.5) { i++; continue; }
      const p = out[i - 1], n = out[i + 1], s = out[i];
      if (!n || (p && Math.abs(p.d1 - s.d0) <= Math.abs(n.d0 - s.d1))) p.r1 = s.r1; else n.r0 = s.r0;
      out.splice(i, 1);
    }
    return out;
  }
  // the stretch a feature asks for: [from, to] of a section if it names one, else of the front
  span(f, from, to) {
    const s = this.sections[Math.round(f.section) - 1];
    const [a, b] = s ? [s.r0, s.r1] : [this.r0, this.r1];
    return [a + (b - a) * from, a + (b - a) * to];
  }
  // cut a stretch where the front steps, so that nothing hangs in the air
  pieces(a, b) {
    return this.sections.map((s) => [Math.max(a, s.r0), Math.min(b, s.r1)]).filter(([p, q]) => q - p > 0.3);
  }
  // move and shrink something w wide, centred on c, to fit the section it overlaps most
  // foremost wall along a stretch, for things that shouldn't be cut by a shallow step
  front(a, b) { return Math.max(...[0.02, 0.25, 0.5, 0.75, 0.98].map((t) => this.depth(a + (b - a) * t))); }
  fit(c, w) {
    // a shallow step (a projecting centre, say) needn't break up something that spans it
    const a = c - w / 2, b = c + w / 2, on = this.sections.filter((s) => s.r1 > a + 0.2 && s.r0 < b - 0.2), d = on.flatMap((s) => [s.d0, s.d1]);
    if (a >= this.r0 - 0.1 && b <= this.r1 + 0.1 && d.length && Math.max(...d) - Math.min(...d) < 1.2) return [c, w];
    const over = (s) => Math.min(c + w / 2, s.r1) - Math.max(c - w / 2, s.r0);
    const s = this.sections.reduce((p, q) => (over(q) > over(p) + 0.01 ? q : p));
    const k = Math.min(w, s.r1 - s.r0);
    return [Math.min(s.r1 - k / 2, Math.max(s.r0 + k / 2, c)), k];
  }
  // which row of the design texture draws the wall from a to c
  row(spec, a, c) {
    if (!spec.rows) return spec.id;
    const l = Math.hypot(c.x - a.x, c.y - a.y) || 1, n = ((c.y - a.y) * this.f[0] - (c.x - a.x) * this.f[1]) / l;
    const way = [c.y - a.y, a.x - c.x], by = Math.abs(way[0]) > Math.abs(way[1]) ? (way[0] > 0 ? 'E' : 'W') : way[1] > 0 ? 'N' : 'S';
    if (by in spec.rows) return spec.rows[by];
    const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, r = this.r(m);
    if (n > 0.7) {
      const i = this.sections.findIndex((s) => r >= s.r0 - 0.1 && r <= s.r1 + 0.1 && Math.abs(this.d(m) - this.depth(r)) < 1);
      return spec.rows[i + 1] ?? spec.id;
    }
    return (n < -0.7 ? spec.rows.back : null) ?? spec.rows.sides ?? spec.id;
  }
  r(p) { return p.x * this.rt[0] + p.y * this.rt[1]; }
  d(p) { return p.x * this.f[0] + p.y * this.f[1]; }
  u(at) { return this.r0 + (this.r1 - this.r0) * at; }
  // frontmost wall at r
  depth(r) {
    let best = -Infinity;
    this.ring.forEach((a, i) => {
      const c = this.ring[(i + 1) % this.ring.length], ra = this.r(a), rc = this.r(c);
      if ((ra - r) * (rc - r) > 0 || ra === rc) return;
      const k = (r - ra) / (rc - ra);
      best = Math.max(best, this.d(a) + k * (this.d(c) - this.d(a)));
    });
    return Number.isFinite(best) ? best : Math.max(...this.ring.map((p) => this.d(p)));
  }
  world(r, d, y) { return [r * this.rt[0] + d * this.f[0], y, -(r * this.rt[1] + d * this.f[1])]; }
  // distance along wall a->c at which the entrance sits, or -1 if it is on another wall
  doorOn(spec, a, c) {
    if (!spec.door) return -1;
    const l = Math.hypot(c.x - a.x, c.y - a.y), n = ((c.y - a.y) * this.f[0] - (c.x - a.x) * this.f[1]) / l;
    const r = this.span(spec.door, spec.door.at, 1)[0], ra = this.r(a), rc = this.r(c);
    if (n < 0.8 || r < ra || r > rc) return -1;
    const k = (r - ra) / (rc - ra);
    return Math.abs(this.d(a) + k * (this.d(c) - this.d(a)) - this.depth(r)) < 0.1 ? k * l : -1;
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// flat polygon facing `out`; tex = {fac, fw, w, h} draws it with the wall shader
function poly(gb, pts, out, col, tex) {
  let n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
  const l = Math.hypot(...n);
  if (l < 1e-6) return;
  const s = dot(n, out) < 0 ? -1 : 1;
  n = n.map((v) => (v * s) / l);
  const uv = tex?.uv || (tex ? [[0, tex.y0], [tex.w, tex.y0], [tex.w, tex.y0 + tex.h], [0, tex.y0 + tex.h]] : pts.map(() => [0, 0]));
  for (let i = 1; i + 1 < pts.length; i++) {
    const o = s > 0 ? [0, i, i + 1] : [0, i + 1, i];
    gb.tri(...o.map((k) => pts[k]), n, col, o.flatMap((k) => uv[k]), ...(tex ? [tex.fac, [-1, 0, 0, 0], tex.fw] : []));
  }
}

// windowless wall of a material (shader family "garage"), or a curtain wall
function wallTex(material, w, h) {
  if (material === 'glass') return { fac: [7, 2, h, w], fw: [Math.max(2, h / Math.max(1, Math.round(h / 3.4))), 5, 0], w, h, y0: 0 };
  const m = MATS[material] ?? 3;
  return m === 1 ? null : { fac: [7, 8, h + 4, w], fw: [100, m, 0], w, h, y0: 2 };
}

// box from r0..r1, d0..d1, y0..y1 in front coordinates
function box(gb, F, r0, r1, d0, d1, y0, y1, col, material) {
  const P = (r, d, y) => F.world(r, d, y), o = P(0, 0, 0);
  const dir = (r, d) => sub(P(r, d, 0), o);
  const tr = material && wallTex(material, r1 - r0, y1 - y0), td = material && wallTex(material, d1 - d0, y1 - y0);
  poly(gb, [P(r0, d1, y0), P(r1, d1, y0), P(r1, d1, y1), P(r0, d1, y1)], dir(0, 1), col, tr);
  poly(gb, [P(r1, d0, y0), P(r0, d0, y0), P(r0, d0, y1), P(r1, d0, y1)], dir(0, -1), col, tr);
  poly(gb, [P(r1, d1, y0), P(r1, d0, y0), P(r1, d0, y1), P(r1, d1, y1)], dir(1, 0), col, td);
  poly(gb, [P(r0, d0, y0), P(r0, d1, y0), P(r0, d1, y1), P(r0, d0, y1)], dir(-1, 0), col, td);
  poly(gb, [P(r0, d1, y1), P(r1, d1, y1), P(r1, d0, y1), P(r0, d0, y1)], [0, 1, 0], col);
  poly(gb, [P(r0, d1, y0), P(r1, d1, y0), P(r1, d0, y0), P(r0, d0, y0)], [0, -1, 0], col);
}

// surface of revolution about (r, d); profile = [[radius, y], ...] upwards
function revolve(gb, F, r, d, profile, col, seg) {
  const at = (rad, y, k) => F.world(r + rad * Math.cos((k / seg) * 2 * Math.PI), d + rad * Math.sin((k / seg) * 2 * Math.PI), y);
  for (let i = 0; i + 1 < profile.length; i++) {
    const [ra, ya] = profile[i], [rb, yb] = profile[i + 1];
    for (let k = 0; k < seg; k++) {
      const o = sub(at(1, 0, k + 0.5), at(0, 0, 0)), out = [o[0] * (yb - ya), ra - rb, o[2] * (yb - ya)];
      const q = [at(ra, ya, k), at(ra, ya, k + 1), at(rb, yb, k + 1), at(rb, yb, k)];
      poly(gb, rb < 0.01 ? q.slice(0, 3) : ra < 0.01 ? [q[0], q[2], q[3]] : q, out, col);
    }
  }
}

// like a gable, with a low curved top
function segment(gb, F, r0, r1, d0, d1, y0, y1, col, roofCol) {
  const P = (r, d, y) => F.world(r, d, y), o = P(0, 0, 0), N = 12;
  const fwd = sub(P(0, 1, 0), o), right = sub(P(1, 0, 0), o);
  const at = (i) => { const t = (2 * i) / N - 1; return [r0 + ((r1 - r0) * i) / N, y0 + (y1 - y0) * (1 - t * t)]; };
  for (let i = 0; i < N; i++) {
    const [a, ya] = at(i), [b, yb] = at(i + 1), s = (ya - yb) / (b - a);
    for (const [d, k] of [[d1, 1], [d0, -1]]) poly(gb, [P(a, d, y0), P(b, d, y0), P(b, d, yb), P(a, d, ya)], fwd.map((v) => v * k), col);
    poly(gb, [P(a, d1, ya), P(b, d1, yb), P(b, d0, yb), P(a, d0, ya)], [right[0] * s, 1, right[2] * s], roofCol);
  }
}

// bowed front: r0..r1 bulging from d to d + out
function bow(gb, F, r0, r1, d, out, y0, y1, col, material) {
  const N = 8, c = (r0 + r1) / 2, h = (r1 - r0) / 2, o = F.world(0, 0, 0);
  const at = (i) => { const t = Math.PI * (1 - i / N); return [c + h * Math.cos(t), d + out * Math.sin(t)]; };
  for (let i = 0; i < N; i++) {
    const [ra, da] = at(i), [rb, db] = at(i + 1), w = Math.hypot(rb - ra, db - da);
    const n = sub(F.world(-(db - da), rb - ra, 0), o);
    poly(gb, [F.world(ra, da, y0), F.world(rb, db, y0), F.world(rb, db, y1), F.world(ra, da, y1)], n, col, material && wallTex(material, w, y1 - y0));
    for (const [y, k] of [[y1, 1], [y0, -1]]) poly(gb, [F.world(c, d, y), F.world(ra, da, y), F.world(rb, db, y)], [0, k, 0], col);
  }
}

// triangular prism, ridge running towards the viewer
function gable(gb, F, r0, r1, d0, d1, y0, y1, col, roofCol) {
  const P = (r, d, y) => F.world(r, d, y), rm = (r0 + r1) / 2, o = P(0, 0, 0);
  const fwd = sub(P(0, 1, 0), o), right = sub(P(1, 0, 0), o), up = (s) => [right[0] * s, 1, right[2] * s];
  poly(gb, [P(r0, d1, y0), P(r1, d1, y0), P(rm, d1, y1)], fwd, col);
  poly(gb, [P(r0, d0, y0), P(r1, d0, y0), P(rm, d0, y1)], fwd.map((v) => -v), col);
  poly(gb, [P(r0, d1, y0), P(rm, d1, y1), P(rm, d0, y1), P(r0, d0, y0)], up(-1), roofCol);
  poly(gb, [P(r1, d1, y0), P(rm, d1, y1), P(rm, d0, y1), P(r1, d0, y0)], up(1), roofCol);
}

// move a counter-clockwise ring's edges outwards by d
function grow(ring, d) {
  const N = ring.length, n = ring.map((a, i) => { const c = ring[(i + 1) % N], l = Math.hypot(c.x - a.x, c.y - a.y) || 1; return [(c.y - a.y) / l, -(c.x - a.x) / l]; });
  ring.forEach((a, i) => { const p = n[(i + N - 1) % N], q = n[i], k = d / Math.max(0.35, 1 + p[0] * q[0] + p[1] * q[1]); a.x += (p[0] + q[0]) * k; a.y += (p[1] + q[1]) * k; });
}

// Gable, arc, hip or pyramid roof over the box around an outline. ridge: 'ns', 'ew' or a bearing.
export function shapedRoof(gb, ring, top, spec) {
  const R = spec.roof, F = new Front({ face: R.ridge === 'ew' ? 90 : num(R.ridge, 0, 360, 0) }, ring), o = R.over;
  const rs = ring.map((p) => F.r(p)), ds = ring.map((p) => F.d(p));
  const r0 = Math.min(...rs), r1 = Math.max(...rs), d0 = Math.min(...ds), d1 = Math.max(...ds), w = r1 - r0;
  const P = (r, d, y) => F.world(r, d, y), O = P(0, 0, 0), dir = (r, d, y) => { const q = sub(P(r, d, 0), O); return [q[0], y, q[2]]; };
  if (R.shape === 'shed') {
    // one tilted slab, rising by h towards the bearing `toward`; the walls are carried up to it
    const t = ((R.toward || 0) * Math.PI) / 180, g = [Math.sin(t), Math.cos(t)], k = ring.map((p) => p.x * g[0] + p.y * g[1]);
    const k0 = Math.min(...k), k1 = Math.max(...k), rise = (x, y) => top + 0.1 + (R.h * (x * g[0] + y * g[1] - k0)) / (k1 - k0);
    const out = ring.map((p) => p.clone());
    grow(out, o);
    const under = R.under ? colour(R.under) : R.col, side = R.end ? colour(R.end) : spec.storeys[spec.storeys.length - 1].col;
    const at = (p, y = 0) => [p.x, rise(p.x, p.y) + y, -p.y];
    for (const f of THREE.ShapeUtils.triangulateShape(out, [])) {
      poly(gb, f.map((i) => at(out[i], R.thick)), [0, 1, 0], R.col);
      poly(gb, f.map((i) => at(out[i])), [0, -1, 0], under);
    }
    out.forEach((a, i) => { const c = out[(i + 1) % out.length]; poly(gb, [at(a), at(c), at(c, R.thick), at(a, R.thick)], [c.y - a.y, 0, c.x - a.x], R.col); });
    ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length], l = Math.hypot(c.x - a.x, c.y - a.y), ya = rise(a.x, a.y) - top, yc = rise(c.x, c.y) - top, tex = wallTex(R.mat, l, R.h);
      const q = [[0, 0], [l, 0], [l, yc], [0, ya]];
      poly(gb, [[a.x, top, -a.y], [c.x, top, -c.y], [c.x, top + yc, -c.y], [a.x, top + ya, -a.y]], [c.y - a.y, 0, c.x - a.x], side, tex && { ...tex, uv: q });
    });
    return;
  }
  const both = (pts, out) => { poly(gb, pts, out, R.col); if (o > 0) poly(gb, pts, out.map((v) => -v), R.col); };
  if (R.shape === 'pyramid') {
    const cx = ring.reduce((t, p) => t + p.x, 0) / ring.length, cy = ring.reduce((t, p) => t + p.y, 0) / ring.length;
    const q = ring.map((p) => { const l = Math.hypot(p.x - cx, p.y - cy), k = (l + o) / l; return [cx + (p.x - cx) * k, top, -(cy + (p.y - cy) * k)]; });
    q.forEach((a, i) => { const c = q[(i + 1) % q.length]; both([a, c, [cx, top + R.h, -cy]], [(a[0] + c[0]) / 2 - cx, 1, (a[2] + c[2]) / 2 + cy]); });
    return;
  }
  if (R.shape === 'hip') {
    const m = (r0 + r1) / 2, k = Math.min(w / 2, (d1 - d0) / 2), e = [d0 + k, d1 - k], a = r0 - o, b = r1 + o, c = d0 - o, d = d1 + o;
    both([P(a, c, top), P(a, d, top), P(m, e[1], top + R.h), P(m, e[0], top + R.h)], dir(-1, 0, 1));
    both([P(b, c, top), P(b, d, top), P(m, e[1], top + R.h), P(m, e[0], top + R.h)], dir(1, 0, 1));
    both([P(a, c, top), P(b, c, top), P(m, e[0], top + R.h)], dir(0, -1, 1));
    both([P(a, d, top), P(b, d, top), P(m, e[1], top + R.h)], dir(0, 1, 1));
    return;
  }
  const N = R.shape === 'arc' ? 14 : 2, up = (t) => (R.shape === 'arc' ? 1 - (2 * t - 1) ** 2 : 1 - Math.abs(2 * t - 1)) * R.h;
  const end = R.end ? wallColour(R.end) : spec.storeys[spec.storeys.length - 1].col;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, y0 = up(t0), y1 = up(t1), s = (y1 - y0) / (w / N);
    // the outermost strips run on past the wall
    const a = r0 + w * t0 - (i ? 0 : o), b = r0 + w * t1 + (i < N - 1 ? 0 : o), ya = top + y0 - (i ? 0 : o * s) + 0.05, yb = top + y1 + (i < N - 1 ? 0 : o * s) + 0.05;
    both([P(a, d0 - o, ya), P(b, d0 - o, yb), P(b, d1 + o, yb), P(a, d1 + o, ya)], dir(-s, 0, 1));
    for (const [d, k] of [[d1, 1], [d0, -1]]) {
      const q = [[w * t0, 0], [w * t1, 0], [w * t1, y1], [w * t0, y0]].filter((v, j, l) => !j || v[0] !== l[j - 1][0] || v[1] !== l[j - 1][1]).filter((v, j) => j < 3 || y0 > 0);
      const tex = wallTex(R.mat, w, R.h);
      poly(gb, q.map(([r, y]) => P(r0 + r, d, top + y)), dir(0, k, 0), end, tex && { ...tex, uv: q.map(([r, y]) => [r, y + 2]) });
    }
  }
}

// Sloped skirt rising from the eaves to a flat, inset top
export function slopedRoof(gb, ring, top, spec) {
  const N = ring.length, xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const inset = Math.min(spec.roof.inset ?? spec.roof.h * 1.1, span * (spec.roof.inset ? 0.48 : 0.22)), hi = top + spec.roof.h;
  const nrm = ring.map((a, i) => {
    const c = ring[(i + 1) % N], l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
    return [(c.y - a.y) / l, -(c.x - a.x) / l];
  });
  const inner = ring.map((a, i) => {
    const p = nrm[(i + N - 1) % N], n = nrm[i], k = inset / Math.max(0.4, 1 + p[0] * n[0] + p[1] * n[1]);
    return new THREE.Vector2(a.x - (p[0] + n[0]) * k, a.y - (p[1] + n[1]) * k);
  });
  ring.forEach((a, i) => {
    const j = (i + 1) % N, c = ring[j], A = inner[i], C = inner[j];
    poly(gb, [[a.x, top, -a.y], [c.x, top, -c.y], [C.x, hi, -C.y]], [nrm[i][0], 1, -nrm[i][1]], spec.roof.col);
    poly(gb, [[a.x, top, -a.y], [C.x, hi, -C.y], [A.x, hi, -A.y]], [nrm[i][0], 1, -nrm[i][1]], spec.roof.col);
  });
  for (const f of THREE.ShapeUtils.triangulateShape(inner, [])) {
    poly(gb, f.map((k) => [inner[k].x, hi, -inner[k].y]), [0, 1, 0], spec.roof.col);
  }
}

// Sign lettering is drawn by a few pooled meshes that move to whichever signs are nearest.
const SIGN_RANGE = 110;
const signs = [], pool = [];
function drawSign(m, s) {
  const { canvas, g } = m.userData;
  g.fillStyle = s.bg; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = s.fg;
  // letters keep their proportions although every sign shares one canvas shape
  const k = (canvas.width / s.w) / (canvas.height / s.h);
  g.font = '700 40px sans-serif';
  const wide = Math.max(1, g.measureText(s.text).width) * k;
  const z = Math.min((canvas.height * 0.8) / 40, (canvas.width * 0.92) / wide);
  g.setTransform(z * k, 0, 0, z, canvas.width / 2, canvas.height / 2);
  g.fillText(s.text, 0, 0);
  g.setTransform(1, 0, 0, 1, 0, 0);
  m.material.map.needsUpdate = true;
  m.position.set(...s.at);
  m.rotation.y = s.yaw;
  m.scale.set(s.w, s.h, 1);
  m.visible = true;
}
export function startSigns(scene, count) {
  const plane = new THREE.PlaneGeometry(1, 1);
  for (let i = 0; i < count && signs.length; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 64;
    const g = canvas.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ map }));
    m.userData = { canvas, g, noCull: true, sign: null };
    m.visible = false;
    scene.add(m);
    pool.push(m);
  }
}
export function updateSigns(x, z) {
  for (const s of signs) s.dist = Math.hypot(s.at[0] - x, s.at[2] - z);
  for (const m of pool) {
    const s = m.userData.sign;
    if (s && s.dist > SIGN_RANGE * 1.2) { s.mesh = null; m.userData.sign = null; m.visible = false; }
  }
  for (const s of signs) {
    if (s.mesh || s.dist > SIGN_RANGE) continue;
    let m = pool.find((q) => !q.userData.sign);
    if (!m) {
      m = pool.reduce((p, q) => (q.userData.sign.dist > p.userData.sign.dist ? q : p), pool[0]);
      if (!m || m.userData.sign.dist < s.dist + 15) continue;
      m.userData.sign.mesh = null;
    }
    m.userData.sign = s; s.mesh = m;
    drawSign(m, s);
  }
}

const FEATURES = {
  // a placed window: {at, width_m, bottom_m, top_m, shape: rect | arch | round, color, frame_color, frame_m, panes_x, panes_y}
  window(gb, F, s, f, base) {
    const c = F.span(f, num(f.at, 0, 1, 0.5), 1)[0], w = num(f.width_m, 0.3, 30, 1.5), y0 = base + num(f.bottom_m, 0, 120, 1), y1 = base + num(f.top_m, 0.3, 130, 3);
    const d = F.depth(c) + num(f.depth_m, 0, 6, 0), t = num(f.frame_m, 0, 1.5, 0.15), out = sub(F.world(0, 1, 0), F.world(0, 0, 0)), h = y1 - y0;
    const outline = (g) => {
      const a = w / 2 + g;
      if (f.shape === 'round') return Array.from({ length: 16 }, (_, i) => [a * Math.cos((i / 8) * Math.PI), y0 + h / 2 + (h / 2 + g) * Math.sin((i / 8) * Math.PI)]);
      const rise = f.shape === 'arch' ? Math.min(w / 2, h) : 0;
      if (!rise) return [[-a, y0 - g], [a, y0 - g], [a, y1 + g], [-a, y1 + g]];
      return [[-a, y0 - g], [a, y0 - g], ...Array.from({ length: 11 }, (_, i) => [a * Math.cos((i / 10) * Math.PI), y1 - rise + (rise + g) * Math.sin((i / 10) * Math.PI)])];
    };
    const draw = (all, z, col) => poly(gb, all.filter(([r, y], i) => !i || Math.hypot(r - all[i - 1][0], y - all[i - 1][1]) > 0.01).map(([r, y]) => F.world(c + r, d + z, y)), out, col);
    const frame = colour(f.frame_color, '#e8e6e0');
    if (t > 0) draw(outline(t), 0.1, frame);
    draw(outline(0), 0.16, colour(f.color, '#36424e'));
    const bar = num(f.bar_m, 0.02, 0.6, 0.08) / 2, rise = f.shape === 'arch' ? Math.min(w / 2, h) : f.shape === 'round' ? h / 2 : 0;
    const nx = Math.round(num(f.panes_x, 1, 12, 1)), ny = Math.round(num(f.panes_y, 1, 14, 1));
    for (let i = 1; i < nx; i++) {
      const r = -w / 2 + (w * i) / nx, k = rise * (1 - Math.sqrt(Math.max(0, 1 - (2 * r / w) ** 2)));
      draw([[r - bar, f.shape === 'round' ? y0 + k : y0], [r + bar, f.shape === 'round' ? y0 + k : y0], [r + bar, y1 - k], [r - bar, y1 - k]], 0.21, frame);
    }
    for (let i = 1; i < ny; i++) {
      const y = y0 + (h * i) / ny, v = f.shape === 'round' ? Math.abs(y - (y0 + y1) / 2) / (h / 2) : f.shape === 'arch' ? Math.max(0, (y - (y1 - rise)) / rise) : 0, a = (w / 2) * Math.sqrt(Math.max(0, 1 - v * v));
      draw([[-a, y - bar], [a, y - bar], [a, y + bar], [-a, y + bar]], 0.21, frame);
    }
  },
  // a stack of horizontal slats in front of the wall
  louvers(gb, F, s, f, base) {
    const [a, b] = F.span(f, num(f.from, 0, 1, 0), num(f.to, 0, 1, 1)), y0 = num(f.bottom_m, 0, 120, 3), y1 = num(f.top_m, 0, 120, 10), n = Math.round(num(f.count, 1, 60, 8));
    const d = F.depth((a + b) / 2) + num(f.depth_m, 0.02, 5, 0.4), h = num(f.slat_m, 0.03, 1, 0.14), col = colour(f.color, '#8a4030');
    for (let i = 0; i < n; i++) { const y = base + y0 + ((y1 - y0) * i) / Math.max(1, n - 1); box(gb, F, a, b, d - 0.12, d + 0.12, y, y + h, col); }
  },
  // merlons along the whole outline
  crenels(gb, F, s, f, base, top) {
    const w = num(f.width_m, 0.3, 5, 1), h = num(f.height_m, 0.2, 4, 0.9), t = num(f.depth_m, 0.2, 2, 0.5);
    for (const face of [0, 90, 180, 270].map((a) => a + (Math.abs(s.face % 90) < 1 ? 0 : s.face % 90))) {
      const G = new Front({ face }, F.ring), n = Math.max(1, Math.round((G.r1 - G.r0) / w / 2)), step = (G.r1 - G.r0 - w) / n;
      for (let i = 0; i <= n; i++) {
        const r = G.r0 + step * i, d = G.depth(r + w / 2) + 0.05;
        box(gb, G, r, r + w, d - t, d, top, top + h, wallColour(f.color, '#a08070'), f.material || 'stone');
      }
    }
  },
  // turned shape standing on the part's middle: profile [[radius, height above ground], ...]
  spire(gb, F, s, f, base) {
    const d = F.ring.map((p) => F.d(p)), c = F.span(f, num(f.at, 0, 1, 0.5), 1)[0];
    revolve(gb, F, c, (Math.min(...d) + Math.max(...d)) / 2, (f.profile || []).map(([r, y]) => [r, base + y]), colour(f.color, '#b0aa9c'), Math.round(num(f.sides, 3, 24, 8)));
  },
  // tapering pier against the wall: depth_m at the foot, top_depth_m at the top
  pier(gb, F, s, f, base) {
    const c = F.span(f, num(f.at, 0, 1, 0.5), 1)[0], w = num(f.width_m, 0.2, 10, 1) / 2, y0 = base + num(f.bottom_m, -2, 100, -1), y1 = base + num(f.top_m, 0.5, 120, 8);
    const d = F.depth(c) - 0.1, a = d + num(f.depth_m, 0.1, 12, 1), b = d + num(f.top_depth_m, 0.05, 12, num(f.depth_m, 0.1, 12, 1)), col = wallColour(f.color, '#a08070');
    const P = (r, e, y) => F.world(r, e, y), dir = (r, e, y) => { const q = sub(P(r, e, 0), P(0, 0, 0)); return [q[0], y, q[2]]; };
    const mat = f.material || 'stone', h = y1 - y0;
    poly(gb, [P(c - w, a, y0), P(c + w, a, y0), P(c + w, b, y1), P(c - w, b, y1)], dir(0, 1, 0), col, wallTex(mat, 2 * w, h));
    for (const k of [-1, 1]) poly(gb, [P(c + k * w, d, y0), P(c + k * w, a, y0), P(c + k * w, b, y1), P(c + k * w, d, y1)], dir(k, 0, 0), col, { ...wallTex(mat, a - d, h), uv: [[0, 2], [a - d, 2], [b - d, 2 + h], [0, 2 + h]] });
    poly(gb, [P(c - w, d, y1), P(c + w, d, y1), P(c + w, b, y1), P(c - w, b, y1)], [0, 1, 0], f.cap_color ? colour(f.cap_color) : col);
  },
  portico(gb, F, s, f, base) {
    const [c, w] = F.fit(F.span(f, num(f.at, 0, 1, 0.5), 1)[0], num(f.width_m, 2, 60, 8)), h = num(f.height_m, 2.5, 30, 6);
    const col = colour(f.color, '#d8d0c0'), dp = num(f.depth_m, 0.3, 8, 2.5), d0 = Math.max(F.depth(c), F.depth(c - w / 2 + 0.1), F.depth(c + w / 2 - 0.1));
    const n = Math.round(num(f.columns, 0, 12, 4)), d1 = d0 + dp, rad = Math.min(0.55, Math.max(0.16, h * 0.05)), ent = Math.min(1.4, h * 0.13);
    box(gb, F, c - w / 2, c + w / 2, d0, d1, base - 0.5, base + 0.35, col);
    box(gb, F, c - w / 2, c + w / 2, d0, d1, base + h - ent, base + h, col);
    for (let i = 0; i < n; i++) {
      const r = n > 1 ? c - w / 2 + rad * 1.5 + ((w - rad * 3) * i) / (n - 1) : c;
      revolve(gb, F, r, d1 - rad * 1.4, [[rad * 1.1, base + 0.3], [rad, base + h * 0.35], [rad * 0.85, base + h - ent]], col, 8);
    }
    if (f.pediment) gable(gb, F, c - w / 2 - 0.2, c + w / 2 + 0.2, d0, d1 + 0.2, base + h, base + h + w * 0.2, col, col);
  },
  gable(gb, F, s, f, base, top) {
    const [c, w] = F.fit(F.span(f, num(f.at, 0, 1, 0.5), 1)[0], num(f.width_m, 1.5, 60, 8)), h = num(f.height_m, 0.5, 20, 4), d = F.depth(c);
    const y = base + num(f.bottom_m, 0, 100, s.wallH);
    (f.shape === 'curved' ? segment : gable)(gb, F, c - w / 2, c + w / 2, d - Math.max(4, w * 0.6), d + 0.15, y, y + h, wallColour(f.color, '#a08070'), s.roof.col);
  },
  tower(gb, F, s, f, base, top) {
    const c = F.span(f, num(f.at, -0.2, 1.2, 0.5), 1)[0], w = num(f.width_m, 0.8, 40, 5), h = num(f.height_m, 0.5, 60, 8), ch = num(f.cap_height_m, 0, 30, w * 0.8);
    const dc = F.depth(Math.min(F.r1 - 0.1, Math.max(F.r0 + 0.1, c))) + 0.3 - num(f.back_m, -5, 80, 0) - w / 2;
    const col = wallColour(f.color, '#a08070'), cc = colour(f.cap_color, '#6f7378');
    const y1 = top + h, y0 = num(f.back_m, -5, 80, 0) < 1 ? base - 1 : top - 1;
    if (f.round) revolve(gb, F, c, dc, [[w / 2, y0], [w / 2, y1], [0, y1]], col, 14);
    else box(gb, F, c - w / 2, c + w / 2, dc - w / 2, dc + w / 2, y0, y1, col, f.material || 'stucco');
    if (f.cap === 'dome') {
      const pts = Array.from({ length: 7 }, (_, i) => [(w / 2) * 1.02 * Math.cos((i / 6) * Math.PI / 2), y1 + ch * Math.sin((i / 6) * Math.PI / 2)]);
      revolve(gb, F, c, dc, pts, cc, 16);
    } else if (f.cap === 'pyramid' && f.round) {
      revolve(gb, F, c, dc, [[w * 0.56, y1], [0, y1 + ch]], cc, 14);
    } else if (f.cap === 'pyramid') {
      const k = w * 0.56, q = [[-k, -k], [k, -k], [k, k], [-k, k]].map(([a, b]) => F.world(c + a, dc + b, y1)), ap = F.world(c, dc, y1 + ch);
      q.forEach((p, i) => { const e = q[(i + 1) % 4]; poly(gb, [p, e, ap], [p[0] + e[0] - 2 * ap[0], 1, p[2] + e[2] - 2 * ap[2]], cc); });
    }
  },
  panel(gb, F, s, f, base) {
    const y0 = num(f.bottom_m, 0, 120, 0), y1 = num(f.top_m, 0, 120, 3), out = num(f.depth_m, 0.06, 4, 0.12);
    if (y1 - y0 < 0.1) return;
    const col = f.material === 'glass' ? colour(f.color, '#8fa3ad') : wallColour(f.color, '#888888');
    const free = f.loose ? [-1, 2] : [0, 1], ends = F.span(f, num(f.from, ...free, 0), num(f.to, ...free, 1));
    const whole = f.loose && F.front(...ends) < F.depth((ends[0] + ends[1]) / 2) + 1.2;
    for (const [a, b] of whole ? [ends] : F.pieces(...ends)) {
      const d = whole ? F.front(a, b) : F.depth((a + b) / 2);
      if (f.round) bow(gb, F, a, b, d, Math.max(0.6, out), base + y0, base + y1, col, f.material);
      else box(gb, F, a, b, d - 0.2, d + out, base + y0, base + y1, col, f.material);
    }
  },
  // barrel vault over a rectangle behind the front
  vault(gb, F, s, f, base) {
    const a = F.u(num(f.from, 0, 1, 0.03)), b = F.u(num(f.to, 0, 1, 0.97)), deep = Math.max(...F.ring.map((q) => F.d(q))) - Math.min(...F.ring.map((q) => F.d(q)));
    const d1 = F.depth((a + b) / 2) - num(f.inset_m, 0, 60, 2), d0 = d1 - num(f.depth_m, 3, 200, deep * 0.9);
    const y0 = base + num(f.spring_m, 0, 100, s.wallH), y1 = base + num(f.top_m, 2, 120, s.wallH + 8);
    const roof = wallColour(f.color, '#b9bcbe'), end = wallColour(f.end_color, '#8a6a5a'), N = 18;
    if (b - a < 2 || y1 - y0 < 0.5) return;
    const across = f.ridge === 'front_to_back';  // the ridge runs away from the viewer
    const at = (t, k) => {
      const y = y0 + (y1 - y0) * (1 - Math.abs(2 * t - 1) ** 2.2) ** 0.75;
      return across ? F.world(a + (b - a) * t, k ? d1 : d0, y) : F.world(k ? b : a, d0 + (d1 - d0) * t, y);
    };
    const mid = (k) => { const m = at(0.5, k); return [m[0], y0, m[2]]; };
    const ctr = [(mid(0)[0] + mid(1)[0]) / 2, y0 - 5, (mid(0)[2] + mid(1)[2]) / 2];
    for (let i = 0; i < N; i++) {
      const q = [at(i / N, 0), at((i + 1) / N, 0), at((i + 1) / N, 1), at(i / N, 1)];
      const c0 = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2, (q[0][2] + q[2][2]) / 2];
      poly(gb, q, sub(c0, ctr), roof);
    }
    // end walls, from the ground up where they stand clear of the building
    for (const k of [0, 1]) {
      const out = sub(mid(k), mid(1 - k));
      for (let i = 0; i < N; i++) {
        const u = at(i / N, k), v = at((i + 1) / N, k);
        poly(gb, [[u[0], y0, u[2]], [v[0], y0, v[2]], v, u], out, end);
      }
    }
  },
  dormers(gb, F, s, f, base, top) {
    const n = Math.round(num(f.count, 1, 14, 3)), w = num(f.width_m, 0.8, 5, 1.6), col = colour(f.color, '#e0dcd0');
    for (let i = 0; i < n; i++) {
      const r = F.u((i + 0.5) / n), d = F.depth(r) - 0.7, y = top + 0.4, h = w * 0.95;
      box(gb, F, r - w / 2, r + w / 2, d - 3, d, y, y + h, col);
      gable(gb, F, r - w / 2 - 0.15, r + w / 2 + 0.15, d - 3, d + 0.15, y + h, y + h + w * 0.35, col, s.roof.col);
      const P = (a, b) => F.world(r + a, d + 0.03, b);
      poly(gb, [P(-w * 0.32, y + 0.2), P(w * 0.32, y + 0.2), P(w * 0.32, y + h - 0.12), P(-w * 0.32, y + h - 0.12)], sub(F.world(0, 1, 0), F.world(0, 0, 0)), new THREE.Color('#39434d'));
    }
  },
  chimney(gb, F, s, f, base, top) {
    const c = F.span(f, num(f.at, 0, 1, 0.5), 1)[0], w = num(f.width_m, 0.6, 5, 1.4), d = F.depth(c) - num(f.back_m, 1, 60, 4);
    box(gb, F, c - w / 2, c + w / 2, d - w / 2, d + w / 2, top - 1, top + num(f.height_m, 0.5, 25, 4), wallColour(f.color, '#8a5040'), f.material || 'brick');
  },
  awning(gb, F, s, f, base) {
    const y = base + num(f.bottom_m, 1.8, 20, 2.6);
    const h = num(f.height_m, 0.4, 3, 1), o = num(f.depth_m, 0.3, 4, 1.1), col = colour(f.color, '#882222');
    const up = sub(F.world(0, 1, 1), F.world(0, 0, 0));
    for (const [a, b] of F.pieces(...F.span(f, num(f.from, 0, 1, 0), num(f.to, 0, 1, 1)))) {
      const d = F.depth((a + b) / 2);
      for (const k of [1, -1]) poly(gb, [F.world(a, d + o, y), F.world(b, d + o, y), F.world(b, d, y + h), F.world(a, d, y + h)], up.map((v) => k * v), col);
    }
  },
  canopy(gb, F, s, f, base) {
    const y = base + num(f.bottom_m, 2, 60, 3);
    const free = f.loose ? [-1, 2] : [0, 1];
    for (const [a, b] of F.pieces(...F.span(f, num(f.from, ...free, 0.3), num(f.to, ...free, 0.7)))) box(gb, F, a, b, F.depth((a + b) / 2) - 0.1, F.depth((a + b) / 2) + num(f.depth_m, 0.3, 6, 1.5), y, y + num(f.height_m, 0.1, 3, 0.35), colour(f.color, '#777777'));
  },
  sign(gb, F, s, f, base) {
    const [c, w] = F.fit(F.span(f, num(f.at, 0, 1, 0.5), 1)[0], num(f.width_m, 0.5, 40, 4)), h = num(f.height_m, 0.2, 8, 0.8), y = base + num(f.bottom_m, 0.5, 100, 3);
    const d = F.depth(c) + num(f.depth_m, 0.1, 4, 0.2);
    const bg = colour(f.background, '#222222'), fg = colour(f.color, '#ffffff');
    box(gb, F, c - w / 2, c + w / 2, d - 0.3, d, y, y + h, bg);
    signs.push({ at: F.world(c, d + 0.04, y + h / 2), yaw: Math.atan2(F.f[0], -F.f[1]), w, h,
      text: String(f.text || '').slice(0, 40), bg: `#${bg.getHexString()}`, fg: `#${fg.getHexString()}` });
  },
};

// a panel given by its middle and width
function atWidth(gb, F, spec, f, at, base, top) {
  const [a, b] = F.span(f, 0, 1), k = num(f.width_m, 0.1, 60, 2) / (b - a) / 2;
  FEATURES.panel(gb, F, spec, { ...f, from: at - k, to: at + k }, base, top);
}

// Things around the entrance are centred on it; returns the feature and how far it stands out there.
function roundDoor(F, spec, f, up) {
  const e = spec.door;
  if (!e || f.face !== undefined || f.repeat > 1) return [f, 0];
  const r = F.span(e, e.at, 1)[0], [s0, s1] = F.span(f, 0, 1);
  if (f.type === 'portico') {
    const c = F.span(f, num(f.at, 0, 1, 0.5), 1)[0];
    return [Math.abs(c - r) < num(f.width_m, 2, 60, 8) / 2 ? { ...f, at: (r - s0) / (s1 - s0), height_m: num(f.height_m, 2.5, 30, 6) + up } : f, 0];
  }
  if (f.type === 'tower') {
    const c = F.span(f, num(f.at, -0.2, 1.2, 0.5), 1)[0];
    return [f, Math.abs(c - r) < num(f.width_m, 0.8, 40, 5) / 2 && Math.abs(num(f.back_m, -5, 80, 0)) < 1 ? 0.3 - num(f.back_m, -5, 80, 0) : 0];
  }
  if (!['panel', 'canopy', 'awning'].includes(f.type) || f.at !== undefined) return [f, 0];
  const [a, b] = F.span(f, num(f.from, 0, 1, f.type === 'canopy' ? 0.3 : 0), num(f.to, 0, 1, f.type === 'canopy' ? 0.7 : 1));
  if (r < a || r > b) return [f, 0];
  const low = f.type === 'panel' && num(f.bottom_m, 0, 120, 0) < e.h * 0.6 && f.material !== 'glass';
  if (b - a > Math.max(3.2 * e.w, 9)) return [f, low ? num(f.depth_m, 0.06, 4, 0.12) : 0];
  const ahead = F.front(r - (b - a) / 2, r + (b - a) / 2) - F.depth(r), k = (r - (a + b) / 2) / (s1 - s0), w = (b - a) / (s1 - s0), m = (a + b) / 2;
  // it may run past the end of its section by as much as centring takes
  return [{ ...f, from: (m - s0) / (s1 - s0) - w / 2 + k, to: (m - s0) / (s1 - s0) + w / 2 + k, loose: 1, ...(f.type === 'panel' ? {} : { bottom_m: num(f.bottom_m, 1.8, 60, 3) + up }) }, low ? num(f.depth_m, 0.06, 4, 0.12) + (ahead < 1.2 ? Math.max(0, ahead) : 0) : 0];
}

// The wall shader draws plain doors. This draws one that has a surround or steps, that something
// covers, or whose ground lies above the foot of the walls.
function entrance(gb, F, spec, base, out, up, head) {
  const e = { ...spec.door }, r = F.span(e, e.at, 1)[0], g = e.frame, half = (g ? Math.max(e.w + 0.7, num(g.width_m, 1, 24, e.w + 2)) : e.w) / 2, rise = e.steps * 0.16;
  const d = F.depth(r), ahead = F.front(r - half, r + half) - d;
  // a tall doorway needs something around it; on a bare wall it belongs to the ground floor
  if (!g && out <= 0) e.h = Math.min(e.h, Math.max(2.4, (spec.storeys[0].y1 - spec.storeys[0].y0) * spec.wallH * 1.1 - rise));
  e.h = Math.min(e.h, head);
  if (!g && !rise && out <= 0 && up < 0.25) return;
  const [s0, s1] = F.span(e, 0, 1), at = (r - s0) / (s1 - s0), y = base + up, sill = y + rise;
  const box1 = (w, y0, y1, a, b, col, mat) => box(gb, F, r - w / 2, r + w / 2, d + a, d + b, y0, y1, col, mat);
  let z = Math.max(out, 0, ahead < 1.2 ? ahead : 0);
  if (g) {
    const w = Math.max(e.w + 0.7, num(g.width_m, 1, 24, e.w + 2)), h = Math.max(e.h + 0.35, num(g.height_m, 2, 24, e.h + 1.2)), t = num(g.depth_m, 0.1, 2.5, 0.35), col = wallColour(g.color, '#d8ccb4');
    box1(w, y - 0.5, sill + h, -0.2, z + t, col, g.material || 'stone');
    box1(w + 0.5, sill + h, sill + h + 0.28, -0.2, z + t + 0.22, col);
    z += t;
  }
  for (let i = 0; i < e.steps; i++) box1(e.w + 1.4, y - 0.5, sill - i * 0.16, 0, z + 0.9 + i * 0.32, STEP);
  const door = e.slab ? { color: e.hex || '#4a3426', panes_x: e.w > 1.5 ? 2 : 1, panes_y: 1 } : { color: '#43566a', panes_x: Math.max(2, Math.round(e.w / 1.1)), panes_y: 2 };
  FEATURES.window(gb, F, spec, { ...door, section: e.section, at, width_m: e.w, bottom_m: sill - base + 0.02, top_m: sill - base + e.h, depth_m: z, shape: e.arch ? 'arch' : 'rect',
    frame_m: g ? 0.1 : 0.16, frame_color: e.slab ? `#${spec.trim.getHexString()}` : e.hex || `#${spec.frame.getHexString()}`, bar_m: 0.09 }, base);
}
const STEP = new THREE.Color('#b5aea1');

// `solid` takes the place of gb for shapes large enough to stop a rider or be ridden on
export function addFeatures(gb, F, spec, base, top, ground, solid = gb) {
  const faces = {};
  let cover = 0, up = 0, head = 99;
  if (spec.door && ground) {
    const r = F.span(spec.door, spec.door.at, 1)[0], p = F.world(r, F.depth(r) + 1, 0);
    up = Math.min(Math.max(0, ground(p[0], p[2]) - base), spec.wallH * 0.3);
  }
  for (const given of spec.features) {
    if (!given || !FEATURES[given.type]) continue;
    const [f, out] = roundDoor(F, spec, given, up);
    cover = Math.max(cover, out);
    // the door fits under its porch
    if (f !== given && f.type === 'portico') head = f.height_m - up - Math.min(1.4, f.height_m * 0.13) - 0.2;
    // `face`, a compass bearing, puts a feature on another side than the front
    const G = Number.isFinite(f.face) ? (faces[f.face] ||= new Front({ face: f.face }, F.ring)) : F;
    const n = Math.round(num(f.repeat, 1, 40, 1));
    if (n < 2 && f.at !== undefined && f.type === 'panel') { atWidth(gb, G, spec, f, f.at, base, top); continue; }
    if (n < 2) { FEATURES[f.type](f.type === 'vault' ? solid : gb, G, spec, f, base, top); continue; }
    // evenly spaced between `from` and `to`
    const a = num(f.from, 0, 1, 0), b = num(f.to, 0, 1, 1);
    for (let i = 0; i < n; i++) {
      const at = a + ((b - a) * (i + 0.5)) / n;
      if (f.type === 'panel') atWidth(gb, G, spec, f, at, base, top); else FEATURES[f.type](gb, G, spec, { ...f, at }, base, top);
    }
  }
  if (spec.door) entrance(gb, F, spec, base, cover, up, head);
}
