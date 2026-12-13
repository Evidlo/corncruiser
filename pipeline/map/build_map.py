"""Convert an Overpass JSON dump into a compact local-metre map for the bike game.

Coordinates: x east, y north, metres from (LAT0, LON0), stored as integer decimetres.
"""

import json
import math
import random
import re
import sys

LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0
random.seed(7)

src, dst = sys.argv[1], sys.argv[2]
elements = json.load(open(src))["elements"]
nodes = {e["id"]: (e["lon"], e["lat"]) for e in elements if e["type"] == "node"}
ways = {}
for e in elements:
    if e["type"] == "way" and ("tags" in e or e["id"] not in ways):
        ways[e["id"]] = e
rels = [e for e in elements if e["type"] == "relation"]


def xy(nid):
    lon, lat = nodes[nid]
    return ((lon - LON0) * MX, (lat - LAT0) * MY)


def ring(nids):
    pts = [xy(n) for n in nids if n in nodes]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = []
    for p in pts:
        if not out or math.dist(out[-1], p) > 0.3:
            out.append(p)
    return out


def area(pts):
    return 0.5 * sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1]
                     for i in range(len(pts)))


def ccw(pts):
    return pts if area(pts) > 0 else pts[::-1]


def inside(p, pts):
    x, y = p
    c = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            c = not c
        j = i
    return c


def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def num(s):
    m = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)", str(s))
    return float(m.group(1)) if m else None


def join_outer(member_ways):
    """Join unclosed way segments into closed rings."""
    segs = [list(w["nodes"]) for w in member_ways]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == cur[-1]:
                    cur += s[1:]
                elif s[-1] == cur[-1]:
                    cur += s[::-1][1:]
                elif s[-1] == cur[0]:
                    cur = s[:-1] + cur
                elif s[0] == cur[0]:
                    cur = s[::-1][:-1] + cur
                else:
                    continue
                segs.pop(i)
                changed = True
                break
        if cur[0] == cur[-1]:
            rings.append(cur)
    return rings


DEFAULT_H = {"house": 7, "detached": 7, "garage": 3, "garages": 3, "shed": 3,
             "university": 15, "college": 15, "apartments": 13, "dormitory": 18,
             "residential": 9, "commercial": 11, "retail": 7, "office": 14,
             "church": 15, "school": 10, "hospital": 18, "parking": 10,
             "industrial": 9, "roof": 5, "stadium": 25, "greenhouse": 5,
             "public": 12, "hotel": 20, "train_station": 9, "farm_auxiliary": 6}


def height_of(t, default=None):
    if "height" in t and num(t["height"]):
        h = num(t["height"])
        if "ft" in str(t["height"]) or "'" in str(t["height"]):
            h *= 0.3048
        return h
    if "building:levels" in t and num(t["building:levels"]):
        return num(t["building:levels"]) * 3.4 + 1.0
    return default


def min_height_of(t):
    if "min_height" in t and num(t["min_height"]):
        return num(t["min_height"])
    if "building:min_level" in t and num(t["building:min_level"]):
        return num(t["building:min_level"]) * 3.4
    return 0.0


# --- buildings -------------------------------------------------------------
outlines = []  # (pts, tags)
for w in ways.values():
    t = w.get("tags", {})
    if "building" in t and w["nodes"][0] == w["nodes"][-1]:
        outlines.append((ring(w["nodes"]), t))
for r in rels:
    t = r.get("tags", {})
    if "building" not in t:
        continue
    outer = [ways[m["ref"]] for m in r["members"]
             if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in ways]
    inner = [ways[m["ref"]] for m in r["members"]
             if m["type"] == "way" and m.get("role") == "inner" and m["ref"] in ways]
    holes = [ring(n) for n in join_outer(inner)]
    for nids in join_outer(outer):
        o = ring(nids)
        outlines.append((o, dict(t, _holes=[h for h in holes if len(h) >= 3 and inside(h[0], o)])))

parts = []
for w in ways.values():
    t = w.get("tags", {})
    if "building:part" in t and w["nodes"][0] == w["nodes"][-1]:
        pts = ring(w["nodes"])
        if len(pts) >= 3:
            parts.append((pts, height_of(t), min_height_of(t), t))

