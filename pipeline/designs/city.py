"""The game's buildings and the LiDAR survey: outlines, walls, heights and cameras.

Buildings go by their index in map.json. Metres, x east and y north, unless a function says otherwise.
"""
import json
import math

import numpy as np
from PIL import Image

from config import DATA, LIDAR, SIM

W, H = 960, 720          # size of pictures taken of the game
LAT0, LON0 = 40.107, -88.226
MX, MY = 111320.0 * math.cos(math.radians(LAT0)), 110574.0


def ring(b):
    p = np.array(b["p"], float).reshape(-1, 2) / 10
    x, y = p.T
    ccw = np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y) > 0
    return p if ccw else p[::-1]


def signed(a):
    return (a + 180) % 360 - 180


def polygon_area(p):
    x, y = p.T
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))


def inside(xy, p):
    q = np.roll(p, -1, 0)
    x, y = xy[:, :1], xy[:, 1:]
    dy = np.where(q[:, 1] == p[:, 1], 1e-9, q[:, 1] - p[:, 1])
    hit = ((p[:, 1] > y) != (q[:, 1] > y)) & (x < (q[:, 0] - p[:, 0]) * (y - p[:, 1]) / dy + p[:, 0])
    return hit.sum(1) % 2 == 1


def near(pts, lo, hi):
    i, j = np.searchsorted(pts.x, [lo[0], hi[0]])
    q = pts[i:j]
    q = q[(q.y >= lo[1]) & (q.y <= hi[1])]
    return np.c_[q.x, q.y], np.asarray(q.z, float)


_L = np.load(LIDAR)
_GROUND, _ROOF = (np.sort(np.rec.fromarrays([_L["x"][k], _L["y"][k], _L["z"][k]], names="x,y,z"), order="x")
                  for k in (_L["c"] == 2, _L["c"] == 6))
M = json.load(open(SIM / "data/map.json"))
B = M["buildings"]
RINGS = [ring(b) for b in B]
LO, HI = np.array([r.min(0) for r in RINGS]), np.array([r.max(0) for r in RINGS])
LABELS = json.load(open(DATA / "commons/labels.json"))


def wall_height(b, p, a, c):
    """Height of the roof edge along walls a[i]->c[i], or the map's height if LiDAR can't say."""
    lo, hi, full = p.min(0), p.max(0), b["h"] / 10
    g_xy, g_z = near(_GROUND, np.minimum(a, c).min(0) - 10, np.maximum(a, c).max(0) + 10)
    xy, z = near(_ROOF, lo, hi)
    if len(z) == 0 or len(g_z) < 5:
        return full
    k = inside(xy, p)
    xy, z = xy[k], z[k] - np.median(g_z)
    # sparse returns or a different height: the building is newer than the survey
    if len(z) < max(8, 0.12 * abs(polygon_area(p))) or abs(np.percentile(z, 90) - full) > 0.3 * full:
        return full
    d = c - a
    t = np.clip(((xy[:, None] - a) * d).sum(2) / np.maximum((d * d).sum(1), 1e-6), 0, 1)
    gap = np.sqrt((((a + t[..., None] * d) - xy[:, None]) ** 2).sum(2)).min(1)
    edge = z[(gap < 3) & (z > 2)]
    return float(np.clip(np.percentile(edge, 60), 2.5, full)) if len(edge) >= 5 else full


def edges(p):
    q = np.roll(p, -1, 0)
    d = q - p
    return p, q, np.hypot(*d.T), np.degrees(np.arctan2(d[:, 1], -d[:, 0])) % 360


def snap(p, hint):
    """Bearing near `hint` that the most wall faces."""
    _, _, L, brg = edges(p)
    near = np.abs(signed(brg - hint)) < 50
    return float(brg[int(np.argmax([(L * near * (np.abs(signed(brg - b)) < 6)).sum() for b in brg]))])


def street_side(p):
    c, best = p.mean(0), (1e9, 0.0)
    for r in M["roads"]:
        if not r.get("n"):
            continue
        for q in np.array(r["p"], float).reshape(-1, 2) / 10:
            d = np.hypot(*(q - c))
            if d < best[0]:
                best = (d, math.degrees(math.atan2(*(q - c))) % 360)
    return best[1]


def blocked(p, q, skip):
    lo, hi = np.minimum(p, q), np.maximum(p, q)
    x = lambda o, u, v: (u[..., 0] - o[..., 0]) * (v[..., 1] - o[..., 1]) - (u[..., 1] - o[..., 1]) * (v[..., 0] - o[..., 0])
    for i in np.where((HI >= lo).all(1) & (LO <= hi).all(1))[0]:
        a, c = RINGS[i], np.roll(RINGS[i], -1, 0)
        if i != skip and (((x(a, c, p) > 0) != (x(a, c, q) > 0)) & ((x(p, q, a) > 0) != (x(p, q, c) > 0))).any():
            return True
    return False


def label(i):
    return B[i].get("n") or LABELS.get(str(i))


def roomy(s):
    """The straight-on camera, raised above obstacles if they force the street view too close."""
    p, a = RINGS[s["b"]], math.radians(s["face"])
    f = np.array([math.sin(a), math.cos(a)])
    rt = np.array([-f[1], f[0]])
    front, mid = (p @ f).max(), ((p @ rt).min() + (p @ rt).max()) / 2
    want = max(s["front_m"] * 0.75, s["height_m"] * 2) + 6
    if np.array([s["cam"]["x"], -s["cam"]["z"]]) @ f - front > 0.75 * want:
        return s["cam"]
    pos, eye = f * (front + want) + rt * mid, s["height_m"] + 0.3 * want
    return {"x": float(pos[0]), "z": float(-pos[1]), "eye": eye, "bearing": (s["face"] + 180) % 360,
            "pitch": -math.degrees(math.atan2(eye - s["height_m"] * 0.45, want)), "fov": 58}


def key(i):
    """What designs are filed under: the building's first vertex in map.json."""
    return f"{B[i]['p'][0]},{B[i]['p'][1]}"


def rectify(pano, heading, bearing, pitch, vfov):
    """Rectilinear view from a level equirectangular panorama, with lifted mid-tones."""
    P = np.asarray(Image.open(pano).convert("RGB"))
    h, w = P.shape[:2]
    F = (H / 2) / math.tan(math.radians(vfov / 2))
    x, y = np.meshgrid(np.arange(W) - W / 2 + 0.5, H / 2 - np.arange(H) - 0.5)
    c, s = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    fwd, up = F * c - y * s, F * s + y * c
    yaw = np.degrees(np.arctan2(x, fwd)) + signed(bearing - heading)
    el = np.degrees(np.arctan2(up, np.hypot(x, fwd)))
    u = ((yaw / 360 + 0.5) * w).astype(int) % w
    v = np.clip(((0.5 - el / 180) * h).astype(int), 0, h - 1)
    return Image.fromarray(lift(P[v, u]))


def lift(a):
    img = a.astype(float)
    lo, hi = np.percentile(img, [1, 98])
    img = np.clip((img - lo) / max(hi - lo, 1), 0, 1)
    img = img ** (math.log(0.42) / math.log(max(0.05, min(0.6, img.mean()))))
    return (img * 255).astype(np.uint8)
