"""Photos, footprint with section numbers and LiDAR heights of one building. Usage: look.py OUT.png INDEX"""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageOps
import city
import photos
i = int(sys.argv[2]); p = city.RINGS[i]
titles = photos.matched().get(i, [])
pics = []
for t in titles[:8]:
    try: pics.append(Image.open(photos.fetch(t)).convert("RGB"))
    except Exception as e: print(t, repr(e)[:80])
m = (p.min(0) + p.max(0)) / 2; R = np.ptp(p, 0).max() / 2 + 12; N = 900; k = N / (2 * R)
xy, z = city.near(city._ROOF, m - R, m + R); g, gz = city.near(city._GROUND, m - R, m + R); base = np.median(gz)
im = np.full((N, N, 3), 235, np.uint8); h = z - base
px = ((xy - (m - R)) * k).astype(int).clip(0, N - 1); top = max(np.percentile(h, 99.5), 1)
q = np.clip(h / top, 0, 1)[:, None]; col = (np.array([[40, 60, 160]]) * (1 - q) + np.array([[255, 190, 60]]) * q).astype(np.uint8)
s = max(2, int(k * 0.7))
for dx in range(s):
    for dy in range(s): im[(N - 1 - px[:, 1] + dy).clip(0, N - 1), (px[:, 0] + dx).clip(0, N - 1)] = col
im = Image.fromarray(im); d = ImageDraw.Draw(im); f = lambda v: ((v[0] - m[0] + R) * k, N - (v[1] - m[1] + R) * k)
d.polygon([f(v) for v in p], outline="red", width=3)
for n, v in enumerate(p): d.text(f(v), str(n), fill="red", font_size=16)
ins = city.inside(xy, p)
for a in np.arange(m[0] - R + 4, m[0] + R, max(5, R / 9)):
    for b in np.arange(m[1] - R + 4, m[1] + R, max(5, R / 9)):
        near = ins & (np.hypot(*(xy - [a, b]).T) < 1.6)
        if near.sum() > 1: d.text(f((a, b)), f"{np.median(h[near]):.0f}", fill="black", font_size=17)
d.text((8, 8), f"{city.B[i].get('n')} #{i} north up, heights m; {2*R:.0f} m across", fill="black", font_size=18)
W = 900; rows = [ImageOps.contain(x, (W, 640)) for x in pics]
out = Image.new("RGB", (N + 2 * W, max(N, sum(x.height for x in rows[::2]), sum(x.height for x in rows[1::2]))), "white"); out.paste(im, (0, 0))
for c in (0, 1):
    y = 0
    for x in rows[c::2]: out.paste(x, (N + c * W, y)); y += x.height
out.save(sys.argv[1]); print(city.B[i].get("n"), [tuple(round(float(u - w), 1) for u, w in zip(v, m)) for v in p])