buildings = []
named = []
NAMED_COLOURS = {"red": "#a5523e", "brown": "#8b5e3c", "white": "#eeeae2", "grey": "#a4a4a0",
                 "gray": "#a4a4a0", "beige": "#d9c9a3", "tan": "#cdb48c", "yellow": "#e3cf7a",
                 "black": "#3a3a3a", "darkgrey": "#6d6d6a", "lightgrey": "#c9c7c1", "silver": "#bfc3c7",
                 "blue": "#6c8db0", "green": "#7d9a72", "orange": "#cf8a4c", "maroon": "#7a3b30",
                 "cream": "#efe6cf", "sandybrown": "#d9a066", "darkred": "#7d342a"}
MATERIAL = {"brick": "#a8573f", "concrete": "#b5b2aa", "glass": "#7f99ad", "stone": "#c9b896",
            "limestone": "#d6c7a2", "sandstone": "#cfae7f", "wood": "#a8825a", "metal": "#9aa0a6",
            "steel": "#9aa0a6", "plaster": "#e6dfd0", "stucco": "#e2d8c3", "vinyl": "#e9e6dc",
            "masonry": "#b38a6a", "timber_framing": "#c8b08a"}


def colour_of(t, key):
    v = str(t.get(key, "")).strip().lower()
    if re.fullmatch(r"#[0-9a-f]{6}", v):
        return v
    if re.fullmatch(r"#[0-9a-f]{3}", v):
        return "#" + "".join(ch * 2 for ch in v[1:])
    return NAMED_COLOURS.get(v.replace(" ", "").replace("_", ""))


def wall_colour(t):
    return colour_of(t, "building:colour") or MATERIAL.get(str(t.get("building:material", "")).lower())


def thin(pts):
    per = sum(math.dist(pts[i], pts[i - 1]) for i in range(len(pts)))
    return 2 * abs(area(pts)) / max(per, 1e-6) < 0.9


def enc(pts):
    return [v for p in pts for v in (round(p[0] * 10), round(p[1] * 10))]


used_parts = set()
for pts, t in outlines:
    if len(pts) < 3 or abs(area(pts)) < 4 or thin(pts):
        continue
    kind = t.get("building")
    amenity = t.get("amenity", "")
    cls = ("res" if kind in ("house", "detached", "apartments", "residential",
                             "dormitory", "garage", "garages", "shed", "semidetached_house")
           else "uni" if kind in ("university", "college", "school") or "university" in t.get("operator", "").lower()
           else "com" if kind in ("commercial", "retail", "office", "hotel") or amenity
           else "rel" if kind in ("church", "chapel", "cathedral") or amenity == "place_of_worship"
           else "oth")
    base_h = height_of(t) or DEFAULT_H.get(kind, 8.0)
    if height_of(t) is None and abs(area(pts)) > 3000:
        base_h = max(base_h, 14.0)
    name = t.get("name")
    if name:
        cx, cy = centroid(pts)
        named.append({"n": name, "x": round(cx, 1), "y": round(cy, 1), "a": round(abs(area(pts)))})
    wc, rc = wall_colour(t), colour_of(t, "roof:colour")
    mine = [i for i, p in enumerate(parts) if i not in used_parts and inside(centroid(p[0]), pts)]
    covered = sum(abs(area(parts[i][0])) for i in mine)

    def emit_part(i, below=None):
        ppts, ph, pmin, pt = parts[i]
        if thin(ppts):
            return
        h = min(max(ph or base_h, 2.5), 120.0)
        if pmin >= h - 0.5 or (below is not None and h <= below + 0.5):
            return
        b = {"p": enc(ccw(ppts)), "h": round(h * 10), "c": cls,
             "_osm": "height" in pt and num(pt["height"]) is not None,
             "_roof": pt.get("roof:shape") or t.get("roof:shape")}
        if pmin > 0:
            b["m"] = round(pmin * 10)
        pwc, prc = wall_colour(pt) or wc, colour_of(pt, "roof:colour") or rc
        if pwc:
            b["k"] = pwc
        if prc:
            b["r"] = prc
        buildings.append(b)

    if mine and covered > 0.9 * abs(area(pts)):
        # OSM 3D convention: the parts describe the whole building
        for i in mine:
            used_parts.add(i)
            emit_part(i)
        continue
    if mine and height_of(t) is None:
        # partial parts: body at the area-weighted median part height, taller parts on top
        hs = sorted((parts[i][1] or base_h, abs(area(parts[i][0]))) for i in mine)
        acc, half = 0.0, sum(a for _, a in hs) / 2
        for hh, a in hs:
            acc += a
            if acc >= half:
                base_h = hh
                break
    for i in mine:
        used_parts.add(i)
        emit_part(i, below=base_h)
    h = min(max(base_h, 2.5), 120.0)
    b = {"p": enc(ccw(pts)), "h": round(h * 10), "c": cls,
         "_osm": "height" in t and num(t["height"]) is not None, "_roof": t.get("roof:shape"),
         "_lv": "building:levels" in t,
         "_body": bool(mine)}
    if wc:
        b["k"] = wc
    if rc:
        b["r"] = rc
    if t.get("_holes"):
        b["q"] = [enc(ccw(hh)[::-1]) for hh in t["_holes"]]
    if name:
        b["n"] = name
    buildings.append(b)

