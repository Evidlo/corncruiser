"""Buildings made of parts by the vision model: a draft, then rounds of looking at the result.

Each round shows it the photos, the LiDAR plan, the game's version, and where the two differ in
height. The prompt is prompts/parts.md. Results go to tries/{building}_r{round}.json and .jpg.
"""
import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

import city
import game
import model
from config import DESIGNS, MODEL, log

OUT = DESIGNS / "tries"
PROMPT = (Path(__file__).parent / "prompts/parts.md").read_text()
SIDES = {"front": 0, "left": 90, "back": 180, "right": 270}     # bearing from the front, clockwise


class Frame:
    """Metres along the front and back from it, for a building photographed from bearing `face`."""

    def __init__(self, i, face):
        self.p, self.face = city.RINGS[i], face
        a = math.radians(face)
        self.f = np.array([math.sin(a), math.cos(a)])
        self.rt = np.array([-self.f[1], self.f[0]])
        self.x0, self.y0 = (self.p @ self.rt).min(), (self.p @ self.f).max()
        self.ring = self.to(self.p)
        self.w, self.d = self.ring.max(0)

    def to(self, q):
        q = np.asarray(q, float)
        return np.stack([q @ self.rt - self.x0, self.y0 - q @ self.f], -1)

    def back(self, q):
        q = np.asarray(q, float)
        return (q[..., :1] + self.x0) * self.rt + (self.y0 - q[..., 1:]) * self.f

    def bearing(self, side):
        return (self.face + SIDES.get(side, 0)) % 360


def scan(i, fr):
    """LiDAR roof points within the outline as (xy in the frame, height)."""
    p = fr.p
    xy, z = city.near(city._ROOF, p.min(0), p.max(0))
    _, g = city.near(city._GROUND, p.min(0) - 10, p.max(0) + 10)
    k = city.inside(xy, p) if len(z) else np.zeros(0, bool)
    return fr.to(xy[k]), z[k] - np.median(g)


def cells(fr, xy, h, size):
    """Median height per cell whose middle lies in the outline (nan where the scan has nothing)."""
    nx, ny = max(1, math.ceil(fr.w / size)), max(1, math.ceil(fr.d / size))
    X, Y = np.meshgrid((np.arange(nx) + .5) * size, (np.arange(ny) + .5) * size)
    mid = np.stack([X.ravel(), Y.ravel()], -1)
    keep = city.inside(mid, fr.ring if area(fr.ring) > 0 else fr.ring[::-1])
    v = np.full(len(mid), np.nan)
    idx = np.clip((xy / size).astype(int), 0, [nx - 1, ny - 1]) @ [1, nx] if len(h) else np.zeros(0, int)
    for c in np.unique(idx):
        v[c] = np.median(h[idx == c])
    return mid, np.where(keep, v, np.nan), keep, (ny, nx)


def area(p):
    q = np.roll(p, -1, 0)
    return float(np.sum(p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1])) / 2


def plan(i, fr, xy, h, path):
    """The outline with heights, front at the bottom, with rulers."""
    m, N = 60, 1000
    k = (N - 2 * m) / max(fr.w, fr.d)
    im = Image.new("RGB", (int(fr.w * k) + 2 * m, int(fr.d * k) + 2 * m), "#f4f2ec")
    d = ImageDraw.Draw(im)
    at = lambda q: (m + q[0] * k, im.height - m - q[1] * k)
    top = max(np.percentile(h, 99) if len(h) else 1, 1)
    r = max(2, k * 0.45)
    for q, z in zip(xy, h):
        t = min(max(z / top, 0), 1)
        x, y = at(q)
        d.rectangle((x - r, y - r, x + r, y + r), fill=(int(70 + 185 * t), int(100 + 110 * t), int(190 - 110 * t)))
    d.line([at(q) for q in [*fr.ring, fr.ring[0]]], fill="red", width=4)
    size = 5 if max(fr.w, fr.d) < 60 else 10
    mid, v, _, _ = cells(fr, xy, h, size * 0.8)
    for q, z in zip(mid, v):
        if np.isfinite(z):
            d.text(at(q), f"{z:.0f}", fill="black", font_size=20, anchor="mm")
    for t in np.arange(0, fr.w + 1, size):
        d.text((m + t * k, im.height - m + 12), f"{t:.0f}", fill="#444", font_size=18, anchor="ma")
    for t in np.arange(0, fr.d + 1, size):
        d.text((m - 10, im.height - m - t * k), f"{t:.0f}", fill="#444", font_size=18, anchor="rm")
    d.text((im.width / 2, im.height - 4), "FRONT (photo side) - x in metres", fill="#b02010", font_size=20, anchor="ms")
    im.save(path, quality=92)


