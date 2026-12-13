"""Find the taller parts of designed buildings that the design's wall height leaves out.

A design's walls have the height of the photographed wall, which on many buildings belongs to
a low wing. This compares each live design with the LiDAR roof heights and writes
data/designs/towers.json: {building key: {"w": the design's wall height, "t": [tower, ...]}}, where a
tower is {"h": eaves height in m, "r": height of a sloped roof above that (if any), "p": outline
in decimetres}, or no "p" if the whole building is that high. The game (custom.js) continues
the design's storeys up to it. A roof that slopes up from the design's own wall is no tower;
what counts is the height at the edge of the raised part. Houses are left to the design. An entry whose "w" no longer matches the
design is ignored, so rerun this after new designs go live.

Usage: uv run --with numpy --with scipy --with shapely python pipeline/map/build_towers.py
"""

import gzip
import json
from pathlib import Path

import numpy as np
from scipy import ndimage
from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

SIM = Path(__file__).resolve().parents[2]
CELL = 1.5           # raster size, m
RISE = 4.0           # a tower stands at least this far above the wall
AREA = 70.0          # and covers this many square metres
# designed individually, towers and all
DONE = {"Altgeld Hall", "Armory", "City Building", "Foellinger Auditorium", "Harker Hall",
        "Hilton Garden Inn", "Main Library", "Natural History Building", "Virginia Theater"}
WHOLE = 0.8          # share of the footprint that counts as the entire building

L = np.load("/large/resources/lidar_uc_2019/points.npz")


def by_x(code):
    k = L["c"] == code
    pts = np.c_[L["x"][k], L["y"][k], L["z"][k]].astype(float)
    return pts[np.argsort(pts[:, 0])]


GROUND, ROOF = by_x(2), by_x(6)


def near(pts, x0, y0, x1, y1):
    q = pts[slice(*np.searchsorted(pts[:, 0], [x0, x1]))]
    return q[(q[:, 1] >= y0) & (q[:, 1] <= y1)]


def axis(poly):
    """Direction, in degrees, that most of the outline runs along (modulo 90)."""
    p = np.array(poly.exterior.coords)
    d = np.diff(p, axis=0)
    a, n = np.arctan2(d[:, 1], d[:, 0]), np.hypot(*d.T)
    return np.degrees(np.angle((n * np.exp(4j * a)).sum())) / 4


def outline(mask, x0, y0, foot):
    """Cells to a tidy polygon whose sides follow the footprint where they run close to it."""
    cells = unary_union([box(x0 + j * CELL, y0 + i * CELL, x0 + (j + 1) * CELL, y0 + (i + 1) * CELL)
                         for i, j in np.argwhere(mask)])
    rim = foot.difference(foot.buffer(-2.6, join_style=2))
    p = cells.union(cells.buffer(2.6, join_style=2).intersection(rim)).intersection(foot)
    p = p.buffer(1.8, join_style=2).buffer(-3.6, join_style=2).buffer(1.8, join_style=2)
    p = p.intersection(foot)
    p = max(p.geoms, key=lambda g: g.area) if hasattr(p, "geoms") and len(p.geoms) else p
    if p.is_empty or p.geom_type != "Polygon":
        return None
    box_ = p.envelope                       # in the building's own axes
    if p.area > 0.86 * box_.area and foot.intersection(box_).area > 0.97 * box_.area:
        return box_
    return Polygon(p.exterior).simplify(1.4)


def towers(z, flat, ok, level, x0, y0, foot):
    """Parts well above `level` as (eaves, roof rise, outline), each with those standing on it."""
    out = []
    tall = ndimage.binary_opening(ok & (z > level + RISE), np.ones((3, 3)))
    parts, n = ndimage.label(tall)
    for k in range(1, n + 1):
        part = ndimage.binary_fill_holes(parts == k)
        here = part & ok
        if part.sum() * CELL**2 < AREA:
            continue
        # height just inside the edge, where a sloped roof has its eaves
        ring = ndimage.binary_erosion(part) & ~ndimage.binary_erosion(part, iterations=2) & ok
        if ring.sum() < 8:
            continue
        hs, level_top = z[here], flat[here].mean() > 0.5
        eaves = float(np.median(z[ring]))
        if not level_top and eaves < level + RISE + 2.5:
            continue
        low = float(np.median(hs[hs < np.percentile(hs, 30) + 3])) if level_top else eaves
        rise = 0 if level_top else float(np.percentile(hs, 85)) - eaves
        p = outline(part, x0, y0, foot)
        if p is None or p.area < AREA:
            continue
        out.append((low, rise if rise > 1.5 else 0, p))
        if rise <= 1.5:
            out += towers(z, flat, ok & part, low, x0, y0, foot)
    return out


