"""Detect individual trees from the LiDAR high-vegetation returns (class 5).

Builds a 1.5 m canopy-height model (top of vegetation minus local ground), finds local maxima
at least 4 m tall and about 5 m apart, and writes x, y (local metres), height and crown radius
to trees.npz.
"""

import glob
import math
import os

import laspy
import numpy as np

OUT = os.path.dirname(os.path.abspath(__file__))
LAT0, LON0 = 40.107, -88.226
MX = 111320.0 * math.cos(math.radians(LAT0))
MY = 110574.0
R = 6378137.0

xs, ys, zs = [], [], []
for f in glob.glob(f"{OUT}/ept/*.laz"):
    las = laspy.read(f)
    c = np.asarray(las.classification)
    k = c == 5
    xs.append(np.asarray(las.x)[k]); ys.append(np.asarray(las.y)[k]); zs.append(np.asarray(las.z)[k])
mx, my, z = np.concatenate(xs), np.concatenate(ys), np.concatenate(zs)
lon = mx / R * 180 / math.pi
lat = (2 * np.arctan(np.exp(my / R)) - math.pi / 2) * 180 / math.pi
x, y = (lon - LON0) * MX, (lat - LAT0) * MY

pts = np.load(f"{OUT}/points.npz")
g = pts["c"] == 2
gx, gy, gz = pts["x"][g], pts["y"][g], pts["z"][g]

G = 1.5
x0, y0 = min(x.min(), gx.min()), min(y.min(), gy.min())
nx, ny = int((max(x.max(), gx.max()) - x0) / G) + 1, int((max(y.max(), gy.max()) - y0) / G) + 1

# ground on a coarser 6 m grid, holes filled from neighbours
C = 4
gi = ((gx - x0) // (G * C)).astype(int) * (ny // C + 1) + ((gy - y0) // (G * C)).astype(int)
cnt = np.bincount(gi, None, (nx // C + 1) * (ny // C + 1))
ground = np.where(cnt > 0, np.bincount(gi, gz, cnt.size) / np.maximum(cnt, 1), np.nan).reshape(nx // C + 1, ny // C + 1)
for _ in range(60):
    if not np.isnan(ground).any():
        break
    p = np.pad(ground, 1, constant_values=np.nan)
    nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
    with np.errstate(all="ignore"):
        ground = np.where(np.isnan(ground), np.nanmean(nb, axis=0), ground)
ground = np.nan_to_num(ground, nan=float(np.nanmean(ground)))

ix = ((x - x0) // G).astype(int)
iy = ((y - y0) // G).astype(int)
chm = np.zeros((nx, ny), np.float32)
hz = z - ground[ix // C, iy // C]
np.maximum.at(chm, (ix, iy), hz.astype(np.float32))

# local maxima in a 7x7 window (about 5 m radius)
pad = 3
P = np.pad(chm, pad)
win = np.max(np.stack([P[pad + dx:pad + dx + nx, pad + dy:pad + dy + ny]
                       for dx in range(-pad, pad + 1) for dy in range(-pad, pad + 1)]), axis=0)
peak = (chm >= win) & (chm >= 4.0) & (chm < 40)
pi, pj = np.nonzero(peak)
h = chm[pi, pj]

# crown radius: mean distance to cells above half height within 8 m, clipped
rad = np.empty(len(h), np.float32)
r = int(8 / G)
for k, (i, j) in enumerate(zip(pi, pj)):
    sub = chm[max(i - r, 0):i + r + 1, max(j - r, 0):j + r + 1]
    n = (sub > 0.5 * h[k]).sum()
    rad[k] = np.clip(math.sqrt(n * G * G / math.pi), 1.5, 7.0)

tx, ty = x0 + (pi + 0.5) * G, y0 + (pj + 0.5) * G
np.savez_compressed(f"{OUT}/trees.npz", x=tx.astype(np.float32), y=ty.astype(np.float32),
                    h=h.astype(np.float32), r=rad)
print(len(h), "trees; median height", float(np.median(h)), "median radius", float(np.median(rad)))
