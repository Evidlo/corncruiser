"""Street-level photos of one building from all around, labelled with the bearing they were taken from. Usage: street.py OUT.png INDEX..."""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageOps
import city
from config import DATA

META = json.load(open(DATA / "city_meta.json"))
for i in map(int, sys.argv[2:]):
    p = city.RINGS[i]; m = (p.min(0) + p.max(0)) / 2; R = np.ptp(p, 0).max() / 2; got = []
    for q in META:
        f = DATA / f"img/{q['id']}.jpg"
        if not f.exists() or q.get("computed_compass_angle") is None: continue
        pano = q.get("camera_type") == "spherical"
        lon, lat = q["computed_geometry"]["coordinates"]; c = np.array([(lon - city.LON0) * city.MX, (lat - city.LAT0) * city.MY])
        e = np.clip(c, p.min(0), p.max(0)); d = np.hypot(*(c - e))
        turn = abs(city.signed(q["computed_compass_angle"] - math.degrees(math.atan2(*(m + (e - m) * 0.6 - c)))))
        if 5 < d < 70 and (pano or turn < 38): got.append((math.degrees(math.atan2(*(c - m))) % 360, d, c, q, f))
    keep = []
    for x in sorted(got, key=lambda x: x[1]):
        if all(abs(city.signed(x[0] - y[0])) > 24 for y in keep): keep.append(x)
    keep = sorted(keep)[:9]; print(i, city.B[i]["n"], len(got), [(round(k[0]), round(k[1])) for k in keep])
    if not keep: continue
    out = Image.new("RGB", (2400, 600 * math.ceil(len(keep) / 3)))
    for k, (b, d, c, q, f) in enumerate(keep):
        aim = m + (np.clip(c, p.min(0), p.max(0)) - m) * 0.6
        im = city.rectify(f, q["computed_compass_angle"], math.degrees(math.atan2(*(aim - c))) % 360, 12, 85).resize((800, 600)) if q.get("camera_type") == "spherical" else ImageOps.pad(Image.open(f).convert("RGB"), (800, 600))
        ImageDraw.Draw(im).text((8, 5), f"{city.B[i]['n'][:20]} from {b:.0f} deg, {d:.0f} m", fill="yellow", font_size=26)
        out.paste(im, (800 * (k % 3), 600 * (k // 3)))
    out.save(sys.argv[1].replace(".png", f"_{i}.png"))
