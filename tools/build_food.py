"""Build food.json: the businesses that delivery orders come from.

Usage: build_food.py POIS.json MAP.json OUT.json

POIS.json is the Overpass answer to tools/places.overpass (kept as
/large/resources/facades_uc/pois.json).  Output rows are
[name, x, y, kind], x east and y north in metres; kind is a key of MENU in food.js.
Places whose food can't be told from their tags or name are left out.
"""

import json
import math
import re
import sys

LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0
TYPES = {"restaurant", "fast_food", "cafe", "pub", "bar", "ice_cream", "bakery",
         "coffee", "tea", "pastry", "deli", "supermarket", "chocolate"}
# names say more than the cuisine tag ("chinese") for some places
BY_NAME = [
    (r"spoon house", "korean"), (r"forage", "salad"), (r"red herring", "vegetarian"),
    (r"corndog|chicago grill|windy city|grill zone|champaign classics|oskee", "hotdog"),
    (r"brien.s bistro", "sandwich"), (r"courtyard cafe|writer.s room", "american"),
    (r"fish", "seafood"), (r"h mart|far east|asian supermarket", "asian"),
    (r"malatang", "malatang"), (r"hot pot", "hotpot"), (r"wonton", "wonton"),
    (r"dim sum", "dimsum"), (r"noodle", "noodle"), (r"ramen", "ramen"),
    (r"sushi", "sushi"), (r"\bpoke", "poke"), (r"kimbap", "kimbap"),
    (r"\bthai\b", "thai"), (r"crepes", "crepe"), (r"cookie", "cookie"),
    (r"gyros", "gyro"), (r"shawarma", "shawarma"), (r"bagel", "bagel"),
    (r"matcha|walnut street tea", "tea"), (r"bubble tea|infinitea", "bubble_tea"),
    (r"chicken", "chicken"), (r"tacos", "taco"), (r"burrito", "burrito"), (r"dining hall|concession", None),
]
CUISINE = {
    "american": "american", "asian": "asian", "açaí": "acai", "barbecue": "bbq",
    "breakfast": "breakfast", "diner": "breakfast", "bubble_tea": "bubble_tea",
    "burger": "burger", "cafe": "coffee", "calzone": "calzone", "chicken": "chicken",
    "fried_chicken": "chicken", "southern": "chicken", "chinese": "chinese",
    "coffee_shop": "coffee", "donut": "donut", "ethiopian": "ethiopian",
    "frozen_yogurt": "frozen_yogurt", "hotpot": "malatang", "ice_cream": "ice_cream",
    "indian": "indian", "italian": "italian", "japanese": "japanese",
    "juice": "juice", "korean": "korean", "mediterranean": "mediterranean",
    "mexican": "mexican", "middle_eastern": "mediterranean", "noodle": "noodle",
    "pasta": "italian", "pizza": "pizza", "ramen": "ramen", "sandwich": "sandwich",
    "sushi": "sushi", "tex-mex": "mexican", "thai": "thai",
    "vietnamese": "vietnamese", "wings": "wings",
    "steak_house": "steak", "fine_dining": "steak", "regional": "american",
    "latin_american": "mexican", "caribbean": "caribbean", "african": "african",
}
BY_TYPE = {"cafe": "coffee", "coffee": "coffee", "ice_cream": "ice_cream",
           "bakery": "bakery", "pastry": "bakery", "pub": "pub", "bar": "pub",
           "deli": "sandwich", "supermarket": "grocery", "chocolate": "chocolate"}


def kind_of(tags):
    for pattern, kind in BY_NAME:
        if re.search(pattern, tags["name"], re.I):
            return kind
    listed = re.split(r"\s*;\s*", tags.get("cuisine", ""))
    known = [CUISINE[c] for c in listed if c in CUISINE]
    untagged = [BY_TYPE.get(tags.get("amenity", tags.get("shop")))]
    return [*known, *(untagged if listed == [""] else []), None][0]


pois, m, out = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
x0, y0, x1, y1 = m["bounds"]
rows, seen = [], []
for e in pois["elements"]:
    tags = e["tags"]
    closed = any(k.startswith("disused:") for k in tags)
    kind = kind_of(tags)
    at = e.get("center", e)
    x, y = (at["lon"] - LON0) * MX, (at["lat"] - LAT0) * MY
    name = re.split(r"\s*;\s*|\s+-\s+", tags["name"])[0].replace("’", "'").strip()
    key = re.sub(r"\W", "", name.lower())
    dup = any(key == k and math.hypot(x - u, y - v) < 80 for k, u, v in seen)
    if (not {tags.get("amenity"), tags.get("shop")} & TYPES or closed or dup
            or not kind or not (x0 < x < x1 and y0 < y < y1)):
        continue
    seen.append((key, x, y))
    rows.append([name, round(x), round(y), kind])

with open(out, "w") as f:
    f.write("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n]\n")
print(len(rows))