def table(fr, xy, h):
    size = 5 if max(fr.w, fr.d) < 70 else 8 if max(fr.w, fr.d) < 110 else 10
    mid, v, keep, (ny, nx) = cells(fr, xy, h, size)
    rows = ["y \\ x " + " ".join(f"{(j + .5) * size:4.0f}" for j in range(nx))]
    for r in reversed(range(ny)):
        c = range(r * nx, r * nx + nx)
        rows.append(f"{(r + .5) * size:5.0f} " + " ".join("   ." if not keep[n] else "   ?" if np.isnan(v[n]) else f"{v[n]:4.0f}" for n in c))
    return "\n".join(rows)


num = lambda v, lo, hi, dflt: min(hi, max(lo, float(v))) if isinstance(v, (int, float)) and math.isfinite(v) else dflt
KINDS = {"window", "panel", "pier", "louvers", "portico", "canopy", "dormers", "crenels", "sign", "chimney", "awning"}


def storeys(raw, under=0.0, fallback="#9a6a55"):
    """Storeys in metres, cut up where they exceed the kit's 5 m; returns (list, total height)."""
    out = [{"count": 1, "height": under, "material": "stone", "color": fallback, "window": {"style": "none"}}] if under > 0.2 else []
    for s in raw:
        if isinstance(s, dict):
            out.append({**s, "count": int(num(s.get("count"), 1, 20, 1)), "height": num(s.get("height_m", s.get("height")), 0.2, 80, 3.6)})
    cut = []
    for s in out:
        n = math.ceil(s["height"] / 5) if (s.get("window") or {}).get("style", "none") == "none" or s["height"] > 8 else 1
        cut.append({**s, "height": round(s["height"] / n, 3), "count": s["count"] * n, "band": bool(s.get("band")) and n == 1})
    return cut, sum(s["height"] * s["count"] for s in cut)