# --- roads -----------------------------------------------------------------
WIDTH = {"motorway": 16, "trunk": 14, "primary": 13, "primary_link": 8, "secondary": 11,
         "secondary_link": 7, "tertiary": 10, "tertiary_link": 7, "residential": 8,
         "unclassified": 7, "living_street": 6, "service": 5, "busway": 7,
         "pedestrian": 6, "footway": 2.6, "cycleway": 3, "path": 2.2, "track": 3,
         "steps": 2.5, "bridleway": 2.2}
CLASS = {"footway": "f", "path": "f", "steps": "f", "pedestrian": "p", "cycleway": "c",
         "bridleway": "f", "track": "f"}
roads = []
for w in ways.values():
    t = w.get("tags", {})
    hw = t.get("highway")
    if hw not in WIDTH or t.get("tunnel") in ("yes", "building_passage") or t.get("indoor") == "yes":
        continue
    if t.get("area") == "yes":
        continue
    if hw == "footway" and t.get("footway") == "sidewalk":
        cls = "s"
    else:
        cls = CLASS.get(hw, "r")
    pts = [xy(n) for n in w["nodes"] if n in nodes]
    if len(pts) < 2:
        continue
    width = WIDTH[hw]
    if "lanes" in t and num(t["lanes"]) and cls == "r":
        width = max(width, num(t["lanes"]) * 3.4)
    rd = {"p": [v for p in pts for v in (round(p[0] * 10), round(p[1] * 10))],
          "w": round(width * 10), "c": cls}
    if t.get("name") and cls in ("r", "p", "c"):
        rd["n"] = t["name"]
    roads.append(rd)

rails = []
for w in ways.values():
    t = w.get("tags", {})
    if t.get("railway") in ("rail", "light_rail") and t.get("tunnel") != "yes":
        pts = [xy(n) for n in w["nodes"] if n in nodes]
        if len(pts) >= 2:
            rails.append([v for p in pts for v in (round(p[0] * 10), round(p[1] * 10))])

# --- areas -----------------------------------------------------------------
def area_class(t):
    if t.get("natural") == "water" or t.get("water") or t.get("waterway") == "riverbank":
        return "water"
    if t.get("natural") in ("wood", "scrub") or t.get("landuse") == "forest":
        return "wood"
    if t.get("leisure") in ("pitch", "track", "stadium"):
        return "pitch"
    if t.get("amenity") == "parking":
        return "park_lot"
    if t.get("landuse") == "farmland":
        return "farm"
    if (t.get("landuse") in ("grass", "meadow", "recreation_ground", "cemetery", "village_green")
            or t.get("leisure") in ("park", "garden", "golf_course") or t.get("natural") == "grassland"):
        return "grass"
    return None