def survey(b, wall):
    """Towers of one building as [(eaves, roof rise, polygon)], or None if LiDAR can't tell."""
    ring = np.array(b["p"], float).reshape(-1, 2) / 10
    holes = [np.array(h, float).reshape(-1, 2) / 10 for h in b.get("q") or []]
    foot = Polygon(ring, holes).buffer(0)
    if foot.geom_type != "Polygon" or foot.area < 150:
        return None
    a, c = axis(foot), foot.centroid
    x0, y0, x1, y1 = foot.bounds
    ground = near(GROUND, x0 - 10, y0 - 10, x1 + 10, y1 + 10)
    pts = near(ROOF, x0, y0, x1, y1)
    if len(ground) < 5 or len(pts) < 50:
        return None
    t = np.radians(-a)
    q = pts[:, :2] - [c.x, c.y]
    q = np.c_[q[:, 0] * np.cos(t) - q[:, 1] * np.sin(t), q[:, 0] * np.sin(t) + q[:, 1] * np.cos(t)]
    own = affinity.rotate(affinity.translate(foot, -c.x, -c.y), -a, origin=(0, 0))
    x0, y0, x1, y1 = own.bounds
    nx, ny = int((x1 - x0) / CELL) + 1, int((y1 - y0) / CELL) + 1
    i, j = ((q[:, 1] - y0) // CELL).astype(int), ((q[:, 0] - x0) // CELL).astype(int)
    k = (i >= 0) & (i < ny) & (j >= 0) & (j < nx)
    h = pts[k, 2] - np.median(ground[:, 2])
    cell = i[k] * nx + j[k]
    idx = np.unique(cell)
    z = np.full(ny * nx, np.nan)
    z[idx] = ndimage.median(h, cell, idx)
    z = z.reshape(ny, nx)
    inside = np.array([[own.contains(box(x0 + u * CELL, y0 + v * CELL, x0 + (u + 1) * CELL,
                        y0 + (v + 1) * CELL).centroid) for u in range(nx)] for v in range(ny)])
    seen = np.isfinite(z)
    if (seen & inside).sum() < 0.6 * inside.sum():
        return None
    z = z[tuple(ndimage.distance_transform_edt(~seen, return_indices=True, return_distances=False))]
    z = ndimage.median_filter(z, 3)
    gy, gx = np.gradient(z, CELL)
    flat = np.hypot(gx, gy) < 0.22
    found = towers(z, flat, inside, wall, x0, y0, own)
    out = []
    for top, rise, p in found:
        whole = p.area > WHOLE * own.area
        p = affinity.translate(affinity.rotate(p, a, origin=(0, 0)), c.x, c.y)
        out.append((round(top, 1), round(rise, 1), None if whole else p))
    return out


def main():
    B = json.load(open(SIM / "data/map.json"))["buildings"]
    live = {k: d for k, d in json.load(gzip.open(SIM / "data/designs/live.json.gz")).items() if "parts" not in d}
    res = {}
    for i, b in enumerate(B):
        key = f"{b['p'][0]},{b['p'][1]}"
        d = live.get(key)
        area = abs(Polygon(np.array(b["p"], float).reshape(-1, 2) / 10).area)
        if not d or b.get("n") in DONE or b.get("x") or b.get("m") or (b.get("rf") and b.get("ob") and area < 600):
            continue
        wall = float(d["wall_height_m"])
        if b["h"] / 10 < wall + RISE:
            continue
        found = survey(b, wall)
        if not found:
            continue
        res[key] = {"w": wall, "t": [
            {"h": h, **({"r": r} if r else {}), **({} if p is None else {"p": [
                round(v * 10) for xy in list(p.exterior.coords)[:-1] for v in xy]})}
            for h, r, p in found]}
        print(f"{i:5d} {str(b.get('n'))[:40]:40s} wall {wall:5.1f} ->", ", ".join(
            f"{h}{f'+{r}' if r else ''} m "
            f"{'(all)' if p is None else f'({p.area / area:.0%}, {len(p.exterior.coords) - 1} corners)'}"
            for h, r, p in found))
    (SIM / "data/designs/towers.json").write_text(json.dumps(res, separators=(",", ":")))
    print(len(res), "buildings")


if __name__ == "__main__":
    main()
