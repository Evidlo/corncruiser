"""Stop buildings from fighting over the same space (z-fighting).

Usage: fix_overlaps.py MAP.json    (needs numpy and shapely)

Run after build_map.py, overhead.py and fix_pits.py. Sets b["x"] on buildings the game should
leave out, and b["s"] on ones it should shrink by a hand's breadth because their walls coincide
with a neighbour's. Nothing is deleted: the photo pipeline refers to buildings by index.
"""

import gzip
import json
import os
import sys

import numpy as np
from shapely.geometry import Polygon
from shapely.strtree import STRtree

GLASS = [90, 75, 4, 8]

m = json.load(open(sys.argv[1]))
B = m["buildings"]
polys = []
for b in B:
    b.pop("x", None), b.pop("s", None)
    polys.append(Polygon(np.array(b["p"], float).reshape(-1, 2) / 10).buffer(0))
named = {b.get("n"): i for i, b in enumerate(B)}
if "Illini Union Art Gallery" in named:
    B[named["Illini Union Art Gallery"]]["x"] = 1
cif = next(n for n in m["named"] if n["n"] == "Campus Instructional Facility")
box = Polygon([(cif["x"] + dx, cif["y"] + dy) for dx, dy in ((-45, -25), (45, -25), (45, 25), (-45, 25))])
for i, b in enumerate(B):
    if polys[i].centroid.within(box) and polys[i].area > 500 and b["c"] == "uni":
        if b["h"] == 268 and polys[i].area > 2000:
            b["x"] = 1
        elif b["h"] == 268:
            b["k"] = "#8d3c27"
        else:
            b["k"], b["fx"] = "#a8d0d0", GLASS

tree, hidden, shrunk = STRtree(polys), [], []
for i, p in enumerate(polys):
    for j in map(int, tree.query(p)):
        if j <= i or "x" in B[i] or "x" in B[j]:
            continue
        common = p.intersection(polys[j]).area
        if common < 1:
            continue
        # a = the one more nearly inside the other
        a, c = (i, j) if common / p.area >= common / polys[j].area else (j, i)
        lo, hi = ((B[k].get("m", 0), B[k]["h"]) for k in (a, c))
        if lo[0] >= hi[1] or hi[0] >= lo[1]:
            continue
        if common / polys[a].area > 0.95 and lo[0] >= hi[0] - 5 and lo[1] <= hi[1] + 5:
            B[a]["x"] = 1
            hidden.append(a)
            if B[a].get("n") and not B[c].get("n"):
                B[c]["n"] = B[a]["n"]
        elif common / polys[a].area > 0.3 and polys[a].boundary.intersection(polys[c].boundary.buffer(0.1)).length > 2:
            B[a]["s"] = 1
            shrunk.append(a)
print("left out", [(k, B[k].get("n")) for k, b in enumerate(B) if b.get("x")])
print("shrunk", [(k, B[k].get("n")) for k in shrunk])
data = json.dumps(m, separators=(",", ":")).encode()
for path, body in ((sys.argv[1], data), (sys.argv[1] + ".gz", gzip.compress(data, 9))):
    with open(path + ".part", "wb") as f:
        f.write(body)
    os.replace(path + ".part", path)