areas = []
woods = []
for w in ways.values():
    t = w.get("tags", {})
    if "building" in t or "highway" in t:
        continue
    cls = area_class(t)
    if cls and w["nodes"][0] == w["nodes"][-1]:
        pts = ring(w["nodes"])
        if len(pts) >= 3 and abs(area(pts)) > 10:
            pts = ccw(pts)
            areas.append({"p": [v for p in pts for v in (round(p[0] * 10), round(p[1] * 10))],
                          "c": cls})
            if cls == "wood":
                woods.append(pts)
for r in rels:
    t = r.get("tags", {})
    cls = area_class(t)
    if not cls or "building" in t:
        continue
    outer = [ways[m["ref"]] for m in r["members"]
             if m["type"] == "way" and m.get("role") == "outer" and m["ref"] in ways]
    for nids in join_outer(outer):
        pts = ring(nids)
        if len(pts) >= 3:
            areas.append({"p": [v for p in ccw(pts) for v in (round(p[0] * 10), round(p[1] * 10))],
                          "c": cls})

waterways = []
for w in ways.values():
    t = w.get("tags", {})
    if t.get("waterway") in ("stream", "river", "canal", "drain", "ditch") and t.get("tunnel") != "culvert":
        pts = [xy(n) for n in w["nodes"] if n in nodes]
        if len(pts) >= 2:
            waterways.append([v for p in pts for v in (round(p[0] * 10), round(p[1] * 10))])

# --- trees -----------------------------------------------------------------
trees = []
for e in elements:
    if e["type"] == "node" and e.get("tags", {}).get("natural") == "tree":
        x, y = xy(e["id"])
        trees += [round(x * 10), round(y * 10)]
for pts in woods:
    a = abs(area(pts))
    n = min(int(a / 60), 1500)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    k = 0
    tries = 0
    while k < n and tries < n * 6:
        tries += 1
        p = (random.uniform(min(xs), max(xs)), random.uniform(min(ys), max(ys)))
        if inside(p, pts):
            trees += [round(p[0] * 10), round(p[1] * 10)]
            k += 1
for w in ways.values():
    if w.get("tags", {}).get("natural") == "tree_row":
        pts = [xy(n) for n in w["nodes"] if n in nodes]
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            for s in range(0, int(L), 8):
                f = s / max(L, 1e-6)
                trees += [round((a[0] + f * (b[0] - a[0])) * 10), round((a[1] + f * (b[1] - a[1])) * 10)]

# --- stadiums without a building outline: synthesize stands ------------------
for w in ways.values():
    t = w.get("tags", {})
    if t.get("leisure") == "stadium" and "Stadium" in t.get("name", "") and w["nodes"][0] == w["nodes"][-1]:
        o = ccw(ring(w["nodes"]))
        cx, cy = centroid(o)
        if any(inside((b["p"][0] / 10, b["p"][1] / 10), o) for b in buildings):
            print("stadium already has building outlines inside:", t["name"])

        def ang(p):
            return math.degrees(math.atan2(p[1] - cy, p[0] - cx)) % 360

        for lo, hi in ((-65, 65), (115, 245)):
            arc = [p for p in o if (ang(p) - lo) % 360 <= hi - lo]
            arc.sort(key=lambda p: (ang(p) - lo) % 360)
            inner = [(cx + 0.62 * (p[0] - cx), cy + 0.62 * (p[1] - cy)) for p in arc][::-1]
            poly = ccw(arc + inner)
            buildings.append({"p": [v for p in poly for v in (round(p[0] * 10), round(p[1] * 10))],
                              "h": 200, "c": "std", "n": t["name"], "_osm": True})
        named.append({"n": t["name"], "x": round(cx, 1), "y": round(cy, 1), "a": round(abs(area(o)))})

# --- landmarks for the tour ---------------------------------------------------
feat = {}
for w in ways.values():
    t = w.get("tags", {})
    if t.get("name") and w["nodes"][0] == w["nodes"][-1]:
        pts = ring(w["nodes"])
        if len(pts) >= 3:
            feat.setdefault(t["name"], centroid(pts))
