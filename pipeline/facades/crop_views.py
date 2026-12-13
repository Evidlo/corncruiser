"""Download the selected Mapillary images and crop each to the wall it views.

Usage: crop_views.py views.json outdir [max_views]
Writes outdir/<building>_<wall>.jpg and adds "crop" paths to outdir/views.json.
"""

import io
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

VIEWS, OUT = sys.argv[1], sys.argv[2]
MAXV = int(sys.argv[3]) if len(sys.argv) > 3 else 10 ** 9
TOKEN = open(os.path.expanduser("~/.config/chambana/mapillary_token")).read().strip()
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "img")
os.makedirs(CACHE, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
CAM_H = 2.3  # camera height above ground (cars and backpacks), metres

views = sorted(json.load(open(VIEWS)), key=lambda v: -v["score"])[:MAXV]


def image(iid):
    path = f"{CACHE}/{iid}.jpg"
    if not os.path.exists(path):
        q = urllib.parse.urlencode({"access_token": TOKEN, "fields": "thumb_2048_url"})
        with urllib.request.urlopen(f"https://graph.mapillary.com/{iid}?{q}", timeout=60) as r:
            url = json.load(r)["thumb_2048_url"]
        with urllib.request.urlopen(url, timeout=60) as r:
            data = r.read()
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
    return path


with ThreadPoolExecutor(8) as ex:
    paths = list(ex.map(lambda v: image(v["img"]), views))


def signed(a):
    return (a + 540) % 360 - 180


done = []
for v, path in zip(views, paths):
    im = Image.open(path).convert("RGB")
    W, H = im.size
    d, h = v["dist"], v["h"]
    da, dc = signed(v["ba"] - v["heading"]), signed(v["bc"] - v["heading"])
    lo, hi = sorted((da, dc))
    pad = (hi - lo) * 0.04
    lo, hi = lo - pad, hi + pad
    e_lo = -math.degrees(math.atan(CAM_H / d)) - 2
    e_hi = math.degrees(math.atan(max(h - CAM_H, 1) / d)) + 3
    if v["type"] == "spherical":
        x0, x1 = W * (0.5 + lo / 360), W * (0.5 + hi / 360)
        y0, y1 = H * (0.5 - e_hi / 180), H * (0.5 - e_lo / 180)
    elif v["type"] == "fisheye":
        F = v["f"] * max(W, H)  # equidistant model: radius proportional to angle
        x0, x1 = W / 2 + F * math.radians(lo), W / 2 + F * math.radians(hi)
        y0 = H / 2 - F * math.radians(min(e_hi, 70))
        y1 = H / 2 - F * math.radians(e_lo)
    else:
        F = v["f"] * max(W, H)
        if hi >= 89 or lo <= -89:
            continue
        x0, x1 = W / 2 + F * math.tan(math.radians(lo)), W / 2 + F * math.tan(math.radians(hi))
        y0 = H / 2 - F * math.tan(math.radians(min(e_hi, 60)))
        y1 = H / 2 - F * math.tan(math.radians(e_lo))
    x0, x1 = max(0, int(x0)), min(W, int(x1))
    y0, y1 = max(0, int(y0)), min(H, int(y1))
    if x1 - x0 < 80 or y1 - y0 < 60:
        continue
    crop = im.crop((x0, y0, x1, y1))
    crop.thumbnail((768, 768))
    name = f"{v['b']}_{v['wall']}.jpg"
    crop.save(f"{OUT}/{name}", quality=88)
    v["crop"] = name
    done.append(v)

json.dump(done, open(f"{OUT}/views.json", "w"))
print("cropped", len(done), "of", len(views))