def build(fr, design):
    """Kit parts for the game from the model's design."""
    out = []
    for n, q in enumerate((design.get("parts") or [])[:20]):
        if q.get("outline"):
            o = np.array([[float(a), float(b)] for a, b in q["outline"]])
        else:
            (a, b), (c, d) = sorted(map(float, q["x"])), sorted(map(float, q["y"]))
            o = np.array([[a, c], [b, c], [b, d], [a, d]])
        if len(o) < 3 or abs(area(o)) < 0.05:
            continue
        # a hair's breadth per part, so that walls in the same plane don't flicker
        c = (o.min(0) + o.max(0)) / 2
        o = o + np.sign(o - c) * 0.03 * (n % 10)
        at = num(q.get("from_m"), 0, 100, 0)
        st, tall = storeys(q.get("storeys") or [{}], at)
        e, r, co = q.get("entrance"), q.get("roof") or {}, q.get("cornice") or {}
        door = e if isinstance(e, dict) and num(e.get("width_m"), 0, 30, 0) > 0.5 else None
        face = fr.bearing(door.get("side", "front")) if door else fr.face
        way = lambda side: "NESW"[round(fr.bearing(side) / 90) % 4]
        walls = {way(k): {"storeys": storeys(v["storeys"], at)[0], "bay_width_m": num(v.get("bay_m"), 1.2, 15, 4)}
                 for k, v in (q.get("sides") or {}).items() if k in SIDES and isinstance(v, dict) and v.get("storeys")}
        feats = []
        for f in q.get("features") or []:
            if not isinstance(f, dict):
                continue
            f = {**f, "type": {"battlements": "crenels"}.get(f.get("type"), f.get("type"))}
            if f["type"] not in KINDS:
                continue
            f["face"] = fr.bearing(f.pop("side", "front"))
            if f["type"] == "pier":
                f["bottom_m"] = num(f.get("bottom_m"), -2, 100, 0) or -0.5
            if abs(f["face"] - face) < 0.01 and f["type"] in ("portico", "canopy", "panel", "awning"):
                del f["face"]                      # on the entrance's side: lets the kit centre it on the door
                if f["type"] == "panel" and "at" in f and not f.get("repeat"):
                    w = num(f.get("width_m"), 0.2, 80, 3) / max(np.ptp(o, 0)[0 if SIDES.get((door or {}).get("side", "front"), 0) % 180 == 0 else 1], 1)
                    f["from"], f["to"] = num(f["at"], 0, 1, .5) - w / 2, num(f.pop("at"), 0, 1, .5) + w / 2
            feats.append(f)
        kind = r.get("type") if r.get("type") in ("gable", "hip", "arc", "pyramid", "sloped", "shed") else "flat"
        roof = {"type": kind, "height_m": num(r.get("height_m"), 0.3, 60, 3), "color": r.get("color"), "overhang_m": num(r.get("overhang_m"), 0, 3, 0.3),
                "ridge": round((fr.face + (90 if r.get("ridge") == "left_right" else 0)) % 180, 2), "toward": fr.bearing(r.get("toward", "back"))}
        if kind == "pyramid" and len(o) < 3:
            roof["type"] = "flat"
        for k in ("end_color", "end_material"):
            if r.get(k):
                roof[k] = r[k]
        ring = fr.back(o)
        ring = ring if area(ring) > 0 else ring[::-1]
        out.append({"p": [round(v * 10) for v in ring.ravel()], "from_m": at, "face": round(face, 2), "wall_height_m": round(tall + 0.01 * (n % 10), 2), "storeys": st,
                    "bay_width_m": num(q.get("bay_m"), 1.2, 15, 4), "walls": walls, "pilasters": bool(q.get("pilasters")), "trim_color": q.get("trim_color"),
                    "frame_color": q.get("frame_color"), "entrance": door, "cornice": {"height_m": num(co.get("height_m"), 0, 3, 0), "overhang_m": num(co.get("overhang_m"), 0, 2, 0.1), "color": co.get("color")},
                    "roof": roof, "features": feats, "o": o.tolist(), "name": str(q.get("name", n))[:30]})
    assert out, "no parts"
    settle(out)
    return out


def settle(parts):
    """Carry blocks that hang above what is under them (chimneys, rooftop plant) down to it."""
    for q in parts:
        o = np.array(q["o"])
        mid = (o.min(0) + o.max(0)) / 2
        pts = np.vstack([mid, mid + (o - mid) * 0.7])
        under = height_at([r for r in parts if r is not q and r["from_m"] < q["from_m"]], pts).min()
        gap = q["from_m"] - under
        if under > 0.5 and gap > 0.3 and q["wall_height_m"] - q["from_m"] > 1.2:
            q["from_m"] = round(max(0.0, under - 0.5), 2)


