"""Find grade-separated crossings and write the bridge decks the game draws and rides on.

Usage: build_bridges.py BRIDGES.json MAP.json DECK17.npz OUT.json

BRIDGES.json is the Overpass answer for tools/bridges.overpass (kept in
/large/resources/facades_uc/osm_bridges). DECK17.npz holds the LiDAR bridge-deck points
(ASPRS class 17, x/y/z in map metres); write it with ``--deck17`` from the raw EPT tiles
in /large/resources/lidar_uc_2019/ept (needs laspy + lazrs):

    build_bridges.py --deck17 EPT_DIR DECK17.npz

A deck is kept when a map road, path or railway passes underneath it with headroom.
Bridges over water only are left to the terrain (it keeps roads level over creeks).

Output (compact JSON, decimetres like map.json):
    {"decks": [{"o": [x, y, ...] convex outline, counter-clockwise,
                "e": [i, ...] outline edges (vertex i to i+1) where the upper way runs on,
                "a": axis angle (rad, atan2 of north, east), "k": "rail" | "road" | "foot",
                "z": [z0, zx, zy] deck top = z0 + zx * (x - cx) + zy * (y - cy) (m, LiDAR),
                "c": [cx, cy], "g": [[x, y, ground z], ...] LiDAR ground at the ends,
                "t": slab thickness (dm), "q": [[x, y], ...] pier positions (dm),
                "n": label of what crosses what}]}
The game adds gy() - ground z (mean over "g") to the deck heights, so decks meet the
terrain at their ends whatever datum the terrain uses.
"""

import json
import math
import sys

import numpy as np
from scipy.spatial import ConvexHull, cKDTree

LAT0, LON0 = 40.107, -88.226
MX, MY = 111320.0 * math.cos(math.radians(LAT0)), 110574.0
UPPER_DEG = 30          # a way within this angle of the deck axis runs on the deck
HEADROOM = 2.5          # a way passing below with less clearance is not grade-separated
LIDAR = "/large/resources/lidar_uc_2019/points.npz"


def deck17(ept_dir, out):
    """Extract ASPRS class 17 (bridge deck) points from EPT tiles into map metres."""
    import glob

    import laspy

    r_earth = 6378137.0
    xs, ys, zs = [], [], []
    for f in sorted(glob.glob(f"{ept_dir}/*.laz")):
        las = laspy.read(f)
        k = np.asarray(las.classification) == 17
        xs.append(np.asarray(las.x)[k])
        ys.append(np.asarray(las.y)[k])
        zs.append(np.asarray(las.z)[k])
    mx, my = np.concatenate(xs), np.concatenate(ys)
    lon = np.degrees(mx / r_earth)
    lat = np.degrees(2 * np.arctan(np.exp(my / r_earth)) - math.pi / 2)
    np.savez_compressed(out, x=((lon - LON0) * MX).astype(np.float32),
                        y=((lat - LAT0) * MY).astype(np.float32),
                        z=np.concatenate(zs).astype(np.float32))
    print(len(mx), "deck points")


def footprints(path):
    """Deck outlines (metres, counter-clockwise) and end-edge flags from OUT.json."""
    out = []
    for d in json.load(open(path))["decks"]:
        poly = np.array(d["o"], float).reshape(-1, 2) / 10
        end = np.zeros(len(poly), bool)
        end[d["e"]] = True
        out.append((poly, end))
    return out


