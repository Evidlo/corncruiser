"""Combine per-wall vision answers into one facade record per building.

Keeps answers that say the facade is visible with confidence >= 0.75, votes on the yes/no
features, and measures the wall colour from the photo itself (median of pixels that are not
sky, foliage or window glass). Output is keyed by the building's first vertex so it survives
rebuilding the map.

Usage: merge.py map.json crops_dir [crops_dir ...] facades.json
"""

import json
import math
import sys
from collections import defaultdict

import numpy as np
from PIL import Image

m = json.load(open(sys.argv[1]))
dirs, OUT = sys.argv[2:-1], sys.argv[-1]


def wall_pixels_colour(path):
    a = np.asarray(Image.open(path).convert("RGB"), float)
    H = a.shape[0]
    a = a[int(H * 0.2):int(H * 0.85)].reshape(-1, 3)          # skip most sky and pavement
    r, g, b = a[:, 0], a[:, 1], a[:, 2]
    lum = a.mean(1)
    sky = (b > r * 1.08) & (b > g) & (lum > 120)
    leaf = (g > r * 1.05) & (g > b * 1.05)
    keep = ~sky & ~leaf & (lum > 45) & (lum < 235)
    if keep.sum() < 200:
        return None
    px = a[keep]
    lo, hi = np.percentile(px.mean(1), [35, 90])            # glass is darker than wall
    px = px[(px.mean(1) >= lo) & (px.mean(1) <= hi)]
    return np.median(px, axis=0)


votes = defaultdict(list)
for d in dirs:
    for r in json.load(open(f"{d}/params.json")):
        # clear views give everything; partly hidden ones only material and the model's colour guess
        if r.get("error") or float(r.get("confidence", 0) or 0) < 0.5:
            continue
        if not r.get("visible") and r.get("material") in (None, "unknown"):
            continue
        r["pix"] = wall_pixels_colour(f"{d}/{r['crop']}") if r.get("visible") else None
        votes[r["b"]].append(r)

MATERIAL_TINT = {"brick": "#9c5640", "limestone": "#cdbd9c", "concrete": "#b4b1a9", "glass": "#8fa4b4",
                 "siding": "#d9d6cc", "stucco": "#ddd3c0", "metal": "#a3a8ad", "wood": "#a8825a"}
out = {}
for bi, rs in votes.items():
    b = m["buildings"][bi]
    key = f"{b['p'][0]},{b['p'][1]}"
    clear = [r for r in rs if r.get("visible")]
    yes = lambda k: bool(clear) and sum(bool(r.get(k)) for r in clear) > len(clear) / 2
    mats = [r.get("material") for r in rs if r.get("material") in MATERIAL_TINT]
    mat = max(set(mats), key=mats.count) if mats else None
    pix = [r["pix"] for r in rs if r["pix"] is not None]
    if pix:
        c = np.mean(pix, axis=0)
        c = np.clip((c - c.mean()) * 1.1 + c.mean() * 1.08, 0, 255)  # photos read a bit flat and dark
        colour = "#%02x%02x%02x" % tuple(int(v) for v in c)
    else:
        guesses = [r.get("wall_color") for r in rs if isinstance(r.get("wall_color"), str)
                   and len(r["wall_color"]) == 7 and r["wall_color"].startswith("#")]
        tint = MATERIAL_TINT.get(mat)
        if guesses and tint:
            # the model's colour names are saturated; pull halfway toward the material's usual tint
            g = np.array([int(guesses[0][i:i + 2], 16) for i in (1, 3, 5)], float)
            t = np.array([int(tint[i:i + 2], 16) for i in (1, 3, 5)], float)
            colour = "#%02x%02x%02x" % tuple(int(v) for v in (g + t) / 2)
        else:
            colour = tint
    frac = float(np.median([float(r.get("window_fraction", 0.3) or 0.3) for r in (clear or rs)]))
    wh = float(np.clip(0.32 + frac * 0.55, 0.3, 0.75))
    ww = float(np.clip(frac / wh * 1.1, 0.22, 0.9))
    rhythm = 4 if yes("ribbon_windows") else 1 if yes("paired_windows") else 0
    flags = (1 if yes("arched_windows") else 0) | (2 if yes("shutters") else 0) \
        | (4 if yes("shop_front") and b.get("c") in ("com", "oth") else 0) | (8 if yes("glass_wall") or mat == "glass" else 0)
    out[key] = {"k": colour, "fx": [round(ww * 100), round(wh * 100), rhythm, flags], "mat": mat,
                "name": b.get("n"), "n": len(rs), "src": "photo", "bi": bi}
direct = len(out)

# buildings without a usable photo borrow from the nearest photographed building nearby:
# same kind and similar height first, then any kind of similar height, then same kind further out
B = m["buildings"]
cent = [(sum(b["p"][0::2]) / len(b["p"][0::2]) / 10, sum(b["p"][1::2]) / len(b["p"][1::2]) / 10) for b in B]
src = [(v["bi"], cent[v["bi"]]) for v in out.values()]
G = 100.0
grid = defaultdict(list)
for bi, c in src:
    grid[(int(c[0] // G), int(c[1] // G))].append(bi)
rules = [(150, True, True), (150, False, True), (300, True, False)]
borrowed = 0
for i, b in enumerate(B):
    key = f"{b['p'][0]},{b['p'][1]}"
    if key in out or b.get("c") == "std" or b.get("m"):
        continue
    cx, cy = cent[i]
    for R, same_kind, similar_h in rules:
        best, bd = None, R
        r = int(R // G) + 1
        for dx in range(-r, r + 1):
            for dy in range(-r, r + 1):
                for j in grid[(int(cx // G) + dx, int(cy // G) + dy)]:
                    d = math.hypot(cent[j][0] - cx, cent[j][1] - cy)
                    if d >= bd or (same_kind and B[j]["c"] != b["c"]):
                        continue
                    if similar_h and not 0.5 < b["h"] / max(B[j]["h"], 1) < 2.0:
                        continue
                    best, bd = j, d
        if best is not None:
            s0 = out[f"{B[best]['p'][0]},{B[best]['p'][1]}"]
            out[key] = {"k": s0["k"], "fx": s0["fx"], "mat": s0["mat"], "src": "borrowed", "from": best}
            borrowed += 1
            break
json.dump(out, open(OUT, "w"), indent=0)
n = len(B)
print(f"photo: {direct} ({direct / n:.0%})  borrowed: {borrowed} ({borrowed / n:.0%})  "
      f"total: {direct + borrowed} of {n} ({(direct + borrowed) / n:.0%})")
