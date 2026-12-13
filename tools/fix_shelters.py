"""Mark bus shelters and open pavilions in map.json, which otherwise stand there as solid blocks.

Shelters come from OpenStreetMap (amenity=shelter). Most are too small for LiDAR to have measured,
so they had the default height of 8 m and brick walls. Adds to a building:
  t: 'bus'   a bus shelter (shelters.js), with o: the bearing of its open side, towards the road
  t: 'open'  a roof on posts
and sets its height h and the height m of its underside, both in decimetres.

Usage: fix_shelters.py map.json shelters.json   (Overpass output with geometry; also writes .gz)
"""
import gzip
import json
import math
import os
import sys

import numpy as np

M = json.load(open(sys.argv[1]))
B = M["buildings"]
LAT0, LON0 = M["origin"]
MX, MY = 111320.0 * math.cos(math.radians(LAT0)), 110574.0
rings = [np.array(b["p"], float).reshape(-1, 2) / 10 for b in B]
mid = np.array([(p.min(0) + p.max(0)) / 2 for p in rings])
pts = []
for r in M["roads"]:
    if r["c"] != "r":            # streets, not paths or tracks
        continue
    q = np.array(r["p"], float).reshape(-1, 2) / 10
    n = np.maximum(1, (np.hypot(*np.diff(q, axis=0).T) / 4).astype(int))
    pts += [a + (b - a) * k / m for a, b, m in zip(q, q[1:], n) for k in range(m)]
pts = np.array(pts)
count = {"bus": 0, "open": 0}
for e in json.load(open(sys.argv[2]))["elements"]:
    if "geometry" not in e or e["tags"].get("amenity") != "shelter":
        continue
    q = np.array([[(a["lon"] - LON0) * MX, (a["lat"] - LAT0) * MY] for a in e["geometry"]])
    d = np.hypot(*(mid - (q.min(0) + q.max(0)) / 2).T)
    i = int(d.argmin())
    if d[i] > 1.5:
        continue
    b, p = B[i], rings[i]
    if e["tags"].get("shelter_type") == "public_transport" and not e["tags"].get("name"):
        # the long axis, and of the sides along it the one nearer the road
        ed = np.roll(p, -1, 0) - p
        u = ed[np.hypot(*ed.T).argmax()]
        u = u / np.hypot(*u)
        to = pts[np.hypot(*(pts - mid[i]).T).argmin()] - mid[i]
        n = np.array([-u[1], u[0]])
        n = n * (np.sign(n @ to) or 1)
        b.update(t="bus", o=round(math.degrees(math.atan2(*n)) % 360, 1), h=26, m=24)
        for k in ("rf", "ob", "e", "fx"):
            b.pop(k, None)
        count["bus"] += 1
    elif "m" not in b:
        b["t"] = "open"
        b["h"] = b["h"] if b["h"] != 80 else 34
        b["m"] = max(21, (b["e"] if b.get("rf") else b["h"]) - 3)
        count["open"] += 1
print(count)
data = json.dumps(M, separators=(",", ":")).encode()
for path, body in ((sys.argv[1], data), (sys.argv[1] + ".gz", gzip.compress(data, 9))):
    with open(path + ".part", "wb") as f:
        f.write(body)
    os.replace(path + ".part", path)
