"""Wikimedia photos of buildings: choosing them, and working out which side they show."""
import json
import math
import re
import threading
import time
import urllib.error
import urllib.request

import numpy as np
from PIL import Image

import city
import model
from config import AGENT, COMMONS, DESIGNS, log

FILES = json.load(open(COMMONS / "files.json"))
LOCK = threading.Lock()
NOT = re.compile(r"panel|detail|interior|aerial|plaque|night|statue|event|today|corner view|cctv|map|19[0-6]\d", re.I)
TOLD = {149: 0}
ASK = """Is this a clear, recent, daytime photo taken from outside at ground level, showing most of one main side of a building that could plausibly be {name} in Champaign-Urbana, Illinois? Answer no for interiors, aerial views, close-ups of details, drawings, historic photos, or scenes where the building is small or mostly hidden. Reply with only yes or no."""


def fetch(title):
    f = COMMONS / (re.sub(r"\W+", "_", title[5:])[:80] + ".jpg")
    if not f.exists():
        for k in range(4):
            time.sleep(4)
            try:
                data = urllib.request.urlopen(urllib.request.Request(FILES[title]["thumb"], headers=AGENT), timeout=60).read()
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or k == 3:
                    raise
                time.sleep(min(180, int(e.headers.get("Retry-After") or 30) + 5))
        f.write_bytes(data)
        im = Image.open(f).convert("RGB")
        im.thumbnail((960, 960))
        im.save(f, "JPEG", quality=88)
    return str(f)


def site(i, title, face=None):
    b, p, r = city.B[i], city.RINGS[i], FILES[title]
    hint = city.street_side(p)
    if r["gps"]:
        cam = np.array([(r["gps"][1] - city.LON0) * city.MX, (r["gps"][0] - city.LAT0) * city.MY]) - p.mean(0)
        if 8 < np.hypot(*cam) < 300:
            hint = math.degrees(math.atan2(*cam)) % 360
    face = city.snap(p, hint) if face is None else face
    f = np.array([math.sin(math.radians(face)), math.cos(math.radians(face))])
    rt = np.array([-f[1], f[0]])
    a, c, L, brg = city.edges(p)
    on = np.cos(np.radians(brg - face)) > 0.8
    pts = np.concatenate([a[on], c[on]])
    r0, r1, d1 = (pts @ rt).min(), (pts @ rt).max(), (p @ f).max()
    w, ht = r1 - r0, b["h"] / 10
    for dist in np.arange(max(w * 0.75, ht * 2) + 6, 12, -2.0):
        cam = f * (d1 + dist) + rt * (r0 + r1) / 2
        if not any(city.blocked(cam, f * (d1 + 0.5) + rt * (r0 + w * k), i) for k in (0.2, 0.5, 0.8)):
            break
    fov = min(70, max(42, math.degrees(2 * math.atan(w * 0.58 / dist * 0.75)), math.degrees(math.atan(ht * 1.3 / dist)) + 14))
    pitched = bool(b.get("rf") and b.get("ob")) and abs(city.polygon_area(p)) < 600
    return {"b": i, "key": f"{b['p'][0]},{b['p'][1]}", "name": city.label(i) or f"Building {i}", "kind": "a building", "face": round(face, 1), "photo": fetch(title),
            "front_m": round(float(w), 1), "depth_m": round(float(np.ptp(p @ f)), 1), "height_m": ht, "pitched": pitched,
            "wall_m": round(b["e"] / 10 if pitched else city.wall_height(b, p, a[on], c[on]), 1), "title": title,
            "cam": {"x": float(cam[0]), "z": float(-cam[1]), "eye": 2.4, "bearing": (face + 180) % 360, "pitch": fov * 0.17, "fov": fov}}


def choose(item):
    i, titles = int(item[0]), [t for t in item[1] if not NOT.search(t)]
    titles.sort(key=lambda t: not FILES[t]["gps"])
    for t in titles[:5]:
        try:
            if model.attempt(ASK.format(name=city.label(i) or "a building"), [fetch(t)], lambda s: "yes" in s.lower()):
                return site(i, t)
        except Exception as e:
            log("commons", t, repr(e)[:100])
    return None


