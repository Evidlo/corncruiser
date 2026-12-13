"""Wall pixels shaded versus wall pixels seen, in the phone's view at a few spots.

Usage: claude_sim_overdraw.py
"""
import asyncio
import os

from playwright.async_api import async_playwright

URL = "http://localhost:8000/index.html?auto=free&debug=1&room=claude-od&specs=&xy={}&h={}"
SPOTS = {"Green St": ("-330,385", -1.57), "Springfield": ("-160,634", -1.57),
         "Main Quad": ("-102,80", 3.14), "Downtown": ("-1535,1245", 3.14)}
JS = """() => new Promise((done) => { const D = window.__dbg, r = D.renderer, gl = r.getContext(), real = r.render.bind(r);
  r.render = (s, c) => { r.render = real; real(s, c);
    const ext = [], rbd = r.renderBufferDirect.bind(r), by = {};
    r.renderBufferDirect = (cam, sc, g, m, o, grp) => {
      if (cam !== c) return rbd(cam, sc, g, m, o, grp);
      // samples passed, counted exactly with an occlusion-style transform: draw, then count via stencil-free readback
      const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); rbd(cam, sc, g, m, o, grp); gl.endQuery(gl.ANY_SAMPLES_PASSED);
    };
    r.renderBufferDirect = rbd;
    // count by additive blending: every wall fragment that passes the depth test adds 1/255
    const walls = s.children.filter((o) => o.visible && o.isMesh && o.geometry.attributes.fac), keep = new Map();
    const M = walls[0].material.constructor, count = new M({ color: '#000000' });
    count.emissive.setRGB(1 / 255, 1 / 255, 1 / 255); count.blending = 2; count.fog = false; count.toneMapped = false;
    count.transparent = false; count.depthWrite = true;
    const bg = s.background, hid = s.children.filter((o) => o.visible && !walls.includes(o) && !o.isLight);
    hid.forEach((o) => { o.visible = false; }); walls.forEach((o) => { keep.set(o, o.material); o.material = count; });
    s.background = null; r.setClearColor(0, 1);
    const cs = r.outputColorSpace; r.outputColorSpace = 'srgb-linear';
    const tally = () => { real(s, c); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); let seen = 0, all = 0, max = 0;
      for (let i = 0; i < p.length; i += 4) { if (p[i]) seen++; all += p[i]; max = Math.max(max, p[i]); } return [seen / (w * h), all / (w * h), max]; };
    const now = tally(); count.depthTest = false; count.needsUpdate = true; const none = tally();
    walls.forEach((o) => { o.material = keep.get(o); }); hid.forEach((o) => { o.visible = true; });
    done({ now, none, meshes: walls.length });
  }; })"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            env={**os.environ, "__EGL_VENDOR_LIBRARY_FILENAMES":
                 "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"},
            args=["--no-sandbox", "--use-angle=gl-egl", "--ignore-gpu-blocklist",
                  "--ozone-platform=headless"])
        ctx = await b.new_context(viewport={"width": 414, "height": 732}, has_touch=True,
                                  is_mobile=True, device_scale_factor=2.6)
        for name, (xy, h) in SPOTS.items():
            page = await ctx.new_page()
            await page.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
            page.on("pageerror", lambda e: print("PAGEERROR", e, flush=True))
            await page.goto(URL.format(xy, h), wait_until="commit")
            await page.wait_for_function("window.__dbg", timeout=90000)
            await page.wait_for_timeout(2500)
            await page.screenshot(path=f"/tmp/claude_sim_od_{name.split()[0]}.png")
            r = await page.evaluate(JS)
            s, a, mx = r["now"]
            print(f"{name:12s} walls+roofs cover {s:.0%} of the screen, shaded {a:.0%} ({a / s:.1f}x, worst {mx});"
                  f" every layer {r['none'][1]:.0%}; {r['meshes']} meshes")
            await page.close()
        await b.close()

asyncio.run(main())