def height_at(parts, pts):
    """Height of the parts' roofs at points of the frame."""
    best = np.zeros(len(pts))
    for q in parts:
        o = np.array(q["o"]); o = o if area(o) > 0 else o[::-1]
        k = city.inside(pts, o)
        lo, hi = o.min(0), o.max(0)
        t = 1 - np.abs(2 * (pts - lo) / np.maximum(hi - lo, 0.1) - 1)       # 0 at the edges, 1 in the middle
        along = (q["roof"]["ridge"] - q["face"]) % 180
        fr_back = min(along, 180 - along) < 45
        a, kind = t[:, 0] if fr_back else t[:, 1], q["roof"]["type"]
        rise = {"gable": a, "arc": 1 - (1 - a) ** 2, "hip": np.minimum(a, np.minimum(t[:, 0] * np.ptp(o, 0)[0], t[:, 1] * np.ptp(o, 0)[1]) / max(min(np.ptp(o, 0)) / 2, .1) / 1),
                "pyramid": t.min(1), "sloped": np.minimum(1, t.min(1) * 3), "shed": np.full(len(pts), .5)}.get(kind, np.zeros(len(pts)))
        best = np.where(k, np.maximum(best, q["wall_height_m"] + np.clip(rise, 0, 1) * q["roof"]["height_m"]), best)
    return best


def differences(fr, parts, xy, h):
    """(mean height error in metres, uncovered share, text for the model)."""
    size = max(3.0, max(fr.w, fr.d) / 24)
    mid, v, keep, _ = cells(fr, xy, h, size)
    mine = height_at(parts, mid)
    ok = np.isfinite(v)
    err = np.abs(mine - v)[ok].mean() if ok.any() else 0.0
    bare = keep & (mine < 0.5)
    lines, used = [], np.zeros(len(mid), bool)
    diff = np.where(ok, mine - v, 0)
    for j in np.argsort(-np.abs(diff)):
        if abs(diff[j]) < max(2.5, 0.12 * np.nanmax(v)) or len(lines) >= 8:
            break
        if used[j]:
            continue
        near = ok & ~used & (np.abs(mid - mid[j]).max(1) < size * 2.6) & (np.sign(diff) == np.sign(diff[j])) & (np.abs(diff) > 2)
        used |= near
        if near.sum() < 2:
            continue
        a, b = mid[near].min(0) - size / 2, mid[near].max(0) + size / 2
        lines.append(f"- x {max(a[0], 0):.0f}-{min(b[0], fr.w):.0f}, y {max(a[1], 0):.0f}-{min(b[1], fr.d):.0f}: the scan shows about {np.median(v[near]):.0f} m, yours is {np.median(mine[near]):.0f} m"
                     + (" (nothing there)" if np.median(mine[near]) < 0.5 else ""))
    for q in parts:
        lo, hi = np.array(q["o"]).min(0), np.array(q["o"]).max(0)
        if (lo < -6).any() or hi[0] > fr.w + 6 or hi[1] > fr.d + 6:
            lines.append(f"- part \"{q['name']}\" reaches well outside the outline (x {lo[0]:.0f}-{hi[0]:.0f}, y {lo[1]:.0f}-{hi[1]:.0f})")
    return float(err), float(bare.sum() / max(keep.sum(), 1)), "\n".join(lines) or "- none worth mentioning"


def ask(what, prompt, images, parse):
    """Up to three goes at a usable answer."""
    for k in range(3):
        t = time.time()
        try:
            text, use = model.ask(MODEL, prompt, images, max_tokens=32000)
            return parse(text)
        except Exception as e:
            log(f"{what}: {repr(e)[:120]} after {time.time() - t:.0f} s")
            time.sleep(20 * k)
    return None


def relaxed(text):
    """The JSON object in an answer, forgiving comments and trailing commas."""
    t = text[text.index("{"):text.rindex("}") + 1]
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        t = re.sub(r'("(?:[^"\\]|\\.)*")|//[^\n]*', lambda m: m[1] or "", t)
        return json.loads(re.sub(r",(\s*[}\]])", r"\1", t))


