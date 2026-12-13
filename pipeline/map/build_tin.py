"""Ground surface as a triangulated irregular network (TIN) from the LiDAR ground returns.

Usage: build_tin.py MAP.json POINTS.npz [OUT.bin]

Run last in the map pipeline (after fix_overlaps.py and build_bridges.py). Rasterises
the ground returns, fills holes (buildings, gaps, outside the survey) with a smooth
membrane, refills the construction pits listed in fix_pits.py, levels roads and rails
across mapped waterways (the LiDAR ground under a bridge is the creek bed) except on the
decks in bridges.json, cuts the ground under those decks through for the way below
(build_bridges.carve), then triangulates the raster with Delatin to MAX_ERROR. Writes
OUT.bin (default: terrain.bin next to MAP.json) and
OUT.bin.gz, and replaces the height grid in MAP.json with the TIN's extent.

terrain.bin, little-endian, as read by loadTerrain() in game.js:
    header  12 x uint32: magic "TIN1", nv, nt, then float32 x0, y0, cell, zscale, zmin,
            then byte lengths of the four varint streams
    streams unsigned LEB128 varints, zigzag where signed:
        X, Y  vertex raster coordinates, zigzag deltas, vertices in Hilbert order
        Z     vertex heights in zscale steps above zmin, zigzag deltas
        T     triangles (a, b, c), counter-clockwise seen from above, a the lowest index,
              in runs around a that share an edge: (a, v0, v1), (a, v1, v2), ...; per run
              a minus the previous run's a, the number of triangles minus 1, then
              v - a - 1 for v0, v1, ... (runs sorted by a)
Vertex k sits at (x0 + X * cell, y0 + Y * cell), height zmin + Z * zscale; the game uses
world z = -y.
"""

import gzip
import json
import os
import sys
import time

import numpy as np
from pydelatin import Delatin
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_bridges import carve, footprints, inside  # noqa: E402
from fix_pits import MARGIN, SITES  # noqa: E402

CELL = 3.0         # raster spacing, metres
MAX_ERROR = 0.5    # TIN vs raster, metres
ZSCALE = 0.02      # height quantum, metres
PAD = 700.0        # beyond the map bounds, as in build_map.terrain_grid
BRIDGE_REACH = 40  # metres along a crossing searched for the banks
BRIDGE_MARGIN = 2  # metres of level deck beside a road's edge before the 45 degree side


def raster(x, y, z, x0, y0, nx, ny):
    """Mean ground height per raster node, and the mask of nodes that had returns."""
    ix = np.round((x - x0) / CELL).astype(int)
    iy = np.round((y - y0) / CELL).astype(int)
    ok = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny)
    k = iy[ok] * nx + ix[ok]
    n = np.bincount(k, None, nx * ny).reshape(ny, nx)
    s = np.bincount(k, z[ok], nx * ny).reshape(ny, nx)
    return s / np.maximum(n, 1), n > 0