def carve(dem, x0, y0, cell, path, seat=3.0):
    """Ground under each deck for the way passing below it.

    The LiDAR has no ground returns under a deck, and a smooth fill there joins the
    embankments into a hump across the lower road. Instead, each cell under a deck takes
    the ground found just beyond the deck's sides, interpolated straight across in the
    direction of its ends (the direction of the way below), so the cut runs through.
    A band (seat) inside each end takes the ground just beyond that end, so the deck rests
    on ground level with the approach.

    Args:
        dem: height raster, rows north (y) and columns east (x); edited in place.
        x0, y0: map coordinates of dem[0, 0].
        cell: raster spacing in metres.
        path: bridges JSON written by this script.
        seat: width of the band inside each deck end raised to the approach (m).
    Returns:
        Number of raster cells changed.
    """
    from scipy import ndimage

    ny, nx = dem.shape
    orig = dem.copy()
    changed = 0
    for poly, end in footprints(path):
        e = np.flatnonzero(end)[0]
        across = poly[(e + 1) % len(poly)] - poly[e]
        across /= np.hypot(*across)
        lo = np.floor((poly.min(0) - (x0, y0)) / cell).astype(int)
        hi = np.ceil((poly.max(0) - (x0, y0)) / cell).astype(int)
        lo, hi = np.maximum(lo, 0), np.minimum(hi, (nx - 1, ny - 1))
        jj, ii = np.mgrid[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        p = np.c_[(x0 + ii * cell).ravel(), (y0 + jj * cell).ravel()]
        a, b = poly, np.roll(poly, -1, axis=0)
        ed = b - a
        n = np.c_[ed[:, 1], -ed[:, 0]] / np.hypot(*ed.T)[:, None]   # outward normals
        num = (a * n).sum(1)[None] - p @ n.T                  # distance inside each edge
        inner = (num >= -0.5 * cell).all(1)
        # seats: the ground found just beyond the nearest end, carried in to the deck end
        for k in np.flatnonzero(end):
            band = inner & (num[:, k] < seat) & (num[:, k] <= num[:, end].min(1))
            q = p[band] + (num[band, k] + 3.0)[:, None] * n[k]
            dem[jj.ravel()[band], ii.ravel()[band]] = ndimage.map_coordinates(
                orig, [(q[:, 1] - y0) / cell, (q[:, 0] - x0) / cell], order=1, mode="nearest")
            changed += int(band.sum())
        sel = inner & (num[:, end] >= seat).all(1)
        if not sel.any():
            continue
        p, num = p[sel], num[sel]
        # where the line through p along `across` leaves the outline, both ways
        den = (n @ across)[None].repeat(len(p), 0)
        with np.errstate(divide="ignore", invalid="ignore"):
            t = num / den
        t_hi = np.where(den > 1e-9, t, np.inf).min(1)
        t_lo = np.where(den < -1e-9, t, -np.inf).max(1)
        qa = p + (t_lo - 2.5)[:, None] * across
        qb = p + (t_hi + 2.5)[:, None] * across
        za, zb = (ndimage.map_coordinates(orig, [(q[:, 1] - y0) / cell, (q[:, 0] - x0) / cell],
                                          order=1, mode="nearest") for q in (qa, qb))
        f = (-t_lo + 2.5) / (t_hi - t_lo + 5.0)
        dem[jj.ravel()[sel], ii.ravel()[sel]] = za + (zb - za) * f
        changed += int(sel.sum())
    return changed


def local(geom):
    return np.array([((g["lon"] - LON0) * MX, (g["lat"] - LAT0) * MY) for g in geom])


def inside(poly, pts, pad=0.0):
    """True for points inside a counter-clockwise convex polygon grown by pad metres."""
    a, b = poly, np.roll(poly, -1, axis=0)
    e = b - a
    n = np.c_[e[:, 1], -e[:, 0]] / np.hypot(*e.T)[:, None]   # outward normals
    d = pts[:, None, :] - a[None]
    return ((d * n[None]).sum(-1) <= pad).all(1)


def seg_hit(p0, p1, q0, q1):
    """Parameter along p0-p1 where it crosses q0-q1, or None."""
    d0, d1 = p1 - p0, q1 - q0
    den = d0[0] * d1[1] - d0[1] * d1[0]
    if abs(den) < 1e-9:
        return None
    w = q0 - p0
    t = (w[0] * d1[1] - w[1] * d1[0]) / den
    u = (w[0] * d0[1] - w[1] * d0[0]) / den
    return t if 0 <= t <= 1 and 0 <= u <= 1 else None


def hull(pts):
    h = pts[ConvexHull(pts).vertices]
    keep = []
    for i in range(len(h)):     # drop nearly collinear vertices
        a, b, c = h[i - 1], h[i], h[(i + 1) % len(h)]
        u, v = b - a, c - b
        if abs(u[0] * v[1] - u[1] * v[0]) > 0.02 * np.hypot(*u) * np.hypot(*v):
            keep.append(b)
    return np.array(keep)


def buffer_way(p, w):
    """Outline of a way of width w: its convex hull grown sideways by w / 2."""
    d = p[-1] - p[0]
    n = np.array([-d[1], d[0]]) / np.hypot(*d) * w / 2
    return hull(np.r_[p + n, p - n])


def main(bridges_path, map_path, deck_path, out_path):
    osm = json.load(open(bridges_path))["elements"]
    m = json.load(open(map_path))
    lines = []      # (kind, class, width, points)
    for r in m["roads"]:
        lines.append(("road", r["c"], r["w"] / 10, np.array(r["p"], float).reshape(-1, 2) / 10,
                      r.get("n", "")))
    for p in m["rails"]:
        lines.append(("rail", "", 2.6, np.array(p, float).reshape(-1, 2) / 10, "railway"))
    for p in m["waterways"]:
        lines.append(("water", "", 3.2, np.array(p, float).reshape(-1, 2) / 10, "creek"))

    sa = np.concatenate([ln[3][:-1] for ln in lines])
    sb = np.concatenate([ln[3][1:] for ln in lines])
    sline = np.concatenate([np.full(len(ln[3]) - 1, i) for i, ln in enumerate(lines)])

    d17 = np.load(deck_path)
    dx, dy, dz = d17["x"], d17["y"], d17["z"]
    dtree = cKDTree(np.c_[dx, dy])
    g = np.load(LIDAR)
    gm = g["c"] == 2
    gxy, gz = np.c_[g["x"][gm], g["y"][gm]], g["z"][gm]
    gtree = cKDTree(gxy)

    ways = [e for e in osm if "geometry" in e and e["tags"].get("bridge")
            and ("highway" in e["tags"] or "railway" in e["tags"])]
    polys = [e for e in osm if e["tags"].get("man_made") == "bridge"]
    groups = []
    used = set()
    for e in polys:
        poly = hull(local(e["geometry"]))
        mine = [w for w in ways if inside(poly, local(w["geometry"]).mean(0)[None], 1.0)[0]]
        used.update(w["id"] for w in mine)
        if mine:
            groups.append((poly, mine))
    for w in ways:
        if w["id"] in used:
            continue
        p = local(w["geometry"])
        width = 5.0 if "railway" in w["tags"] else (3.0 if w["tags"]["highway"] in (
            "footway", "path", "cycleway", "steps", "pedestrian") else 9.0)
        groups.append((buffer_way(p, width), [w]))

    def make(poly, mine, quiet=False):
        """Deck record for an outline and the OSM ways it carries, or None."""
        # axis: length-weighted direction of the ways carried
        acc = np.zeros(2)
        for w in mine:
            p = local(w["geometry"])
            v = p[-1] - p[0]
            acc += v if v @ acc >= 0 else -v
        ax = acc / np.hypot(*acc)
        ctr = poly.mean(0)
        upper, lower = [], []
        lo, hi = poly.min(0) - 1, poly.max(0) + 1
        near = np.where((np.minimum(sa, sb) < hi).all(1) & (np.maximum(sa, sb) > lo).all(1))[0]
        for s in near:
            (kind, cls, width, _, name), a, b = lines[sline[s]], sa[s], sb[s]
            hits = [t for t in (seg_hit(a, b, q0, q1) for q0, q1 in
                                zip(poly, np.roll(poly, -1, 0))) if t is not None]
            ins = inside(poly, np.array([a, b]))
            if not hits and not ins.any():
                continue
            v = b - a
            ang = math.degrees(math.acos(min(1, abs(v @ ax) / max(1e-9, np.hypot(*v)))))
            (upper if ang < UPPER_DEG else lower).append((kind, cls, width, a, b, name))
        # end edges: crossed by the upper ways; ground just beyond them
        ends, refs = [], []
        for i in range(len(poly)):
            q0, q1 = poly[i], poly[(i + 1) % len(poly)]
            if any(seg_hit(u[3], u[4], q0, q1) is not None for u in upper if u[0] != "water"):
                ends.append(i)
                mid = (q0 + q1) / 2
                out = mid + np.sign((mid - ctr) @ ax) * ax * 2.0
                dd, j = gtree.query(out, k=8)
                refs.append([*out, float(np.median(gz[j]))])
        sel = inside(poly, np.c_[dx, dy], 1.0)
        n17 = int(sel.sum())
        if n17 >= 5:
            # robust plane through the deck points
            px, py, pz = dx[sel] - ctr[0], dy[sel] - ctr[1], dz[sel]
            keep = np.ones(n17, bool)
            for _ in range(3):
                A = np.c_[np.ones(keep.sum()), px[keep], py[keep]]
                coef = np.linalg.lstsq(A, pz[keep], rcond=None)[0]
                res = pz - (coef[0] + coef[1] * px + coef[2] * py)
                keep = np.abs(res) < max(0.25, 2.5 * np.median(np.abs(res)))
        elif len(refs) >= 2:
            # no deck returns: level with the ground at the ends, sloping along the axis
            (x0, y0, z0), (x1, y1, z1) = refs[0], refs[1]
            dd = (np.array([x1 - x0, y1 - y0]))
            grad = (z1 - z0) / (dd @ dd) * dd
            zc = z0 + grad @ (ctr - np.array([x0, y0]))
            coef = np.array([zc, grad[0], grad[1]])
        else:
            return None
        top = lambda q: coef[0] + coef[1] * (q[..., 0] - ctr[0]) + coef[2] * (q[..., 1] - ctr[1])
        # lower ways below with headroom
        under = []
        for kind, cls, width, a, b, name in lower:
            mid = (a + b) / 2
            for t in np.linspace(0, 1, 9):
                q = a + (b - a) * t
                if inside(poly, q[None])[0]:
                    mid = q
                    break
            dd, j = gtree.query(mid, k=12)
            clear = float(top(mid) - np.min(gz[j]))
            under.append((kind, cls, name, clear))
        dry = [u for u in under if u[0] != "water" and u[3] > HEADROOM]
        up_kinds = {u[0] for u in upper if u[0] != "water"}
        tags = [w["tags"] for w in mine]
        kind = "rail" if any("railway" in t for t in tags) else (
            "road" if any(t.get("highway") not in ("footway", "path", "cycleway", "steps",
                                                    "pedestrian") for t in tags) else "foot")
        label = "%s over %s" % (
            kind, ", ".join(sorted({(n or c or k) for k, c, n, _ in dry})) or "-")
        if not quiet:
                print("%-5s %-50s at %6.0f,%6.0f  deck %.1f n17 %4d  ends %d  under %s" % (
                "KEEP" if dry and len(ends) >= 2 else "skip", label[:50], ctr[0], ctr[1],
                coef[0], n17, len(ends),
                sorted({(k, n or c, round(cl, 1)) for k, c, n, cl in under})))
        if not dry or len(ends) < 2:
            return None
        span = max(abs((q - ctr) @ ax) for q in poly) * 2
        piers = []
        if span > 24:
            # one row of piers across the middle, clear of every lower way
            side = np.array([-ax[1], ax[0]])
            wide = max(abs((q - ctr) @ side) for q in poly)
            for s in np.linspace(-span / 2 + 6, span / 2 - 6, 15):
                u = np.linspace(-wide, wide, 81)
                chord = u[inside(poly, ctr + ax * s + u[:, None] * side, -1.0)]
                if len(chord) < 2:
                    continue
                row = [ctr + ax * s + side * f for f in (chord[0], chord.mean(), chord[-1])]
                ok = True
                for _, _, width, a, b, _ in lower:
                    for q in row:
                        t = np.clip((q - a) @ (b - a) / max(1e-9, (b - a) @ (b - a)), 0, 1)
                        if np.hypot(*(a + (b - a) * t - q)) < width / 2 + 1.5:
                            ok = False
                if ok and all(inside(poly, np.array(row), -0.5)):
                    piers = [[round(q[0] * 10), round(q[1] * 10)] for q in row]
                    break
        return {
            "o": [round(v * 10) for v in poly.ravel()], "e": ends,
            "a": round(math.atan2(ax[1], ax[0]), 4), "k": kind,
            "c": [round(ctr[0] * 10), round(ctr[1] * 10)],
            "z": [round(float(coef[0]), 2), round(float(coef[1]), 4), round(float(coef[2]), 4)],
            "g": [[round(r[0] * 10), round(r[1] * 10), round(r[2], 2)] for r in refs],
            "t": 12 if kind == "rail" else 8, "q": piers, "n": label}

    made = [(poly, mine, make(poly, mine)) for poly, mine in groups]
    made = [m for m in made if m[2]]
    # neighbouring decks of one viaduct (open ground between them) become one deck
    joined = True
    while joined:
        joined = False
        for i in range(len(made)):
            for j in range(i + 1, len(made)):
                (pi, wi, di), (pj, wj, dj) = made[i], made[j]
                ci, cj = np.array(di["c"]) / 10, np.array(dj["c"]) / 10
                turn = abs(math.sin(di["a"] - dj["a"]))
                gap = min(np.hypot(*(pi[:, None] - pj[None]).reshape(-1, 2).T))
                if di["k"] != dj["k"] or turn > 0.25 or gap > 15:
                    continue
                t = np.linspace(0, 1, 40)[:, None]
                q = ci + t * (cj - ci)
                q = q[~inside(pi, q) & ~inside(pj, q)]
                low = min(di["z"][0], dj["z"][0]) - 2
                carried = len(q) == 0 or (dtree.query(q)[0] < 2).mean() > 0.5
                if not carried and np.median(gz[gtree.query(q, k=4)[1]]) > low:
                    continue
                poly = hull(np.r_[pi, pj])
                d = make(poly, wi + wj, quiet=True)
                if d:
                    print("join", di["n"], "+", dj["n"], "->", d["n"])
                    made[i] = (poly, wi + wj, d)
                    del made[j]
                    joined = True
                    break
            if joined:
                break
    decks = [m[2] for m in made]

    with open(out_path, "w") as f:
        json.dump({"decks": decks}, f, separators=(",", ":"))
    print(len(decks), "decks,", len(open(out_path).read()), "bytes")


if __name__ == "__main__":
    if sys.argv[1] == "--deck17":
        deck17(sys.argv[2], sys.argv[3])
    else:
        main(*sys.argv[1:5])
