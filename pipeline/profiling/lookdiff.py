"""Compare phone-mode rendering of the current game with the saved files from before.

Usage: claude_sim_lookdiff.py   (writes /tmp/claude_sim_look.png: before, after, difference x4)
"""
import asyncio
import io
import os

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

URL = ("http://localhost:8000/index.html?auto=free&debug=1&room=claude-look"
       "&xy=268,571&h=1.664")
SPOTS = [(-330, 385, 90, 2.4), (-1500, 1200, 250, 2.4), (-204, 215, 0, 4), (-1535, 1245, 180, 2.4), (-1480, 1290, 200, 2.4), (-1515, 1160, 225, 2.4)]


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            env={**os.environ, "__EGL_VENDOR_LIBRARY_FILENAMES":
                 "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"},
            args=["--no-sandbox", "--use-angle=gl-egl", "--ignore-gpu-blocklist",
                  "--ozone-platform=headless"])
        shots = {}
        for when in ("before", "after"):
            ctx = await b.new_context(viewport={"width": 412, "height": 560}, has_touch=True,
                                      is_mobile=True, device_scale_factor=2)
            await ctx.add_init_script("localStorage.setItem('chambana-cruiser-resolution', '2')")
            page = await ctx.new_page()
            await page.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
            page.on("pageerror", lambda e: print("PAGEERROR", when, e, flush=True))
            page.on("console", lambda m: m.type in ("error",) and "jsdelivr" not in m.text
                    and print("console", when, m.text[:300]))
            if when == "before":
                def old(name):
                    return lambda r: r.fulfill(path=f"/tmp/claude_sim_before_{name}.js",
                                               content_type="text/javascript")
                for name in ("game", "facade", "vehicles"):
                    await page.route(f"**/sim/{name}.js*", old(name))
            await page.goto(URL, wait_until="commit")
            await page.wait_for_function("window.__dbg", timeout=90000)
            await page.add_style_tag(content="body > *:not(canvas#view){display:none !important}")
            await page.wait_for_timeout(1500)
            out = [await page.screenshot()]
            calls = await page.evaluate("window.__dbg.renderer.info.render.calls")
            print(when, "calls at the lawn:", calls)
            for x, y, brg, eye in SPOTS:
                await page.evaluate("c => window.__dbg.studio(c)", {"x": x, "z": -y, "eye": eye,
                                    "bearing": brg, "pitch": 6, "fov": 62})
                await asyncio.sleep(1)
                out.append(await page.screenshot())
            shots[when] = [np.asarray(Image.open(io.BytesIO(s)).convert("RGB")).astype(int) for s in out]
            await ctx.close()
        await b.close()
    rows = []
    for i, (x, y) in enumerate(zip(shots["before"], shots["after"])):
        d = np.abs(x - y)
        print(f"view {i}: mean difference {d.mean():.2f}/255, pixels off by > 12: {(d.max(-1) > 12).mean():.2%}")
        rows.append(np.concatenate([x, y, np.clip(d * 4, 0, 255)], 1))
    Image.fromarray(np.concatenate(rows).astype(np.uint8)).resize((1236, 3920)).save("/tmp/claude_sim_look.png")

asyncio.run(main())
