"""Pictures of buildings in the game, taken with headless Chromium on the GPU.

The game's folder (config.SIM) is served on localhost for as long as this process runs. Designs
being tried are handed to the page directly, so nothing is written into the game's folder.
"""
import asyncio
import functools
import io
import json
import math
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

import city
from config import SIM

GPU = {"__EGL_VENDOR_LIBRARY_FILENAMES": "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"}
FLAGS = ["--no-sandbox", "--use-angle=gl-egl", "--ignore-gpu-blocklist", "--ozone-platform=headless"]


class Quiet(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def log_message(self, *args):
        pass


@functools.cache
def address():
    """The game on localhost, at a free port."""
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SIM)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://localhost:{server.server_port}/index.html"


async def _shoot(specs, views, out, season, problems):
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/chromium", env={**os.environ, **GPU}, args=FLAGS)
        try:
            page = await b.new_page(viewport={"width": city.W, "height": city.H})
            page.on("pageerror", lambda e: problems.append(str(e)))
            # no multiplayer: these pictures shouldn't be riders in the live world
            await page.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
            await page.route("**/designs/trial.json*", lambda r: r.fulfill(body=json.dumps(specs), content_type="application/json"))
            which = "" if specs is None else "&specs=trial"
            await page.goto(f"{address()}?auto=free&debug=1&room=design-pictures&season={season}{which}", wait_until="commit", timeout=30000)
            await page.wait_for_function("window.__dbg", timeout=90000)
            await page.add_style_tag(content="body > *:not(canvas#view) {display: none !important}")
            for cam, path in views:
                await page.evaluate("c => window.__dbg.studio(c)", cam)
                await asyncio.sleep(0.9)
                Image.open(io.BytesIO(await page.screenshot(timeout=30000))).convert("RGB").save(path, quality=88)
        finally:
            await b.close()


def shoot(specs, views, season="summer"):
    """Take pictures. specs: {building key: design}, or None for what is live; views: [(camera, path)]."""
    for k in range(3):
        problems = []
        try:
            asyncio.run(asyncio.wait_for(_shoot(specs, views, None, season, problems), 150 + 4 * len(views)))
            return problems
        except Exception as e:          # a busy GPU now and then makes the page time out
            problems.append(repr(e)[:200])
            if k == 2:
                raise


def around(i, bearing, distance=1.0, eye=3.0):
    """Camera looking at building i from a bearing; distance 1 shows all of it."""
    q = city.RINGS[i]
    m, h = (q.min(0) + q.max(0)) / 2, city.B[i]["h"] / 10
    u = np.array([math.sin(math.radians(bearing)), math.cos(math.radians(bearing))])
    reach = (np.abs(q - m) @ np.abs(u)).max()
    side = (np.abs(q - m) @ np.abs([u[1], u[0]])).max()
    d = reach + max(side * 1.15, h * 1.3) * distance + 6
    c = m + u * d
    return {"x": float(c[0]), "z": float(-c[1]), "eye": eye, "bearing": (bearing + 180) % 360,
            "pitch": math.degrees(math.atan2(h * 0.5 - eye, d - reach * 0.5)), "fov": 58}


def corner(i, face, turn, height_m):
    """Raised view from `turn` degrees to one side of the front."""
    p = city.RINGS[i]
    c = (p.min(0) + p.max(0)) / 2
    a = math.radians(face + turn)
    u = np.array([math.sin(a), math.cos(a)])
    far = np.abs((p - c) @ u).max() + 0.95 * max(np.ptp(p, 0).max() / 2, height_m) + 14
    pos, eye = c + u * far, 10 + 1.1 * height_m
    return {"x": float(pos[0]), "z": float(-pos[1]), "eye": eye, "bearing": (math.degrees(a) + 180) % 360,
            "pitch": -math.degrees(math.atan2(eye - height_m * 0.4, far)), "fov": 54}


def angle(i, face, height_m):
    """View from about 50 degrees to whichever side fewer buildings stand in the way."""
    p = city.RINGS[i]
    c, best = (p.min(0) + p.max(0)) / 2, None
    for way in (50, -50, 35, -35, 65, -65):
        a = math.radians(face + way)
        u = np.array([math.sin(a), math.cos(a)])
        reach = (np.abs(p - c) @ np.abs(u)).max()
        far = max(reach + 0.9 * max(np.ptp(p, 0).max() / 2, height_m) + 12, reach * 1.3)
        pos, eye, hide = c + u * far, 6 + 0.8 * height_m, 0
        for t in np.linspace(0.0, 0.8, 33):
            for aim in (c + u * reach * 0.6, *(c + s * np.array([u[1], -u[0]]) * reach * 0.6 for s in (1, -1))):
                q = pos + (aim - pos) * t
                for j in np.where((city.LO <= q).all(1) & (q <= city.HI).all(1))[0]:
                    hide += j != i and not city.B[j].get("x") and city.B[j]["h"] / 10 > eye * (1 - t * 0.6) - 1
        if best is None or hide < best[0] - 1:
            best = (hide, {"x": float(pos[0]), "z": float(-pos[1]), "eye": eye, "bearing": (math.degrees(a) + 180) % 360,
                           "pitch": -math.degrees(math.atan2(eye - height_m * 0.45, far)), "fov": 52})
    return best[1]