WAY = {"north": 0, "east": 90, "south": 180, "west": 270, "northeast": 45, "southeast": 135, "southwest": 225, "northwest": 315}
WORD = "(" + "|".join(sorted(WAY, key=len, reverse=True)) + ")"
SIDE_OF = re.compile(rf"(?i)\b{WORD}(?:ern)?[ -]+(?:side|fa[cç]ade|face|front|elevation|entrance)\b")
TAKEN = re.compile(rf"(?i)\bfrom (?:the )?{WORD}\b")


def sides(s):
    """(letters of the sides the camera could see, likeliest first; how that is known).

    A to D are the default side and those 90, 180 and 270 degrees on.
    """
    f, p = FILES[s["title"]], city.RINGS[s["b"]]
    told = TOLD.get(s["b"])
    faces = {k: site(s["b"], s["title"], (s["face"] + 90 * n) % 360)["face"] for n, k in enumerate("ABCD")}
    text = f"{s['title']} {re.sub('<[^>]+>', ' ', f.get('desc') or '')}".replace("_", " ")

    def near(way, most):
        off = {k: abs(city.signed(v - way)) for k, v in faces.items()}
        return [k for k in sorted(off, key=off.get) if off[k] <= most]
    if told is not None:
        return near(told, 180)[0], "told"
    named = [k for m in SIDE_OF.finditer(text) for k in near(WAY[m[1].lower()], 46)]
    if f["gps"]:
        cam = np.array([(f["gps"][1] - city.LON0) * city.MX, (f["gps"][0] - city.LAT0) * city.MY])
        if not city.inside(cam[None], p)[0] and np.hypot(*(cam - p.mean(0))) < 300:
            # how squarely the camera faces each side: the sine of its angle to the wall's plane
            seen = {}
            for k, v in faces.items():
                u = np.array([math.sin(math.radians(v)), math.cos(math.radians(v))])
                rt = np.array([-u[1], u[0]])
                wall = u * (p @ u).max() + rt * np.clip(cam @ rt, (p @ rt).min(), (p @ rt).max())
                mid = u * (p @ u).max() + rt * ((p @ rt).min() + (p @ rt).max()) / 2
                out = (cam - wall) @ u
                # recorded positions are easily 10 m off, so a side just out of view stays possible
                seen[k] = (out + 12) / max(np.hypot(*(cam - mid)), 12)
            ok = [k for k in sorted(seen, key=seen.get, reverse=True) if seen[k] > 0.05]
            if ok:
                both = [k for k in ok if k in named]
                return "".join(both or ok), "camera position"
    if named:
        return "".join(dict.fromkeys(named)), "caption"
    m = TAKEN.search(text)
    return ("".join(near(WAY[m[1].lower()], 60)), "caption") if m else ("ABCD", "guess")


def matched():
    """{building: [photo titles]} of every photo matched to a building, by name or by place."""
    out = {}
    for name in ("matched.json", "matched_geo.json"):
        for i, titles in json.load(open(COMMONS / name)).items():
            have = out.setdefault(int(i), [])
            have.extend(t for t in titles if t not in have)
    return out


def outside(title, name):
    """Whether a photo shows the building from outside, remembered between runs."""
    f = DESIGNS / "outside.json"
    with LOCK:
        known = json.loads(f.read_text()) if f.exists() else {}
    if title not in known:
        try:
            got = bool(model.attempt(ASK.format(name=name), [fetch(title)], lambda t: "yes" in t.lower()))
        except Exception:
            return False
        with LOCK:
            known = {**(json.loads(f.read_text()) if f.exists() else {}), title: got}
            f.write_text(json.dumps(known))
    return known[title]


def extras(s, names=None):
    """Up to three more outside photos of a site: [(path, where from)]."""
    i, title = s["b"], s["title"]
    if names is None:
        names = [t for t in matched().get(i, []) if not NOT.search(t)]
    more = []
    for t in names:
        if t != title and len(more) < 3 and outside(t, s["name"]):
            g = FILES[t]["gps"]
            where = "from an unknown direction"
            if g:
                p = city.RINGS[i]; cam = np.array([(g[1] - city.LON0) * city.MX, (g[0] - city.LAT0) * city.MY]) - (p.min(0) + p.max(0)) / 2
                turn = (math.degrees(math.atan2(*cam)) - s["face"]) % 360
                where = "taken from " + ["the front", "its front left", "its left", "its back left", "the back", "its back right", "its right", "its front right"][round(turn / 45) % 8]
            more.append((fetch(t), where))
    return more
