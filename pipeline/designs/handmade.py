"""Write data/designs/handmade.json: buildings put together from parts, designed one by one.

Coordinates are metres from the middle of the building's box on the map, x east and y north;
heights come from LiDAR, looks from Wikimedia and Mapillary photos. See `addParts` in custom.js
for how the game uses them, and prompts/one_block.md for the design format. On top of that:
roof types gable, arc, hip, pyramid and shed; a ridge at any bearing; walls by compass direction (N, E, S, W); features with
`face` (a compass bearing) and `repeat`; types window, pier, crenels, spire, louvers.

Usage: python pipeline/designs/handmade.py [OUT.json]
"""
import gzip
import json
import sys
from pathlib import Path

SIM = Path(__file__).resolve().parents[2]
N, E, S, W = 0, 90, 180, 270
MADE = {}


def win(style="rect", w=0.45, h=0.6, sill=0.2, group=1, px=1, py=2, sur="none"):
    return {"style": style, "width": w, "height": h, "sill": sill, "group": group,
            "panes_x": px, "panes_y": py, "surround": sur}


BLANK = win("none")


def st(height, color, window=BLANK, material="brick", band=False, count=1, whole=False):
    """One storey, in metres. `whole` keeps the windows of one taller than 5 m in a single row."""
    return {**({"whole": True} if whole else {}), "count": count, "height": height, "material": material, "color": color, "band": band, "window": window}


