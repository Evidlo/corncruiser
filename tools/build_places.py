"""Build places.json: named businesses and public places to label in the game.

Usage: build_places.py POIS.json MAP.json OUT.json

POIS.json is the Overpass answer to tools/places.overpass.  Output rows are
[name, x, y, priority], x east and y north in metres; priority 2 is food, drink,
shops and entertainment, 1 other businesses, 0 named buildings.
"""

import json
import math
import re
import sys

LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0
KEYS = ("amenity", "shop", "office", "craft", "tourism", "leisure", "healthcare")
SKIP = {
    "parking", "parking_entrance", "toilets", "atm", "bench", "vending_machine",
    "artwork", "shelter", "post_box", "recycling", "bicycle_parking",
    "public_bookcase", "information", "vacant", "charging_station", "car_sharing",
    "device_charging_station", "social_centre", "fountain", "university",
    "stripclub", "erotic", "apartments", "Apartments", "apartment",
    "washing_machine", "bicycle_rental", "bicycle_repair_station",
}
FUN = {
    "restaurant", "fast_food", "cafe", "bar", "pub", "ice_cream", "nightclub",
    "food_court", "theatre", "cinema", "arts_centre", "library", "hotel", "museum",
    "music_venue", "bowling_alley", "brewery", "pharmacy", "marketplace",
}
DULL = re.compile(r"garage|parking|chiller|substation|greenhouse|apartment|^\W*\w{1,3}$",
                  re.I)


def norm(name):
    return re.sub(r"[^a-z0-9]", "", name.lower().replace("the ", ""))


def poi_rows(elements):
    for e in elements:
        tags = e["tags"]
        kinds = {tags[k] for k in KEYS if k in tags}
        if kinds & SKIP or "Parking" in tags["name"]:
            continue
        at = e.get("center", e)
        x, y = (at["lon"] - LON0) * MX, (at["lat"] - LAT0) * MY
        yield tags["name"], x, y, 2 if "shop" in tags or kinds & FUN else 1


def building_rows(m, skip):
    keep = {b["n"] for b in m["buildings"] if b.get("n") and b["c"] != "res"}
    for b in m["named"]:
        if b["n"] in keep - skip and not DULL.search(b["n"]):
            yield b["n"], b["x"], b["y"], 0


pois, m, out = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
skip = {e["tags"]["name"] for e in pois["elements"]
        if "Parking" in e["tags"]["name"] or SKIP & {e["tags"].get(k) for k in KEYS}}
big = [(l["n"], l["x"], l["y"]) for l in m["landmarks"]]
big += [(b["n"], b["x"], b["y"]) for b in m["named"] if b["a"] > 2500]
taken = [(norm(n), x, y) for n, x, y in big]
x0, y0, x1, y1 = m["bounds"]
rows = []
# higher priorities first, so that duplicates keep the best one
for n, x, y, p in sorted([*poi_rows(pois["elements"]), *building_rows(m, skip)],
                         key=lambda r: -r[3]):
    # "A;B" and "A - B" names: the first part is enough
    n = re.split(r"\s*[;|]\s*|\s+-\s+", n)[0].strip(" _")
    k = norm(n)
    # landmarks and big buildings get their own labels in the game
    dup = any(math.hypot(x - u, y - v) < 80 and (k[:7] == t[:7] or k in t)
              for t, u, v in taken)
    if not k or dup or not (x0 < x < x1 and y0 < y < y1):
        continue
    taken.append((k, x, y))
    rows.append([n, round(x, 1), round(y, 1), p])

with open(out, "w") as f:
    f.write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]\n")
print(len(rows), [sum(r[3] == p for r in rows) for p in (2, 1, 0)])