TOUR = [("ECEB", "Electrical and Computer Engineering Building"), ("Alma Mater", "Alma Mater Plaza"), ("Illini Union", "Illini Union"),
        ("Altgeld Hall", "Altgeld Hall"), ("Grainger Library", "Grainger Engineering Library"),
        ("Siebel Center", "Siebel Center for Computer Science"),
        ("Beckman Institute", "Beckman Institute"),
        ("Illinois Terminal", "Illinois Terminal"), ("Virginia Theater", "Virginia Theater"),
        ("Orpheum Champaign", "Orpheum Champaign"),
        ("Krannert Center", "Krannert Center for the Performing Arts"),
        ("Lincoln Square", "Lincoln Square"), ("Champaign County Courthouse", "Champaign County Courthouse"),
        ("Foellinger Auditorium", "Foellinger Auditorium"), ("Main Library", "Main Library"),
        ("Memorial Stadium", "Gies Memorial Stadium"), ("State Farm Center", "State Farm Center"),
        ("ARC", "Activities and Recreation Center")]
for nm in named:
    feat.setdefault(nm["n"], (nm["x"], nm["y"]))
landmarks = [{"n": label, "x": round(feat[key][0], 1), "y": round(feat[key][1], 1)}
             for label, key in TOUR if key in feat]
print("landmarks missing:", [k for _, k in TOUR if k not in feat])

# --- LiDAR heights and roof shapes ---------------------------------------------
def obb(pts):
    """Minimum-area rectangle: centre, long-axis unit vector, half length, half width."""
    import numpy as np
    P = np.asarray(pts, float)
    best = None
    for i in range(len(P)):
        e = P[i] - P[i - 1]
        n = np.hypot(*e)
        if n < 1e-6:
            continue
        u = e / n
        v = np.array([-u[1], u[0]])
        a, b = P @ u, P @ v
        A = (a.max() - a.min()) * (b.max() - b.min())
        if best is None or A < best[0]:
            best = (A, u, v, a.min(), a.max(), b.min(), b.max())
    A, u, v, a0, a1, b0, b1 = best
    c = u * (a0 + a1) / 2 + v * (b0 + b1) / 2
    L, W = (a1 - a0) / 2, (b1 - b0) / 2
    if W > L:
        u, v, L, W = v, -u, W, L
    return c, u, v, L, W