def split(storeys):
    """The kit takes storeys of at most 5 m, so cut up taller stretches of wall."""
    out = []
    # only proportions matter to the game, so a tall storey can stay whole if all are scaled down
    k = min([1, *(5 / s["height"] for s in storeys if s.get("whole"))])
    for s in storeys:
        s = {i: v for i, v in s.items() if i != "whole"}
        s["height"] *= k
        n = max(1, -(-s["height"] // 5.001))
        out.append({**s, "height": round(s["height"] / n, 3), "count": int(s["count"] * n), "band": s["band"] and n < 2})
    return out


def rect(x0, x1, y0, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def part(outline, storeys, roof=("flat", 0, "#6f7378"), features=(), face=S, at=0.0, bay=4.0, walls=None, cornice=(0, 0, "#cccccc"),
         trim="#d8ccb4", frame="#e8e6e0", door=None, pilasters=False, **roof_more):
    """One block standing `at` metres above the ground; storeys are given in metres."""
    under = [st(at, storeys[0]["color"], material=storeys[0]["material"])] if at else []
    tall = at + sum(s["height"] * s["count"] for s in storeys)
    storeys = split(under + list(storeys))
    other = {k: {"storeys": split(under + v), "bay_width_m": (bays or {}).get(k, bay)} for bays in [roof_more.pop("bays", None)]
             for k, v in (walls or {}).items()}
    return {"p": outline, "from_m": at, "face": face, "wall_height_m": round(tall, 2), "storeys": storeys, "bay_width_m": bay,
            "walls": other, "pilasters": pilasters, "trim_color": trim, "frame_color": frame, "entrance": door,
            "cornice": {"height_m": cornice[0], "overhang_m": cornice[1], "color": cornice[2]},
            "roof": {"type": roof[0], "height_m": roof[1], "color": roof[2], **roof_more}, "features": list(features)}


def w(at, width, bottom, top, face=None, shape="rect", **k):
    return {"type": "window", "at": at, "width_m": width, "bottom_m": bottom, "top_m": top, "shape": shape,
            **({} if face is None else {"face": face}), **k}


def panel(at, width, bottom, top, color, face=None, depth=0.12, material="plain", **k):
    return {"type": "panel", "at": at, "width_m": width, "bottom_m": bottom, "top_m": top, "color": color, "depth_m": depth,
            "material": material, **({} if face is None else {"face": face}), **k}


def along(x0, x1):
    """Position along a south or west-to-east front running x0..x1, from a coordinate."""
    return lambda x: (x - x0) / (x1 - x0)


# ---- Literatures, Cultures & Linguistics: a brick box of offices overhanging two recessed floors
def lcl():
    B, D = "#a5573f", "#8d4a36"
    dark = dict(color="#262b30", frame_color="#3a2f2a", frame_m=0.1)
    x0, x1, y0, y1 = -35.2, 35.2, -18.3, 18.2
    body = part(rect(x0 + 2, x1 - 2, y0 + 2, y1 - 2), [
        st(3.4, "#5d3a2f", win("ribbon", 1, 0.62, 0.1, px=3, py=1)), st(3.7, B, win("rect", 0.62, 0.5, 0.36, group=2)), st(3.7, B, win("rect", 0.62, 0.5, 0.36, group=2))],
        bay=5.0, frame="#3a2f2a")
    piers = []
    for face, n, long in ((S, 12, 1), (N, 12, 1), (E, 6, 0), (W, 6, 0)):
        piers += [{"type": "pier", "face": face, "repeat": n, "from": 0, "to": 1, "width_m": 1.3, "depth_m": 1.9, "top_depth_m": 1.2,
                   "bottom_m": -1, "top_m": 10.9, "color": B, "material": "brick"},
                  # spandrels between the recessed floors
                  panel(0.5, 66 if long else 32, 3.5, 4.7, B, face, 0.9, "brick"), panel(0.5, 66 if long else 32, 7.2, 8.4, B, face, 0.9, "brick")]
    body["features"] = piers
    top = part(rect(x0, x1, y0, y1), [st(0.5, "#d9d2c6", material="concrete"), st(4.1, B, win("rect", 0.42, 0.42, 0.36))], at=10.7, bay=3.1,
               cornice=(0.25, 0.08, "#6b4a40"), frame="#2b2b2b", roof=("flat", 0, "#8c8a86"))
    top["features"] = [panel(0.5, 70.8 if f in (N, S) else 37, 12.35, 12.65, D, f, 0.22, "brick") for f in (N, E, S, W)]
    corners = [part(rect(*c), [st(10.8, B)]) for c in ((x0, x0 + 3.4, y0, y0 + 3.4), (x1 - 3.4, x1, y0, y0 + 3.4), (x0, x0 + 3.4, y1 - 3.4, y1), (x1 - 3.4, x1, y1 - 3.4, y1))]
    plant = part(rect(-25.5, 33, -9, 6.5), [st(4, "#3b4045", material="metal")], roof=("sloped", 0.8, "#33383d"), at=15.2, inset_m=0.8)
    plant["features"] = [{"type": "pier", "face": f, "repeat": n, "from": 0, "to": 1, "width_m": 0.35, "depth_m": 0.5, "top_depth_m": 0.2, "bottom_m": 15.2, "top_m": 19,
                          "color": "#2c3034", "material": "plain"} for f, n in ((S, 24), (N, 24), (E, 7), (W, 7))]
    wall = part(rect(x1 - 1, x1 + 2.4, y0 - 2.4, y0 + 9), [st(2.6, B)], cornice=(0.15, 0.05, D))
    wall["solid"] = True
    return [body, top, plant, wall, *corners]


# ---- Chemistry Annex: long classical front on the north, towards the mall
def annex():
    B, L = "#8f4f42", "#c9ae8c"
    tall = win("rect", 0.5, 0.74, 0.06, px=3, py=4, sur="none")
    floors = [st(3.3, L, win("rect", 0.42, 0.36, 0.3, px=2, py=2), "stone", True), st(3.9, B, tall), st(3.9, B, tall),
              st(0.9, L, material="stone", band=True), st(2.6, B, win("rect", 0.46, 0.7, 0.14, px=2, py=3))]
    main = part(rect(-31.2, 31.2, -7.2, 7.3), floors, ("hip", 2.4, "#6a6a68"), face=N, bay=4.16, cornice=(0.6, 0.5, L), trim=L, frame="#e9e4d8",
                ridge="ew", overhang_m=0.4)
    spandrel = [panel(0, 2.1, 6.45, 7.35, L, f, 0.1, "stone", repeat=15, **{"from": 0, "to": 1}) for f in (N, S)]
    for s in spandrel:
        s.pop("at")
    c = 0.5
    main["features"] = [
        *spandrel,
        panel(c, 6.2, 0, 7.2, L, N, 0.45, "stone"), panel(c - 0.0425, 0.85, 7.2, 8.4, L, N, 0.45, "stone"), panel(c + 0.0425, 0.85, 7.2, 8.4, L, N, 0.45, "stone"),
        # the stair windows replace the ordinary ones over the door
        panel(c, 6.0, 7.2, 11.0, B, N, 0.2, "brick"),
        *[w(c + k * 0.0235, 1.05, 7.5, 10.8, N, depth_m=0.14, frame_m=0.1, panes_y=4, color="#5d6b76", frame_color="#4b5458") for k in (-1, 0, 1)],
        w(c, 4.6, 0.3, 3.7, N, depth_m=0.4, frame_m=0.3, panes_x=3, color="#2e211b", frame_color="#4a3226", bar_m=0.25),
        {"type": "sign", "face": N, "at": c, "width_m": 5.2, "height_m": 1.0, "bottom_m": 4.6, "depth_m": 0.52, "text": "CHEMISTRY ANNEX", "color": "#6e5a44", "background": L},
        panel(c, 3.2, 12.0, 14.4, "#b98d74", N, 0.1, "stone")]
    walls = [part(rect(a, b, 10.5, 11), [st(1.2, "#8f4a3a")], cornice=(0.12, 0.08, "#a8765f")) for a, b in ((-30, -5), (5, 30))]
    return [main, *walls]


# ---- School of Information Sciences: steep-roofed brick wings around a forecourt on the north
def gslis():
    B, R, T = "#9a5b45", "#4b4644", "#7d4636"
    pane = win("rect", 0.5, 0.62, 0.2, group=3, px=1, py=2)
    wing = [st(4.1, B, pane, band=True), st(3.7, B, pane)]
    glass = dict(color="#4d6072", frame_color="#3b332f", frame_m=0.12)
    east = part(rect(12.2, 28.4, -19.2, 14.6), wing, ("gable", 7.2, R), face=N, bay=5, trim=T, frame="#4a403a", ridge="ns", overhang_m=0.1, end_color=B,
                walls={"N": [st(7.8, B)]})
    at = along(28.4, 12.2)
    east["features"] = [w(at(x), 1.1, 9.0, 11.3, N, panes_y=2, **glass) for x in (18.5, 20.3, 22.1)] + [
        w(at(x), 1.5, 4.6, 7.0, N, panes_x=2, **glass) for x in (15.3, 25.4)] + [w(at(20.3), 2.6, 4.2, 7.4, N, "arch", panes_x=3, panes_y=3, **glass)] + [
        w(p, 1.2, 8.6, 10.8, S, panes_y=2, **glass) for p in (0.36, 0.5, 0.64)]
    terrace = part(rect(12.2, 28.5, 14.6, 19.0), [st(3.0, B)], cornice=(0.2, 0.1, T))
    terrace["features"] = [panel(0, 1.1, 2.0, 2.7, "#3a2a24", f, 0.08, repeat=n, **{"from": 0.03, "to": 0.97}) for f, n in ((N, 8), (E, 2))]
    main = part(rect(-25, 12.3, -7.1, 6.2), [st(4.1, B, pane, band=True), st(3.6, B, pane)], ("gable", 6.8, R), face=N, bay=5.2, trim=T, frame="#4a403a",
                ridge="ew", overhang_m=0.3, end_color=B)
    dormers = [part(rect(x - 1.5, x + 1.5, y0, y1), [st(3.6, "#5a504b", win("rect", 0.7, 0.4, 0.5, group=2), "siding")], ("gable", 1.3, R), face=N, at=7.4, bay=3, ridge="ns")
               for x in (-20, -10.5, -4.5) for y0, y1 in ((-6.3, 0), (0, 5.5))]
    entry = part(rect(4.2, 9.8, 5, 8.6), [st(7.6, B)], ("gable", 5.0, R), face=N, ridge="ns", overhang_m=0.1, end_color=B)
    entry["features"] = [w(0.5, 2.3, 0.1, 3.5, N, "arch", color="#a5581f", frame_color="#b79b7c", frame_m=0.35, panes_x=2, bar_m=0.1),
                         panel(0.5, 0.8, 4.3, 5.3, "#cfc6b0", N, 0.1, "stone"), w(0.5, 0.9, 7.0, 9.2, N, **glass),
                         {"type": "pier", "face": N, "at": 0.05, "width_m": 0.9, "depth_m": 1.5, "top_depth_m": 0.2, "top_m": 6.5, "color": B, "material": "brick"}]
    west = part(rect(-28.5, -14.6, 5.5, 9.3), [st(3.9, B, pane, band=True), st(3.6, B, pane), st(3.2, B, pane)], face=N, bay=4.6, trim=T, frame="#4a403a", cornice=(0.3, 0.15, T))
    annex = part(rect(-28.5, -25, -7.2, 5.5), [st(6.4, B, pane)], face=W, bay=4.5, frame="#4a403a", cornice=(0.3, 0.1, T))
    court = part(rect(-28.6, -14.6, 9.3, 19.2), [st(3.3, B)], cornice=(0.2, 0.1, T))
    court["features"] = [panel(0, 1.5, 1.5, 2.8, "#cfc6b4", f, 0.08, "stone", repeat=3, **{"from": 0.05, "to": 0.95}) for f in (N, E, W)]
    for q in (terrace, court):
        for f in q["features"]:
            f.pop("at")
    chimney = part(rect(1.5, 3.3, -1, 1), [st(16.6, B)], cornice=(0.25, 0.12, T))
    return [east, terrace, main, *dormers, entry, west, annex, court, chimney]


# ---- Campus Recreation Center East: octagonal glass lobby between two gyms
def crce():
    B, L, C, M = "#a34f3c", "#d6c7ae", "#eef0f0", "#8d9aa5"
    grid = dict(color="#3d5568", frame_color=C)
    gym = lambda o, f: part(o, [st(1.1, L, material="stone"), st(4.2, B), st(0.4, L, material="stone"), st(3.7, B), st(1.6, C, material="metal")], ("flat", 0, "#9aa4ab"),
                            face=f, cornice=(0.4, 0.7, C))
    sw = gym(rect(-39.9, -6.3, -35.2, 8.1), S)
    stone = lambda n, f, a=0.04, b=0.96, lo=5.2, hi=8.4, wd=2.3: [
        {"type": "panel", "width_m": wd + 1.2, "bottom_m": lo - 0.5, "top_m": hi + 0.5, "color": L, "depth_m": 0.1, "material": "stone", "face": f, "repeat": n, "from": a, "to": b},
        {"type": "window", "width_m": wd, "bottom_m": lo, "top_m": hi, "face": f, "repeat": n, "from": a, "to": b, "depth_m": 0.06, "panes_x": 3, "panes_y": 5, "frame_m": 0.14, **grid}]
    sw["features"] = [*stone(5, S), *stone(4, W),
                      {"type": "window", "width_m": 1.7, "bottom_m": 1.2, "top_m": 3.2, "face": S, "repeat": 5, "from": 0.04, "to": 0.96, "panes_x": 2, "panes_y": 2, **grid},
                      {"type": "pier", "face": S, "repeat": 4, "from": 0.13, "to": 0.87, "width_m": 1.4, "depth_m": 1.1, "top_m": 6.4, "color": B, "material": "brick", "cap_color": L},
                      {"type": "pier", "face": S, "repeat": 4, "from": 0.13, "to": 0.87, "width_m": 0.3, "depth_m": 0.3, "top_depth_m": 1.9, "bottom_m": 6.4, "top_m": 8.9, "color": C, "material": "plain"},
                      {"type": "canopy", "face": S, "from": 0.03, "to": 0.99, "bottom_m": 8.9, "height_m": 0.18, "depth_m": 2.0, "color": C}]
    se = gym(rect(12.8, 45.8, -42.8, 15.5), S)
    se["features"] = [*stone(5, S), *stone(8, E),
                      {"type": "panel", "width_m": 0.35, "bottom_m": 1.1, "top_m": 9.4, "color": C, "depth_m": 0.2, "face": E, "repeat": 7, "from": 0.07, "to": 0.93}]
    humps = [part(rect(x0, x1, y0, y1), [st(0.3, M, material="metal")], ("arc", 4.2, M), at=10.9, ridge="ns", overhang_m=0, end_color=M, end_material="metal")
             for x0, x1, y0, y1 in ((-38, -8.2, -33, 6.5), (14.5, 44, -40.5, 14))]
    north = part(rect(-31.5, 45.4, 17, 49), [st(1, L, material="stone"), st(5.4, B, win("rect", 0.3, 0.4, 0.4, px=2, py=3)), st(0.8, C, material="metal")], ("gable", 4, M), face=N, bay=7.5,
                 ridge="ew", overhang_m=0.5, end_color=B, frame=C)
    middle = part(rect(-8, 13, -31, 17.1), [st(9, B)], ("flat", 0, "#a7abad"), cornice=(0.4, 0.2, C))
    nw = part(rect(-31.5, -7.9, 8, 17.1), [st(1, L, material="stone"), st(5.9, B)], cornice=(0.5, 0.3, C), face=W)
    low = part(rect(-46, -39.8, -11.9, 8.1), [st(0.8, L, material="stone"), st(2.8, B), st(0.6, C, material="metal")], face=W, cornice=(0.2, 0.2, C))
    # octagon: middle (3.3, -36.8), flat sides towards south and the diagonals
    r, cx, cy = 12.6, 2.6, -36.8
    k = r * 0.4142
    octa = lambda q: [(cx + a * q / r, cy + b * q / r) for a, b in ((-k, -r), (k, -r), (r, -k), (r, k), (k, r), (-k, r), (-r, k), (-r, -k))]
    lobby = part(octa(r), [st(1.6, L, material="stone"), st(9.2, B), st(0.45, L, material="stone"), st(1.8, B), st(1.15, C, material="metal")], ("flat", 0, M), face=S, cornice=(0.35, 0.6, C))
    lobby["features"] = [x for f in (S, 135, 225, E, W) for x in (
        panel(0.5, 7.6, 10.2, 11.0, C, f, 0.2), panel(0.5, 7.6, 3.4, 4.3, C, f, 0.35),
        w(0.5, 7.2, 4.3, 10.2, f, panes_x=4, panes_y=7, frame_m=0.1, bar_m=0.12, **grid), w(0.5, 7.2, 0.1, 3.4, f, panes_x=4, panes_y=1, frame_m=0.1, bar_m=0.12, **grid))]
    tiers = [part(octa(r + 0.3), [st(0.2, M, material="metal")], ("sloped", 1.9, M), at=14.2, inset_m=5.2), part(octa(6.6), [st(0.8, "#6d7a85", material="metal")], ("sloped", 0.9, M), at=15.6, inset_m=3.2),
             part(octa(3.3), [st(0.7, "#6d7a85", material="metal")], ("pyramid", 0.9, M), at=16.9, overhang_m=0.3)]
    fence = [part(rect(x, x + 0.9, -41.6, -40.7), [st(2.0, B), st(0.25, L, material="stone")]) for x in range(-39, -11, 5)]
    for f in fence:
        f["features"] = [{"type": "spire", "sides": 8, "color": "#f4f4f0", "profile": [[0.1, 2.2], [0.3, 2.5], [0.3, 2.75], [0, 3.0]]}]
    rail = part(rect(-39, -13.5, -41.3, -41.1), [st(1.5, "#9fb0bf", material="metal")])
    rail["solid"] = True
    return [sw, se, *humps, north, middle, nw, low, lobby, *tiers, *fence, rail]


# ---- Community United Church of Christ: buff brick, red roofs, battlemented tower
def community():
    B, L, R, R2 = "#c3a066", "#b9ad93", "#a8483c", "#7e3a34"
    dark = dict(color="#3a2a28", frame_color=L, frame_m=0.25)
    nave = part(rect(-10.6, 6.4, -14.2, 7), [st(9.2, B)], ("gable", 7.4, R), face=E, ridge="ns", overhang_m=0.05, end_color=B)
    nave["features"] = [{"type": "window", "face": W, "repeat": 5, "from": 0.04, "to": 0.96, "width_m": 1.8, "bottom_m": 3, "top_m": 7.6, "shape": "arch", "panes_x": 2, "panes_y": 3, **dark},
                        w(0.5, 0.8, 12.2, 14, N, **dark)]
    # coped gables standing a little above the roof
    cope = [part(rect(-10.9, 6.7, y, y + 0.7), [st(9.4, B)], ("gable", 7.9, L), face=N, ridge="ns", overhang_m=0, end_color=B) for y in (-14.5, 6.6)]
    apse = part([(-10, -14.2), (-7, -17.6), (-4.8, -20), (-0.8, -19.9), (1.5, -17.2), (4.5, -14.2)], [st(1, L, material="stone"), st(8.2, B)], ("pyramid", 3, R), face=S, overhang_m=0.3)
    apse["features"] = [w(0.5, 1.8, 4.6, 6.4, S, "round", **dark)]
    aisle = part(rect(6.3, 13, -17.2, 5), [st(1.9, B, win("rect", 0.3, 0.45, 0.3), band=True), st(4.3, B, win("rect", 0.5, 0.5, 0.2, group=2, px=1, py=2, sur="full"))], face=E, bay=4.1,
                 trim=L, frame="#5a3430", cornice=(0.35, 0.12, L))
    aisle["features"] = [{"type": "pier", "face": E, "repeat": 6, "from": -0.09, "to": 1.09, "width_m": 0.6, "depth_m": 0.6, "top_depth_m": 0.3, "top_m": 5.2, "color": B, "material": "brick", "cap_color": L},
                         {"type": "crenels", "width_m": 2.1, "height_m": 0.35, "depth_m": 0.4, "color": L}]
    tower = part(rect(4.6, 12, 4.6, 12), [st(17, B), st(0.4, L, material="stone"), st(1.7, B)], ("flat", 0, "#6b6257"), face=E)
    tower["features"] = [x for f in (N, E, S, W) for x in (
        panel(0.5, 4.9, 10.4, 16.6, L, f, 0.08, "stone"),
        *[w(0.5 + k * 0.19, 0.95, 10.9, 15.2, f, color="#3b3a36", frame_color=L, frame_m=0.12, panes_y=9, bar_m=0.16, depth_m=0.02) for k in (-1, 0, 1)],
        panel(0.08, 1.2, 0, 14, B, f, 0.5, "brick"), panel(0.92, 1.2, 0, 14, B, f, 0.5, "brick"),
        panel(0.08, 1.3, 14, 14.4, L, f, 0.55, "stone"), panel(0.92, 1.3, 14, 14.4, L, f, 0.55, "stone"))] + [
        {"type": "crenels", "width_m": 1.15, "height_m": 1.0, "depth_m": 0.5, "color": B, "material": "brick"}] + [w(0.5, 1.5, 7.6, 9.2, f, panes_x=2, **dark) for f in (N, E)]
    porch = part(rect(11.8, 14.4, 5, 12), [st(6.6, B)], face=E, cornice=(0.4, 0.15, L))
    porch["features"] = [w(0.5, 3.2, 0.9, 5.6, E, "arch", color="#2f2926", frame_color=L, frame_m=0.6), panel(0.5, 5.4, 6.4, 7.5, B, E, 0.1, "brick"),
                         panel(0.5, 5.5, 7.5, 7.8, L, E, 0.18, "stone"), panel(0.5, 4.2, -0.5, 0.9, L, E, 1.2, "stone"), panel(0.5, 4.2, -0.5, 0.45, L, E, 2.2, "stone")]
    hall = part([(-14.3, 7), (4.7, 7), (14.2, 12.2), (11.4, 15.2), (11.3, 19.9), (-14.3, 19.6)], [st(0.9, "#b5713f"), st(2.9, B, win("rect", 0.42, 0.8, 0.05, group=2, py=2))], face=N, bay=3.4, frame="#4a2d28")
    hall["features"] = [{"type": "pier", "face": N, "repeat": 8, "from": 0, "to": 1, "width_m": 0.7, "depth_m": 0.5, "top_m": 3.8, "color": B, "material": "brick"}]
    roof = part(rect(-15, 12.2, 5.5, 20.7), [st(0.25, R2, material="plain")], ("hip", 3.6, R2), at=3.8, ridge="ew", overhang_m=0.3)
    corner = part([(9, 8), (14.6, 12), (11.8, 15.6), (9, 16)], [st(0.6, "#b5713f"), st(3.1, "#33302e", win("curtain"), "metal")], ("pyramid", 1.6, R2), face=45, overhang_m=0.9, frame="#4a2d28", bay=1.7)
    chimney = part(rect(-9, -7.6, 8.5, 9.9), [st(10.5, B)], cornice=(0.2, 0.1, L))
    return [nave, *cope, apse, aisle, tower, porch, hall, roof, corner, chimney]


# ---- Salem Baptist Church: brick church of 1908 beside a low modern hall
def salem():
    B, B2, WH, R = "#93503f", "#8a4a40", "#f0f0ec", "#8f9290"
    arch = lambda at, wd, lo, hi, f, **k: w(at, wd, lo, hi, f, "arch", color="#55636e", frame_color=WH, frame_m=0.14, panes_y=2, **k)
    church = part(rect(-27.4, -15.9, -15, 16.7), [st(2.2, B2), st(5.4, B, win("arched", 0.36, 0.6, 0.2, py=2, sur="lintel"))], ("gable", 5.0, R), face=S, bay=4.4, ridge="ns",
                  overhang_m=0.4, end_color=B, frame=WH, trim=WH, walls={"S": [st(7.6, B)]})
    # the gabled front stands a little forward, between a tower and a small bay
    front = part(rect(-24.6, -18.4, -16.4, -14), [st(9.4, B)], ("gable", 3.8, R), face=S, ridge="ns", overhang_m=0.35, end_color=B)
    front["features"] = [w(0.5, 2.9, 6.0, 8.9, S, "round", color="#55636e", frame_color=WH, frame_m=0.28, panes_x=3, panes_y=3, bar_m=0.12),
                         w(0.5, 1.5, 10.0, 10.8, S, "arch", color="#55636e", frame_color=WH, frame_m=0.14),
                         w(0.5, 2.6, 2.3, 4.5, S, color="#2a2523", frame_color=WH, panes_x=2)]
    stoop = part(rect(-24.6, -17.6, -19.6, -16.3), [st(2.3, B2)], cornice=(0.15, 0.08, "#b9aa9a"))
    steps = [part(rect(a, b, -19.5, -17.6), [st(h, B2)]) for a, b, h in ((-26, -24.6, 1.5), (-27.4, -26, 0.75), (-17.6, -16.4, 1.5), (-16.4, -15.2, 0.75))]
    stoop["features"] = [w(0.5, 1.5, 0.8, 1.7, S, color="#6b6a66", frame_color=WH, panes_y=3)]
    shade = part(rect(-25, -17.4, -19, -16.3), [st(0.2, "#8c918d", material="metal")], ("sloped", 0.7, "#8c918d"), at=5.0, inset_m=1.2)
    posts = [part(rect(x, x + 0.16, -18.9, -18.74), [st(2.8, WH, material="plain")], at=2.3) for x in (-24.8, -22.4, -19.8, -17.7)]
    tower = part(rect(-28.3, -24.0, -16.3, -12), [st(2.2, B2), st(7.0, B)], ("sloped", 0.9, R), face=S, cornice=(0.45, 0.5, WH), inset_m=0.7)
    tower["features"] = [arch(a, 0.85, lo, hi, f) for f in (S, W) for lo, hi, ats in ((2.9, 4.9, (0.5,)), (6.0, 8.1, (0.32, 0.68))) for a in ats]
    belfry = part(rect(-27.9, -24.4, -15.9, -12.4), [st(3.5, B)], ("pyramid", 1.8, R), face=S, at=9.8, cornice=(0.2, 0.25, WH), overhang_m=0.45)
    belfry["features"] = [w(a, 0.95, 10.4, 12.6, f, "arch", color=WH, frame_color="#c9c4ba", frame_m=0.12) for f in (N, E, S, W) for a in (0.3, 0.7)]
    bay = part(rect(-18.6, -15.2, -15.9, -11.5), [st(2.2, B2), st(6.0, B)], ("gable", 2.0, R), face=S, cornice=(0.4, 0.35, WH), ridge="ns", overhang_m=0.4, end_color=WH, end_material="siding")
    bay["features"] = [arch(0.5, 0.9, lo, hi, S) for lo, hi in ((2.9, 4.9), (5.8, 7.8))]
    stack = part(rect(-28.9, -27.4, -3, -1.8), [st(11.5, B)], cornice=(0.2, 0.1, B2))
    three = win("arched", 0.62, 0.45, 0.28, group=3, py=1)
    link = part(rect(-16, 0.8, -9.2, 4), [st(3.9, B2, three)], ("hip", 2.6, R), face=S, bay=6, ridge="ew", overhang_m=0.5, frame="#3a302c")
    hall = part(rect(-12.6, 27.6, -9, 16.2), [st(4.2, B2, win("arched", 0.4, 0.45, 0.28, group=4, py=1))], ("gable", 4.9, R), face=E, bay=9, ridge="ew", overhang_m=0.6, end_color=WH,
                end_material="siding", frame="#3a302c")
    cross = part(rect(5.4, 25.5, -14.9, 3), [st(4.1, B2, win("arched", 0.42, 0.45, 0.28, group=4, py=1))], ("gable", 4.6, R), face=S, bay=9.5, ridge="ns", overhang_m=0.7, end_color=WH,
                 end_material="siding", frame="#3a302c")
    cross["features"] = [w(0.5, 1.3, 5.3, 7.2, S, "round", color="#6a5560", frame_color=WH, frame_m=0.12)]
    porch = part([(-1.2, -16.2), (4.6, -16.2), (4.6, -9), (-1.2, -9)], [st(0.7, WH, material="siding")], ("gable", 2.2, R), face=S, at=3.5, ridge="ns", overhang_m=0.5, end_color=WH, end_material="siding")
    cols = [part(rect(x, x + 0.6, y, y + 0.6), [st(3.6, B2)]) for x in (-1.0, 3.8) for y in (-16, -12.4)]
    entry = part(rect(-0.8, 5.5, -10.6, -8), [st(3.9, B2, win("shopfront", 0.8, 0.8, 0.02))], face=S, bay=3, frame="#2c2624")
    sx, sy = 6.6, -8.6
    sq = lambda h: rect(sx - h, sx + h, sy - h, sy + h)
    steeple = [part(sq(1.9), [st(8.6, B2)], ("sloped", 0.9, R), inset_m=0.5, cornice=(0.2, 0.3, WH)), part(sq(1.35), [st(1.5, WH, material="siding")], ("sloped", 0.5, R), at=9.3, inset_m=0.5, cornice=(0.15, 0.2, WH)),
               part(sq(0.75), [st(1.3, WH, win("arched", 0.5, 0.7, 0.1), "siding")], ("pyramid", 1.6, WH), at=11.2, bay=1.4, overhang_m=0.15),
               part(rect(sx - 0.07, sx + 0.07, sy - 0.07, sy + 0.07), [st(1.5, WH, material="plain")], at=14.0), part(rect(sx - 0.45, sx + 0.45, sy - 0.07, sy + 0.07), [st(0.14, WH, material="plain")], at=14.9)]
    stoop["solid"] = True
    return [church, front, stoop, *steps, shade, *posts, tower, belfry, bay, stack, link, hall, cross, porch, *cols, entry, *steeple]


# ---- Wesley United Methodist: limestone Gothic Deco, stepped tower and needle spire
def wesley():
    L, D, R = "#b7afa0", "#a0978a", "#6b6a66"
    stone = lambda h, **k: st(h, L, material="stone", **k)
    slit = dict(color="#2f3436", frame_color=D, frame_m=0.12)
    nave = part(rect(-23.6, -11.6, -25.4, 17), [stone(15.2)], ("gable", 2.9, R), face=E, ridge="ns", overhang_m=0, end_color=L, end_material="stone")
    aisles = [part(rect(a, b, -18, 8.5), [stone(12.4)], ("flat", 0, R), face=f, cornice=(0.3, 0.1, D)) for a, b, f in ((-28.2, -23.5, W), (-11.7, -8.2, E))]
    for q, f in zip(aisles, (W, E)):
        q["features"] = [
            {"type": "window", "face": f, "repeat": 6, "from": 0, "to": 1, "width_m": 1.5, "bottom_m": 2.6, "top_m": 11.2, "panes_x": 2, "panes_y": 6, "bar_m": 0.12, **slit},
            {"type": "pier", "face": f, "repeat": 7, "from": -0.083, "to": 1.083, "width_m": 1.5, "depth_m": 2.6, "top_depth_m": 1.1, "top_m": 13.4, "color": L},
            {"type": "pier", "face": f, "repeat": 7, "from": -0.083, "to": 1.083, "width_m": 0.8, "depth_m": 2.9, "top_depth_m": 1.5, "top_m": 11.4, "color": L}]
    chancel = part(rect(-24.8, -11.2, -25.6, -17.8), [stone(14)], face=S, cornice=(0.3, 0.1, D))
    chancel["features"] = [{"type": "pier", "face": S, "repeat": 4, "from": 0, "to": 1, "width_m": 1.1, "depth_m": 0.9, "top_depth_m": 0.4, "top_m": 15.4, "color": L},
                           w(0.5, 2.2, 5, 13, S, panes_x=2, panes_y=5, **slit)]
    tx, ty = -19.0, 20.3
    sq = lambda h: rect(tx - h, tx + h, ty - h, ty + h)
    shaft = part(sq(4.1), [stone(22)], face=N)
    shaft["features"] = [x for f in (N, E, S, W) for x in ({"type": "pier", "face": f, "at": 0.2, "width_m": 1.3, "depth_m": 0.9, "top_depth_m": 0.35, "top_m": 22.6, "color": L},
                         {"type": "pier", "face": f, "at": 0.8, "width_m": 1.3, "depth_m": 0.9, "top_depth_m": 0.35, "top_m": 22.6, "color": L},
                         {"type": "pier", "face": f, "at": 0.5, "width_m": 1.5, "depth_m": 0.6, "top_depth_m": 0.3, "top_m": 24, "color": L})]
    tiers = [part(sq(h), [stone(top - lo)], at=lo, face=N) for h, lo, top in ((3.4, 21.5, 25), (2.6, 24.5, 27.6), (1.8, 27, 29.8))]
    for q, top in zip(tiers, (25, 27.6, 29.8)):
        q["features"] = [{"type": "pier", "face": f, "repeat": 3, "from": 0.02, "to": 0.98, "width_m": 0.55, "depth_m": 0.4, "top_depth_m": 0.2, "bottom_m": top - 4, "top_m": top + 0.7, "color": L} for f in (N, E, S, W)]
    tiers[-1]["features"].append({"type": "spire", "sides": 8, "color": "#b3b1a8", "profile": [[1.25, 29.8], [1.35, 31], [0.95, 31.3], [0.85, 33], [0.0, 53]]})
    porch = part(rect(-23.2, -14.8, 23.5, 28.2), [stone(5.6)], face=N, cornice=(0.35, 0.15, D))
    porch["features"] = [w(0.5, 3.4, 0.3, 4.4, N, "arch", color="#1e1d1c", frame_color=D, frame_m=0.55), w(0.5, 2.5, 0.3, 3.9, N, "arch", color="#3c2a20", frame_color="#8a7f6c", frame_m=0.25, panes_x=2, depth_m=0.1)]
    skirts = [part(rect(a, b, 16, 24.2), [stone(5.2)], cornice=(0.35, 0.12, D), face=f) for a, b, f in ((-26, -23, W), (-15, -11.5, E))]
    ribbon = win("rect", 0.6, 0.45, 0.35, group=3, px=1, py=3)
    east = part(rect(-11, 32.6, 6.3, 18.8), [stone(4.4, window=ribbon)], face=N, bay=5, cornice=(0.3, 0.2, D), frame="#5a564c", trim=D)
    side = part(rect(-32.6, -28, -18.3, -11.6), [stone(4.8)], face=W, cornice=(0.3, 0.15, D))
    side["features"] = [w(0.5, 2, 0.1, 3.4, W, "arch", color="#3c2a20", frame_color=D, frame_m=0.35, panes_x=2)]
    return [nave, *aisles, chancel, shaft, *tiers, porch, *skirts, east, side]


# ---- Digital Computer Laboratory: plain brick wings; glazed, round-topped entrance on the east
def dcl():
    B, D, M, G = "#ad6049", "#39454d", "#93a7ba", "#5d7d9c"
    sq = win("rect", 0.56, 0.52, 0.28, px=1, py=1, sur="lintel")
    three = [st(3.9, B, win("rect", 0.5, 0.42, 0.34, px=1, py=1, sur="lintel")), st(4.2, B, sq), st(4.2, B, sq)]
    k = dict(bay=4.4, trim=D, frame=D, cornice=(0.3, 0.12, D))
    east = part([(26, -8), (48.2, -8), (48.2, -6.6), (54.1, -6.6), (54.1, 17.6), (26, 17.4)], three, face=E, **k)
    south_east = part(rect(27.9, 54.4, -29, -15.9), three, face=E, **k)
    west = part(rect(-54.3, -38.9, -29.8, 29.7), three, face=W, **k)
    low = part([(-39, -12), (26, -12), (26, 8.6), (7.5, 8.6), (7.5, 25.6), (-39, 25.4)], [st(4, B, sq), st(4.2, B, sq)], face=N, **k)
    spine = part(rect(-39, 48.2, -21.9, -11.9), three, face=S, **k)
    teeth = [part(rect(a, b, -29.5, -21.5), three, face=S, **k, walls={"S": [st(3.9, B, win("rect", 0.28, 0.24, 0.4, px=1, py=1)), st(8.4, B)]}) for a, b in ((-37.2, -26.3), (-21, -10), (-4.7, 5.9), (11.8, 22.2))]
    for t in teeth:
        t["features"] = [x for lo in (4.6, 8.6) for x in (w(0.5, 4.6, lo, lo + 2.9, S, color="#20282e", frame_color=D, frame_m=0.2, panes_x=2), panel(0.5, 5.0, lo - 1.0, lo - 0.1, "#8c9a94", S, 0.1))]
    notches = [part(rect(a, b, -28.5, -21.5), [st(3.6, D, win("curtain"), "metal")], face=S, bay=2, frame="#6c7a84") for a, b in ((-26.3, -21), (-10, -4.7), (5.9, 11.8))]
    skylight = part(rect(-50, 46, -17, -12.2), [st(0.5, D, material="metal")], ("arc", 1.6, "#6f8496"), at=12.4, ridge="ew", overhang_m=0, end_color=G, end_material="metal")
    # the entrance fills the gap between the east wings
    glass = part(rect(46, 54.8, -12, -6.7), [st(2.9, G, win("curtain"), "glass"), st(10.6, G, win("curtain", px=2), "glass")], ("arc", 2.2, D), face=E, bay=2.6, frame="#aebccb", ridge="ew", overhang_m=0.15,
                 end_color=G, end_material="metal")
    glass["features"] = [w(0.5, 4.7, 3.3, 15.3, E, "arch", color="#5d7d9c", frame_color=D, frame_m=0.35, panes_x=2, panes_y=6, bar_m=0.14), w(0.5, 4.6, 0.1, 2.9, E, color="#27333d", frame_color=D, panes_x=4, bar_m=0.14)]
    metal = part(rect(46, 54.2, -16, -11.9), [st(1.02, M, material="metal", band=True, count=12)], face=E, trim="#4d5d6b", cornice=(0.25, 0.1, D))
    glass["solid"] = metal["solid"] = True
    return [east, south_east, west, low, spine, *teeth, *notches, skylight, glass, metal]


# ---- Beckman Institute: banded brick, gabled pavilions with glass bays, tower over an archway
def beckman():
    B, L, T, G = "#b06f52", "#dccfb8", "#6f9089", "#4f9c9c"
    strip = win("rect", 0.5, 0.34, 0.36, group=3, px=1, py=1)
    floor = lambda n, h=4.4, wd=strip: [st(h, B, wd, band=True, count=n)]
    blank = lambda n, h=4.4: [st(h / 2, B, band=True, count=2 * n)]
    k = dict(trim=L, frame="#3f6f70", cornice=(0.35, 0.2, L))
    bay = lambda at, wd, lo, hi, f, d=1.6: {"type": "panel", "at": at, "width_m": wd, "bottom_m": lo, "top_m": hi, "depth_m": d, "round": True, "material": "glass", "color": G, "face": f}
    vent = lambda at, wd, lo, f: w(at, wd, lo, lo + wd / 2, f, "arch", color="#56706d", frame_color=L, frame_m=0.15, panes_x=4)
    west = part(rect(-70, -19, -19.3, 1.9), floor(5, 3.9), ("hip", 3.6, T), face=S, bay=6, ridge="ew", overhang_m=0.2, **k)
    centre = part(rect(-19, 47, -18.6, 5), floor(5, 4.7), ("hip", 4, T), face=S, bay=5.5, ridge="ew", overhang_m=0.2, **k)

    def pavilion(x0, x1, wall, rise, glass):
        q = part(rect(x0, x1, -20.2, 3.5), blank(5, wall / 5), ("gable", rise, T), face=S, ridge="ns", overhang_m=0.15, end_color=B, **k)
        q["features"] = [*([bay(0.5, 5.2, 4.6, wall - 1.5, S)] if glass else [{"type": "window", "face": S, "at": 0.5, "width_m": 8, "bottom_m": b, "top_m": b + 1.6, "panes_x": 5, "color": "#4b7b7c", "frame_color": "#39595a"} for b in (2, 6.2, 10.4, 14.4)]),
                         vent(0.5, 3.2, wall + 0.2, S)]
        return q
    ps = [pavilion(-69.5, -52, 20, 4.2, False), pavilion(-20, -8.6, 24.5, 3.4, True), pavilion(37, 47.4, 24.5, 3.4, True)]
    end = part(rect(39, 47.8, -17.8, 5.4), blank(5, 4.9), ("gable", 4.6, T), face=E, ridge="ew", overhang_m=0.15, end_color=B, **k)
    end["features"] = [bay(0.5, 10, 3.5, 22.4, E, 3.2), vent(0.5, 4.6, 24.8, E)]
    west_bay = part(rect(-70.6, -66, -18.6, 1.2), blank(5, 3.9), ("gable", 4, T), face=W, ridge="ew", overhang_m=0.1, end_color=B, **k)
    west_bay["features"] = [bay(0.45, 9, 0.2, 19, W, 3.6), vent(0.45, 3.6, 20.2, W)]
    recess = part(rect(18, 46.6, 4.8, 9.6), blank(5, 4.2), face=E, **k)
    recess["features"] = [panel(0.5, 3.2, 4.4, 19, G, E, 0.25, "glass"), w(0.5, 3.0, 0.1, 3.2, E, "arch", color="#4a3426", frame_color=L, frame_m=0.4, panes_x=3)]
    spine = part(rect(12, 21.2, -19, 37.2), floor(5, 5), ("gable", 3.2, T), face=N, bay=4.6, ridge="ns", overhang_m=0.15, end_color=B, **k)
    spine["features"] = [bay(0.5, 4.8, 5, 23, N), vent(0.5, 2.8, 25.2, N)]
    labs = [part(rect(-43.5, 47, 1.5, 35.4), floor(4, 4.1), ("arc", 3, T), face=N, bay=6, ridge="ew", overhang_m=0.1, end_color=B, **k),
            part(rect(46.9, 74, 9.3, 36.4), floor(4, 4.1), ("arc", 3.6, T), face=E, bay=6, ridge="ew", overhang_m=0.1, end_color=B, walls={"E": blank(4, 4.1)}, **k)]
    labs[0]["features"] = [bay(0.5, 10, 2, 14, W, 3), vent(0.5, 4.5, 16.6, W)]
    labs[1]["features"] = [bay(0.7, 10.5, 3, 14, E, 3.2), vent(0.7, 4.4, 15.6, E), w(0.42, 1.8, 9.6, 11.2, E, panes_x=2, color="#4b7b7c", frame_color="#39595a"),
                           w(0.42, 1.8, 4.6, 6.2, E, panes_x=2, color="#4b7b7c", frame_color="#39595a")]
    garden = part(rect(73.8, 80, 12, 25), [st(1.1, B, band=True, count=3)], trim=L, cornice=(0.2, 0.1, L))
    # tower: 8.8 m square, standing on a stone archway
    tx, ty = 16.2, -31.4
    sq = lambda h: rect(tx - h, tx + h, ty - h, ty + h)
    base = part(sq(5.1), [st(1.6, L, material="stone", band=True, count=4)], face=S, trim="#6d6a66", cornice=(0.4, 0.2, "#6d6a66"))
    base["features"] = [x for f in (S, N) for x in (w(0.5, 5.2, 0, 4.2, f, "arch", color="#4a4038", frame_color="#8a857c", frame_m=0.45), {"type": "sign", "face": f, "at": 0.5, "width_m": 6.4, "height_m": 0.9, "bottom_m": 5.0, "depth_m": 0.25,
                        "text": "BECKMAN INSTITUTE", "color": "#6b6459", "background": L})]
    shaft = part(sq(4.6), [st(2.1, B, band=True, count=11)], face=S, at=6.4, **k)
    shaft["features"] = [bay(0.5, 5.6, 7.4, 27.5, f, 1.3) for f in (S, E, W)]
    tiers = [part(sq(h), [st(t / 2, B, band=True, count=2)], face=S, at=lo, trim=L, cornice=(0.25, 0.12, L)) for h, lo, t in ((4.0, 29.3, 1.7), (3.4, 31, 1.5))]
    cap = part(sq(2.9), [st(0.5, L, material="stone")], ("pyramid", 3.4, "#46817f"), face=S, at=32.5, overhang_m=0.1)
    bridge = part(rect(tx - 1.9, tx + 1.9, -27, -18.5), [st(3.9, G, win("curtain"), "glass", count=4)], ("flat", 0, T), face=E, at=7, bay=2, frame="#2f5556")
    return [west, centre, *ps, end, west_bay, recess, spine, *labs, garden, base, shaft, *tiers, cap, bridge]


# ---- Grainger Engineering Library: two steep-roofed pavilions joined by a curved wing
def grainger():
    B, L, R, G = "#a8523f", "#dccfb8", "#6b767d", "#4f9c97"
    grid = dict(color="#5a6f7c", frame_color="#e4e6e2")
    parts = []

    def pavilion(x0, x1, y0, y1, outer):
        cx, f = (x0 + x1) / 2, along(x0, x1)
        q = part(rect(x0, x1, y0, y1), [st(4.6, B), st(0.45, L, material="stone"), st(8.3, B), st(0.4, L, material="stone")], ("pyramid", 12.6, R), face=S, cornice=(0.75, 0.45, L), overhang_m=0.4)
        q["features"] = [
            {"type": "window", "face": S, "repeat": 3, "from": 0.03, "to": 0.97, "width_m": 6.2, "bottom_m": 0, "top_m": 3.7, "shape": "rect", "color": "#2b2624", "frame_color": B, "frame_m": 0.02},
            {"type": "window", "face": S, "repeat": 3, "from": 0.03, "to": 0.97, "width_m": 5.0, "bottom_m": 0, "top_m": 3.3, "color": "#4a3f36", "frame_color": "#2b2624", "frame_m": 0.1, "panes_x": 4, "bar_m": 0.1, "depth_m": 0.03},
            *[w(f(cx + d), 2.7, 9.0, 12.4, S, panes_x=4, panes_y=5, frame_m=0.1, bar_m=0.09, **grid) for d in (-1.7, 1.7)],
            *[w(f(cx + d), 2.7, 6.0, 7.6, S, panes_x=4, panes_y=2, frame_m=0.1, bar_m=0.09, **grid) for d in (-1.7, 1.7)],
            *[w(f(cx + d), 1.2, 6.0, 7.6, S, panes_x=2, panes_y=2, frame_m=0.1, bar_m=0.09, **grid) for d in (-7.5, 7.5)],
            {"type": "window", "face": outer, "repeat": 5, "from": 0.02, "to": 0.98, "width_m": 2.4, "bottom_m": 6.0, "top_m": 12.2, "panes_x": 3, "panes_y": 7, "frame_m": 0.1, "bar_m": 0.09, **grid},
            {"type": "window", "face": outer, "repeat": 5, "from": 0.02, "to": 0.98, "width_m": 3.6, "bottom_m": 0, "top_m": 3.4, "shape": "arch", "color": "#4a4f52", "frame_color": B, "frame_m": 0.05, "panes_x": 4},
            {"type": "window", "face": N, "repeat": 4, "from": 0.05, "to": 0.95, "width_m": 2.2, "bottom_m": 8.6, "top_m": 12.2, "panes_x": 3, "panes_y": 4, "frame_m": 0.1, "bar_m": 0.09, **grid},
            {"type": "window", "face": N, "repeat": 4, "from": 0.05, "to": 0.95, "width_m": 1.8, "bottom_m": 5.6, "top_m": 7.2, "panes_x": 2, "panes_y": 2, "frame_m": 0.1, "bar_m": 0.09, **grid}]
        south = part(rect(cx - 3.7, cx + 3.7, y0 + 0.7, y0 + 8), [st(0.5, "#3c4246", material="metal")], ("arc", 3.6, "#4b545a"), at=13.8, face=S, ridge="ns", overhang_m=0.35, end_color="#4b545a", end_material="metal")
        south["features"] = [w(0.5, 6.4, 14.1, 17.3, S, "arch", panes_x=8, panes_y=3, frame_m=0.15, bar_m=0.1, color="#5a6f7c", frame_color="#d9dcd8")]
        north = part(rect(cx - 2.6, cx + 2.6, y1 - 8, y1 - 0.6), [st(0.3, "#3c4246", material="metal")], ("gable", 3.6, "#4b545a"), at=13.8, face=N, ridge="ns", overhang_m=0.4, end_color="#5f7888", end_material="glass")
        cy = (y0 + y1) / 2
        sq = lambda h: rect(cx - h, cx + h, cy - h, cy + h)
        stack = part(sq(1.9), [st(8.2, B)], at=23)
        lip = part(sq(2.3), [st(0.9, B)], ("flat", 0, "#5a3c34"), at=31.2)
        return [q, south, north, stack, lip]
    parts += pavilion(-48.6, -23.7, -18.2, 13, W) + pavilion(24.3, 48.8, -17.4, 14.3, E)
    south = [(-23.8, -10.6), (-15.9, -8.4), (-10.4, -7.1), (-6.6, -6.7), (1.1, -6.1), (7.9, -6.3), (14.5, -7.2), (20.8, -8.9), (24.4, -10.2)]
    north = [(24.4, 14.2), (16, 16.8), (7, 18.3), (0, 18.4), (-8, 17.8), (-16, 15.9), (-24, 13.1)]
    strip = [st(4.6, B, win("rect", 0.3, 0.4, 0.3, px=3, py=2)), st(0.4, L, material="stone"), st(4.4, B, win("rect", 0.22, 0.36, 0.3, py=2)), st(3.2, B, win("rect", 0.72, 0.72, 0.14, px=3, py=2)), st(0.9, L, material="stone")]
    wing = part(south + north, [st(4.6, B), st(0.45, L, material="stone"), st(7.7, B), st(0.75, L, material="stone")], ("sloped", 5.6, R), face=S, bay=4.2, cornice=(0.6, 0.4, L), walls={"N": strip}, frame="#e4e6e2", inset_m=8.5)
    f = along(-23.8, 24.4)
    wing["features"] = [x for c in (-18, -5.5, 6.5, 18) for x in [w(f(c + d), 1.9, 6.3, 11.4, S, panes_x=3, panes_y=7, frame_m=0.1, bar_m=0.09, depth_m=0.45, **grid) for d in (-1.25, 1.25)]] + [
        w(f(c), 1.0, 6.6, 8.2, S, panes_x=2, panes_y=2, frame_m=0.1, depth_m=0.35, **grid) for c in (-11.8, 0.5, 12.3)] + [
        w(f(c + d), 2.3, 1.5, 3.2, S, panes_x=3, panes_y=2, frame_m=0.1, depth_m=0.45, color=G, frame_color="#d9dcd8") for c in (-17.5, 6.5, 17.5) for d in (-1.4, 1.4)]
    # round stone porch
    porch = part([(-5.5 + 3.4 * c, -7.2 - 3.4 * d) for c, d in ((-1, 0), (-0.87, 0.5), (-0.5, 0.87), (0, 1), (0.5, 0.87), (0.87, 0.5), (1, 0))], [st(0.9, L, material="stone"), st(0.8, L, material="stone")], ("flat", 0, L), at=3.6, face=S, cornice=(0.2, 0.15, L))
    cols = [part(rect(x - 0.3, x + 0.3, y - 0.3, y + 0.3), [st(3.7, L, material="stone")]) for x, y in ((-8.6, -8), (-7.4, -9.7), (-5.5, -10.3), (-3.6, -9.7), (-2.4, -8))]
    door = part(rect(-8, -3, -7.6, -5.5), [st(3.6, "#5b4a3a", win("curtain"), "metal")], face=S, bay=1.25, frame="#c9a77a")
    light = part([(-17, -5.6), (-8, -3.7), (2, -3.2), (12, -4.4), (12.4, -2.9), (2, -1.7), (-8, -2.2), (-17.4, -4.1)], [st(0.3, G, material="metal")], ("flat", 0, G), at=15.3)
    return parts + [wing, porch, *cols, door, light]


# ---- Electrical and Computer Engineering Building: terracotta slabs, louvered glass, steel canopy
def eceb():
    T, O, D, G, K = "#a14632", "#c2683f", "#6f3327", "#53687a", "#3c3f42"
    glass = win("curtain", px=1, py=1)
    ground = part(rect(-40, 40, 20, 32.4), [st(3.7, K, win("shopfront", 0.9, 0.8, 0.1), "metal")], face=N, bay=4, frame="#5a6066")
    slab = part(rect(-41.9, 41.9, 19.5, 33), [st(3.0, T), st(4.35, T, win("rect", 0.5, 0.4, 0.2, py=1), count=4), st(5.6, T)], ("flat", 0, "#8f9294"), at=3.5, face=N, bay=3.3,
                walls={"E": [st(26, T)], "W": [st(26, T)], "S": [st(26, T)]}, frame="#2d3236", cornice=(0.2, 0.05, D))
    for f, end in ((E, 0), (W, 0)):
        slab["features"] += [panel(0.5, 12.2, 3.6, 29.0, "#5b2a21", f, 0.06, "metal"), *[panel(0.5, 11.8, lo, lo + 2.5, G, f, 0.12, "glass") for lo in (4.6, 9.0, 13.4, 17.8)],
                             *[{"type": "louvers", "face": f, "from": 0.04, "to": 0.96, "bottom_m": lo, "top_m": lo + 1.9, "count": 4, "depth_m": 0.5, "color": T} for lo in (7.0, 11.4, 15.8)],
                             {"type": "louvers", "face": f, "from": 0.04, "to": 0.96, "bottom_m": 20.4, "top_m": 28.4, "count": 15, "depth_m": 0.5, "color": T}]
    lines = [st(1.75, O, band=True, count=14)]
    mid = part(rect(-37.2, 37.7, 4.9, 19.6), lines, ("flat", 0, "#a9aaa8"), face=S, trim="#d98e66", cornice=(0.2, 0.05, O))
    mid["features"] = [w(a, 4.6, lo, lo + 1.2, f, color="#41586c", frame_color="#2d3236", frame_m=0.12, panes_x=3) for f, a in ((E, 0.3), (W, 0.7)) for lo in (6.2, 10.6, 15.0)] + [
        w(0.28, 6, 18.8, 21.8, E, color="#5f7d94", frame_color="#23282c", frame_m=0.4, panes_x=3, depth_m=0.6), w(0.7, 4.6, 19.4, 20.6, W, color="#41586c", frame_color="#2d3236", panes_x=3),
        w(0.45, 60, 20.0, 21.2, S, color="#41586c", frame_color="#2d3236", panes_x=12)]
    plant = part(rect(16, 23, 22, 30), [st(2.6, "#9a9d9f", material="metal")], at=29.5)
    # teaching wing: dark glass behind terracotta slats on the east and south
    layers = [st(3.6, K, glass, "metal"), st(4.4, G, glass, "glass", True, 3)]
    wing = part(rect(7, 38.2, -32.6, 5), layers, ("flat", 0, "#b4b6b6"), face=E, bay=2.6, frame="#7f8a92", trim=T, cornice=(0.5, 0.1, D))
    south = part(rect(-37, 7.2, -33, -18.9), layers, ("flat", 0, "#b4b6b6"), face=S, bay=2.6, frame="#7f8a92", trim=T, cornice=(0.5, 0.1, D), walls={"N": [st(16.8, T)], "W": [st(16.8, T)]})
    for q, f, n in ((wing, E, 1), (wing, S, 1), (south, S, 1)):
        a, b = (0, 0.36) if f == E else (0, 1)
        for x, y in (((0.02, 0.66),) if f == E else ((0, 1),)):
            q["features"] += [{"type": "louvers", "face": f, "from": x, "to": y, "bottom_m": lo, "top_m": lo + 3.0, "count": 8, "depth_m": 0.7, "color": T} for lo in (4.2, 8.6, 13.0)]
    wing["features"] += [panel(0.83, 12.4, 3.6, 16.9, T, E, 0.2), {"type": "louvers", "face": E, "from": 0.67, "to": 0.99, "bottom_m": 11.4, "top_m": 16.2, "count": 11, "depth_m": 0.7, "color": T},
                         w(0.83, 9.8, 11.6, 14.4, E, color="#41586c", frame_color="#2d3236", panes_x=5, depth_m=0.15)]
    south["features"] += [w(0.7, 3, 6, 16.2, W, color="#6f8ba0", frame_color="#2d3236", panes_x=2, panes_y=5)]
    # entrance: white frame around tall glass, facing the quad
    y0, y1 = -7.4, 3.4
    frame = [part(rect(37, 43.4, y0, y0 + 0.9), [st(10.4, "#e9e9e6", material="stucco")]), part(rect(37, 43.4, y1 - 0.9, y1), [st(10.4, "#e9e9e6", material="stucco")]),
             part(rect(37, 43.4, y0, y1), [st(0.9, "#e9e9e6", material="stucco")], ("flat", 0, "#e9e9e6"), at=9.6)]
    lobby = part(rect(36, 40.4, y0 + 0.8, y1 - 0.8), [st(3.2, "#2c3237", win("shopfront", 0.94, 0.9, 0.04), "metal"), st(6.6, "#3d5262", glass, "glass")], face=E, bay=2.3, frame="#aab3b8")
    for q in (*frame[:2], lobby):
        q["solid"] = True
    atrium = part(rect(-8.2, 7.2, -19, 5), [st(10, O)], ("flat", 0, "#8d9498"), face=W)
    yard = part(rect(-30, -8, -10, 4.9), [st(4.6, "#b3aea4", material="concrete")], ("flat", 0, "#9d9a94"), face=W, cornice=(0.3, 0.05, "#a39e94"))
    yard["features"] = [w(0.45, 8, 0.1, 3.4, W, color="#3a3634", frame_color="#a39e94", frame_m=0.1)]
    # steel canopy over the south walk
    slats = [part(rect(-37.5, 41, y, y + 0.35), [st(0.3, D, material="plain")], ("flat", 0, D), at=16.9) for y in (-44, -42.6, -41.2, -39.8, -38.4, -37, -35.6, -34.2)]
    beams = [part(rect(x, x + 0.35, -44, -32.8), [st(0.45, "#5c6165", material="plain")], ("flat", 0, "#5c6165"), at=16.45) for x in (-37.5, -22, -6, 9.5, 25, 40.6)]
    posts = [part(rect(x, x + 0.45, -43.6, -43.15), [st(16.5, "#6b7074", material="plain")]) for x in (-37.5, -22, -6, 9.5, 25, 40.5)]
    return [ground, slab, mid, plant, wing, south, *frame, lobby, atrium, yard, *slats, *beams, *posts]


# ---- Siebel Center for Computer Science: L of brick and glass around a lawn, copper drum at the bend
def siebel():
    B, L, R, G, C, M = "#93503f", "#cfc4ae", "#4d5357", "#5f8a94", "#5f9f8d", "#c3c7c6"
    punched = win("rect", 0.34, 0.5, 0.24, py=2)
    floors = [st(3.9, L, win("rect", 0.34, 0.42, 0.3, py=1), "stone", True), st(4.0, B, punched, count=4)]
    sheet = [st(3.9, G, win("curtain"), "glass", True), st(4.0, G, win("curtain"), "glass", True, 4)]
    k = dict(bay=3.2, frame="#c5cdce", trim=M)
    west = part(rect(-54.6, -35.8, -33, 31.8), floors, ("hip", 4.3, R), face=W, ridge="ns", overhang_m=1.6, walls={"N": sheet, "E": sheet}, **k)
    west["features"] = [panel(0.1, 11, 3.9, 19.9, G, W, 0.15, "glass"), panel(0.9, 11, 3.9, 19.9, G, W, 0.15, "glass"), *[panel(0.5, 64, y, y + 0.25, M, W, 0.2) for y in (3.8,)]]
    south = part(rect(-54.6, 50.5, -33, -12), floors, ("hip", 4.3, R), face=S, ridge="ew", overhang_m=1.6, walls={"N": sheet, "E": sheet}, **k)
    front = part([(-41, -37.6), (9, -37.9), (38.4, -36.6), (41.8, -32.8), (-41, -32.8)], [*floors[:1], st(3.9, B, punched, count=4)], ("flat", 0, R), face=S, cornice=(0.4, 0.5, R), **k)
    f = along(-41, 41.8)
    front["features"] = [panel(f(-36.5), 9, 3.9, 19.2, G, S, 0.15, "glass"), panel(f(9), 13, 0.2, 19.2, G, S, 0.15, "glass"), {"type": "canopy", "face": S, "from": f(2), "to": f(16), "bottom_m": 3.7, "height_m": 0.3, "depth_m": 2.4, "color": M}]
    gallery = part(rect(-36, -28.2, -12, 27.5), [st(3.9, L, win("rect", 0.4, 0.45, 0.3), "stone", True), st(3.8, B, punched, count=3), st(3.6, G, win("curtain"), "glass")], ("flat", 0, "#8b9092"), face=E, cornice=(0.3, 0.3, M),
                   walls={"N": sheet[:1] + [st(3.8, G, win("curtain"), "glass", True, 4)]}, **k)
    gallery["features"] = [panel(0.93, 5.4, 3.9, 19, G, E, 0.2, "glass")]
    fin = part(rect(-34, -27.8, 27.3, 37.8), [st(2.3, "#dcdcd6", material="concrete", band=True, count=10)], ("flat", 0, "#c9c9c4"), face=N, trim="#c6c6c0")
    fin["features"] = [panel(0.9, 1.4, 4, 22.6, G, E, 0.2, "glass")]
    # glass offices on the lawn side, east of the drum
    east = part([(13.5, -12.3), (50.3, -12.3), (50.3, -2.6), (16, -4)], [st(4, L, material="stone"), *sheet[1:2]], ("flat", 0, "#8b9092"), face=N, cornice=(0.4, 0.4, M), **k)
    east["features"] = [{"type": "louvers", "face": N, "from": 0.02, "to": 0.98, "bottom_m": 6, "top_m": 18.8, "count": 14, "depth_m": 0.4, "slat_m": 0.1, "color": "#b4bcbd"}]
    # under the drum: a lower glass front with red steel behind
    hall = part([(-25, -12.2), (-25, -11.8), (-15, -11), (-2.2, -6.5), (0.3, -9), (15.5, -4.4), (17, -12.2)], [st(4, "#4b5a60", win("curtain"), "glass", True), st(3.7, G, win("curtain"), "glass", True, 3)], ("flat", 0, "#9ea4a4"), face=N, cornice=(0.3, 0.3, M), **k)
    hall["features"] = [{"type": "louvers", "face": N, "from": 0.02, "to": 0.98, "bottom_m": 5, "top_m": 14.5, "count": 10, "depth_m": 0.4, "slat_m": 0.1, "color": "#b4bcbd"}]
    cx, cy, r = 6.5, -13.4, 8
    drum = part([(cx + r * a, cy + r * 0.82 * b) for a, b in ((1, -0.5), (1, 0), (0.92, 0.38), (0.71, 0.71), (0.38, 0.92), (0, 1), (-0.38, 0.92), (-0.71, 0.71), (-0.92, 0.38), (-1, 0), (-1, -0.5))],
                [st(11, C, material="siding")], ("flat", 0, "#76a897"), face=N, at=15, cornice=(0.25, 0.1, "#4f8676"))
    drum["features"] = [w(a, 0.4, lo, lo + 2, N, color="#27342f", frame_color=C, frame_m=0.05, depth_m=0.5) for a, lo in ((0.42, 22), (0.5, 20), (0.55, 17.5))]
    # brick wedge and terrace at the north-east corner
    wedge = part([(13.2, 3), (16, -4.2), (50.3, -4), (50, 8.2), (41.2, 8.2), (35.2, 19.6), (11.8, 7)], [st(5.4, B)], ("flat", 0, "#b9b3a6"), face=N, cornice=(0.25, 0.1, L))
    side = part(rect(49.6, 50.6, -12, 13), [st(4.6, "#d2cdc0", material="stone")], ("flat", 0, L), face=E)
    pergola = [part(rect(x, x + 0.35, 8, 19), [st(0.35, "#dfe2df", material="plain")], ("flat", 0, "#dfe2df"), at=8.4) for x in (36.5, 38.5, 40.5, 42.5)]
    legs = [part(rect(x, x + 0.35, y, y + 0.35), [st(8.5, "#dfe2df", material="plain")]) for x in (36.5, 42.5) for y in (9, 18)]
    return [west, south, front, gallery, fin, east, hall, drum, wedge, side, *pergola, *legs]


# ---- Siebel Center for Design: glass pavilions and limestone walls under sweeping white roofs
def scd():
    L, G, WH, T = "#cbc1ae", "#54727c", "#e6e9e8", "#c9a273"
    glaze = [st(0.5, "#b9bcb8", material="concrete"), st(5.4, G, win("curtain", px=1, py=2), "glass")]
    k = dict(bay=1.9, frame="#dfe4e3", trim=WH)
    # south wing, pointing east over the lawn; its roof lifts towards the tip
    wing = part([(-32.4, -14.8), (-25.6, -17.2), (-13.5, -16.3), (2.7, -17.8), (13, -19.4), (13, -5.4), (-32.4, -2)], glaze, ("flat", 0, WH), face=S, cornice=(0.45, 1.5, WH), **k)
    tip = part([(13, -19.4), (19.9, -19.8), (40, -23), (49.6, -10.6), (18.8, -6.2), (13, -5.4)], glaze, ("shed", 3.2, WH), face=S, toward=62, overhang_m=2.2, thick_m=0.45, under_color="#d5d8d6", end_color=G, end_material="glass", **k)
    skirt = part([(19, -20.9), (40.4, -24.4), (51.4, -10.2), (49.6, -10.6), (40, -23), (19.9, -19.8)], [st(1.0, "#8ba4a8", material="metal")], ("flat", 0, "#7f9aa0"), face=S)
    # middle hall with the big tilted roof, open to 4th Street on the west and the terrace on the east
    hall = part([(-40, -0.6), (18.6, -5.8), (24, 12), (-39.2, 12)], [st(0.4, "#b9bcb8", material="concrete"), st(6.4, G, win("curtain", px=1, py=2), "glass")], ("shed", 4.4, WH), face=E, toward=8, overhang_m=2.2, thick_m=0.5,
                under_color="#dcd9d0", end_color=G, end_material="glass", **k)
    hall["features"] = [{"type": "canopy", "face": W, "from": 0.2, "to": 0.85, "bottom_m": 4.2, "height_m": 0.3, "depth_m": 2.6, "color": T}, w(0.5, 5, 0.3, 3.2, W, color="#38434a", frame_color=WH, panes_x=4, depth_m=0.15)]
    porch = part([(19, -4), (26, -3), (28.6, 5.6), (22.4, 6.4)], [st(0.35, WH, material="plain")], ("flat", 0, WH), at=4.6, face=E)
    stone = lambda h: [st(h / 5, L, material="stone", count=5)]
    north = part([(-50, 23), (-46.3, 11.8), (9, 11.9), (9, 22.9)], stone(7.4), ("flat", 0, "#c9cccb"), face=W, cornice=(0.25, 0.05, "#b8ae9b"))
    north["features"] = [panel(0.2, 5, 0.8, 4.6, "#4d626a", W, 0.06, "glass"), panel(0.95, 5, 0.8, 4.6, "#4d626a", N, 0.06, "glass"), {"type": "panel", "face": N, "repeat": 4, "from": 0.05, "to": 0.7, "width_m": 5.5, "bottom_m": 5.2, "top_m": 6.6, "color": "#4d626a", "depth_m": 0.06, "material": "glass"}]
    studio = part([(8.8, 11.9), (28.2, 11.9), (28.2, 21.1), (8.8, 21)], glaze, ("flat", 0, WH), face=E, cornice=(0.45, 1.2, WH), **k)
    south = part([(-46.8, -15.4), (-36.5, -12.9), (-32.4, -12.4), (-32.4, 0.2), (-42.7, 0.3)], stone(7.4), ("flat", 0, "#c9cccb"), face=W, cornice=(0.25, 0.05, "#b8ae9b"))
    low = part([(-48.2, -15.8), (-43, -20), (-28, -19.4), (-28, -17.5), (-33, -14.4), (-46.4, -14.6)], [st(3.6, L, material="stone")], ("flat", 0, "#c3bba9"), face=S)
    tiers = [part(rect(24 + i * 0.8, 46 - i * 1.4, -3.2 + i * 0.8, 11.4 - i * 0.8), [st(h, "#b9b2a6", material="concrete")], ("flat", 0, "#c8c3b8"), face=E) for i, h in enumerate((0.3, 0.6, 0.9))]
    sign = part([(19.6, -1.8), (20.2, -2), (21.2, 1.6), (20.6, 1.8)], [st(3.2, "#2e3538", material="plain")], face=E, at=0.5)
    sign["features"] = [{"type": "sign", "face": E, "at": 0.5, "width_m": 2.6, "height_m": 0.9, "bottom_m": 2.4, "depth_m": 0.25, "text": "SCD", "color": "#e3c534", "background": "#2e3538"}]
    return [wing, tip, skirt, hall, porch, north, studio, south, low, *tiers, sign]


# ---- Stock Pavilion: barrel-roofed arena of 1913 between two half-round ends
def stock():
    B, L, R = "#9a523f", "#ddd5c2", "#8c9294"
    white = dict(color="#6f7f88", frame_color="#ece9e0")
    arena = part(rect(-23.9, 23.6, -17.8, 17.8), [st(0.6, L, material="stone"), st(8.6, B)], ("arc", 5.9, R), face=S, bay=4.4, ridge="ew", overhang_m=0.35, end_color="#8f9ba0", end_material="glass", cornice=(0.4, 0.25, L), trim=L,
                 walls={"S": [st(0.6, L, material="stone"), st(8.6, B, win("rect", 0.5, 0.45, 0.35, px=4, py=4))]}, frame="#ece9e0")
    arena["features"] = [w(0.5, 27, 9.6, 14.4, f, "arch", panes_x=12, panes_y=4, bar_m=0.16, frame_m=0.35, color="#7d8d95", frame_color="#b9bdb9") for f in (E, W)]

    def apse(cx, way):
        ring = [(0, 13.9), (0.38, 13.0), (0.7, 10.3), (0.92, 6.0), (1, 1.0), (1, -1.0), (0.92, -6.0), (0.7, -10.3), (0.38, -13.0), (0, -13.9)]
        q = [(cx + way * 13.8 * a, 3.3 + b) for a, b in ring]
        q = part(q if way < 0 else q[::-1], [st(0.6, L, material="stone"), st(2.7, B), st(0.4, L, material="stone"), st(1.3, L, win("rect", 0.8, 0.86, 0.05, group=2, px=4, py=2), "stone"), st(0.8, L, material="stone"), st(0.8, B)],
                 ("flat", 0, "#9a9c98"), face=E if way > 0 else W, bay=4.3, trim=L, frame="#ece9e0", pilasters=True, cornice=(0.2, 0.1, L))
        return q
    ends = [apse(-24, -1), apse(23.8, 1)]
    north = part(rect(-17.9, 17.1, 17, 24.5), [st(1.0, L, material="stone"), st(7.2, B), st(0.5, L, material="stone"), st(0.9, B)], ("flat", 0, "#8f918e"), face=N, cornice=(0.3, 0.35, L))
    north["features"] = [
        {"type": "window", "face": N, "repeat": 5, "from": 0.02, "to": 0.98, "width_m": 3.3, "bottom_m": 1.2, "top_m": 7.3, "shape": "arch", "panes_x": 5, "panes_y": 6, "frame_m": 0.4, "bar_m": 0.1, **white},
        {"type": "window", "face": N, "repeat": 4, "from": 0.116, "to": 0.884, "width_m": 1.2, "bottom_m": 1.2, "top_m": 4.0, "panes_x": 2, "panes_y": 3, "frame_m": 0.4, **white},
        {"type": "window", "face": N, "repeat": 4, "from": 0.116, "to": 0.884, "width_m": 1.3, "bottom_m": 5.4, "top_m": 6.7, "shape": "round", "panes_x": 3, "panes_y": 3, "frame_m": 0.3, **white}]
    corners = []
    for x0, x1 in ((-25.6, -17.7), (16.9, 23.9)):
        c = part(rect(x0, x1, 17.4, 25.6), [st(1.0, L, material="stone"), st(8.0, B), st(0.5, L, material="stone"), st(0.9, B)], ("flat", 0, "#8f918e"), face=N, cornice=(0.35, 0.45, L))
        quoins = [panel(a, 0.8 if i % 2 else 1.2, 1.0 + i, 1.8 + i, L, f, 0.1, "stone") for f in (N, W if x0 < 0 else E) for a in (0.065, 0.935) for i in range(8)]
        c["features"] = [*quoins, w(0.5, 1.8, 0.2, 4.2, N, panes_x=2, panes_y=4, frame_m=0.45, color="#5d6d76", frame_color=L), {"type": "gable", "face": N, "at": 0.5, "width_m": 3.8, "height_m": 1.0, "bottom_m": 4.8, "color": L},
                         w(0.5, 1.7, 6.2, 7.9, N, "round", panes_x=3, panes_y=3, frame_m=0.35, **white), *[w(0.5, 1.1, lo, lo + 1.9, W if x0 < 0 else E, panes_x=2, panes_y=3, frame_m=0.25, **white) for lo in (1.8, 5.6)]]
        corners.append(c)
    # the little pediment over the door only needs its front
    barn = part(rect(-35.1, -17.6, -25.6, -14.6), [st(0.5, L, material="stone"), st(6, B, win("rect", 0.4, 0.4, 0.35, px=3, py=3))], ("flat", 0, "#8f918e"), face=S, bay=4.2, cornice=(0.3, 0.2, L), frame="#ece9e0")
    nub = part(rect(21.4, 25.2, -19.1, -14.1), [st(9.2, B)], face=S, cornice=(0.3, 0.2, L))
    return [arena, *ends, north, *corners, barn, nub]


def on(face, a, b):
    """Position along a face from a map coordinate, for a wall running a..b (x for N and S, y for E and W)."""
    return (lambda v: (v - a) / (b - a)) if face in (S, E) else (lambda v: (b - v) / (b - a))


def rep(kind, face, n, a=0.0, b=1.0, **k):
    """A feature repeated n times between a and b of a face."""
    return {"type": kind, "face": face, "repeat": n, "from": a, "to": b, **k}


def stack(x, y, half, bottom, top, brick, cap="#b9ad98"):
    """A chimney with a projecting cap."""
    return [part(rect(x - half, x + half, y - half, y + half), [st(top - bottom, brick)], at=bottom),
            part(rect(x - half - 0.15, x + half + 0.15, y - half - 0.15, y + half + 0.15), [st(0.35, cap, material="stone")], ("flat", 0, "#3a3634"), at=top - 0.6)]


def steps(x0, x1, y0, y1, face, n, rise, color="#b9b5aa"):
    """A flight of n steps rising towards the wall it stands against; `face` is the way it looks."""
    out = []
    for i in range(n):
        k = i / n
        box = {S: (x0, x1, y0 + (y1 - y0) * k, y1), N: (x0, x1, y0, y1 - (y1 - y0) * k), E: (x0, x1 - (x1 - x0) * k, y0, y1), W: (x0 + (x1 - x0) * k, x1, y0, y1)}[face]
        out.append(part(rect(*box), [st(rise * (i + 1) / n, color, material="stone")], ("flat", 0, color)))
    return out


# ---- Lincoln Hall: brick quadrangle with grouped windows in white terracotta under a copper cornice
def lincoln():
    B, B2, L, C, R = "#94513f", "#88483a", "#e0d9c6", "#4d7f70", "#6c6f6c"
    trio = win("rect", 0.62, 0.74, 0.08, group=3, py=2)
    plain = win("rect", 0.3, 0.6, 0.18, py=2, sur="lintel")
    base = [st(1.1, L, material="stone"), st(3.6, B2, win("rect", 0.55, 0.56, 0.24, group=3, py=2)), st(0.5, L, material="stone")]
    front = [*base, st(4.6, L, trio, "stone"), st(4.4, L, trio, "stone"), st(2.0, B)]
    side = [*base, st(4.6, B, plain), st(4.4, B, plain), st(2.0, B)]
    k = dict(trim=L, frame="#4a3a34", cornice=(0.7, 1.5, C), overhang_m=1.5)
    east = part(rect(18.6, 32.0, -36.2, 36.6), side[:3] + [st(11.0, B)], ("hip", 3.4, R), face=E, bay=5.6, ridge="ns", **k)
    e = on(E, -36.2, 36.6)
    # stone-framed pairs of triple windows, five on each side of the entrance
    bays = [y for y in (-31.6, -25.6, -19.6, -13.6, -7.8, 8.2, 14, 20, 26, 32)]

    def group(at, face, wd=3.9):
        return [panel(at, wd + 0.7, 5.3, 14.6, L, face, 0.1, "stone"),
                *[w(at + j * wd / 3 / (72.8 if face in (E, W) else 62), wd / 3 - 0.35, lo, hi, face, panes_y=2, color="#59646d", frame_color="#5a4a40", frame_m=0.06, depth_m=0.06) for j in (-1, 0, 1) for lo, hi in ((5.8, 8.9), (10.6, 13.9))]]
    east["features"] = [x for y in bays for x in group(e(y), E)] + [
        panel(e(0.2), 8.6, 0, 10.2, L, E, 0.7, "stone"), panel(e(0.2), 9.2, 10.2, 10.8, L, E, 1.0, "stone"), panel(e(0.2), 8.2, 10.8, 11.7, "#efe9da", E, 0.6, "stone"),
        w(e(0.2), 5.2, 0.9, 8.4, E, "arch", color="#3a2f2a", frame_color="#f0eadb", frame_m=0.5, panes_x=3, panes_y=3, bar_m=0.16, depth_m=0.66),
        *[w(e(0.2 + d), 1.0, 12.0, 14.2, E, panes_y=2, color="#59646d", frame_color=L, frame_m=0.2) for d in (-1.5, 0, 1.5)],
        *[panel(e(y), 1.9, 12.6, 15.4, C, E, 0.25) for y in (-35, 35.4)]]
    ends = []
    for y0, y1, f in ((-36.6, -23.2, S), (23.2, 36.9, N)):
        q = part(rect(-31.2, 18.9, y0, y1), side[:3] + [st(11.0, B)], ("hip", 3.4, R), face=f, bay=5.6, ridge="ew", **k)
        s = on(f, -31.2, 18.9)
        q["features"] = [x for c in (-26, -19.5, -13, -6.5, 0, 6.5, 13) for x in
                         [panel(s(c), 4.6, 5.3, 14.6, L, f, 0.1, "stone"), *[w(s(c + j * 1.3), 0.95, lo, hi, f, panes_y=2, color="#59646d", frame_color="#5a4a40", frame_m=0.06, depth_m=0.06) for j in (-1, 0, 1) for lo, hi in ((5.8, 8.9), (10.6, 13.9))]]]
        v = on(W, y0, y1)
        q["features"] += [x for c in ((y0 + 3.6, y1 - 3.6)) for x in [panel(v(c), 4.0, 5.3, 14.6, L, W, 0.1, "stone"), *[w(v(c + j * 1.2), 0.9, lo, hi, W, panes_y=2, color="#59646d", frame_color="#5a4a40", frame_m=0.06, depth_m=0.06) for j in (-1, 0, 1) for lo, hi in ((5.8, 8.9), (10.6, 13.9))]]]
        o = on(f, 18.6, 32.0)
        east["features"] += [x for c in (25.3,) for x in [panel(o(c), 4.6, 5.3, 14.6, L, f, 0.1, "stone"), *[w(o(c + j * 1.3), 0.95, lo, hi, f, panes_y=2, color="#59646d", frame_color="#5a4a40", frame_m=0.06, depth_m=0.06) for j in (-1, 0, 1) for lo, hi in ((5.8, 8.9), (10.6, 13.9))]]]
        ends.append(q)
    west = part(rect(-31.0, -17.6, -23.6, 23.6), side, ("hip", 3.4, R), face=W, bay=3.1, ridge="ns", **k)
    porch = part(rect(-35.2, -30.8, -4.6, 4.4), [st(5.4, B2)], ("flat", 0, "#8d8a80"), face=W, cornice=(0.45, 0.3, L))
    porch["features"] = [w(0.5, 4.2, 0, 4.2, W, "arch", color="#2b2522", frame_color=B2, frame_m=0.3), w(0.5, 2.4, 0, 3.8, N, "arch", color="#2b2522", frame_color=B2, frame_m=0.2), w(0.5, 2.4, 0, 3.8, S, "arch", color="#2b2522", frame_color=B2, frame_m=0.2)]
    hall = part(rect(-13.8, 13.2, -10.5, 12.5), [st(12.6, "#8a4d3d")], ("flat", 0, "#85837c"), cornice=(0.3, 0.1, L))
    return [east, *ends, west, porch, hall, *steps(32.9, 35.6, -3.6, 4.0, E, 3, 0.8)]


# ---- Noyes Laboratory: red brick quadrangle of 1902, round-arched stone doorway towards the quad
def noyes():
    B, L, R = "#9c4538", "#bdb3a1", "#55534f"
    sash = win("rect", 0.36, 0.56, 0.2, py=2, sur="lintel")
    floors = [st(1.2, L, material="stone"), st(4.6, B, sash, band=True), st(4.6, B, sash, band=True), st(4.4, B, sash), st(0.7, B)]
    k = dict(trim=L, frame="#ddd8cc", cornice=(0.5, 0.9, "#4a3a34"), overhang_m=0.9, bay=3.1)
    south = part(rect(-31.2, 31.4, -35.1, -19.6), floors, ("hip", 4.8, R), face=S, ridge="ew", **k)
    north = part(rect(-31.4, 31, 19.8, 35.2), floors, ("hip", 4.8, R), face=N, ridge="ew", **k)
    west = part(rect(-29.2, -13.6, -20, 20.2), floors, ("hip", 4.8, R), face=W, ridge="ns", **k)
    east = part(rect(13, 26.8, -20, 20.2), floors, ("hip", 4.8, R), face=E, ridge="ns", **k)
    arched = win("arched", 0.36, 0.62, 0.18, py=2)
    c = [st(6.0, L, material="stone"), st(4.6, B), st(5.2, B), st(0.8, B)]
    centre = part(rect(-31.6, -14, -10.3, 11.5), c, ("hip", 5.6, R), face=W, ridge="ns", trim=L, cornice=(0.6, 1.1, "#4a3a34"), overhang_m=1.1, walls={"N": floors[:2] + [st(10.8, B)], "S": floors[:2] + [st(10.8, B)]})
    f = on(W, -10.3, 11.5)
    glass = dict(color="#4b5a64", frame_color="#e6e1d4", panes_y=2)
    centre["features"] = [w(f(0.6 + d), 1.35, lo, hi, W, "arch", frame_m=0.16, **glass) for lo, hi in ((7.0, 10.0), (11.6, 14.6)) for d in (-1.75, 0, 1.75, -5.4, -7.0, -8.6, 5.4, 7.0, 8.6)] + [
        w(f(0.6 + d), 1.1, 2.6, 5.2, W, "arch", frame_m=0.12, depth_m=0.06, **glass) for d in (-5.4, -7.0, -8.6, 5.4, 7.0, 8.6)] + [
        panel(f(0.6), 7.6, 0, 7.4, L, W, 0.7, "stone"), panel(f(0.6), 6.4, 7.4, 8.1, "#cbc2b0", W, 0.55, "stone"),
        w(f(0.6), 5.4, 0.6, 5.2, W, "arch", color="#2f211a", frame_color="#d3cabb", frame_m=0.75, panes_x=4, panes_y=2, bar_m=0.14, depth_m=0.62),
        {"type": "sign", "face": W, "at": f(0.6), "width_m": 5.6, "height_m": 0.9, "bottom_m": 6.3, "depth_m": 0.78, "text": "NOYES LABORATORY", "color": "#6b6252", "background": "#cbc2b0"}]
    posts = [part(rect(-32.9, -32.1, y, y + 0.8), [st(4.6, "#cbc2b0", material="stone")], at=4.2) for y in (-3.6, 4.0)]
    back = part(rect(12.8, 31.2, -9, 11.8), [*floors[:2], st(4.6, B, arched, band=True), st(5.2, B, arched, whole=True), st(1.6, B)], ("hip", 6.2, R), face=E, ridge="ns", **k)
    hall = part([(1 + 11 * a, 3 + 11 * b) for a, b in ((-0.92, -0.38), (-0.38, -0.92), (0.38, -0.92), (0.92, -0.38), (0.92, 0.38), (0.38, 0.92), (-0.38, 0.92), (-0.92, 0.38))], [st(9.6, B, win("rect", 0.3, 0.3, 0.5))], ("pyramid", 4, R), overhang_m=0.4)
    return [south, north, west, east, centre, *posts, back, hall, *steps(-35.2, -32.2, -2.4, 3.6, W, 5, 1.1)]


# ---- Architecture Building: long Georgian front on Lorado Taft Drive, slate roof with round-headed dormers
def architecture():
    B, L, R = "#8f4a3c", "#d9cfb9", "#5d6462"
    low, third = win("rect", 0.4, 0.62, 0.16, px=3, py=4, sur="lintel"), win("rect", 0.36, 0.62, 0.16, px=3, py=3)
    floors = [st(1.0, L, material="stone"), st(3.9, B, low, band=True), st(5.5, B, win("arched", 0.46, 0.76, 0.08, px=3, py=5), band=True, whole=True), st(3.6, B, third), st(0.6, L, material="stone")]
    main = part(rect(-41.6, 41.5, -19.4, -0.4), floors, ("hip", 6.9, R), face=S, bay=4.15, trim=L, frame="#efece2", cornice=(0.5, 0.6, L), ridge="ew", overhang_m=0.5)
    main["features"] = [{"type": "dormers", "face": f, "count": 14, "width_m": 1.7, "color": "#e6e2d6"} for f in (S, N)] + [
        panel(0.5, 5.2, 0, 6.2, L, S, 0.35, "stone"), w(0.5, 2.4, 0.4, 4.2, S, color="#2f2a26", frame_color="#cbbfa5", frame_m=0.3, panes_x=2, panes_y=3, depth_m=0.3),
        *[{"type": "gable", "face": S, "at": 0.5, "width_m": 5.4, "height_m": 1.2, "bottom_m": 6.2, "color": L}],
        *[x for f in (E, W) for x in (panel(0.5, 4.4, 0, 5.6, L, f, 0.2, "stone"), w(0.5, 2.2, 0.3, 3.9, f, color="#2f2a26", frame_color=L, frame_m=0.25, panes_x=2, depth_m=0.15))]]
    chimneys = [c for x in (-39.6, 39.4) for c in stack(x, -9.9, 1.35, 13, 27, B, L)]
    back = part(rect(-6.4, 10, -0.6, 19.4), [st(1, L, material="stone"), st(4.6, B, low, band=True), st(5, B, low, whole=True)], ("flat", 0, "#7c7d78"), face=N, bay=4, trim=L, frame="#efece2", cornice=(0.4, 0.3, L))
    stubs = []
    for x0, x1, y1 in ((-31.6, -27, 6.7), (29.6, 33.3, 5.3)):
        q = part(rect(x0, x1, -0.6, y1), [st(9.6, B)], ("flat", 0, "#7c7d78"), cornice=(0.4, 0.25, L))
        q["features"] = [x for f in (E, W) for x in (w(0.5, 1.9, 0.2, 3.6, f, color="#2f2a26", frame_color=L, frame_m=0.4), panel(0.5, 2.6, 5.2, 6.7, L, f, 0.1, "stone"))]
        stubs.append(q)
    return [main, *chimneys, back, *stubs]


# ---- Mumford Hall: long brick front on the South Quad with a pediment, green slate and many chimneys
def mumford():
    B, L, R = "#97513f", "#dcd2bb", "#75877a"
    low, tall, third = win("rect", 0.36, 0.6, 0.18, px=3, py=4, sur="lintel"), win("rect", 0.36, 0.72, 0.12, px=3, py=5, sur="lintel"), win("rect", 0.34, 0.62, 0.16, px=3, py=3)
    floors = [st(0.9, L, material="stone"), st(4.1, B, low, band=True), st(4.9, B, tall, band=True), st(3.5, B, third), st(0.7, L, material="stone")]
    k = dict(trim=L, frame="#f1eee6", cornice=(0.45, 0.55, L), overhang_m=0.5)
    main = part(rect(-14.5, 2, -46.4, 46.4), floors, ("hip", 7.2, R), face=W, bay=3.9, ridge="ns", **k)
    f = on(W, -46.4, 46.4)
    main["features"] = [{"type": "dormers", "face": s, "count": 12, "width_m": 1.8, "color": "#eeebe2"} for s in (W, E)] + [
        x for y in (36, -36) for x in (panel(f(y), 3.4, 0, 12.2, L, W, 0.6, "stone"), w(f(y), 1.7, 0.4, 3.4, W, "arch", color="#2f2a26", frame_color=L, frame_m=0.3, depth_m=0.56),
                                       w(f(y), 2.4, 5.4, 9.0, W, panes_x=4, panes_y=4, color="#56626a", frame_color="#f1eee6", depth_m=0.56), w(f(y), 2.4, 10.0, 11.8, W, panes_x=4, panes_y=2, color="#56626a", frame_color="#f1eee6", depth_m=0.56))]
    centre = part(rect(-16.1, -4, -11.3, 11.3), floors, ("gable", 5.4, R), face=W, bay=3.75, ridge="ew", end_color=B, trim=L, frame="#f1eee6", cornice=(0.45, 0.55, L), overhang_m=0.55)
    centre["features"] = [w(0.5, 3.2, 15.4, 17.2, W, "round", panes_x=5, panes_y=3, color="#56626a", frame_color="#f1eee6", frame_m=0.25), *[w(0.5 + d, 1.1, 15.2, 16.3, W, "round", color="#56626a", frame_color="#f1eee6", frame_m=0.2) for d in (-0.17, 0.17)],
                          panel(0.5, 4.6, 0, 5.2, L, W, 0.4, "stone"), w(0.5, 2.0, 0.5, 4.0, W, color="#2f2a26", frame_color=L, frame_m=0.3, panes_x=2, depth_m=0.36)]
    # raking cornice of the pediment
    ends = [part(rect(1.8, 15.9, a, b), floors, ("hip", 7.0, R), face=E, bay=3.9, ridge="ew", **k) for a, b in ((30.2, 46.2), (-46.2, -30))]
    flues = [c for x, y in ((-9, 30), (-9, 13.5), (-9, -13.5), (-9, -30), (-2.5, 22), (-2.5, -22), (9, 36), (9, -36)) for c in stack(x, y, 0.75, 17, 25, B, L)]
    flues += [c for y in (43.4, -43.4) for c in stack(-9.5, y, 1.3, 14, 24.6, B, L)]
    return [main, centre, *ends, *flues]


# ---- Davenport Hall: former College of Agriculture, portico on the Main Quad, low wing behind
def davenport():
    B, L, R = "#96503f", "#c9a873", "#68706e"
    big = win("rect", 0.52, 0.66, 0.14, py=2)
    floors = [st(1.7, "#c9c2b2", material="stone", band=True), st(3.9, B, big), st(3.7, B, big), st(1.1, L, material="stone", band=True), st(3.3, B, win("rect", 0.5, 0.7, 0.12, py=2)), st(0.5, L, material="stone")]
    k = dict(trim=L, frame="#eceae2", cornice=(0.4, 0.6, L), overhang_m=0.6)
    front = part(rect(-27, -9.4, -25.6, 22.6), floors, ("hip", 3.2, R), face=W, bay=2.6, ridge="ns", **k)
    ends = [part(rect(-30, -9.5, a, b), floors, ("hip", 3.2, R), face=W, bay=2.9, ridge="ns", **k) for a, b in ((-38.3, -25.1), (22.2, 35.7))]
    # portico: brick corner piers, two columns, an attic with the old name
    back = part(rect(-27.4, -10, -9.8, 6), [st(17.0, B)], ("flat", 0, "#777772"), face=W, cornice=(0.4, 0.4, L))
    back["features"] = [w(0.5, 2.0, 5.6, 9.2, W, panes_y=2, panes_x=2, color="#4b5a64", frame_color=L, frame_m=0.35), *[w(0.5 + d, 2.4, 6.6, 8.6, W, panes_x=3, panes_y=2, color="#4b5a64", frame_color=L, frame_m=0.3) for d in (-0.26, 0.26)],
                        *[w(0.5 + d, 2.2, 1.0, 4.2, W, panes_x=2, panes_y=2, color="#cfd6d8", frame_color=L, frame_m=0.35) for d in (-0.26, 0.26)]]
    piers = [part(rect(-31, -27.2, a, b), [st(1.4, "#c9c2b2", material="stone"), st(9.4, B)], ("flat", 0, L), face=W) for a, b in ((-9.9, -6.9), (3.1, 6.1))]
    attic = part(rect(-31, -27.2, -9.9, 6.1), [st(1.5, L, material="stone"), st(2.6, B), st(0.5, L, material="stone"), st(1.6, B)], ("flat", 0, "#777772"), at=10.8, face=W, cornice=(0.4, 0.45, L))
    attic["features"] = [panel(0.5, 8.6, 12.7, 14.5, L, W, 0.12, "stone"), {"type": "sign", "face": W, "at": 0.5, "width_m": 7.6, "height_m": 1.0, "bottom_m": 13.1, "depth_m": 0.2, "text": "COLLEGE OF AGRICULTURE", "color": "#8a6f42", "background": L},
                         *[w(a, 1.0, 13.0, 14.2, W, color="#4b5a64", frame_color=L, frame_m=0.25) for a in (0.08, 0.92)], *[w(0.5, 1.0, 13.0, 14.2, s, color="#4b5a64", frame_color=L, frame_m=0.25) for s in (N, S)]]
    floor = part(rect(-31.4, -27.2, -7, 3.2), [st(1.0, "#c9c2b2", material="stone")], ("flat", 0, "#c9c2b2"), face=W)
    cols = [part(rect(-30.4, -29.6, y - 0.4, y + 0.4), [st(0.6, "#d8d2c4", material="stone")], at=1.0) for y in (-3.7, -0.1)]
    for c in cols:
        c["features"] = [{"type": "spire", "sides": 14, "color": L, "profile": [[0.62, 1.4], [0.55, 4], [0.46, 10.2], [0.72, 10.5], [0.72, 10.85]]}]
    two = [st(1.0, "#c9c2b2", material="stone"), st(4.4, B, win("rect", 0.42, 0.6, 0.2, py=2, sur="lintel")), st(0.5, L, material="stone"), st(3.7, B, win("rect", 0.42, 0.6, 0.2, py=2))]
    wing = [part(rect(2.5, 17.4, a, b), two, ("hip", 3.8, R), face=E, bay=3.2, ridge="ns", **k) for a, b in ((-58.8, -16), (14, 58.7))]
    east = part(rect(14, 30.2, -19.2, 16.4), [*two[:3], st(3.9, B, win("rect", 0.42, 0.6, 0.2, py=2)), st(2.0, L, material="stone")], ("flat", 0, "#8d8b84"), face=E, bay=3.2, **k)
    link = part(rect(-9.8, 14.2, -24.9, 22.6), [st(5.8, B, win("rect", 0.4, 0.4, 0.3))], ("flat", 0, "#8d8b84"), face=N)
    nook = part(rect(17, 25.8, 16, 25.3), [st(4.8, B)], ("flat", 0, "#8d8b84"), face=E)
    return [front, *ends, back, *piers, attic, floor, *cols, *wing, east, link, nook, *steps(-34, -31.3, -6.8, 3.0, W, 4, 0.9), *stack(-12, -14, 0.8, 14, 19, B, L), *stack(-12, 12, 0.8, 14, 19, B, L)]


# ---- English Building: white two-storey colonnade between brick towers on the quad, older house to the west
def english():
    B, L, WH, R = "#93503f", "#ddd5c3", "#f1efe8", "#6b7473"
    sash, up = win("rect", 0.34, 0.6, 0.18, px=3, py=4, sur="lintel"), win("rect", 0.32, 0.58, 0.18, px=3, py=3, sur="lintel")
    floors = [st(1.5, L, material="stone"), st(4.4, B, sash, band=True), st(4.0, B, up), st(2.2, B, win("rect", 0.28, 0.5, 0.24, px=2, py=2)), st(0.6, WH, material="stone")]
    k = dict(trim=L, frame=WH, cornice=(0.4, 0.5, WH), overhang_m=0.5)
    east = part(rect(7.6, 25, -28.2, 32.3), floors, ("hip", 3.9, R), face=E, bay=3.6, ridge="ns", **k)
    east["features"] = [{"type": "dormers", "face": f, "count": 12, "width_m": 1.5, "color": WH} for f in (E, W)]
    glass = dict(color="#4b5a64", frame_color=WH)
    towers = []
    for y0, y1 in ((-18.4, -11.2), (14.4, 21.6)):
        t = part(rect(21, 30, y0, y1), [st(1.5, L, material="stone"), st(15.1, B), st(0.6, WH, material="stone")], ("gable", 1.9, R), face=E, ridge="ew", end_color=WH, end_material="stone", overhang_m=0.35, cornice=(0.35, 0.35, WH))
        t["features"] = [w(0.5, 2.9, 1.5, 5.0, E, "arch", panes_x=2, panes_y=2, frame_m=0.35, color="#5b6468", frame_color=WH), panel(0.5, 4.4, 5.9, 6.2, L, E, 0.9, "stone"), panel(0.5, 4.2, 6.2, 7.0, "#e8e3d6", E, 0.85, "stone"),
                         w(0.5, 1.7, 7.0, 11.0, E, "arch", panes_x=3, panes_y=5, frame_m=0.3, **glass), panel(0.5, 2.4, 12.2, 12.9, WH, E, 0.6, "stone"), w(0.5, 1.2, 12.9, 15.2, E, "arch", panes_x=2, panes_y=3, frame_m=0.2, **glass),
                         *[w(0.6, 1.1, lo, lo + 2.2, f, panes_x=2, panes_y=3, frame_m=0.15, **glass) for f in (N, S) for lo in (2.6, 12.6)]]
        towers.append(t)
    deck = part(rect(24.8, 29.2, -11.4, 14.6), [st(1.5, L, material="stone")], ("flat", 0, "#cfc9bb"), face=E)
    roof = part(rect(24.8, 29.4, -11.4, 14.6), [st(1.5, WH, material="stone")], ("flat", 0, "#d9d6cc"), at=11.0, face=E, cornice=(0.45, 0.45, WH))
    cols = []
    for i in range(8):
        y = -9.9 + i * 3.29
        c = part(rect(28.1, 28.9, y - 0.4, y + 0.4), [st(0.35, WH, material="stone")], at=1.45)
        c["features"] = [{"type": "spire", "sides": 12, "color": WH, "profile": [[0.52, 1.7], [0.46, 5], [0.38, 10.2], [0.62, 10.6], [0.62, 11.05]]}]
        cols.append(c)
    rail = [part(rect(25, 26, -11.2, 14.4), [st(0.5, WH, material="stone")], ("flat", 0, WH), at=5.8)]
    sides = [part(rect(-26, 8, a, b), [floors[0], st(4.3, B, sash, band=True), st(4.1, B, up), st(0.5, WH, material="stone")], ("hip", 2.7, R), face=f, bay=3.6, ridge="ew", **k) for a, b, f in ((-28.2, -13.4, S), (17, 32, N))]
    # the house of 1905 on the west, with pediments and a cupola
    house = part(rect(-29.3, -13, -13.2, 16.3), [floors[0], st(4.3, B, sash, band=True), st(4.2, B, up), st(0.5, WH, material="stone")], ("hip", 7, R), face=W, bay=3.7, ridge="ns", **k)
    gables = [part(rect(-30.0, -21, a, b), [floors[0], st(4.3, B, sash, band=True), st(4.2, B, up), st(0.5, WH, material="stone")], ("gable", 3.4, R), face=W, bay=3.2, ridge="ew", end_color=B, trim=L, frame=WH, cornice=(0.4, 0.45, WH), overhang_m=0.45) for a, b in ((-13.4, -4), (7.2, 16.5))]
    for q in gables:
        q["features"] = [w(0.5, 1.0, 11.4, 12.4, W, "round", frame_m=0.15, **glass)]
    house["features"] = [panel(0.5, 3.6, 0, 4.6, L, W, 0.3, "stone"), w(0.5, 1.8, 0.5, 3.8, W, "arch", color="#4a2f28", frame_color=WH, frame_m=0.25, depth_m=0.26)]
    cup = [part(rect(-22.6, -20, 0.2, 2.8), [st(1.6, WH, material="siding")], at=16.2), part(rect(-22.2, -20.4, 0.6, 2.4), [st(1.9, WH, win("arched", 0.5, 0.7, 0.1), "siding")], ("pyramid", 1.6, "#7d8b86"), at=17.7, bay=1.6, overhang_m=0.2)]
    annex = part(rect(-22, -8.6, -32.4, -28), [st(8.6, B, sash)], ("flat", 0, "#85857e"), face=S, bay=4.2, cornice=(0.3, 0.2, L))
    court = part(rect(-13.2, 7.8, -13.6, 17.2), [st(7.2, B)], ("gable", 2.2, "#8fa3a8"), face=N, ridge="ns", overhang_m=0)
    return [east, *towers, deck, roof, *cols, *rail, *sides, house, *gables, *cup, annex, court, *stack(-14.5, -8, 0.7, 12, 19, B, L), *stack(-14.5, 11, 0.7, 12, 19, B, L)]


# ---- Henry Administration Building: pale stone ground floor, pilastered brick, green tile roof
def henry():
    B, L, R = "#a0584a", "#d8d3c6", "#7d8a5c"
    tall = win("rect", 0.4, 0.7, 0.14, py=2)
    floors = [st(5.5, L, win("rect", 0.4, 0.5, 0.34, py=2), "stone", True, whole=True), st(4.1, B, tall), st(4.0, B, tall), st(1.1, "#e6e0d0", material="stone")]
    k = dict(trim="#e6e0d0", frame="#eceae4", cornice=(0.6, 0.8, "#e9e4d6"), overhang_m=0.8, bay=3.3)
    south = part(rect(-34.1, 34.1, -29.6, -14.8), floors, ("hip", 3.8, R), face=S, ridge="ew", **k)
    east = part(rect(12.6, 29.7, -15.2, 30), floors, ("hip", 3.8, R), face=E, ridge="ns", **k)
    west = part(rect(-33.1, -13.2, -15.2, 29.3), floors, ("hip", 3.8, R), face=W, ridge="ns", **k)
    dark = dict(color="#2a211c", frame_color="#b9b3a4")
    e = on(E, -15.2, 30)
    east["features"] = [panel(e(7.6), 11.6, 0, 6.0, L, E, 0.3, "stone"), *[w(e(7.6 + d), 1.9, 0.9, 5.0, E, panes_x=2, panes_y=3, frame_m=0.1, depth_m=0.26, **dark) for d in (-2.9, 0, 2.9)],
                        *[panel(e(7.6 + d), 0.8, 0.5, 6.6, "#e3ded2", E, 0.55, "stone") for d in (-4.35, -1.45, 1.45, 4.35)]]
    for d in (-4.35, -1.45, 1.45, 4.35):
        east["features"].append(w(e(7.6 + d), 0.9, 6.6, 7.7, E, "arch", color="#e3ded2", frame_color="#e3ded2", frame_m=0.05, depth_m=0.5))
    pylons = []
    for y in (1.4, 13.8):
        p = part(rect(33.2, 34.4, y - 0.6, y + 0.6), [st(5.4, "#c5c0b2", material="stone")], ("flat", 0, "#b3ae9f"), face=E)
        p["features"] = [{"type": "pier", "face": f, "at": 0.5, "width_m": 1.1, "depth_m": 0.35, "top_depth_m": 0.05, "top_m": 4.2, "color": "#c5c0b2"} for f in (E, W, N, S)] + [panel(0.5, 0.9, 4.1, 4.5, "#4f8577", f, 0.6) for f in (E, W, N, S)]
        pylons.append(p)
        for dx, dy in ((0.95, 0), (-0.95, 0), (0, 0.95), (0, -0.95)):
            lamp = part(rect(33.65 + dx, 33.95 + dx, y - 0.15 + dy, y + 0.15 + dy), [st(0.25, "#4f8577", material="metal")], at=4.4)
            lamp["features"] = [{"type": "spire", "sides": 8, "color": "#efe7c4", "profile": [[0.12, 4.6], [0.26, 4.85], [0.28, 5.1], [0.12, 5.35], [0, 5.4]]}]
            pylons.append(lamp)
    v = on(W, -15.2, 29.3)
    west["features"] = [panel(v(6.4), 9, 0, 5.2, L, W, 0.2, "stone"), *[w(v(6.4 + d), 1.8, 0.4, 4.2, W, panes_x=2, panes_y=3, frame_m=0.1, depth_m=0.16, **dark) for d in (-2.6, 0, 2.6)],
                        {"type": "canopy", "face": W, "from": v(11.4), "to": v(1.4), "bottom_m": 4.3, "height_m": 0.6, "depth_m": 2.6, "color": "#26282a"}]
    court = part(rect(-13.4, 12.8, -5, 12.4), [st(5.0, B, win("rect", 0.4, 0.5, 0.25))], ("flat", 0, "#8b8a83"), face=N, cornice=(0.3, 0.2, L))
    return [south, east, west, *pylons, court, *steps(30.2, 33.0, 2.6, 12.6, E, 5, 0.9)]


# ---- Louise Freer Hall: arched windows, steep slate roof with dormers between end chimneys
def freer():
    B, L, R = "#8c4739", "#cfc5b0", "#74847c"
    floors = [st(1.0, B), st(4.4, B, win("rect", 0.3, 0.5, 0.2, px=4, py=4), band=True), st(6.6, B, win("arched", 0.36, 0.72, 0.1, px=3, py=5), whole=True), st(0.9, L, material="stone")]
    k = dict(trim=L, frame="#efece4", cornice=(0.4, 0.5, L), overhang_m=0.5, bay=4.4)
    main = part(rect(-27.4, -6, -42.4, 24), floors, ("hip", 9.2, R), face=W, ridge="ns", **k)
    main["features"] = [{"type": "dormers", "face": f, "count": 13, "width_m": 2.0, "color": "#e9e6dc"} for f in (W, E)] + [
        panel(0.5, 4.6, 0, 5.6, L, W, 0.4, "stone"), panel(0.5, 5.0, 5.6, 6.0, L, W, 0.6, "stone"), w(0.5, 2.2, 0.3, 4.4, W, panes_x=4, panes_y=5, color="#3b3f42", frame_color="#b9ae98", frame_m=0.35, depth_m=0.36),
        w(0.5, 2.5, 6.1, 11.2, W, "arch", panes_x=3, panes_y=5, color="#4b5a64", frame_color=L, frame_m=0.45, depth_m=0.04)]
    tail = part(rect(-25.5, -8, 23.6, 35.6), [st(1.0, B), st(4.4, B, floors[1]["window"], band=True), st(5.2, B, win("rect", 0.3, 0.5, 0.2, px=4, py=4), whole=True), st(0.6, L, material="stone")], ("hip", 6, R), face=W, ridge="ew", **k)
    flues = [c for y in (22.6, -41.2) for c in stack(-17.6, y, 1.6, 12, 27, B, L)]
    north = part(rect(-19.6, -15.2, 35.2, 41.3), [st(6, B)], ("flat", 0, "#7d7c76"), face=N, cornice=(0.3, 0.2, L))
    strip = part(rect(-6.2, -2, -42.3, 18), [st(6.6, B, win("rect", 0.36, 0.4, 0.3, px=4, py=4))], ("flat", 0, "#7d7c76"), face=E, **{**k, "overhang_m": 0})
    link = part(rect(-8.2, 5.7, 14.2, 35.6), [st(7.2, B, win("rect", 0.36, 0.4, 0.3, px=4, py=4))], ("flat", 0, "#7d7c76"), face=N, **{**k, "overhang_m": 0})
    gym = part(rect(5.5, 27.4, 14.2, 42.3), [st(3.4, B), st(5.8, B, win("arched", 0.4, 0.74, 0.1, px=3, py=5), whole=True), st(0.7, L, material="stone")], ("hip", 9.4, R), face=E, ridge="ns", **{**k, "bay": 5.5})
    return [main, tail, *flues, north, strip, link, gym]


# ---- Kenney Gymnasium: buff brick of 1902 on a red sandstone base, gabled middle, great arched windows
def kenney():
    B, B2, SS, T, R = "#c19a62", "#b08a56", "#8a4c3f", "#cfae7c", "#6f4a40"
    glass = dict(color="#4f5d66", frame_color="#d8bd8b")
    main = part(rect(-31, 16, -15.2, 16.3), [st(2.2, SS, material="stone"), st(8.4, B), st(0.5, T, material="stone"), st(0.7, B2)], ("hip", 6.2, R), face=S, cornice=(0.6, 0.8, T), trim=T, ridge="ew", overhang_m=0.8)

    def arches(face, a, b, ats):
        p = on(face, a, b)
        return [x for c in ats for x in (w(p(c), 3.3, 5.9, 10.2, face, "arch", panes_x=3, panes_y=3, bar_m=0.14, frame_m=0.3, **glass), w(p(c), 3.0, 2.9, 4.7, face, panes_x=3, panes_y=2, frame_m=0.18, **glass), w(p(c), 1.3, 0.6, 1.7, face, color="#3a3432", frame_color=SS, frame_m=0.05))]
    main["features"] = [*arches(W, -15.2, 16.3, (-12, -6, 0.5, 7, 13)), *arches(S, -31, 16, (-28, -23, -18, 4, 8.7, 13.4)), *arches(N, -31, 16, (-28, -23, -18, 4, 8.7, 13.4)), *arches(E, -15.2, 16.3, (-11, -5.5))]
    trio = lambda f, at, lo, hi: [w(at, 3.6, lo, hi, f, panes_x=3, panes_y=2, bar_m=0.14, frame_m=0.25, **glass)]
    pavs = []
    for x0, x1, y0, y1, f in ((-15.1, 0.7, -18.9, -8, S), (-14.8, -0.7, 8, 18.8, N)):
        q = part(rect(x0, x1, y0, y1), [st(2.2, SS, material="stone"), st(9.2, B), st(0.5, T, material="stone"), st(0.9, B2)], ("gable", 3.8, R), face=f, cornice=(0.55, 0.7, T), ridge="ns", end_color=B, overhang_m=0.7)
        q["features"] = [x for a in (0.2, 0.5, 0.8) for lo, hi in ((5.3, 7.4), (8.6, 10.9)) for x in trio(f, a, lo, hi)] + [panel(a, 0.6, 2.2, 11.4, T, f, 0.15, "stone") for a in (0.035, 0.35, 0.65, 0.965)]
        if f == S:
            q["features"] += [panel(0.5, 4.5, 0, 4.9, T, S, 0.22, "stone"), w(0.5, 3.3, 0.5, 4.2, S, "arch", panes_x=3, panes_y=2, color="#5b3a26", frame_color="#b98f5a", frame_m=0.5, bar_m=0.12, depth_m=0.2),
                              {"type": "sign", "face": S, "at": 0.5, "width_m": 2.2, "height_m": 0.5, "bottom_m": 3.0, "depth_m": 0.46, "text": "KENNEY GYM", "color": "#e8e2d0", "background": "#26241f"}]
        pavs.append(q)
    link = part(rect(15.8, 31.2, -1.7, 16.3), [st(1.2, SS, material="stone"), st(4.2, B, win("rect", 0.44, 0.5, 0.25, px=3, py=2))], ("flat", 0, "#7f7a72"), face=S, bay=3.8, cornice=(0.35, 0.3, T), frame="#d8bd8b")
    return [main, *pavs, link, *stack(-16.6, 12, 0.9, 11, 18.6, B, T), *steps(-9.6, -4.8, -21.4, -19.0, S, 3, 0.8)]


def turned(x, y, half_w, half_d, bearing):
    """A rectangle about (x, y), half_w to either side of the line of sight and half_d along it, turned to a bearing."""
    import math
    t = math.radians(bearing)
    f, r = (math.sin(t), math.cos(t)), (math.cos(t), -math.sin(t))
    return [(x + a * r[0] + b * f[0], y + a * r[1] + b * f[1]) for a, b in ((-half_w, -half_d), (half_w, -half_d), (half_w, half_d), (-half_w, half_d))]


# ---- Newmark Civil Engineering Laboratory: blank brick boxes in concrete frames over a low wing
def newmark():
    B, C, D = "#9c5140", "#d2cec2", "#39424a"
    slit = win("rect", 0.42, 0.78, 0.04, group=2, px=1, py=1)
    k = dict(trim=C, frame="#8b8f90")
    low = part([(-48.2, -30), (48.2, -29.3), (48.2, -19.4), (18.1, -19.4), (18.1, 22.7), (23.5, 30), (-48.2, 30)], [st(5.4, B, slit, whole=True), st(1.4, C, material="concrete")], ("flat", 0, "#b3b1a8"), face=W, bay=4.2, cornice=(0.2, 0.1, C), **k)
    high = [st(16.4, B), st(1.9, C, material="concrete")]
    main = part(rect(-39.6, 18.5, -19, 11.8), high, ("flat", 0, "#a9a79f"), face=W, cornice=(0.25, 0.1, C), **k)
    side = [st(6.6, B), *[st(3.9, B, win("rect", 0.34, 0.66, 0.16, group=2)), st(3.9, B, win("rect", 0.34, 0.66, 0.16, group=2)), st(2.0, B)], st(1.9, C, material="concrete")]
    wings = [part(rect(-33, 12.5, a, b), side, ("flat", 0, "#a9a79f"), face=f, bay=4.6, cornice=(0.25, 0.1, C), **k) for a, b, f in ((-20.4, -10, S),)]
    north = part(rect(-33, 12.5, 10, 18.3), [st(6.6, B), st(3.6, B, win("rect", 0.34, 0.66, 0.16, group=2)), st(2.6, B), st(1.5, C, material="concrete")], ("flat", 0, "#a9a79f"), face=N, bay=4.6, cornice=(0.25, 0.1, C), **k)
    east = part(rect(18.2, 48.3, -19.2, 7.9), high, ("flat", 0, "#a9a79f"), face=E, cornice=(0.25, 0.1, C), **k)
    # concrete fins edge the blank end walls
    east["features"] = [panel(a, 0.7, 0, 16.6, C, f, 0.12, "stone") for f in (E,) for a in (0.02, 0.98)] + [panel(a, 0.6, 6.8, 16.6, C, S, 0.12, "stone") for a in (0.02, 0.5, 0.98)]
    main["features"] = [panel(a, 0.7, 6.8, 16.6, C, W, 0.12, "stone") for a in (0.02, 0.98)]
    porch = part(rect(-50.6, -47.9, -6.5, 4.2), [st(0.9, C, material="concrete")], ("flat", 0, C), at=3.0, face=W)
    low["features"] = [panel(0.517, 11.4, 0, 3.0, D, W, 0.1, "glass"), panel(0.517, 13, 3.0, 5.4, C, W, 0.1, "stone")]
    south_east = part(rect(18.4, 48.3, -29.5, -18.9), [st(5.4, B, slit, whole=True), st(3.2, B), st(1.3, C, material="concrete")], ("flat", 0, "#a9a79f"), face=S, bay=4.2, cornice=(0.2, 0.1, C), **k)
    plant = part(rect(-25, -19, 0, 10), [st(2.6, "#8d8f8c", material="metal")], at=18.2)
    return [low, main, *wings, north, east, porch, south_east, plant]


# ---- Yeh Student Center: curved glass stair hall between two brick blocks, on the east of Newmark
def yeh():
    B, G, F2 = "#a2503e", "#7ea2b0", "#aeb6b8"
    north = part([(-15.7, 3.9), (15.6, 2.9), (19, 11.1), (-12.6, 11.1)], [st(3.6, B, win("rect", 0.6, 0.66, 0.16, group=2)), st(3.5, B, win("rect", 0.5, 0.6, 0.2, group=2), count=2), st(4.2, B)], ("flat", 0, "#b0aea6"), face=N, bay=5, frame=F2, trim="#c9c4b8", cornice=(0.3, 0.1, "#c9c4b8"),
                 walls={"E": [st(14.8, B)]})
    hall = part([(-19, -11), (8.2, -11), (13.1, 1.1), (13.1, 4), (-19, 4)], [st(3.4, G, win("curtain"), "glass", count=4)], ("flat", 0, "#b0aea6"), face=112, bay=1.6, frame=F2, trim=F2, cornice=(0.3, 0.2, F2))
    hall["features"] = [{"type": "panel", "at": 0.5, "width_m": 9.6, "bottom_m": 0, "top_m": 15.6, "depth_m": 2.2, "round": True, "material": "glass", "color": G, "face": 112},
                        {"type": "louvers", "face": 112, "from": 0.02, "to": 0.98, "bottom_m": 3.4, "top_m": 3.4, "count": 1, "depth_m": 0.1, "color": F2}]
    return [north, hall]


# ---- University Laboratory High School: limestone Collegiate Gothic, balustrades, copper spirelet
def uni_high():
    L, L2, R, C = "#cdbf9f", "#bdae8d", "#59626a", "#4f9079"
    grp = win("rect", 0.8, 0.7, 0.14, group=3, px=1, py=2)
    floors = [st(0.9, L2, material="stone"), st(3.9, L, grp, "stone", True), st(4.2, L, grp, "stone", True), st(4.1, L, grp, "stone", True), st(1.5, L, material="stone")]
    k = dict(trim=L2, frame="#eeeadc", bay=4.1)
    blank = [st(14.6, L, material="stone")]
    pair = [st(0.9, L2, material="stone"), *[st(h, L, win("rect", 0.22, 0.6, 0.2, group=2, py=2), "stone", True) for h in (3.9, 4.2, 4.1)], st(1.5, L, material="stone")]
    main = part(rect(-7.6, 8.6, -27.4, 27.8), floors, ("gable", 6.4, R), face=W, ridge="ns", overhang_m=0.0, end_color=L, end_material="stone", walls={"N": pair, "S": pair}, **k)
    # the roof sits behind a balustrade, between gables that stand a little proud
    rails = [part(rect(x - 0.25, x + 0.25, -27.2, 27.6), [st(1.1, L, material="stone")], ("flat", 0, L), at=14.5) for x in (-7.5, 8.5)]
    copes = [part(rect(-8.0, 9.0, y, y + 0.6), [st(14.7, L, material="stone")], ("gable", 6.8, L2), face=N, ridge="ns", overhang_m=0, end_color=L, end_material="stone") for y in (-27.8, 27.6)]
    for c, f in zip(copes, (S, N)):
        c["features"] = [w(0.5, 1.0, 15.4, 17.2, f, color="#3a4046", frame_color=L2, frame_m=0.2), {"type": "spire", "at": 0.5, "sides": 6, "color": L2, "profile": [[0.35, 21.2], [0.2, 22], [0.3, 22.6], [0, 23.4]]}]
    bays = [part(rect(*b), floors, ("flat", 0, "#9d978a"), face=f, cornice=(0.2, 0.15, L2), **k) for b, f in (((-11.2, -7.4, 14.7, 21.9), W), ((-10.1, -7.4, -22.8, -15.9), W), ((8.4, 11.2, -22.5, -13.5), E), ((8.2, 10.8, 14.1, 23.7), E))]
    for q in bays:
        q["features"] = [{"type": "crenels", "width_m": 0.9, "height_m": 0.5, "depth_m": 0.3, "color": L2}]
    oriels = [part([(-3.2, y), (-3.2, y + s * 1.7), (-2.2, y + s * 2.8), (2.2, y + s * 2.8), (3.1, y + s * 1.7), (3.1, y)][::-s], floors, ("flat", 0, "#9d978a"), face=f, cornice=(0.25, 0.2, L2), trim=L2, frame="#eeeadc", bay=4.4) for y, s, f in ((27.6, 1, N), (-27.2, -1, S))]
    # entrance on the west: columned arch, oriel and a small gable
    front = part(rect(-9.0, -6, -2.9, 4.1), [st(16.2, L, material="stone")], ("gable", 2.6, R), face=W, ridge="ew", overhang_m=0, end_color=L, end_material="stone")
    front["features"] = [{"type": "spire", "at": 0.5, "sides": 6, "color": L2, "profile": [[0.3, 18.6], [0.15, 19.3], [0.25, 19.8], [0, 20.4]]}]
    oriel = part([(-8.8, -1.9), (-8.8, 3.1), (-10.2, 2.1), (-10.2, -0.9)], [st(4.1, L, win("rect", 0.8, 0.66, 0.16, group=3, py=2), "stone", True), st(4.0, L, win("rect", 0.8, 0.66, 0.16, group=3, py=2), "stone", True), st(0.9, L2, material="stone")], ("pyramid", 0.8, L2), face=W, at=5.6, bay=3, trim=L2, frame="#eeeadc")
    porch = part(rect(-11.4, -8.8, -2.6, 3.8), [st(4.9, L, material="stone"), st(0.8, L2, material="stone")], ("flat", 0, L2), face=W, cornice=(0.3, 0.3, L2))
    porch["features"] = [w(0.5, 2.5, 0.3, 4.0, W, "arch", color="#2c2622", frame_color=L2, frame_m=0.35), *[panel(a, 0.5, 0, 4.9, "#d8cbae", W, 0.35, "stone") for a in (0.07, 0.19, 0.81, 0.93)],
                         {"type": "crenels", "width_m": 0.5, "height_m": 0.5, "depth_m": 0.25, "color": L2}]
    cup = [part(rect(-0.9, 1.9, -0.9, 1.9), [st(1.6, "#6b7378", material="metal")], at=19.6), part(rect(-0.5, 1.5, -0.5, 1.5), [st(2.2, C, win("rect", 0.7, 0.8, 0.1, py=3), "metal")], ("pyramid", 4.2, C), at=21.1, bay=1.0, overhang_m=0.25)]
    return [main, *rails, *copes, *bays, *oriels, front, oriel, porch, *cup]


# ---- Orpheum: 1914 theatre, marquee on Neil Street, painted sign on the tall stage house behind
def orpheum():
    B, L, WB, Y = "#95503f", "#cbbf9f", "#b9aca2", "#b98a34"
    back = 108.4
    front = [(-19.7, 17.4), (-26.7, -4.8), (-13.6, -8.9), (-6.6, 13.3)]
    lobby = part(front[::1], [st(0.8, L, material="stone"), st(7.2, B), st(0.5, L, material="stone"), st(0.9, B)], ("flat", 0, "#8a8880"), face=288.4, cornice=(0.25, 0.2, "#4a4641"))
    lobby["features"] = [
        # middle bay: doors, metal panel and a pair of columns; storefronts to both sides
        panel(0.5, 7.6, 0, 7.4, "#a9aaa8", depth=0.1), w(0.5, 6.4, 0.1, 2.8, color="#3b2a20", frame_color="#5e4433", panes_x=5, bar_m=0.12, depth_m=0.06), w(0.36, 2.6, 4.5, 7.0, color="#4b565e", frame_color="#e3e2dc", panes_x=2, panes_y=2, depth_m=0.06), w(0.64, 2.6, 4.5, 7.0, color="#4b565e", frame_color="#e3e2dc", panes_x=2, panes_y=2, depth_m=0.06),
        panel(0.5, 0.55, 4.3, 7.2, "#e3e2dc", depth=0.35), *[panel(a, 1.0, 0.8 + i * 0.9, 1.3 + i * 0.9, L, depth=0.14, material="stone") for a in (0.31, 0.69) for i in range(8)],
        *[x for a in (0.15, 0.85) for x in (w(a, 5.4, 0.3, 3.0, color="#39444c", frame_color="#6a5a48", panes_x=3, frame_m=0.15), w(a, 5.0, 4.6, 7.0, color="#4b565e", frame_color="#e3e2dc", panes_x=3, panes_y=2, frame_m=0.18))]]
    # the sign hangs out over the pavement, facing along the street
    sign = part(turned(-25.2, 5.9, 0.35, 1.8, 288.4), [st(2.3, "#e9e6da", material="plain"), st(1.1, "#3b4045", material="plain"), st(1.3, "#4a5056", material="plain")], ("flat", 0, "#3b4045"), at=3.5, face=288.4)
    sign["features"] = [x for f in (18.4, 198.4) for x in ({"type": "sign", "face": f, "at": 0.5, "width_m": 3.4, "height_m": 1.0, "bottom_m": 5.85, "depth_m": 0.06, "text": "ORPHEUM", "color": "#ffffff", "background": "#2b2f33"},
                                                           {"type": "sign", "face": f, "at": 0.5, "width_m": 3.3, "height_m": 0.9, "bottom_m": 4.4, "depth_m": 0.06, "text": "CHILDREN'S SCIENCE MUSEUM", "color": "#1b1b1b", "background": "#f2efe2"})]
    house = part([(-7.5, 13.5), (-14, -8.8), (7.5, -15.5), (11.8, -14.3), (18.2, 3.1), (15.2, 6.5)][::-1][::-1], [st(11.4, WB)], ("flat", 0, "#8a8880"), face=S, cornice=(0.25, 0.1, "#5a5650"))
    stage = part([(11.8, -14.3), (20.9, -17.3), (26.7, 0.2), (17.9, 3.2)], [st(15.4, WB)], ("flat", 0, "#8a8880"), face=back, cornice=(0.2, 0.08, "#4a4641"))
    stage["features"] = [panel(0.5, 16, 6.6, 12.8, Y, depth=0.06), {"type": "sign", "at": 0.5, "width_m": 11, "height_m": 1.3, "bottom_m": 11.0, "depth_m": 0.12, "text": "WELCOME TO THE", "color": "#a79b8e", "background": Y},
                         {"type": "sign", "at": 0.56, "width_m": 11.5, "height_m": 2.2, "bottom_m": 8.6, "depth_m": 0.12, "text": "ORPHEUM", "color": "#b9b0a6", "background": Y},
                         {"type": "sign", "at": 0.5, "width_m": 13, "height_m": 0.9, "bottom_m": 7.1, "depth_m": 0.12, "text": "SHOWPLACE OF THE TWIN CITIES", "color": "#8b8378", "background": Y}]
    return [lobby, sign, house, stage]


# ---- Lincoln Square: downtown mall of 1964, low tan brick around two taller stores
def lincoln_square():
    B, B2, C = "#a8735a", "#9c654f", "#d3c8b2"
    low = part([(-80, -19), (-56.9, -19), (-56.9, -63.8), (52, -63.2), (52, -54), (72, -54), (72, 10.6), (80.2, 10.6), (79.8, 58), (5, 57.4), (4.9, 64), (-32.8, 63.7), (-32.8, 47.7), (-43.9, 47.7), (-60.8, 27.2), (-60.8, 20.5), (-80, 20.4)],
               [st(4.6, B), st(0.8, C, material="concrete")], ("flat", 0, "#b7b4ab"), face=W, cornice=(0.25, 0.15, C))
    # shallow brick piers and shop windows on the open sides
    low["features"] = [rep("window", N, 5, 0.02, 0.98, width_m=7, bottom_m=0.4, top_m=2.9, panes_x=5, color="#42525c", frame_color="#b9b2a4"), rep("window", E, 4, 0.1, 0.9, width_m=7, bottom_m=0.4, top_m=2.9, panes_x=5, color="#42525c", frame_color="#b9b2a4"),
                       rep("window", S, 6, 0.04, 0.96, width_m=8, bottom_m=0.4, top_m=2.9, panes_x=6, color="#42525c", frame_color="#b9b2a4")]
    stores = [part(rect(*b), [st(10.4, B2), st(0.7, C, material="concrete")], ("flat", 0, "#bdbab1"), cornice=(0.2, 0.1, C)) for b in ((-34, -1.2, -56.8, 10), (45.2, 71.6, -53.6, -19.5), (-1.6, 45.6, -56.4, -44.5))]
    middle = part(rect(-1.4, 71, -44.8, 9.6), [st(6.4, B)], ("flat", 0, "#bdbab1"))
    gates = []
    for x0, x1, y0, y1, f in ((-82.4, -79, 4, 16, W), (79.6, 82.6, 26, 38, E), (-26, -14, 63, 66.4, N), (-6, 6, -66, -62.8, S)):
        q = part(rect(x0, x1, y0, y1), [st(6.6, C, material="stucco")], ("flat", 0, C), face=f, cornice=(0.25, 0.1, "#bfb39b"))
        q["features"] = [w(0.5, 8.4, 0.1, 2.9, f, color="#4c6672", frame_color=C, panes_x=6, frame_m=0.1), *[w(a, 2.8, 3.5, 4.5, f, color="#5fa3ad", frame_color=C, frame_m=0.08) for a in (0.16, 0.84)], panel(0.5, 4.4, 3.1, 7.6, C, f, 0.35), {"type": "sign", "face": f, "at": 0.5, "width_m": 3.6, "height_m": 1.2, "bottom_m": 5.4, "depth_m": 0.42, "text": "LINCOLN SQUARE", "color": "#a3402f", "background": "#e4dac6"}]
        gates.append(q)
    return [low, *stores, middle, *gates]


# ---- Hotel Royer, the former Urbana-Lincoln: half-timbered wings against the mall
def royer():
    WH, T, B, R = "#ebe7dc", "#43362f", "#7d4638", "#4f4c4a"
    win2 = win("rect", 0.36, 0.56, 0.22, group=1, px=2, py=3)
    k = dict(trim=T, frame="#f2efe6", overhang_m=0.7, end_color=WH, end_material="stucco", cornice=(0.3, 0.25, T), pilasters=True)
    timber = lambda h: st(h, WH, win2, "stucco", True)

    def ribs(face, half, base, rise, n=7, at=0.5, width=None):
        """Dark uprights filling a gable end."""
        out = []
        for i in range(n):
            d = half * (2 * (i + 0.5) / n - 1)
            out.append(panel(at + d / (2 * half), 0.36, base, base + rise * (1 - abs(d) / half) - 0.35, T, face, 0.1))
        return [*out, panel(at, 2 * half - 0.2, base - 0.15, base + 0.2, T, face, 0.14)]
    north = part(rect(-28.4, 23.6, 14.4, 31.4), [st(1.3, B), st(4.6, WH, material="stucco", band=True), *[timber(2.7) for _ in range(3)]], ("gable", 7.6, R), face=N, bay=4.3, ridge="ew", **k)
    north["features"] = ribs(W, 8.5, 14.2, 7.3) + ribs(E, 8.5, 14.2, 7.3) + [w(a, 2.2, 1.9, 5.2, W, "arch", panes_x=3, panes_y=3, color="#4b565e", frame_color=T, frame_m=0.25) for a in (0.2, 0.5, 0.8)] + [
        {"type": "dormers", "face": f, "count": 7, "width_m": 2.0, "color": T} for f in (N, S)] + [{"type": "sign", "face": W, "at": 0.5, "width_m": 5.4, "height_m": 1.2, "bottom_m": 9.6, "depth_m": 0.2, "text": "HOTEL ROYER", "color": "#3b332d", "background": WH}]
    old = [st(6.6, B, win("rect", 0.3, 0.3, 0.3, px=2, py=3)), timber(3.1), timber(3.1)]
    south = part(rect(-22.2, 0.4, -31.6, -20.4), [*old, st(1.0, WH, material="stucco")], ("gable", 7.4, R), face=S, bay=3.6, ridge="ew", **k)
    south["features"] = ribs(W, 5.6, 13.9, 7.1, 5)
    across = part([(0.6, -24.9), (17.4, -4.4), (7.0, 4.6), (-10.0, -15.6)], [*old, st(1.0, WH, material="stucco")], ("gable", 7.2, R), face=130, bay=3.8, ridge=39.4, **k)
    across["features"] = [{"type": "dormers", "face": f, "count": 5, "width_m": 1.8, "color": T} for f in (129.4, 309.4)]
    east = part(rect(10, 28.4, -4.3, 8.4), [*old, st(1.0, WH, material="stucco")], ("gable", 7.2, R), face=E, bay=3.6, ridge="ew", **k)
    east["features"] = ribs(E, 6.3, 13.9, 6.9, 5)
    lounge = part([(-21, -2), (-16, -7), (-4, -8), (0, -2), (-4, 3), (-12, 7), (-19, 6)], [st(8.6, B), st(0.9, T, material="plain")], ("flat", 0, "#77736d"), cornice=(0.2, 0.15, T))
    lobby = part([(-22.4, -20.5), (6, -20.5), (14, 2), (23.4, 8), (23.4, 14.6), (-22.4, 14.6)], [st(4.4, WH, win("rect", 0.5, 0.5, 0.25, px=3, py=2), "stucco", True)], ("flat", 0, "#6d6a66"), face=W, bay=3.2, cornice=(0.35, 0.4, T), trim=T, pilasters=True)
    drive = part(rect(-38.6, -22.2, -19.4, -8.4), [st(0.7, WH, material="stucco")], ("gable", 3.6, R), face=W, at=3.6, ridge="ew", overhang_m=0.6, end_color=WH, end_material="stucco", cornice=(0.25, 0.2, T))
    drive["features"] = ribs(W, 5.5, 4.4, 3.4, 7)
    posts = [part(rect(x, x + 1.1, y, y + 1.1), [st(3.6, B)]) for x in (-38.4, -31) for y in (-19.2, -14.4, -9.6)]
    return [north, south, across, east, lounge, lobby, drive, *posts, *stack(-6, -24, 0.7, 14, 23.5, B, T), *stack(14, 23, 0.7, 14, 23.4, B, T)]


# ---- Urbana Free Library: pale limestone, arched south entrance, columned porch on Race Street
def free_library():
    L, L2, G = "#d3ccba", "#c3bba6", "#2f4a44"
    glass = dict(color="#3f4c50", frame_color="#e0dacb")
    k = dict(trim=L2, cornice=(0.45, 0.45, L2))
    two = [st(1.1, L2, material="stone", band=True), st(7.4, L, material="stone"), st(0.5, L2, material="stone"), st(1.1, L, material="stone")]
    west = part(rect(-36.2, 0.4, -10.8, 15.4), two, ("flat", 0, "#a9a69b"), face=S, **{**k, "cornice": (0.2, 0.1, L2)})
    west["features"] = [x for f, n, a, b in ((W, 5, 0.03, 0.97), (N, 7, 0.02, 0.98), (S, 4, 0.02, 0.58)) for x in (
        rep("window", f, n, a, b, width_m=2.0, bottom_m=1.5, top_m=4.0, panes_x=2, panes_y=2, frame_m=0.12, **glass), rep("window", f, n, a, b, width_m=2.0, bottom_m=5.2, top_m=8.2, shape="arch", panes_x=3, panes_y=3, frame_m=0.25, **glass),
        {"type": "panel", "face": f, "at": 0.5, "width_m": 70, "bottom_m": 8.5, "top_m": 8.9, "depth_m": 0.45, "material": "stone", "color": L2})]
    east = part(rect(0.2, 34.4, -10.9, 15.8), [st(1.8, L2, material="stone", band=True), st(5.2, L, material="stone"), st(0.6, L2, material="stone"), st(1.2, L, material="stone")], ("flat", 0, "#a9a69b"), face=E, **{**k, "cornice": (0.2, 0.1, L2)})
    east["features"] = [x for f, n in ((S, 7), (N, 7)) for x in (rep("window", f, n, 0.02, 0.98, width_m=2.5, bottom_m=2.4, top_m=5.9, shape="arch", panes_x=3, panes_y=3, frame_m=0.3, **glass), panel(0.5, 70, 7.0, 7.4, L2, f, 0.4, "stone"))] + [
        panel(0.5, 70, 7.0, 7.4, L2, E, 0.4, "stone"), *[w(on(E, -10.9, 15.8)(y), 2.2, 2.4, 5.7, E, "arch", panes_x=3, panes_y=3, frame_m=0.3, **glass) for y in (-8.4, -5, 9, 12.6)]]
    # old entrance: arch between columns, under a raised block
    porch = part(rect(33, 36.6, -2.2, 5.8), [st(1.8, L2, material="stone"), st(5.2, L, material="stone"), st(0.6, L2, material="stone"), st(1.8, L, material="stone")], ("flat", 0, L), face=E, cornice=(0.25, 0.15, L2))
    porch["features"] = [w(0.5, 2.6, 1.8, 6.2, E, "arch", color="#2f3432", frame_color=L2, frame_m=0.4, panes_x=2, panes_y=3), panel(0.5, 8.2, 7.0, 7.5, L2, E, 0.75, "stone")]
    cols = []
    for y in (-0.6, 4.2):
        c = part(rect(36.7, 37.1, y - 0.2, y + 0.2), [st(0.3, L, material="stone")], at=1.7)
        c["features"] = [{"type": "spire", "sides": 12, "color": L, "profile": [[0.4, 1.8], [0.34, 4.5], [0.3, 6.6], [0.45, 6.9], [0.45, 7.1]]}]
        cols.append(c)
    terrace = part(rect(34, 38.6, -10.6, 14), [st(1.7, L2, material="stone")], ("flat", 0, L2), face=E)
    # new entrance on the south
    south = part(rect(-14.6, 0.8, -16, -10.4), [st(1.0, L2, material="stone", band=True), st(6.0, L, material="stone"), st(0.9, L2, material="stone")], ("flat", 0, "#b7b1a2"), face=S, **k)
    south["features"] = [w(0.5, 4.2, 3.7, 6.2, S, "arch", color=G, frame_color=L2, frame_m=0.35, panes_x=4, panes_y=2, depth_m=0.05), w(0.5, 3.6, 0.1, 2.8, S, color=G, frame_color="#50685f", panes_x=4, depth_m=0.05), {"type": "canopy", "face": S, "from": 0.3, "to": 0.7, "bottom_m": 3.0, "height_m": 0.5, "depth_m": 2.0, "color": "#dbe0d6"},
                         *[w(0.5, 1.9, 0.2, 4.4, f, "arch", color="#34393a", frame_color=L2, frame_m=0.3) for f in (E, W)]]
    raised = part(rect(-11.2, -2.6, -16.2, -10), [st(2.1, L, material="stone")], ("flat", 0, "#b7b1a2"), face=S, at=7.9, cornice=(0.25, 0.15, L2))
    raised["features"] = [{"type": "sign", "face": S, "at": 0.5, "width_m": 6.8, "height_m": 0.8, "bottom_m": 8.6, "depth_m": 0.12, "text": "THE URBANA FREE LIBRARY", "color": "#8d8470", "background": L}]
    plant = [part(rect(-32, -15.4, -7.5, 4.5), [st(4.6, "#b9b6ab", material="metal")], at=10.0), part(rect(7.5, 13.6, 0, 10.5), [st(3.2, "#b9b6ab", material="metal")], at=8.7)]
    return [west, east, porch, *cols, terrace, *steps(38.6, 41, -1.8, 5.4, E, 5, 1.6), south, raised, *plant]


# ---- Independent Media Center: the 1914 post office, limestone columns in buff brick
def imc():
    B, L, D = "#a08a68", "#d6cfbc", "#39424a"
    pane = dict(color=D, frame_color="#5b5244", panes_x=4)
    walls = [st(1.0, L, material="stone", band=True), st(6.3, B), st(1.0, L, material="stone"), st(1.5, B)]
    k = dict(trim=L)
    body = part(rect(-21, 8.3, -10.6, 17.2), walls, ("flat", 0, "#a09c92"), face=W, cornice=(0.2, 0.15, L), **k)
    f = on(W, -10.6, 17.3)
    wall = [w(a, 1.7, lo, hi, s, panes_y=4, **pane) for s, ats in ((N, (0.12, 0.34, 0.56, 0.78)), (S, (0.1, 0.86)), (E, (0.75, 0.9))) for a in ats for lo, hi in ((1.6, 4.3), (5.4, 6.9))]
    # wings of the front either side of the recessed porch
    wings = [part(rect(-23.6, -20.6, a, b), walls, ("flat", 0, "#a09c92"), face=W, cornice=(0.2, 0.15, L), **k) for a, b in ((-10.7, -3.6), (10.6, 17.4))]
    for q in wings:
        q["features"] = [w(0.5, 1.7, 1.6, 4.3, W, panes_y=4, **pane), w(0.5, 1.7, 5.4, 6.9, W, panes_y=3, **pane), panel(0.5, 7.2, 8.0, 8.35, L, W, 0.4, "stone")]
    wings[1]["features"] += [{"type": "sign", "face": W, "at": 0.14, "width_m": 1.3, "height_m": 1.3, "bottom_m": y, "depth_m": 0.15, "text": t, "color": "#f3f2ec", "background": B} for t, y in (("I", 5.9), ("M", 4.4), ("C", 2.9))]
    body["features"] = [*wall, *[w(f(3.5 + d), 1.9, 1.3, 4.2, W, panes_y=4, **pane) for d in (-5.2, -2.6, 2.6, 5.2)], *[w(f(3.5 + d), 1.9, 5.3, 7.0, W, panes_y=3, **pane) for d in (-5.2, -2.6, 0, 2.6, 5.2)], w(f(3.5), 1.5, 1.0, 4.0, W, color="#2b2a28", frame_color=L, frame_m=0.25)]
    beam = part(rect(-23.6, -20.8, -3.7, 10.7), [st(1.0, L, material="stone"), st(1.5, B)], ("flat", 0, "#a09c92"), at=7.3, face=W, cornice=(0.2, 0.15, L))
    beam["features"] = [panel(0.5, 14.4, 8.0, 8.35, L, W, 0.4, "stone")]
    crown = part(rect(-23.7, -21.6, -1.6, 8.6), [st(0.9, B)], ("flat", 0, L), at=9.7, face=W, cornice=(0.2, 0.15, L))
    crown["features"] = [{"type": "sign", "face": W, "at": 0.5, "width_m": 7.4, "height_m": 0.6, "bottom_m": 9.2, "depth_m": 0.1, "text": "UNITED STATES POST OFFICE", "color": "#6e6149", "background": L}]
    cols = []
    for y in (-0.4, 2.2, 4.8, 7.4):
        c = part(rect(-23.2, -22.6, y - 0.3, y + 0.3), [st(0.2, L, material="stone")], at=1.0)
        c["features"] = [{"type": "spire", "sides": 12, "color": L, "profile": [[0.45, 1.1], [0.4, 3.5], [0.34, 6.7], [0.5, 7.0], [0.5, 7.35]]}]
        cols.append(c)
    antae = [part(rect(-23.5, -22.4, y - 0.45, y + 0.45), [st(6.4, L, material="stone")], at=1.0) for y in (-3.1, 10.1)]
    floor = part(rect(-23.4, -20.8, -3.7, 10.7), [st(1.0, L, material="stone")], ("flat", 0, L))
    annex = part([(6.7, -17.4), (21.5, -17.4), (23.5, -14.7), (23.4, 4.4), (6.7, 4.4)], [st(0.7, L, material="stone"), st(4.6, B, win("rect", 0.3, 0.4, 0.35, px=3, py=2)), st(0.6, L, material="stone")], ("flat", 0, "#a09c92"), face=S, bay=4, frame="#5b5244", cornice=(0.2, 0.1, L), **k)
    side = part(rect(-12.6, -2, -13.6, -10.4), [st(1, L, material="stone"), st(4.2, B)], ("flat", 0, "#a09c92"), face=W, cornice=(0.3, 0.2, L))
    side["features"] = [w(0.5, 1.9, 1.0, 4.0, W, color="#2c3033", frame_color="#5b5244")]
    return [body, *wings, beam, crown, *cols, *antae, floor, annex, side, *steps(-27.4, -23.4, -4.4, 11.4, W, 5, 1.0, "#bdb8ab")]


# ---- Holy Cross Church: grey limestone, rose window between columns, red-tiled campanile
def holy_cross():
    L, L2, R, C = "#b6ad9b", "#c7bfae", "#96453a", "#5b9080"
    glass = dict(color="#3f4c57", frame_color=L2)
    nave = part(rect(-5.5, 8.2, -19.2, 17.6), [st(1.2, L2, material="stone", band=True), st(12.3, L, material="stone"), st(0.8, L2, material="stone")], ("gable", 3.7, R), face=N, ridge="ns", overhang_m=0.5, end_color=L, end_material="stone", cornice=(0.4, 0.5, L2))
    nave["features"] = [rep("window", f, 5, 0.12, 0.9, width_m=1.7, bottom_m=7.6, top_m=12.2, shape="arch", panes_x=2, panes_y=3, frame_m=0.25, **glass) for f in (W, E)] + [w(0.5, 1.4, 15.2, 16.6, S, "round", frame_m=0.2, **glass)]
    front = part(rect(-5.9, 8.6, 17.2, 19.4), [st(1.2, L2, material="stone"), st(12.5, L, material="stone"), st(1.0, L2, material="stone")], ("gable", 3.9, R), face=N, ridge="ns", overhang_m=0.35, end_color=L, end_material="stone", cornice=(0.45, 0.55, L2))
    front["features"] = [panel(0.5, 8.6, 1.2, 12.6, "#a79e8c", N, 0.06, "stone"), w(0.5, 4.6, 7.2, 11.8, N, "round", panes_x=5, panes_y=5, bar_m=0.16, frame_m=0.5, depth_m=0.06, **glass),
                         panel(0.5, 4.6, 0, 5.4, L2, N, 0.4, "stone"), {"type": "gable", "face": N, "at": 0.5, "width_m": 5, "height_m": 1.0, "bottom_m": 5.4, "shape": "curved", "color": L2}, w(0.5, 2.1, 0.8, 4.4, N, "arch", color="#9c2f2c", frame_color=L2, frame_m=0.35, panes_x=2, depth_m=0.4),
                         *[panel(a, 1.1, 1.2, 12.9, L2, N, 0.35, "stone") for a in (0.06, 0.94)]]
    cols = []
    for x in (-2.6, 5.3):
        c = part(rect(x - 0.4, x + 0.4, 19.6, 20.4), [st(1.4, L2, material="stone")])
        c["features"] = [{"type": "spire", "sides": 12, "color": L2, "profile": [[0.55, 1.4], [0.5, 6], [0.42, 11.6], [0.65, 12.2], [0.65, 12.8]]}]
        cols.append(c)
    lintel = part(rect(-3.4, 6.1, 19.3, 20.6), [st(1.0, L2, material="stone")], ("flat", 0, L2), at=12.8, face=N)
    cross = [part(rect(1.28, 1.42, 18.6, 18.74), [st(1.9, L2, material="plain")], at=18.6), part(rect(0.8, 1.9, 18.6, 18.74), [st(0.16, L2, material="plain")], at=19.7)]
    arms = [part(rect(-12, -5.2, -9.5, 1.2), [st(1.2, L2, material="stone"), st(7.4, L, material="stone"), st(0.5, L2, material="stone")], ("gable", 3.2, R), face=W, ridge="ew", overhang_m=0.4, end_color=L, end_material="stone", cornice=(0.3, 0.35, L2)),
            part(rect(8, 15.7, -9, 1.5), [st(1.2, L2, material="stone"), st(7.2, L, material="stone"), st(0.5, L2, material="stone")], ("gable", 3.2, R), face=E, ridge="ew", overhang_m=0.4, end_color=L, end_material="stone", cornice=(0.3, 0.35, L2))]
    for q, f in zip(arms, (W, E)):
        q["features"] = [w(0.5, 2.4, 4.6, 7.0, f, "round", panes_x=3, panes_y=3, frame_m=0.3, **glass), rep("window", f, 3, 0.1, 0.9, width_m=1.0, bottom_m=1.6, top_m=3.6, shape="arch", frame_m=0.2, **glass)]
    pair = win("arched", 0.4, 0.5, 0.25, group=2, py=2)
    aisles = [part(rect(*b), [st(1.0, L2, material="stone"), st(4.1, L, pair, "stone"), st(0.5, L2, material="stone")], ("flat", 0, "#8f8a7e"), face=f, bay=3.9, trim=L2, frame=L2, cornice=(0.3, 0.2, L2)) for b, f in (((8, 13.6, -19.2, 17.8), E), ((-8.6, -5.2, 1, 17), W), ((-15.8, -5.2, -19.1, -9.3), W))]
    tx, ty = 10.9, 11.8
    sq = lambda h: rect(tx - h, tx + h, ty - h, ty + h)
    shaft = part(sq(3.2), [st(1.4, L2, material="stone"), st(19.2, L, material="stone"), st(0.5, L2, material="stone")], ("flat", 0, L), face=E)
    shaft["features"] = [x for f in (N, E, S, W) for x in [w(0.5, 0.8, lo, lo + 2.2, f, color="#3a4046", frame_color=L2, frame_m=0.15) for lo in (7.0, 11.2)] + [w(0.5, 1.0, 15.2, 17.2, f, "arch", color="#3a4046", frame_color=L2, frame_m=0.2)]]
    top = part(sq(3.05), [st(3.7, L, material="stone"), st(0.35, L2, material="stone"), st(3.6, L, material="stone"), st(0.5, L2, material="stone")], ("pyramid", 2.3, R), face=E, at=21.1, overhang_m=0.9, cornice=(0.35, 0.35, L2))
    top["features"] = [x for f in (N, E, S, W) for x in [w(0.5, 2.0, 21.5, 24.4, f, "arch", color="#34393e", frame_color=L2, frame_m=0.25, panes_x=2), *[w(a, 0.95, 25.4, 28.2, f, "arch", color="#34393e", frame_color=L2, frame_m=0.15) for a in (0.28, 0.5, 0.72)]]]
    pole = part(rect(tx - 0.06, tx + 0.06, ty - 0.06, ty + 0.06), [st(1.8, "#4a4a48", material="plain")], at=31.4)
    cup = [part(rect(0.5, 2.3, -5, -3.2), [st(2.6, C, win("arched", 0.6, 0.7, 0.15), "metal")], ("pyramid", 1.5, C), at=17.2, bay=1.0, overhang_m=0.2)]
    return [nave, front, *cols, lintel, *cross, *arms, *aisles, shaft, top, pole, *cup, *stack(-4.2, -13, 0.8, 13, 20, L, L2), *steps(-1.8, 4.6, 20.6, 22.8, N, 4, 0.8)]


# ---- First Presbyterian Church: 1960s nave with a steep shingle roof, glazed between brick piers
def presbyterian():
    B, C, R = "#a05a42", "#d8cfbd", "#9c9488"
    nave = part(rect(-13.4, 2.4, -16.4, 16.2), [st(0.6, C, material="concrete"), st(3.3, "#c9c2b2", win("rect", 0.8, 0.62, 0.3, group=4), "concrete", True), st(3.6, "#c9c2b2", win("curtain"), "concrete")], ("gable", 6.3, R), face=E, bay=4.2, ridge="ns", overhang_m=0.9, end_color=B, trim=C, frame="#5c5a55",
                walls={"S": [st(7.5, B)], "N": [st(7.5, B)], "W": [st(7.5, B)]})
    nave["features"] = [rep("pier", E, 8, 0, 1, width_m=0.7, depth_m=0.8, top_depth_m=0.8, top_m=7.4, color=B, material="brick"), w(0.5, 1.5, 0.3, 11.6, S, color="#b9ab86", frame_color=C, frame_m=0.15, panes_x=2, panes_y=9)]
    ends = [part(rect(-13.8, 2.8, y, y + 0.8), [st(7.3, B)], ("gable", 6.9, "#6d675e"), face=S, ridge="ns", overhang_m=0.1, end_color=B) for y in (-17.1, 16.2)]
    ends[0]["features"] = [w(0.42, 1.4, 0.6, 12.2, S, color="#b7a777", frame_color=C, frame_m=0.15, panes_x=2, panes_y=10)]
    aisle = part(rect(-17.6, -13.2, -14.5, 15.4), [st(0.5, C, material="concrete"), st(3.4, B, win("rect", 0.4, 0.5, 0.25)), st(3.2, B, win("rect", 0.4, 0.5, 0.25)), st(0.4, C, material="concrete")], ("flat", 0, "#8d8a82"), face=W, bay=3.6, frame="#e1dccf")
    wing = part(rect(2.2, 17.4, 0.8, 13.6), [st(0.4, C, material="concrete"), st(3.6, B, win("rect", 0.7, 0.6, 0.2, group=3))], ("gable", 5.2, R), face=E, bay=3.7, ridge="ew", overhang_m=0.7, end_color=B, frame="#5c5a55", walls={"E": [st(4.0, B)]})
    wing["features"] = [w(0.36, 2.2, 5.0, 6.6, E, color="#4b565e", frame_color=C, panes_x=2), w(0.7, 2.0, 1.0, 2.6, E, color="#4b565e", frame_color=C, panes_x=2)]
    sign = part(rect(12, 17, -11.6, -11), [st(1.5, B)], ("flat", 0, B), face=S)
    sign["features"] = [{"type": "sign", "face": f, "at": 0.5, "width_m": 4.2, "height_m": 0.45, "bottom_m": 0.8, "text": "FIRST PRESBYTERIAN CHURCH", "color": "#e9e4d6", "background": B} for f in (S, E)]
    return [nave, *ends, aisle, wing, sign, *stack(0.2, 7.8, 1.1, 7, 14.8, B, "#6d675e")]


# ---- I Hotel: brick slab with a cream top floor and floating roof, conference centre to the east
def ihotel():
    B, Y, G, C = "#a5553f", "#dcc592", "#b9c0c2", "#cfcabd"
    room = win("rect", 0.4, 0.62, 0.2, px=2, py=1)
    slab = part(rect(-76, -57, -46, 25), [st(4.6, B, win("rect", 0.5, 0.5, 0.25, px=2)), *[st(3.2, Y, room, "stucco") for _ in range(4)], st(0.5, Y, material="stucco")], ("flat", 0, "#9b9d9a"), face=W, bay=4.2, frame="#8d9698", trim=C, cornice=(0.45, 1.5, G))
    # brick skin up to the fourth floor on both long sides, short of the ends
    skins = [part(rect(x0, x1, -39, 18.5), [st(4.6, B, win("rect", 0.5, 0.5, 0.25, px=2)), *[st(3.2, B, win("rect", 0.4, 0.62, 0.2, px=2, py=1, sur="lintel")) for _ in range(3)], st(0.5, C, material="stone")], ("flat", 0, C), face=f, bay=4.1, frame="#8d9698", trim=C, cornice=(0.15, 0.1, C)) for x0, x1, f in ((-76.9, -75.8, W), (-57.2, -56.1, E))]
    stair = part(rect(-69, -64, 24, 26.4), [st(18.6, "#dfdcd2", material="stucco")], ("flat", 0, "#dfdcd2"), face=N)
    canopy = part([(-75.8, -17.7), (-83.5, -19.7), (-89.3, -21.3), (-87.1, -29.2), (-83.1, -28.1), (-75.8, -26.1)], [st(0.9, G, material="metal")], ("flat", 0, G), at=5.0, face=W)
    posts = [part(rect(x - 0.3, x + 0.3, y - 0.3, y + 0.3), [st(5.0, "#8a9294", material="metal")]) for x, y in ((-86.4, -21.6), (-85.2, -27), (-79.6, -19.8), (-78.6, -25.4))]
    canopy["features"] = [{"type": "sign", "face": 284, "at": 0.5, "width_m": 4.6, "height_m": 1.0, "bottom_m": 3.9, "depth_m": 0.3, "text": "I HOTEL", "color": "#e9ecec", "background": "#a8452f"}]
    rest = part([(-92.2, 30.9), (-89, 18.8), (-84.4, -0.3), (-75.9, 2.8), (-75.9, 25), (-56, 25), (-55.9, 33), (-71.5, 33)], [st(4.4, B, win("rect", 0.8, 0.66, 0.14, group=2)), st(1.2, G, material="metal")], ("flat", 0, "#a3a5a1"), face=W, bay=4, frame="#8d9698", cornice=(0.3, 0.6, G))
    low = [st(4.4, B, win("rect", 0.6, 0.6, 0.18, px=3)), st(1.3, C, material="stucco")]
    link = part([(-57, -30.2), (-42.3, -26.6), (-40.2, -33.8), (-16.1, -27.3), (-2.6, -25), (-2.2, 39.4), (-15.8, 39.8), (-21.5, 37.7), (-24, 46.6), (-43.3, 40.9), (-41.2, 32.3), (-44.4, 31.3), (-44.1, 20.6), (-57, 20.5)], low, ("flat", 0, "#a3a5a1"), face=S, bay=5, frame="#8d9698", cornice=(0.3, 0.4, G))
    hall = part(rect(-42, -13, -18, 31), [st(9.6, B), st(1.4, Y, material="stucco")], ("flat", 0, "#adafaa"), cornice=(0.35, 0.5, G))
    new = part([(-2.8, -13.6), (-2.7, -24.9), (0.5, -36), (25.5, -29.4), (29.3, -46.4), (92.2, -29.3), (84.5, 1.2), (69.2, -2.6), (39.2, -2.6), (0.6, -13.3)], [st(4.6, B, win("rect", 0.6, 0.6, 0.18, px=3)), st(2.6, Y, material="stucco")], ("flat", 0, "#a3a5a1"), face=S, bay=5.5, frame="#8d9698", cornice=(0.35, 0.7, G))
    walk = part(rect(-15.8, -8.5, 39.6, 59), [st(0.5, G, material="metal")], ("flat", 0, G), at=4.4, face=N)
    posts += [part(rect(x - 0.2, x + 0.2, y - 0.2, y + 0.2), [st(4.4, "#8a9294", material="metal")]) for x in (-15.2, -9.1) for y in (46, 52, 58.4)]
    return [slab, *skins, stair, canopy, walk, *posts, rest, link, hall, new]


# ---- Park Place Tower: two bowed brick blocks of balconies either side of a taller spine
def park_place():
    B, D, C = "#7d4a3f", "#6a3d34", "#c9c5bb"
    deck = win("rect", 0.62, 0.62, 0.3, px=3, py=1)
    podium = part(rect(-19.0, 19.1, -21.5, 21.6), [st(2.8, B, win("rect", 0.6, 0.45, 0.35)), st(2.5, B)], ("flat", 0, "#a29f97"), face=E, bay=4.4, cornice=(0.25, 0.1, C), trim=D)
    floors = [st(2.94, B, deck, count=8)]
    k = dict(bay=4.3, trim=D, frame="#4a403b", cornice=(0.35, 0.15, D))
    blocks = []
    for s in (1, -1):
        ring = [(x, s * y) for x, y in ((-16.4, 1.2), (-17.4, 5), (-17.6, 10), (-16.6, 14.6), (-12, 17), (-7, 18.4), (6, 18.4), (12, 17), (16.8, 14.6), (18, 10), (17.8, 5), (16.8, 1.2))]
        q = part(ring if s < 0 else ring[::-1], floors, ("flat", 0, "#97948c"), face=E, at=5.2, **k)
        # balcony fronts
        q["features"] = [rep("panel", f, 3, 0.06, 0.94, width_m=3.6, bottom_m=5.2 + 2.94 * i + 0.1, top_m=5.2 + 2.94 * i + 1.1, depth_m=1.1, material="brick", color=B) for f in (E, W) for i in range(8)]
        blocks.append(q)
    spine = part(rect(-7, 5.4, -20.4, 20.4), [st(2.94, B, win("rect", 0.4, 0.5, 0.3), count=8), st(4.6, B)], ("flat", 0, "#97948c"), face=N, at=5.2, **{**k, "bay": 4.1})
    core = part(rect(-9, 8.4, -3, 3), [st(3.6, "#b9b2a5", material="stucco")], ("flat", 0, "#a7a297"), at=33.2, face=E, cornice=(0.2, 0.4, C))
    vanes = [part(rect(x0, x1, y, y + 1.2), [st(0.4, C, material="metal")], ("arc", 1.0, C), at=28.8, ridge="ns", overhang_m=0) for x0, x1 in ((14.5, 19), (-19, -14.5)) for y in (9, -10.2)]
    return [podium, *blocks, spine, core, *vanes]


# ---- Meyer Capel, the old Burnham Athenaeum: buff brick with an Ionic portico on Church Street
def athenaeum():
    B, L, R = "#d3c3a0", "#e6dfce", "#77766f"
    glass = dict(color="#3f4850", frame_color="#5a4d3f", frame_m=0.12, panes_y=2)
    walls = [st(1.6, L, material="stone", band=True), st(4.3, B), st(0.4, L, material="stone"), st(2.6, B), st(0.8, L, material="stone")]
    k = dict(trim=L, cornice=(0.45, 0.8, L), overhang_m=0.8)
    main = part(rect(-8.8, 6.5, -10.9, 11.4), walls, ("hip", 2.4, R), face=S, ridge="ns", **k)
    main["features"] = [x for a in (0.1, 0.9) for x in (w(a, 1.5, 2.2, 5.0, S, **glass), w(a, 1.3, 6.5, 8.2, S, **glass))] + [x for a in (0.31, 0.69) for x in (w(a, 1.4, 2.2, 5.0, S, **glass), w(a, 1.2, 6.5, 8.2, S, **glass))] + [
        w(0.5, 1.5, 1.6, 4.6, S, color="#3b2d24", frame_color=L, frame_m=0.35, panes_y=3), w(0.5, 1.3, 6.5, 8.2, S, **glass), *[rep("window", f, 4, 0.2, 1, width_m=1.4, bottom_m=lo, top_m=hi, **glass) for f in (N,) for lo, hi in ((2.2, 5.0), (6.5, 8.2))]]
    wings = [part(rect(*b), [*walls[:2], st(0.4, L, material="stone"), st(1.9, B), st(0.4, L, material="stone")], ("hip", 1.9, R), face=S, ridge="ew", **{**k, "cornice": (0.35, 0.6, L), "overhang_m": 0.6}) for b in ((-14.5, -8, -5.9, 3.5), (6, 14.5, -6, 11.4))]
    for q in wings:
        q["features"] = [x for f, n in ((S, 2), (N, 2), (E, 3), (W, 2)) for x in (rep("window", f, n, 0.08, 0.92, width_m=1.3, bottom_m=2.2, top_m=4.8, **glass), rep("window", f, n, 0.08, 0.92, width_m=1.2, bottom_m=6.4, top_m=7.9, **glass))]
    cx, cols = -1.15, []
    for d in (-5.0, -1.75, 1.75, 5.0):
        c = part(rect(cx + d - 0.3, cx + d + 0.3, -13.3, -12.7), [st(0.3, L, material="stone")], at=1.6)
        c["features"] = [{"type": "spire", "sides": 12, "color": L, "profile": [[0.48, 1.9], [0.42, 4.5], [0.36, 8.1], [0.58, 8.4], [0.58, 8.7]]}]
        cols.append(c)
    floor = part(rect(cx - 5.8, cx + 5.8, -13.7, -10.8), [st(1.6, B)], ("flat", 0, L), face=S, cornice=(0.15, 0.08, L))
    floor["solid"] = True
    roof = part(rect(cx - 5.7, cx + 5.7, -13.6, -9), [st(1.0, L, material="stone")], ("gable", 2.3, R), face=S, at=8.7, ridge="ns", overhang_m=0.4, end_color=L, end_material="stone", cornice=(0.3, 0.35, L))
    roof["features"] = [{"type": "sign", "face": S, "at": 0.5, "width_m": 8.4, "height_m": 0.6, "bottom_m": 8.9, "depth_m": 0.1, "text": "BURNHAM ATHENAEUM", "color": "#a2987f", "background": L}]
    return [main, *wings, *cols, floor, roof, *steps(cx - 2, cx + 2, -16, -13.7, S, 5, 1.4), *stack(4.6, 3, 0.6, 8, 14, B, L), *stack(-8, 5, 0.6, 8, 13, B, L)]


# ---- Seven Saints: two-storey brick corner in downtown Champaign, dark awnings, arched windows
def seven_saints():
    B, K, M, D = "#a35a45", "#26262a", "#5b2733", "#7c3b30"
    bear, south = 107.9, 197.6
    ring = [(12.5, 2.5), (-3.8, 7.65), (-7.4, -4.1), (8.8, -9.3)]
    main = part(ring, [st(4.3, B), st(4.4, B), st(0.4, "#b9a58d", material="stone")], ("flat", 0, "#8d8b85"), face=bear, cornice=(0.2, 0.12, "#8a7c6b"))
    glass = dict(color="#4b5760", frame_color="#6e5b4d", panes_y=2)
    main["features"] = [*[w(a, 1.25, 5.1, 7.4, bear, "arch", **glass) for a in (0.14, 0.38, 0.62, 0.86)], *[panel(a, 1.7, 4.85, 5.05, D, bear, 0.12) for a in (0.14, 0.38, 0.62, 0.86)],
                        {"type": "panel", "face": bear, "at": 0.5, "width_m": 11.6, "bottom_m": 8.0, "top_m": 8.2, "depth_m": 0.1, "material": "brick", "color": D},
                        w(0.5, 3.0, 0.8, 3.0, bear, color="#22282c", frame_color="#3a2f2a", panes_x=2), w(0.86, 1.2, 0, 2.5, bear, color="#1f2123", frame_color="#3a2f2a"), w(0.1, 2.0, 0, 2.7, bear, color="#22282c", frame_color="#1f2123", panes_x=2),
                        *[w(a, 1.2, 5.1, 7.4, south, "arch", **glass) for a in (0.1, 0.3, 0.5, 0.7, 0.9)], w(0.5, 14.6, 0.5, 3.1, south, color="#22282c", frame_color="#1f2123", panes_x=8, frame_m=0.2),
                        {"type": "awning", "face": bear, "from": 0.0, "to": 0.27, "bottom_m": 2.9, "height_m": 1.9, "depth_m": 1.8, "color": K}, {"type": "awning", "face": bear, "from": 0.35, "to": 0.66, "bottom_m": 3.0, "height_m": 1.5, "depth_m": 1.3, "color": M},
                        *[{"type": "awning", "face": south, "from": i / 5, "to": (i + 1) / 5, "bottom_m": 2.9, "height_m": 1.9, "depth_m": 1.8, "color": M if i % 2 else K} for i in range(5)],
                        {"type": "sign", "face": bear, "at": 0.135, "width_m": 2.4, "height_m": 0.5, "bottom_m": 2.95, "depth_m": 1.75, "text": "SEVEN SAINTS", "color": "#e6d9b8", "background": M}]
    back = part([(-3.8, 7.65), (-9, 9.3), (-12.5, -2.1), (-7.4, -4.1)], [st(4.4, B)], ("flat", 0, "#8d8b85"), face=south)
    return [main, back]


# ---- Solon House: Italianate villa of 1867, white bracketed eaves with an arched centre, cupola, porch
def solon():
    B, WH, R = "#8e4a3b", "#e9ebe2", "#6d6b66"
    tall = win("arched", 0.26, 0.6, 0.2, py=2, sur="lintel")
    k = dict(trim="#cdbfa6", frame=WH, cornice=(0.35, 1.0, WH), overhang_m=1.0, bay=4.2)
    walls = [st(0.9, "#a89d8a", material="stone"), st(3.9, B, tall), st(4.0, B, tall), st(0.9, WH, material="siding")]
    main = part(rect(-3.7, 9.3, -8.4, 6.5), [*walls[:1], st(3.9, B), st(4.0, B), walls[3]], ("hip", 1.1, R), face=E, ridge="ns", walls={"S": walls, "N": walls, "W": walls}, **k)
    glass = dict(color="#4d5b66", frame_color=WH, panes_y=2, frame_m=0.14)
    main["features"] = [*[w(a, 1.25, 5.6, 8.0, E, "arch", **glass) for a in (0.17, 0.83)], *[w(a, 0.85, 5.2, 8.1, E, "arch", **glass) for a in (0.45, 0.55)], w(0.5, 0.9, 8.3, 9.1, E, "round", **{**glass, "panes_y": 1}),
                        *[w(a, 1.3, 1.5, 4.1, E, "arch", **glass) for a in (0.17, 0.83)], w(0.5, 1.9, 0.9, 4.0, E, "arch", color="#6b4a38", frame_color=WH, frame_m=0.25, panes_x=2)]
    hood = part(rect(8.6, 10.4, -3.0, 1.1), [st(0.15, WH, material="plain")], ("arc", 1.2, "#b9bab2"), at=9.75, face=E, ridge="ew", overhang_m=0.1, end_color=WH, end_material="siding")
    north = part(rect(-4.4, 3.4, 6, 8.8), walls, ("hip", 0.8, R), face=N, ridge="ew", **k)
    west = part(rect(-9.2, -3.5, -1.4, 6.4), [st(0.9, "#a89d8a", material="stone"), st(3.6, B, tall), st(3.0, B, tall), st(0.4, WH, material="siding")], ("hip", 0.9, R), face=W, ridge="ew", **{**k, "cornice": (0.3, 0.6, WH), "overhang_m": 0.6})
    cup = part(rect(1.2, 4.6, -3.6, 0.0), [st(0.4, WH, material="siding"), st(1.9, WH, win("arched", 0.6, 0.72, 0.14), "siding"), st(0.4, WH, material="siding")], ("pyramid", 0.7, R), at=10.6, face=E, bay=1.15, overhang_m=0.9, frame="#d4d6cc", cornice=(0.25, 0.3, WH))
    pole = part(rect(2.85, 2.95, -1.85, -1.75), [st(1.5, "#3a3a38", material="plain")], at=13.9)
    deck = part(rect(9.2, 12.0, -8.6, 6.6), [st(0.9, "#cfd0c6", material="siding")], ("flat", 0, "#9b9a90"), face=E)
    eave = part(rect(9.2, 12.2, -8.8, 6.8), [st(0.45, WH, material="siding")], ("flat", 0, R), at=4.4, face=E, cornice=(0.2, 0.3, WH))
    posts = [part(rect(11.6, 11.85, y, y + 0.25), [st(3.5, WH, material="plain")], at=0.9) for y in (-8.5, -5.4, -2.6, 0.4, 3.4, 6.2)]
    return [main, hood, north, west, cup, pole, deck, eave, *posts, *steps(12, 13.6, -2.4, 0.2, E, 3, 0.8, "#b9b5aa")]


# ---- Alpha Rho Chi: mottled brick under steep red tile, turret in the corner, great south chimney
def alpha_rho_chi():
    B, R, D = "#a07c55", "#a8604c", "#6a5238"
    pane = win("rect", 0.4, 0.46, 0.32, px=4, py=2)
    walls = [st(0.4, D), st(3.0, B, win("rect", 0.45, 0.6, 0.2, px=4, py=3)), st(2.8, B, pane)]
    k = dict(trim=D, frame="#4a3b2d", cornice=(0.2, 0.45, D), overhang_m=0.45, bay=3.9)
    south = part(rect(-3.0, 7.6, -11.8, 7.4), walls, ("hip", 5.4, R), face=W, ridge="ns", walls={"S": [st(6.2, B)]}, **k)
    south["features"] = [w(a, 1.3, 0.9, 3.2, S, "arch", color=B, frame_color=D, frame_m=0.12) for a in (0.2, 0.8)]
    west = part(rect(-10.5, 6.6, 2.6, 11.7), walls, ("hip", 4.6, R), face=S, ridge="ew", **k)
    east = part(rect(7.2, 10.5, -1, 6.5), [st(0.4, D), st(3.6, B, pane)], ("flat", 0, "#8a7a6a"), face=E, bay=3.6, frame="#4a3b2d", trim=D, cornice=(0.25, 0.2, D))
    # eyebrow dormers on the west slope
    eyes = []
    for y in (-8, -4.4, -1.4):
        q = part(rect(-2.0, 0.8, y - 0.65, y + 0.65), [st(0.35, R, material="plain")], ("arc", 0.75, R), at=7.0, face=W, ridge="ew", overhang_m=0.1, end_color="#2f3234", end_material="plain")
        eyes.append(q)
    cx, cy, r = -4.1, 1.4, 2.1
    octa = [(cx + r * a, cy + r * b) for a, b in ((-0.38, -0.92), (0.38, -0.92), (0.92, -0.38), (0.92, 0.38), (0.38, 0.92), (-0.38, 0.92), (-0.92, 0.38), (-0.92, -0.38))]
    turret = part(octa, [st(3.4, B), st(0.3, "#c9b894", material="stone"), st(3.4, B)], ("pyramid", 5.0, R), face=225, overhang_m=0.45, cornice=(0.2, 0.3, D), trim=D)
    turret["features"] = [w(0.5, 1.0, 0.2, 2.5, 225, "arch", color="#3b2c20", frame_color="#c9b894", frame_m=0.25), w(0.5, 0.9, 4.2, 6.0, 225, color="#48535a", frame_color="#4a3b2d", panes_x=2, panes_y=3), w(0.5, 0.8, 4.4, 6.0, W, color="#48535a", frame_color="#4a3b2d", panes_x=2, panes_y=3)]
    vane = part(rect(cx - 0.04, cx + 0.04, cy - 0.04, cy + 0.04), [st(1.6, "#2e2e2c", material="plain")], at=12.0)
    flue = part(rect(1.3, 3.3, -13.1, -11.4), [st(7.6, B)], cornice=(0.3, 0.12, "#c9b894"))
    top = part(rect(1.6, 3.0, -12.8, -11.5), [st(6.0, B)], ("flat", 0, D), at=7.6, cornice=(0.5, 0.15, D))
    return [south, west, east, *eyes, turret, vane, flue, top, *stack(-9.8, 7.2, 0.6, 6, 12, B, D)]


# ---- FarmHouse fraternity: long brick house with stepped end gables, dormers and a columned porch
def farmhouse():
    B, L, WH, R = "#8c4538", "#c9c0ae", "#ecebe5", "#5a5c5e"
    pane = win("rect", 0.36, 0.58, 0.2, px=2, py=2, sur="lintel")
    walls = [st(0.6, "#7a3b30"), st(3.2, B, pane), st(3.1, B, pane), st(0.5, WH, material="stucco")]
    k = dict(trim=L, frame=WH, cornice=(0.3, 0.55, WH), bay=3.0)
    main = part(rect(-13.0, 13.0, -5.3, 7.2), walls, ("gable", 3.7, R), face=N, ridge="ew", overhang_m=0.5, end_color=B, **k)
    main["features"] = [w((-4.4 - 13) / -26, 2.6, 0.7, 3.2, N, color="#5a656c", frame_color=WH, frame_m=0.2, panes_x=4)]
    ends = []
    for x0, x1, f in ((-13.6, -12.8, W), (12.8, 13.6, E)):
        q = part(rect(x0, x1, -5.5, 7.4), [*walls[:1], st(3.2, B, pane), st(3.1, B, pane), st(1.1, B)], ("gable", 3.6, L), face=f, ridge="ew", overhang_m=0, end_color=B, cornice=(0.2, 0.08, L), trim=L, frame=WH, bay=4.2)
        q["features"] = [w(0.5, 1.5, 7.7, 9.2, f, color="#4f5c66", frame_color=WH, panes_x=2, panes_y=2), panel(0.5, 1.6, 10.9, 12.0, B, f, 0.06, "brick")]
        ends += [q, part(rect(x0, x1, 0.15, 1.75), [st(1.9, B)], ("flat", 0, L), at=10.2, cornice=(0.2, 0.1, L))]
    dormers = []
    for x in (-9.2, -3.1, 3.1, 9.2):
        for y0, y1, f in ((2.2, 5.6, N), (-3.7, -0.3, S)):
            q = part(rect(x - 1.2, x + 1.2, y0, y1), [st(2.1, WH, win("rect", 0.66, 0.62, 0.22, group=2, py=2), "siding")], ("gable", 0.8, R), face=f, at=7.5, ridge="ns", overhang_m=0.3, end_color=WH, end_material="siding", frame=WH, bay=2.4, walls={"E": [st(2.1, "#8f9497", material="siding")], "W": [st(2.1, "#8f9497", material="siding")]})
            dormers.append(q)
    porch = [part(rect(-7.2, -1.6, 7.1, 9.7), [st(0.6, "#8a847a", material="concrete")], ("flat", 0, "#a59f93")), part(rect(-7.3, -1.5, 7.1, 9.8), [st(0.6, WH, material="siding")], ("flat", 0, "#a59f93"), at=3.5, face=N, cornice=(0.2, 0.2, WH))]
    porch += [part(rect(x - 0.2, x + 0.2, 9.2, 9.6), [st(2.9, WH, material="plain")], at=0.6) for x in (-6.9, -5.5, -3.3, -1.9)]
    porch += [part(rect(*b), [st(0.85, WH, material="plain")], at=4.2) for b in ((-7.2, -1.6, 9.5, 9.65), (-7.2, -7.05, 7.3, 9.6), (-1.75, -1.6, 7.3, 9.6))]
    back = part(rect(-1.8, 4.9, -9.1, -5), walls[:3], ("flat", 0, "#85837c"), face=S, **k)
    low = part(rect(-13.2, -1.6, -9.6, -5.1), [st(3.8, B, pane)], ("flat", 0, "#85837c"), face=S, **{**k, "cornice": (0.2, 0.15, L)})
    sign = part(rect(12.2, 15.4, 17.2, 17.8), [st(2.0, B)], ("flat", 0, L), face=N, cornice=(0.15, 0.08, L))
    sign["features"] = [{"type": "sign", "face": N, "at": 0.5, "width_m": 2.2, "height_m": 0.7, "bottom_m": 1.0, "text": "FARMHOUSE", "color": "#6a6250", "background": L}]
    return [main, *ends, *dormers, *porch, back, low, *stack(3.8, -2.6, 0.5, 8, 12.6, B, L), *steps(-5.6, -3.2, 9.8, 11.2, N, 3, 0.6)]


# ---- Springer Cultural Center: post office of 1905, pink terracotta with brick corner panels
def springer():
    L, L2, B = "#c9a995", "#bb9a86", "#8f4a3e"
    glass = dict(color="#5a666d", frame_color="#eeeae2", panes_y=2, frame_m=0.14)
    walls = [st(1.9, L2, material="stone", band=True), st(5.7, L, material="stone"), st(0.5, L2, material="stone")]
    main = part([(-18.4, 17.3), (-18, -17.3), (18.1, -17.1), (18.4, 12.2), (2.3, 12.2), (2.1, 17.4)], walls, ("flat", 0, "#9a948a"), face=S, cornice=(0.5, 0.75, L2))
    rail = part([(-18.1, 17.0), (-17.7, -17.0), (17.8, -16.8), (18.1, 11.9), (2.0, 11.9), (1.8, 17.1)], [st(1.2, L, material="stone")], ("flat", 0, "#9a948a"), at=8.5, cornice=(0.2, 0.12, L2))
    rail["features"] = [rep("panel", f, n, 0.05, 0.95, width_m=2.4, bottom_m=8.8, top_m=9.35, depth_m=0.04, color="#8a6f60", material="plain") for f, n in ((S, 9), (W, 8), (E, 7), (N, 4))]
    s = on(S, -18, 18)
    corner = lambda a, f: [panel(a, 5.0, 2.3, 7.3, B, f, 0.06, "brick"), w(a, 1.9, 2.9, 5.9, f, depth_m=0.06, **{**glass, "frame_color": L, "frame_m": 0.35}), panel(a, 2.9, 6.3, 6.65, L, f, 0.3, "stone")]
    quoin = lambda a, f: [panel(a, 0.7 if i % 2 else 1.0, 2.1 + i * 0.75, 2.75 + i * 0.75, L2, f, 0.1, "stone") for i in range(7)]
    main["features"] = [*corner(s(-13.6), S), *corner(s(13.6), S), *[x for v in (-17.2, -9.9, 9.9, 17.2) for x in quoin(s(v), S)],
                        *[w(s(v), 2.6, 2.3, 7.0, S, panes_x=3, **{**glass, "panes_y": 4}) for v in (-5.8, 5.8)], w(s(0), 2.8, 1.7, 7.0, S, panes_x=3, **{**glass, "panes_y": 4}),
                        *[panel(s(v), 1.0, 1.9, 7.6, L2, S, 0.4, "stone") for v in (-8.3, -3.2, 3.2, 8.3)],
                        # basement windows
                        *[w(s(v), 1.6, 0.3, 1.4, S, color="#3b3f42", frame_color=L2) for v in (-13.6, -6, 6, 13.6)],
                        *[x for f, ats in ((W, (0.14, 0.38, 0.62, 0.86)), (E, (0.14, 0.42, 0.7))) for a in ats for x in corner(a, f)],
                        *[w(a, 1.9, 2.9, 5.9, N, **glass) for a in (0.08, 0.28, 0.6, 0.78, 0.93)]]
    crest = part(rect(-1.5, 1.5, -17.7, -16.9), [st(1.0, L, material="stone")], ("arc", 1.0, L), at=9.4, face=S, ridge="ns", overhang_m=0, end_color=L, end_material="stone")
    return [main, rail, crest, *steps(-2.6, 2.6, -20.6, -17.3, S, 5, 1.6)]


# ---- The American Football house: white clapboard gable to the street, hipped porch
def football_house():
    WH, R = "#e3e8ea", "#6f7276"
    side = [st(0.6, "#8a4a3c"), st(2.8, WH, win("rect", 0.28, 0.5, 0.28, py=2), "siding"), st(1.8, WH, win("rect", 0.18, 0.5, 0.3, py=2), "siding")]
    plain = [st(0.6, "#8a4a3c"), st(4.6, WH, material="siding")]
    house = part(rect(-3.5, 3.5, -3.9, 5.0), side, ("gable", 4.0, R), face=S, bay=3.4, ridge="ns", overhang_m=0.4, end_color=WH, end_material="siding", trim="#f2f4f4", frame="#f2f4f4", walls={"S": plain}, cornice=(0.15, 0.1, "#f2f4f4"))
    house["features"] = [w(0.52, 0.95, 4.3, 6.1, S, color="#5a6468", frame_color="#f2f4f4", frame_m=0.15, panes_y=3), w(0.5, 0.6, 7.6, 8.1, S, color="#9a8f80", frame_color="#f2f4f4", frame_m=0.1, panes_y=3),
                         w(0.24, 0.95, 0.6, 2.8, S, color="#c9d6d4", frame_color="#f2f4f4", frame_m=0.12), w(0.62, 1.7, 1.2, 2.8, S, color="#5a6468", frame_color="#f2f4f4", frame_m=0.12, panes_x=2, panes_y=2)]
    back = part(rect(-3.0, 3.0, 4.8, 6.2), [st(0.4, "#8a4a3c"), st(2.5, WH, material="siding")], ("shed", 0.8, R), face=N, toward=180, overhang_m=0.2, thick_m=0.12, end_color=WH, end_material="siding")
    floor = part(rect(-3.5, 4.6, -6.3, -3.8), [st(0.6, "#9aa3a6", material="siding")], ("flat", 0, "#a3a8a6"), face=S)
    roof = part(rect(-3.6, 4.7, -6.4, -3.7), [st(0.25, "#f2f4f4", material="siding")], ("hip", 0.9, R), at=3.0, face=S, ridge="ew", overhang_m=0.35)
    posts = [part(rect(x, x + 0.2, -6.2, -6.0), [st(2.4, "#f2f4f4", material="plain")], at=0.6) for x in (-3.4, -0.6, 1.9, 4.3)]
    rails = [part(rect(a, b, -6.15, -6.05), [st(0.1, "#f2f4f4", material="plain")], at=h) for a, b in ((-0.5, 4.3),) for h in (0.8, 1.4)] + [part(rect(x, x + 0.06, -6.13, -6.07), [st(0.6, "#f2f4f4", material="plain")], at=0.85) for x in (0.1, 0.6, 1.1, 1.6, 2.4, 2.9, 3.4, 3.9)]
    return [house, back, floor, roof, *posts, *rails, *steps(-2.9, -1.0, -7.3, -6.3, S, 2, 0.5, "#b99f7c")]


# ---- Mumford House: the university's first farmhouse of 1870, white clapboard with a gabled front
def mumford_house():
    WH, R, BR = "#e7e8e2", "#6b5f55", "#8a4a3c"
    sash = win("rect", 0.24, 0.52, 0.24, py=2)
    walls = [st(0.6, BR), st(3.0, WH, sash, "siding"), st(2.9, WH, sash, "siding")]
    plain = [st(0.6, BR), st(5.9, WH, material="siding")]
    k = dict(trim="#f3f3ee", frame="#f3f3ee", end_color=WH, end_material="siding", overhang_m=0.45, bay=2.9, cornice=(0.2, 0.15, "#f3f3ee"))
    glass = dict(color="#48535a", frame_color="#f3f3ee", frame_m=0.12)
    front = part(rect(-1.9, 3.6, -5.5, 4.6), walls, ("gable", 2.7, R), face=S, ridge="ns", walls={"S": plain}, **k)
    front["features"] = [*[w(a, 0.62, 4.0, 5.7, S, "arch", panes_y=2, **glass) for a in (0.43, 0.57)]]
    cross = part(rect(-6.0, 3.4, -2.9, 3.2), walls, ("gable", 2.5, R), face=S, ridge="ew", walls={"S": plain}, **k)
    cross["features"] = [w(0.2, 0.9, 4.0, 5.6, S, panes_y=2, **glass), w(0.1, 0.8, 1.2, 2.9, S, panes_y=2, **glass)]
    bay = part([(-0.6, -5.4), (0.0, -6.4), (1.9, -6.4), (2.5, -5.4)], [st(0.6, BR), st(0.6, "#f3f3ee", material="siding"), st(1.7, "#f3f3ee", win("rect", 0.7, 0.86, 0.05, py=2), "siding"), st(0.2, "#f3f3ee", material="siding")], ("pyramid", 0.45, R), face=S, bay=1.2, frame="#f3f3ee", trim="#f3f3ee", overhang_m=0.25)
    deck = part(rect(-4.7, -1.8, -4.6, -2.8), [st(0.6, "#8f9699", material="siding")], ("flat", 0, "#9aa0a0"), face=S)
    roof = part(rect(-4.8, -1.7, -4.8, -2.8), [st(0.4, "#f3f3ee", material="siding")], ("flat", 0, R), at=3.1, face=S, cornice=(0.15, 0.15, "#f3f3ee"))
    post = part(rect(-4.6, -4.4, -4.6, -4.4), [st(2.5, "#f3f3ee", material="plain")], at=0.6)
    cross["features"].append(w(0.3, 0.95, 0.6, 2.8, S, color="#3b4145", frame_color="#f3f3ee", frame_m=0.12, panes_y=2))
    low = part(rect(3.4, 7.2, -4.4, 1.0), [st(0.6, BR), st(2.6, WH, material="siding"), st(0.2, "#f3f3ee", material="siding")], ("hip", 0.8, R), face=S, ridge="ew", overhang_m=0.3)
    low["features"] = [w(0.22, 0.8, 2.0, 2.8, S, **glass), w(0.56, 1.1, 1.0, 2.8, S, panes_x=2, panes_y=2, **glass), w(0.88, 0.7, 2.0, 2.8, S, **glass), w(0.5, 1.0, 1.2, 2.8, E, panes_y=2, **glass)]
    return [front, cross, bay, deck, roof, post, low, *steps(-4.2, -2.6, -5.6, -4.6, S, 3, 0.6, "#8f9699"), *stack(-0.6, 1.2, 0.35, 8, 10.2, BR, "#a08a78")]


DESIGNS = {"Literatures, Cultures & Linguistics Building": lcl, "Chemistry Annex": annex, "Graduate School of Library and Information Science": gslis,
           "Campus Recreation Center East": crce, "Community United Church of Christ": community, "Salem Baptist Church": salem,
           "Wesley United Methodist Church": wesley, "Digital Computer Laboratory": dcl, "Beckman Institute": beckman,
           "Grainger Engineering Library": grainger, "Electrical and Computer Engineering Building": eceb, "Siebel Center for Computer Science": siebel,
           "Siebel Center for Design": scd, "Stock Pavilion": stock,
           "Lincoln Hall": lincoln, "Noyes Laboratory": noyes, "Architecture Building": architecture, "Mumford Hall": mumford, "Davenport Hall": davenport,
           "English Building": english, "Henry Administration Building": henry, "Louise Freer Hall": freer, "Kenney Gymnasium": kenney,
           "Newmark Civil Engineering Laboratory": newmark, "Yeh Student Center": yeh, "University Laboratory High School": uni_high, "Orpheum Champaign": orpheum,
           "Lincoln Square": lincoln_square, "Hotel Royer": royer, "Urbana Free Library": free_library, "Urbana-Champaign Independent Media Center": imc,
           "Holy Cross Church": holy_cross, "First Presbyterian Church": presbyterian, "iHotel & Conference Center": ihotel,
           "Park Place Tower": park_place, "Meyer Capel": athenaeum, "Seven Saints": seven_saints, "Solon House": solon, "Alpha Rho Chi": alpha_rho_chi,
           "Farm House": farmhouse, "Springer Cultural Center": springer, "American Football House": football_house, "Mumford House": mumford_house}


def main():
    buildings = json.load(open(SIM / "data/map.json"))["buildings"]
    out = {}
    for name, design in DESIGNS.items():
        # the largest, as a porch can be a building of the same name on the map
        b = max((b for b in buildings if b.get("n") == name and not b.get("x")), key=lambda b: (max(b["p"][::2]) - min(b["p"][::2])) * (max(b["p"][1::2]) - min(b["p"][1::2])))
        xs, ys = b["p"][::2], b["p"][1::2]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        parts = design()
        for p in parts:
            p["p"] = [round(v) for x, y in p["p"] for v in (cx + 10 * x, cy + 10 * y)]
        out[f"{b['p'][0]},{b['p'][1]}"] = parts
        print(name, len(parts), "parts")
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else SIM / "data/designs/handmade.json"
    data = json.dumps(out, separators=(",", ":")).encode()
    path.write_bytes(data)
    Path(f"{path}.gz").write_bytes(gzip.compress(data, 9))       # what browsers load


if __name__ == "__main__":
    main()
