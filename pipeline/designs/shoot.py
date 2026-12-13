"""Photograph buildings in the game from all around. Usage: shoot.py OUTDIR INDEX[,INDEX...] [BEARING:DISTANCE:EYE ...]

Without views: eight, from street level and above in turn. Distance 1 shows the whole building; eye in
metres. Set SIM to photograph another checkout of the game. Writes INDEX.png (a sheet) and INDEX_N.png.
"""
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

import city
import game

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
ids = [int(x) for x in sys.argv[2].split(",")]
views = [tuple(map(float, v.split(":"))) for v in sys.argv[3:]] or [(a, 1.0, 25 if a % 90 else 3) for a in range(0, 360, 45)]
for p in game.shoot(None, [(game.around(i, *v), out / f"{i}_{k}.png") for i in ids for k, v in enumerate(views)]):
    print("page error:", p)
for i in ids:
    n = 4 if len(views) > 4 else min(2, len(views))
    w, h = (640, 480) if n == 4 else (city.W, city.H)
    sheet = Image.new("RGB", (w * n, h * math.ceil(len(views) / n)))
    for k, v in enumerate(views):
        im = Image.open(out / f"{i}_{k}.png").resize((w, h))
        ImageDraw.Draw(im).text((8, 5), f"{city.B[i].get('n', i)} from {v[0]:.0f}", fill="black", font_size=20)
        sheet.paste(im, (w * (k % n), h * (k // n)))
    sheet.save(out / f"{i}.png")