def lidar_refine(buildings, path):
    import numpy as np
    from matplotlib.path import Path
    d = np.load(path)
    x, y, z, c = d["x"], d["y"], d["z"], d["c"]
    g = c == 2
    # ground: mean ground elevation on an 8 m grid, holes filled from neighbours
    G = 8.0
    gx0, gy0 = x.min(), y.min()
    nx, ny = int((x.max() - gx0) / G) + 1, int((y.max() - gy0) / G) + 1
    gi = ((x[g] - gx0) // G).astype(int) * ny + ((y[g] - gy0) // G).astype(int)
    s = np.bincount(gi, z[g], nx * ny)
    n = np.bincount(gi, None, nx * ny)
    ground = np.where(n > 0, s / np.maximum(n, 1), np.nan).reshape(nx, ny)
    for _ in range(40):
        if not np.isnan(ground).any():
            break
        pad = np.pad(ground, 1, constant_values=np.nan)
        nb = np.stack([pad[:-2, 1:-1], pad[2:, 1:-1], pad[1:-1, :-2], pad[1:-1, 2:]])
        fill = np.nanmean(np.where(np.isnan(nb), np.nan, nb), axis=0)
        ground = np.where(np.isnan(ground), fill, ground)
    ground = np.nan_to_num(ground, nan=float(np.nanmean(ground)))

    bm = c == 6
    bx, by, bz = x[bm], y[bm], z[bm]
    order = np.argsort(bx)
    bx, by, bz = bx[order], by[order], bz[order]
    stats = {"lidar": 0, "gable": 0, "hip": 0}
    for b in buildings:
        P = np.asarray(b["p"], float).reshape(-1, 2) / 10
        x0, y0 = P.min(0)
        x1, y1 = P.max(0)
        i0, i1 = np.searchsorted(bx, [x0, x1])
        sel = (by[i0:i1] >= y0) & (by[i0:i1] <= y1)
        px, py, pz = bx[i0:i1][sel], by[i0:i1][sel], bz[i0:i1][sel]
        if len(px) < 6:
            continue
        inside_ = Path(P).contains_points(np.c_[px, py])
        for q in b.get("q", []):
            inside_ &= ~Path(np.asarray(q, float).reshape(-1, 2) / 10).contains_points(np.c_[px, py])
        px, py, pz = px[inside_], py[inside_], pz[inside_]
        if len(px) < 6:
            continue
        ix = np.clip(((np.r_[x0 - 12, x1 + 12] - gx0) // G).astype(int), 0, nx - 1)
        iy = np.clip(((np.r_[y0 - 12, y1 + 12] - gy0) // G).astype(int), 0, ny - 1)
        gz = float(np.median(ground[ix[0]:ix[1] + 1, iy[0]:iy[1] + 1]))
        zr = pz - gz
        A = abs(area(P.tolist()))
        if len(px) < 0.12 * A:
            continue  # too few returns: the building probably post-dates the 2019 survey
        if not b.get("_osm"):
            top = np.percentile(zr, 60 if b.get("_body") else 90)
            if b.get("_lv") and top < 0.6 * b["h"] / 10:
                continue  # OSM floor count says much taller: likely newer construction
            if top > 2.0:
                b["h"] = round(min(top, 120.0) * 10)
                stats["lidar"] += 1
        # pitched roofs on small, nearly rectangular buildings
        if A > 700 or b.get("m") or b.get("q") or len(px) < 12 or b.get("c") == "std":
            continue
        cc, u, v, L, W = obb(P.tolist())
        if A / (4 * L * W) < 0.8 or W < 2.5:
            continue
        eave, ridge = np.percentile(zr, 8), np.percentile(zr, 96)
        tag = (b.get("_roof") or "").lower()
        if tag not in ("gabled", "hipped") and (ridge - eave < 1.2 or eave < 2.0 or ridge - eave > 1.4 * W + 1):
            continue
        rel = np.c_[px, py] - cc
        su, sv = np.abs(rel @ u) / L, np.abs(rel @ v) / W
        # the ridge runs along the axis whose cross-distance best explains the height
        cu, cv = np.corrcoef(su, zr)[0, 1], np.corrcoef(sv, zr)[0, 1]
        if np.nan_to_num(cu) < np.nan_to_num(cv) - 0.15:
            u, v, L, W = v, -u, W, L
            su, sv = sv, su
        ends = zr[su > 0.75]
        kind = tag[:1] if tag in ("gabled", "hipped") else (
            "g" if len(ends) >= 3 and np.percentile(ends, 85) > eave + 0.7 * (ridge - eave) else "h")
        b["rf"] = kind
        b["e"] = round(max(eave, 2.2) * 10)
        b["h"] = round(max(ridge, eave + 0.8) * 10)
        b["ob"] = [round(cc[0], 2), round(cc[1], 2), round(u[0], 4), round(u[1], 4), round(L, 2), round(W, 2)]
        stats["gable" if kind == "g" else "hip"] += 1
    print("lidar:", stats)


def roof_colours(buildings, folder):
    """Median aerial-photo colour inside each footprint (shrunk 25 % to avoid walls/edges)."""
    import numpy as np
    from PIL import Image
    from matplotlib.path import Path
    W0, S0, DLON, DLAT = -88.252, 40.092, 0.052, 0.030
    img = np.concatenate([np.asarray(Image.open(f"{folder}/naip_{i}.jpg").convert("RGB")) for i in (0, 1)], axis=1)
    H, Wd = img.shape[:2]
    done = 0
    for b in buildings:
        if b.get("r") or b.get("m") or b.get("c") == "std":
            continue
        P = np.asarray(b["p"], float).reshape(-1, 2) / 10
        c = P.mean(0)
        P = c + 0.75 * (P - c)
        lon = P[:, 0] / MX + LON0
        lat = P[:, 1] / MY + LAT0
        col = (lon - W0) / DLON * Wd
        row = (S0 + DLAT - lat) / DLAT * H
        c0, c1 = int(max(col.min(), 0)), int(min(col.max(), Wd - 1)) + 1
        r0, r1 = int(max(row.min(), 0)), int(min(row.max(), H - 1)) + 1
        if c1 - c0 < 2 or r1 - r0 < 2:
            continue
        cc, rr = np.meshgrid(np.arange(c0, c1) + 0.5, np.arange(r0, r1) + 0.5)
        inside_ = Path(np.c_[col, row]).contains_points(np.c_[cc.ravel(), rr.ravel()])
        if inside_.sum() < 6:
            continue
        px = img[r0:r1, c0:c1].reshape(-1, 3)[inside_].astype(float)
        veg = (px[:, 1] > px[:, 0] * 1.04) & (px[:, 1] > px[:, 2] * 1.04)  # tree canopy over the roof
        if (~veg).sum() < max(6, 0.3 * len(px)):
            continue
        med = np.median(px[~veg], axis=0)
        # aerial colours are darkened by shading; lift and slightly desaturate toward grey
        grey = med.mean()
        med = np.clip((med * 0.75 + grey * 0.25) * 1.12 + 8, 0, 255)
        b["r"] = "#%02x%02x%02x" % tuple(int(v) for v in med)
        done += 1
    print("roof colours from imagery:", done)


def terrain_grid(path, bounds, cell=20.0):
    """Ground elevation on a regular grid (metres above the lowest node), smoothed so that a
    plain triangle mesh through the nodes matches the bilinear surface closely."""
    import base64
    import numpy as np
    d = np.load(path)
    g = d["c"] == 2
    x, y, z = d["x"][g], d["y"][g], d["z"][g]
    x0, y0, x1, y1 = bounds
    x0, y0 = x0 - 700, y0 - 700
    nx, ny = int((x1 + 700 - x0) / cell) + 2, int((y1 + 700 - y0) / cell) + 2
    ix, iy = ((x - x0) / cell).round().astype(int), ((y - y0) / cell).round().astype(int)
    ok = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny)
    k = ix[ok] * ny + iy[ok]
    n = np.bincount(k, None, nx * ny)
    zs = np.bincount(k, z[ok], nx * ny)
    zz = np.where(n > 0, zs / np.maximum(n, 1), np.nan).reshape(nx, ny)
    for _ in range(200):
        if not np.isnan(zz).any():
            break
        p = np.pad(zz, 1, mode="edge")
        nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        with np.errstate(all="ignore"):
            zz = np.where(np.isnan(zz), np.nanmean(nb, axis=0), zz)
    for _ in range(2):
        p = np.pad(zz, 1, mode="edge")
        zz = (p[1:-1, 1:-1] * 4 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 8
    zz -= zz.min()
    q = np.clip(np.round(zz * 50), 0, 65535).astype("<u2")  # 2 cm steps
    print(f"terrain {nx}x{ny} cells of {cell} m, relief {zz.max():.1f} m")
    return {"x0": round(float(x0), 2), "y0": round(float(y0), 2), "cell": cell, "nx": nx, "ny": ny,
            "scale": 0.02, "data": base64.b64encode(q.tobytes()).decode()}


LIDAR = sys.argv[3] if len(sys.argv) > 3 else None
TERRAIN = None
if LIDAR:
    lidar_refine(buildings, LIDAR)
NAIP = sys.argv[4] if len(sys.argv) > 4 else None
if NAIP:
    roof_colours(buildings, NAIP)
for b in buildings:
    for k in [k for k in b if k.startswith("_")]:
        del b[k]

xs = [b["p"][i] for b in buildings for i in range(0, len(b["p"]), 2)]
ys = [b["p"][i] for b in buildings for i in range(1, len(b["p"]), 2)]
def lidar_trees(path, roads, osm_trees):
    """LiDAR-detected trees, minus any on streets or next to an OSM-mapped tree. Packed as
    base64: int16 x, y in decimetres, then uint8 height (0.25 m) and crown radius (0.1 m)."""
    import base64
    import numpy as np
    t = np.load(path)
    x, y, h, r = t["x"], t["y"], t["h"], t["r"]
    keep = h >= 5.0
    # street pavement: rasterise car-road segments onto a 2 m grid
    G = 2.0
    x0, y0 = x.min() - 10, y.min() - 10
    nx, ny = int((x.max() - x0) / G) + 20, int((y.max() - y0) / G) + 20
    road = np.zeros((nx, ny), bool)
    for rd in roads:
        if rd["c"] != "r" or rd["w"] < 60:
            continue
        P = np.asarray(rd["p"], float).reshape(-1, 2) / 10
        hw = rd["w"] / 20 + 0.5
        for a, b in zip(P[:-1], P[1:]):
            n = max(2, int(np.hypot(*(b - a)) / 1.0))
            for f in np.linspace(0, 1, n):
                cx, cy = a + (b - a) * f
                i0, i1 = int((cx - hw - x0) / G), int((cx + hw - x0) / G) + 1
                j0, j1 = int((cy - hw - y0) / G), int((cy + hw - y0) / G) + 1
                road[max(i0, 0):min(i1, nx), max(j0, 0):min(j1, ny)] = True
    ix = ((x - x0) / G).astype(int).clip(0, nx - 1)
    iy = ((y - y0) / G).astype(int).clip(0, ny - 1)
    keep &= ~road[ix, iy]
    # skip trees already mapped in OSM (within 4 m)
    o = np.asarray(osm_trees, float).reshape(-1, 2) / 10
    if len(o):
        C = 4.0
        occ = set(zip((o[:, 0] // C).astype(int), (o[:, 1] // C).astype(int)))
        cx, cy = (x // C).astype(int), (y // C).astype(int)
        near = np.array([any((a + da, b + db) in occ for da in (-1, 0, 1) for db in (-1, 0, 1))
                         for a, b in zip(cx, cy)])
        keep &= ~near
    x, y, h, r = x[keep], y[keep], h[keep], r[keep]
    xy = np.stack([np.round(x * 10), np.round(y * 10)], 1).clip(-32767, 32767).astype("<i2").ravel()
    hr = np.stack([np.round(h * 4).clip(0, 255), np.round(r * 10).clip(0, 255)], 1).astype("u1").ravel()
    print("lidar trees kept:", len(x))
    return {"n": int(len(x)), "xy": base64.b64encode(xy.tobytes()).decode(), "hr": base64.b64encode(hr.tobytes()).decode()}


FACADES = sys.argv[5] if len(sys.argv) > 5 else None
if FACADES:
    # street-photo facade parameters (see /large/resources/facades_uc), keyed by first vertex
    fd = json.load(open(FACADES))
    used = 0
    for b in buildings:
        f = fd.get(f"{b['p'][0]},{b['p'][1]}")
        if f:
            b["fx"] = f["fx"]
            if f.get("k"):
                b["k"] = f["k"]
            used += 1
    print("facade records applied:", used)

LTREES = None
if LIDAR:
    LTREES = lidar_trees(LIDAR.replace("points.npz", "trees.npz"), roads, trees)
    TERRAIN = terrain_grid(LIDAR, [min(xs) / 10, min(ys) / 10, max(xs) / 10, max(ys) / 10])
out = {"origin": [LAT0, LON0], "terrain": TERRAIN, "ltrees": LTREES, "bounds": [min(xs) / 10, min(ys) / 10, max(xs) / 10, max(ys) / 10],
       "buildings": buildings, "roads": roads, "rails": rails, "areas": areas,
       "waterways": waterways, "trees": trees, "named": named, "landmarks": landmarks,
       "attribution": "© OpenStreetMap contributors, ODbL"}
json.dump(out, open(dst, "w"), separators=(",", ":"))
print(len(buildings), "buildings,", len(roads), "roads,", len(areas), "areas,",
      len(trees) // 2, "trees,", len(named), "named")
