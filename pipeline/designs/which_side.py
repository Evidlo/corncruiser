"""Which side of a building its photo shows, where the camera's position leaves a choice.

The model compares the photo with plain renderings of the sides, and has to prefer a changed side
head to head before it is believed.
"""
import json
import math
import re
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw

import city
import game
import model
import photos
from config import DESIGNS

OUT = DESIGNS / "tries"
SIDE = """Image 1 is a photo of {name}. Image 2 shows a plain model of the same building (right proportions, no windows; bands mark about one storey) seen straight on from its four sides, A to D. {sides}{gps}
Which side is the MAIN one in the photo, the one that fills most of it and faces the camera most? Compare proportions (width against height), where the wall steps forward or back, what stands left and right of it, and which way neighbouring wings go. In a photo taken at a corner, choose the side with the longer stretch of visible wall or the main entrance.
Reply with JSON only: {{"why": "under 40 words", "side": "A", "sure": 0.8}}"""
DUEL = """Image 1 is a photo of {name}. Images 2 and 3 are plain models (no windows, bands about one storey apart) of two different sides of it, each seen straight on. Which side does the photo show?
Work it out from the shape: list the parts of the building visible in the photo from left to right, saying for each whether it stands nearer or farther than the one before and how tall it looks; then do the same for each model. The photo may be taken from an angle, or show only part of the side. Surroundings (road, car park, lawn) are a weaker clue.
Finish with a last line holding only the number 2 or 3."""


def decide(sites):
    """Set each site's face; it needs "allowed", the letters of the sides that could be seen, likeliest first."""
    turned = {s["b"]: {k: photos.site(s["b"], s["title"], (s["face"] + 90 * "ABCD".index(k)) % 360) for k in "ABCD"}
              for s in sites if len(s["allowed"]) > 1}
    for t in turned.values():
        for x in t.values():
            x["cam"]["eye"], x["cam"]["pitch"] = 4 + 0.5 * x["height_m"], 4
    open_ = [s for s in sites if s["b"] in turned]
    if open_:
        plain = {s["key"]: {"face": s["face"], "wall_height_m": s["wall_m"], "storeys": [
            {"count": max(1, round(s["wall_m"] / 3.6)), "height": 1, "material": "stucco", "color": "#b5a890", "band": True, "window": {"style": "none"}}],
            "bay_width_m": 4, "trim_color": "#665f52", "cornice": {"height_m": 0}, "roof": {"type": "flat", "color": "#77777a"}, "features": []} for s in open_}
        game.shoot(plain, [(x["cam"], OUT / f"{b}_side_{k}.jpg") for b, t in turned.items() for k, x in t.items()])

    def one(s):
        ok, how = s["allowed"], "the only side in view"
        k = ok[0]
        if len(ok) > 1:
            k, how = compare(s, turned[s["b"]])
        s["face"] = photos.site(s["b"], s["title"], (s["face"] + 90 * "ABCD".index(k)) % 360)["face"]
        print(f"{s['name']}: side {k}, {how}", flush=True)
    with ThreadPoolExecutor(5) as ex:
        list(ex.map(one, sites))


def compare(s, t):
    """(letter, why) for one building with several possible sides."""
    ok, i = s["allowed"], s["b"]
    sheet = Image.new("RGB", (1200, 900))
    for n, k in enumerate("ABCD"):
        sheet.paste(Image.open(OUT / f"{i}_side_{k}.jpg").resize((600, 450)), (600 * (n % 2), 450 * (n // 2)))
        ImageDraw.Draw(sheet).text((600 * (n % 2) + 12, 450 * (n // 2) + 6), k, fill="red", font_size=54)
    path = OUT / f"{i}_sides.jpg"
    sheet.save(path, quality=88)
    seen = "" if len(ok) == 4 else f" From where the photo was taken, only these sides could be seen: {', '.join(sorted(ok))}. Choose one of them."
    r = model.attempt(SIDE.format(name=s["name"], sides=" ".join(f"{k}: {x['front_m']} m wide." for k, x in t.items()), gps=seen),
                      [s["photo"], str(path)], lambda a: json.loads(a[a.index("{"):a.rindex("}") + 1])) or {}
    k = r.get("side") if r.get("side") in ok and float(r.get("sure") or 0) >= 0.55 else ok[0]
    if k == ok[0]:
        return k, "as expected"
    won = 0
    for x, y in ((ok[0], k), (k, ok[0])) * 2:
        a = model.attempt(DUEL.format(name=s["name"]), [s["photo"], *(str(OUT / f"{i}_side_{v}.jpg") for v in (x, y))],
                          lambda u: re.findall(r"[23]", u.strip().splitlines()[-1])[-1])
        won += (x if a == "2" else y) == k
    # a tie goes to a much longer side
    if won < 2 or (won == 2 and t[k]["front_m"] < 1.5 * t[ok[0]]["front_m"]):
        return ok[0], f"as {k} won only {won} of 4 comparisons"
    return k, f"which won {won} of 4 comparisons"