def membrane(z, valid, iters=24):
    """Fill invalid cells smoothly: coarse-to-fine harmonic interpolation of the valid ones."""
    if valid.all():
        return z
    ny, nx = z.shape
    if min(nx, ny) <= 4:
        return np.where(valid, z, z[valid].mean() if valid.any() else 0.0)
    py, px = ny % 2, nx % 2
    w = np.pad(valid.astype(float), ((0, py), (0, px)))
    zw = np.pad(np.where(valid, z, 0.0), ((0, py), (0, px)))
    wc = w.reshape(w.shape[0] // 2, 2, w.shape[1] // 2, 2).sum((1, 3))
    zc = zw.reshape(wc.shape[0], 2, wc.shape[1], 2).sum((1, 3)) / np.maximum(wc, 1e-9)
    zc = membrane(zc, wc > 0, iters)
    up = ndimage.zoom(zc, 2, order=1, mode="nearest", grid_mode=True)[:ny, :nx]
    out = np.where(valid, z, up)
    hole = ~valid
    for _ in range(iters):
        p = np.pad(out, 1, mode="edge")
        avg = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
        out[hole] = avg[hole]
    return out


def fill_pits(dem, m, x0, y0):
    """Refill the dug-out sites with the smoothest surface meeting the ground around them."""
    for b in m["buildings"]:
        if b.get("n") not in SITES:
            continue
        p = np.array(b["p"], float).reshape(-1, 2) / 10
        (i0, j0), (i1, j1) = (np.round((f(p, 0) + s * MARGIN - (x0, y0)) / CELL).astype(int)
                              for f, s in ((np.min, -1), (np.max, 1)))
        dug = np.zeros(dem.shape, bool)
        dug[j0:j1 + 1, i0:i1 + 1] = True
        was = dem[dug].min()
        dem[:] = membrane(dem, ~dug, 400)
        print(f"{b['n']}: lowest ground {was:.1f} -> {dem[dug].min():.1f} m")


def crossings(lines, waterways):
    """Points where a polyline crosses a waterway: (x, y, unit direction, half width)."""
    out = []
    for pts, hw in lines:
        lo, hi = pts.min(0), pts.max(0)
        for w in waterways:
            if (w.max(0) < lo).any() or (w.min(0) > hi).any():
                continue
            a, r = pts[:-1, None], (pts[1:] - pts[:-1])[:, None]
            c, s = w[None, :-1], (w[1:] - w[:-1])[None]
            den = r[..., 0] * s[..., 1] - r[..., 1] * s[..., 0]
            q = c - a
            with np.errstate(all="ignore"):
                t = (q[..., 0] * s[..., 1] - q[..., 1] * s[..., 0]) / den
                u = (q[..., 0] * r[..., 1] - q[..., 1] * r[..., 0]) / den
            for i, j in zip(*np.nonzero((t >= 0) & (t <= 1) & (u >= 0) & (u <= 1))):
                d = r[i, 0] / np.hypot(*r[i, 0])
                out.append((a[i, 0] + t[i, j] * r[i, 0], d, hw))
    return out


def level_bridges(dem, m, x0, y0, decks=()):
    """Raise the ground under each road, path and rail crossing a waterway to a straight
    deck between the banks, with 45 degree sides, so ribbons draped on it stay level.
    Crossings on a bridge deck from bridges.json (which has a way passing below) are left
    to the game's deck."""
    ww = [np.array(w, float).reshape(-1, 2) / 10 for w in m["waterways"]]
    lines = [(np.array(r["p"], float).reshape(-1, 2) / 10, r["w"] / 20) for r in m["roads"]]
    lines += [(np.array(p, float).reshape(-1, 2) / 10, 1.3) for p in m["rails"]]
    orig = dem.copy()
    ny, nx = dem.shape
    t = np.arange(-BRIDGE_REACH, BRIDGE_REACH + 0.5, 1.0)
    done = 0
    for at, d, hw in crossings(lines, ww):
        if any(inside(poly, at[None], 3.0)[0] for poly, _ in decks):
            continue
        pts = at + t[:, None] * d
        prof = ndimage.map_coordinates(orig, [(pts[:, 1] - y0) / CELL, (pts[:, 0] - x0) / CELL],
                                       order=1, mode="nearest")
        mid = len(t) // 2
        banks = []
        for side in (slice(mid, None, -1), slice(mid, None)):
            z = prof[side]
            k = int(np.argmax(z >= z.max() - 0.3))
            banks.append((t[side][k], z[k]))
        (ta, za), (tb, zb) = banks
        if min(za, zb) - prof[mid - 3:mid + 4].min() < 0.5:
            continue
        reach = hw + BRIDGE_MARGIN + abs(zb - za) + 6
        lo = np.floor((np.minimum(at + ta * d, at + tb * d) - reach - (x0, y0)) / CELL).astype(int)
        hi = np.ceil((np.maximum(at + ta * d, at + tb * d) + reach - (x0, y0)) / CELL).astype(int)
        lo, hi = np.maximum(lo, 0), np.minimum(hi, (nx - 1, ny - 1))
        jj, ii = np.mgrid[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        rx, ry = x0 + ii * CELL - at[0], y0 + jj * CELL - at[1]
        along, across = rx * d[0] + ry * d[1], np.abs(-rx * d[1] + ry * d[0])
        f = np.clip((along - ta) / (tb - ta), 0, 1)
        deck = za + (zb - za) * f - np.maximum(0, across - hw - BRIDGE_MARGIN)
        deck = np.where((along >= ta - 2) & (along <= tb + 2), deck, -np.inf)
        dem[jj, ii] = np.maximum(dem[jj, ii], deck)
        if os.environ.get("TIN_VERBOSE"):
            print(f"  bridge at {at.round()}: banks {za:.1f} m ({ta:+.0f}), {zb:.1f} m ({tb:+.0f}),"
                  f" bed {prof[mid - 3:mid + 4].min():.1f} m, half width {hw}")
        done += 1
    print(f"bridges: levelled {done} crossings")


def hilbert(ix, iy, order=16):
    """Index along a Hilbert curve of 2**order cells a side."""
    ix, iy = ix.astype(np.int64).copy(), iy.astype(np.int64).copy()
    d = np.zeros_like(ix)
    s = 1 << (order - 1)
    while s > 0:
        rx, ry = (ix & s) > 0, (iy & s) > 0
        d += s * s * ((3 * rx) ^ ry)
        flip = ~ry
        swap_x = np.where(flip & rx, s - 1 - ix, ix)
        swap_y = np.where(flip & rx, s - 1 - iy, iy)
        ix, iy = np.where(flip, swap_y, swap_x), np.where(flip, swap_x, swap_y)
        s >>= 1
    return d


def zigzag(v):
    v = v.astype(np.int64)
    return (v << 1) ^ (v >> 63)


def varint(v):
    """Unsigned LEB128 of a non-negative integer array."""
    v = v.astype(np.uint64)
    out = []
    n = np.ones(len(v), int)
    while True:
        more = v >= 128
        out.append(((v & 127) | (more.astype(np.uint64) << 7)).astype(np.uint8))
        if not more.any():
            break
        v = v >> 7
        n += more
    k = np.arange(len(out))[:, None] < n[None]
    return np.stack(out).T[k.T].tobytes()


def fans(tri):
    """Triangles (a, b, c), a the lowest index, as runs around a sharing an edge: per run
    a - previous run's a, triangles - 1, then v - a - 1 for b and each next vertex."""
    groups = {}
    for a, b, c in tri.tolist():
        groups.setdefault(a, {})[b] = c
    out, prev = [], 0
    for a in sorted(groups):
        todo = groups[a]
        heads = set(todo) - set(todo.values())
        while todo:
            b = min(heads & todo.keys() or todo.keys())
            run = [b]
            while b in todo:
                b = todo.pop(b)
                run.append(b)
            out += [a - prev, len(run) - 2] + [v - a - 1 for v in run]
            prev = a
    return out


def pack(vx, vy, vz, tri, x0, y0, zmin):
    """terrain.bin from vertex raster coordinates, quantised heights and triangles."""
    order = np.argsort(hilbert(vx, vy), kind="stable")
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    vx, vy, vz, tri = vx[order], vy[order], vz[order], rank[tri]
    # counter-clockwise from above, lowest vertex first, then sorted
    a, b, c = (vx[tri[:, k]].astype(float) + 1j * vy[tri[:, k]] for k in range(3))
    cw = ((b - a).real * (c - a).imag - (b - a).imag * (c - a).real) < 0
    tri[cw] = tri[cw][:, ::-1]
    r = np.argmin(tri, 1)
    tri = np.take_along_axis(tri, (r[:, None] + np.arange(3)) % 3, 1)
    streams = [varint(zigzag(np.diff(s, prepend=0))) for s in (vx, vy, vz)]
    streams.append(varint(np.array(fans(tri))))
    head = np.array([0x314E4954, len(vx), len(tri)], "<u4").tobytes()
    head += np.array([x0, y0, CELL, ZSCALE, zmin], "<f4").tobytes()
    head += np.array([len(s) for s in streams], "<u4").tobytes()
    return head + b"".join(streams), [len(s) for s in streams]


def main(map_path, lidar_path, out_path):
    t0 = time.time()
    m = json.load(open(map_path))
    bx0, by0, bx1, by1 = m["bounds"]
    x0, y0 = bx0 - PAD, by0 - PAD
    nx, ny = int((bx1 + PAD - x0) / CELL) + 2, int((by1 + PAD - y0) / CELL) + 2
    d = np.load(lidar_path)
    g = d["c"] == 2
    dem, valid = raster(d["x"][g], d["y"][g], d["z"][g].astype(float), x0, y0, nx, ny)
    dem = membrane(dem, valid)
    dem = ndimage.median_filter(dem, 3)
    print(f"raster {nx} x {ny} at {CELL} m, {1 - valid.mean():.0%} filled, "
          f"{time.time() - t0:.0f} s", flush=True)
    fill_pits(dem, m, x0, y0)
    decks_path = os.path.join(os.path.dirname(os.path.abspath(map_path)), "bridges.json")
    decks = footprints(decks_path) if os.path.exists(decks_path) else []
    level_bridges(dem, m, x0, y0, decks)
    if decks:
        print(f"bridges.json: {carve(dem, x0, y0, CELL, decks_path)} cells under decks", flush=True)
    zmin = float(dem.min())
    tin = Delatin((dem - zmin).astype(np.float32), width=nx, height=ny, max_error=MAX_ERROR)
    v, tri = tin.vertices, tin.triangles.astype(np.int64)
    # Delatin counts rows from the last one
    vx, vy = np.round(v[:, 0]).astype(np.int64), ny - 1 - np.round(v[:, 1]).astype(np.int64)
    vz = np.round((dem[vy, vx] - zmin) / ZSCALE).astype(np.int64)
    blob, sizes = pack(vx, vy, vz, tri, x0, y0, zmin)
    gz = gzip.compress(blob, 9)
    for path, body in ((out_path, blob), (out_path + ".gz", gz)):
        with open(path + ".part", "wb") as f:
            f.write(body)
        os.replace(path + ".part", path)
    print(f"TIN at {MAX_ERROR} m: {len(v):,} vertices, {len(tri):,} triangles, "
          f"{len(blob) / 1024:.0f} kB ({'/'.join(str(s // 1024) for s in sizes)}), "
          f"{len(gz) / 1024:.0f} kB gzipped, {time.time() - t0:.0f} s")
    m["terrain"] = {"tin": os.path.basename(out_path), "x0": x0, "y0": y0,
                    "x1": x0 + (nx - 1) * CELL, "y1": y0 + (ny - 1) * CELL}
    data = json.dumps(m, separators=(",", ":")).encode()
    for path, body in ((map_path, data), (map_path + ".gz", gzip.compress(data, 9))):
        with open(path + ".part", "wb") as f:
            f.write(body)
        os.replace(path + ".part", path)
    if os.environ.get("TIN_DEM"):
        np.save(os.environ["TIN_DEM"], dem.astype(np.float32))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2],
         sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(
             os.path.abspath(sys.argv[1])), "terrain.bin"))
