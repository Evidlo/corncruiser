// Roof surfaces that riders can land on. A roof record is made by buildBuildings in game.js:
// { outer, holes, x0, x1, z0, z1, bottom, eave, top, ob, hip, inset, over, shut }
//   bottom, eave, top   heights of the walls' foot, the walls' top and the roof's highest part
//   ob, hip             fitted rectangle of a gabled or hipped roof
//   inset               width of a sloped skirt around a flat top
//   shut                what is drawn on top doesn't match the outline: nobody gets up there
// World coordinates as in game.js: x east, z south.

/** Width of the skirt that a design's sloped roof has around its flat top (slopedRoof in custom.js). */
export function skirtWidth(ring, roof) {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y);
  const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return Math.min(roof.inset ?? roof.h * 1.1, span * (roof.inset ? 0.48 : 0.22));
}

/** Height of roof r at (x, z), taken to be within its outline. */
export function roofY(r, x, z) {
  if (r.shut) return Infinity;
  if (r.ob) {
    const [cx, cy, ux, uy, L, W] = r.ob, dx = x - cx, dy = -z - cy, rise = r.top - r.eave;
    const l = Math.abs(dx * ux + dy * uy), w = Math.abs(dy * ux - dx * uy);
    const low = r.eave - r.over * Math.min(1, rise / Math.max(W, 0.5));
    let k = 1 - w / (W + r.over);
    if (r.hip) {
      const ridge = Math.max(L - W, 0);
      k = Math.min(k, 1 - (l - ridge) / (L + r.over - ridge));
    }
    return low + (r.top - low) * Math.max(0, k);
  }
  if (!r.inset) return r.top;
  let d = r.inset;
  for (let i = 0, j = r.outer.length - 1; i < r.outer.length; j = i++) {
    const a = r.outer[j], b = r.outer[i], ex = b.x - a.x, ey = b.y - a.y, px = x - a.x, py = -z - a.y;
    const t = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(px - t * ex, py - t * ey));
  }
  return r.eave + (r.top - r.eave) * (d / r.inset);
}
