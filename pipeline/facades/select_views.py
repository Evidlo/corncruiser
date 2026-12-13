"""Pick the best street-level views of each building wall.

For every wall longer than 8 m, consider images 8-55 m in front of it whose line of sight to the
wall is not blocked by another building, and that actually look at it (panoramas see everything;
perspective images only within their field of view). Keep the best two views per building.

Usage: select_views.py map.json meta.json W S E N views.json
"""

import json
import math
import sys
from collections import defaultdict

MAP, META = sys.argv[1], sys.argv[2]
W, S, E, N = map(float, sys.argv[3:7])
OUT = sys.argv[7]
LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0


def loc(lon, lat):
    return (lon - LON0) * MX, (lat - LAT0) * MY


m = json.load(open(MAP))
bx0, by0 = loc(W, S)
bx1, by1 = loc(E, N)

# all building edges, gridded, for occlusion tests
CELL = 25.0
grid = defaultdict(list)
polys = []
for bi, b in enumerate(m["buildings"]):
    P = [(b["p"][i] / 10, b["p"][i + 1] / 10) for i in range(0, len(b["p"]), 2)]
    polys.append(P)
    for i in range(len(P)):
        a, c = P[i - 1], P[i]
        for gx in range(int(min(a[0], c[0]) // CELL), int(max(a[0], c[0]) // CELL) + 1):
            for gy in range(int(min(a[1], c[1]) // CELL), int(max(a[1], c[1]) // CELL) + 1):
                grid[(gx, gy)].append((bi, i, a, c))


def cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def hits(p, q, a, c):
    d1, d2 = cross(a, c, p), cross(a, c, q)
    d3, d4 = cross(p, q, a), cross(p, q, c)
    return (d1 > 0) != (d2 > 0) and (d3 > 0) != (d4 > 0)


def blocked(cam, tgt, own_b, own_i):
    seen = set()
    n = max(1, int(math.dist(cam, tgt) / (CELL / 2)))
    for k in range(n + 1):
        x = cam[0] + (tgt[0] - cam[0]) * k / n
        y = cam[1] + (tgt[1] - cam[1]) * k / n
        for item in grid[(int(x // CELL), int(y // CELL))]:
            if id(item) in seen:
                continue
            seen.add(id(item))
            bi, i, a, c = item
            if bi == own_b and i == own_i:
                continue
            if hits(cam, tgt, a, c):
                return True
    return False


imgs = []
for im in json.load(open(META)):
    if im.get("camera_type") not in ("spherical", "perspective", "fisheye"):
        continue
    lon, lat = im["computed_geometry"]["coordinates"]
    heading = im.get("computed_compass_angle", im.get("compass_angle"))
    if heading is None:
        continue
    f = (im.get("camera_parameters") or [0.8])[0] or 0.8
    imgs.append({"id": im["id"], "xy": loc(lon, lat), "heading": heading, "type": im["camera_type"],
                 "hfov": 360 if im["camera_type"] == "spherical" else (math.degrees(1.0 / f) if im["camera_type"] == "fisheye" else math.degrees(2 * math.atan(0.5 / f))),
                 "f": f, "t": im["captured_at"], "w": im.get("width"), "h": im.get("height")})
igrid = defaultdict(list)
for im in imgs:
    igrid[(int(im["xy"][0] // 60), int(im["xy"][1] // 60))].append(im)


def bearing(dx, dy):  # compass degrees: 0 = north, clockwise
    return math.degrees(math.atan2(dx, dy)) % 360


def area(P):
    return 0.5 * sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(len(P)))


views = []
for bi, P in enumerate(polys):
    b = m["buildings"][bi]
    cx = sum(p[0] for p in P) / len(P)
    cy = sum(p[1] for p in P) / len(P)
    if not (bx0 < cx < bx1 and by0 < cy < by1) or abs(area(P)) < 25 or b.get("m"):
        continue
    ccw = area(P) > 0
    cands = []
    for i in range(len(P)):
        a, c = P[i - 1], P[i]
        L = math.dist(a, c)
        if L < 8:
            continue
        mid = ((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)
        ex, ey = (c[0] - a[0]) / L, (c[1] - a[1]) / L
        nx, ny = (ey, -ex) if ccw else (-ey, ex)  # outward normal
        gx, gy = int(mid[0] // 60), int(mid[1] // 60)
        for dgx in (-1, 0, 1):
            for dgy in (-1, 0, 1):
                for im in igrid[(gx + dgx, gy + dgy)]:
                    vx, vy = im["xy"][0] - mid[0], im["xy"][1] - mid[1]
                    d = math.hypot(vx, vy)
                    if not 5 < d < 100:
                        continue
                    cosv = (vx * nx + vy * ny) / d
                    if cosv < 0.15:
                        continue
                    # angular extent of the wall from the camera
                    ba = bearing(a[0] - im["xy"][0], a[1] - im["xy"][1])
                    bc = bearing(c[0] - im["xy"][0], c[1] - im["xy"][1])
                    span = abs((bc - ba + 180) % 360 - 180)
                    if span < 5:
                        continue
                    bm = bearing(mid[0] - im["xy"][0], mid[1] - im["xy"][1])
                    off = abs((bm - im["heading"] + 180) % 360 - 180)
                    if im["type"] != "spherical" and off + span * 0.3 > im["hfov"] / 2 * 0.95:
                        continue
                    q1 = (a[0] * 0.75 + c[0] * 0.25, a[1] * 0.75 + c[1] * 0.25)
                    q3 = (a[0] * 0.25 + c[0] * 0.75, a[1] * 0.25 + c[1] * 0.75)
                    pull = lambda p: (p[0] + nx * 0.3, p[1] + ny * 0.3)
                    if sum(blocked(im["xy"], pull(q), bi, i) for q in (q1, mid, q3)) >= 3:
                        continue
                    score = cosv * min(span, 70) / 70 * {"spherical": 1.15, "perspective": 1.0, "fisheye": 0.8}[im["type"]] \
                        * (1 + (im["t"] - 1.5e12) / 1e12 * 0.3) * max(0.1, 1 - abs(d - 25) / 90)
                    cands.append((score, i, im, a, c, d, ba, bc))
    cands.sort(key=lambda t: -t[0])
    used_walls, picked = set(), []
    for cnd in cands:
        if cnd[1] in used_walls:
            continue
        used_walls.add(cnd[1])
        picked.append(cnd)
        if len(picked) == 3:
            break
    for score, i, im, a, c, d, ba, bc in picked:
        views.append({"b": bi, "name": b.get("n"), "wall": i, "a": a, "c": c, "dist": round(d, 1),
                      "h": b["h"] / 10, "img": im["id"], "type": im["type"], "heading": im["heading"],
                      "f": im["f"], "ba": ba, "bc": bc, "score": round(score, 3)})

json.dump(views, open(OUT, "w"))
nb = len({v["b"] for v in views})
total = sum(1 for P, b in zip(polys, m["buildings"])
            if bx0 < sum(p[0] for p in P) / len(P) < bx1 and by0 < sum(p[1] for p in P) / len(P) < by1
            and abs(area(P)) >= 25 and not b.get("m"))
print(f"{len(views)} views for {nb} of {total} buildings")
