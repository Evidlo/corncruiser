"""Download USGS 3DEP LiDAR (IL_8County_PlusChampaign_B3_QL1_2019) for the bike-sim area.

Fetches every Entwine Point Tile node down to MAXD that intersects the area, then writes
ground (class 2) and building (class 6) points in local metres to points.npz.

Local frame: x east, y north, metres from (LAT0, LON0), same as the game's map builder.
"""

import json
import math
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import laspy
import numpy as np

BASE = "https://usgs-lidar-public.s3.amazonaws.com/IL_8County_PlusChampaign_B3_QL1_2019"
OUT = os.path.dirname(os.path.abspath(__file__))
MAXD = int(sys.argv[1]) if len(sys.argv) > 1 else 7
S, W, N, E = 40.092, -88.252, 40.122, -88.200
LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0
R = 6378137.0


def merc(lon, lat):
    return lon * math.pi / 180 * R, math.log(math.tan((90 + lat) * math.pi / 360)) * R


def get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


ept = json.loads(get(f"{BASE}/ept.json"))
bx0, by0, bz0, bx1, by1, bz1 = ept["bounds"]
x0, y0 = merc(W, S)
x1, y1 = merc(E, N)
pad = 50.0


def node_box(key):
    d, x, y, _ = map(int, key.split("-"))
    w = (bx1 - bx0) / 2 ** d
    return bx0 + x * w, by0 + y * w, bx0 + (x + 1) * w, by0 + (y + 1) * w


def hits(key):
    a0, b0, a1, b1 = node_box(key)
    return a1 > x0 - pad and a0 < x1 + pad and b1 > y0 - pad and b0 < y1 + pad


nodes = []


def walk_hierarchy(root):
    h = json.loads(get(f"{BASE}/ept-hierarchy/{root}.json"))
    todo = [root]
    while todo:
        key = todo.pop()
        cnt = h.get(key)
        if cnt is None or not hits(key):
            continue
        if cnt == -1:
            walk_hierarchy(key)
            continue
        d, x, y, z = map(int, key.split("-"))
        if cnt > 0:
            nodes.append(key)
        if d < MAXD:
            for dx in (0, 1):
                for dy in (0, 1):
                    for dz in (0, 1):
                        todo.append(f"{d + 1}-{2 * x + dx}-{2 * y + dy}-{2 * z + dz}")


walk_hierarchy("0-0-0-0")
print(len(nodes), "nodes to fetch", flush=True)

os.makedirs(f"{OUT}/ept", exist_ok=True)


def fetch(key):
    path = f"{OUT}/ept/{key}.laz"
    if not os.path.exists(path):
        data = get(f"{BASE}/ept-data/{key}.laz")
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
    return path


with ThreadPoolExecutor(16) as ex:
    paths = list(ex.map(fetch, nodes))
print("downloaded", sum(os.path.getsize(p) for p in paths) / 1e6, "MB", flush=True)

xs, ys, zs, cs = [], [], [], []
for p in paths:
    las = laspy.read(p)
    cls = np.asarray(las.classification)
    keep = (cls == 2) | (cls == 6)
    mx, my = np.asarray(las.x)[keep], np.asarray(las.y)[keep]
    inb = (mx > x0 - pad) & (mx < x1 + pad) & (my > y0 - pad) & (my < y1 + pad)
    xs.append(mx[inb]); ys.append(my[inb]); zs.append(np.asarray(las.z)[keep][inb]); cs.append(cls[keep][inb])
mx, my = np.concatenate(xs), np.concatenate(ys)
lon = mx / R * 180 / math.pi
lat = (2 * np.arctan(np.exp(my / R)) - math.pi / 2) * 180 / math.pi
np.savez_compressed(f"{OUT}/points.npz",
                    x=((lon - LON0) * MX).astype(np.float32), y=((lat - LAT0) * MY).astype(np.float32),
                    z=np.concatenate(zs).astype(np.float32), c=np.concatenate(cs).astype(np.uint8))
c = np.concatenate(cs)
print("points: ground", int((c == 2).sum()), "building", int((c == 6).sum()))
