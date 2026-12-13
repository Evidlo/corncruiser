"""Lift bridges and open roofs off the ground, so bikes can ride underneath.

Usage: overhead.py OVERHEAD.json MAP.json

Run after build_map.py. OVERHEAD.json is the Overpass answer kept in
/large/resources/facades_uc/osm_overhead. Rewrites MAP.json and MAP.json.gz.
"""

import gzip
import json
import math
import os
import sys

import numpy as np

LAT0, LON0 = 40.107, -88.226
MX, MY = 111320.0 * math.cos(math.radians(LAT0)), 110574.0
STOREY = 3.4
# skybridges that OSM doesn't tag as such, by first vertex (decimetres): underside, top (m)
UNTAGGED = {"1343,4955": (4.2, 11.0)}  # Ceramics Building to Ceramics Kiln House


def lift(b, under, top, plain):
    b["m"], b["h"] = round(under * 10), round(top * 10)
    for k in ("rf", "e", "ob") + (("fx",) if plain else ()):
        b.pop(k, None)
    if plain:
        b["c"] = "std"


overhead, dst = json.load(open(sys.argv[1]))["elements"], sys.argv[2]
m = json.load(open(dst))
rings = [np.array(b["p"], float).reshape(-1, 2) / 10 for b in m["buildings"]]
mid = np.array([(r.min(0) + r.max(0)) / 2 for r in rings])
count = {}
for e in overhead:
    if "center" not in e:
        continue
    at = np.array([(e["center"]["lon"] - LON0) * MX, (e["center"]["lat"] - LAT0) * MY])
    d = np.hypot(*(mid - at).T)
    i, t = int(d.argmin()), e["tags"]
    b = m["buildings"][i]
    if d[i] > 1.0 or b.get("m"):
        continue
    kind = t["building"]
    if kind == "bridge":
        level = float(t.get("building:min_level", t.get("min_level", 1)))
        under = max(4.2, level * STOREY)
        lift(b, under, max(b["h"] / 10, under + STOREY), False)
    elif kind in ("roof", "canopy", "carport"):
        top = max(b["h"] / 10, 3.2)
        lift(b, top - 0.6, top, True)
    elif t.get("amenity") == "shelter":
        kind = "shelter"
        lift(b, 2.5, 2.9, True)
    else:
        continue
    count[kind] = count.get(kind, 0) + 1
for b in m["buildings"]:
    if f"{b['p'][0]},{b['p'][1]}" in UNTAGGED and not b.get("m"):
        lift(b, *UNTAGGED[f"{b['p'][0]},{b['p'][1]}"], False)
        count["untagged bridge"] = count.get("untagged bridge", 0) + 1
data = json.dumps(m, separators=(",", ":")).encode()
for path, body in ((dst, data), (dst + ".gz", gzip.compress(data, 9))):
    with open(path + ".part", "wb") as f:
        f.write(body)
    os.replace(path + ".part", path)
print(count)