def brief(s, fr, xy, h):
    n = f"The building is {s['name']}. " if s.get("name") else ""
    gaps = " Cells marked ? have no data: the scan is older than that part, or it was hidden." if len(h) else ""
    return (f"{n}The outline measures {fr.w:.1f} m along the front and {fr.d:.1f} m to the back. Outline corners (x, y): "
            + " ".join(f"({a:.1f}, {b:.1f})" for a, b in fr.ring[:60]) + f".\nScanned roof heights in metres, back row first, '.' is outside the outline:{gaps}\n{table(fr, xy, h)}")


REDO = """
This is correction round {n}. The images after the plan show YOUR building in the game: from the photo's direction, then from its front left and front right, above. Your design so far is below.

Heights compared with the scan:
{diff}

Go through it like a critic who knows the building:
- Massing: blocks missing, too high or low, or in the wrong place? Wrong roof shape or direction? Use the list above.
- Against photo 1, part by part: wall colour, number of storeys, window pattern and size, the entrance, and what people remember. What is missing or clearly off?
- Anything that looks broken: floating, cut off, blank slabs, details hidden inside another part or on a side nobody sees.
Decide quickly: change what matters most and don't weigh every number. Then reply with the complete corrected JSON, in the same format, with what you changed in "notes". Keep what is already right.

Your design so far:
{design}"""


def views(s, tag):
    """Cameras for the front and both front corners, with the pictures' paths."""
    cams = {"front": s["cam"], "left": game.corner(s["b"], s["face"], 48, s["height_m"]), "right": game.corner(s["b"], s["face"], -48, s["height_m"])}
    return [(c, OUT / f"{s['b']}_{tag}_{v}.jpg") for v, c in cams.items()]


def run(sites, rounds=3):
    """sites need b, key, name, face, height_m, cam, photo and optionally more: [(path, description)]."""
    for s in sites:
        fr = s["frame"] = Frame(s["b"], s["face"])
        s["scan"] = scan(s["b"], fr)
        plan(s["b"], fr, *s["scan"], OUT / f"{s['b']}_plan.jpg")
        s["tries"] = []
    for n in range(1, rounds + 1):
        def one(s):
            more = s.get("more") or []
            others = "".join(f"Image {k + 2} is another photo of it, {t}. " for k, (_, t) in enumerate(more)) + f"Image {len(more) + 2} is the PLAN. "
            pics = [s["photo"], *[p for p, _ in more], str(OUT / f"{s['b']}_plan.jpg")]
            text = PROMPT.replace("{others}", others) + "\n" + brief(s, s["frame"], *s["scan"])
            if s["tries"]:
                last = s["tries"][-1]
                text += "\n" + REDO.format(n=n, diff=last["diff"], design=json.dumps(last["design"], separators=(",", ":")))
                pics += [str(OUT / f"{s['b']}_r{last['round']}_{v}.jpg") for v in ("front", "left", "right")]

            def parse(t):
                d = relaxed(t)
                return d, build(s["frame"], d)
            got = ask(f"{s['b']} round {n}", text, pics, parse)
            if not got:
                return print(s["name"], "round", n, "failed", flush=True)
            d, parts = got
            err, bare, diff = differences(s["frame"], parts, *s["scan"])
            s["tries"].append({"round": n, "design": d, "parts": parts, "err": err, "bare": bare, "diff": diff})
            (OUT / f"{s['b']}_r{n}.json").write_text(json.dumps({"design": d, "parts": parts, "err": err, "bare": bare, "diff": diff}))
            print(f"{s['name'][:34]:34s} round {n}: {len(parts):2d} parts, height error {err:.1f} m, uncovered {bare:.0%}", flush=True)
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(one, sites))
        fresh = [s for s in sites if s["tries"] and s["tries"][-1]["round"] == n]
        if fresh:
            game.shoot({s["key"]: {"parts": s["tries"][-1]["parts"]} for s in fresh}, [v for s in fresh for v in views(s, f"r{n}")])
