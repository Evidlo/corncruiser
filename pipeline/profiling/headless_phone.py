"""Phone-mode profile: draw calls and triangles by kind of object (main and shadow pass), and
CPU self time per function while riding, with the CPU slowed down 6x.

Usage: claude_sim_phoneprof.py [XY] [H]
"""
import asyncio
import os
import sys
from collections import Counter

from playwright.async_api import async_playwright

XY = sys.argv[1] if len(sys.argv) > 1 else "-240,634"
H = sys.argv[2] if len(sys.argv) > 2 else "-1.5708"
URL = ("http://localhost:8000/index.html?auto=free&debug=1&room=claude-prof&pedal=1"
       f"&xy={XY}&h={H}")
COUNT = """() => new Promise((done) => {
  const D = window.__dbg, r = D.renderer, rbd = r.renderBufferDirect.bind(r), by = {};
  const kind = (o) => o.isSprite ? 'sprite' : o.isInstancedMesh
    ? `instanced ${o.geometry.type}${o.count > 1 ? '' : ' x1'}`
    : `${o.material.type} order ${o.renderOrder} ${o.parent === window.__s ? '' : '(child)'}`;
  let n = 0;
  const render = r.render.bind(r);
  r.renderBufferDirect = (cam, sc, g, m, o, grp) => {
    const k = (cam === D.camera ? 'main   ' : 'shadow ') + kind(o);
    const t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    const b = by[k] ||= { calls: 0, tris: 0 }; b.calls++; b.tris += t;
    return rbd(cam, sc, g, m, o, grp);
  };
  r.render = (s, c) => { window.__s = s; render(s, c); if (++n === 20) {
    r.render = render; r.renderBufferDirect = rbd;
    const c = r.domElement;
    done({ by, size: [c.width, c.height], programs: r.info.programs.length,
      geos: r.info.memory.geometries, tex: r.info.memory.textures }); } };
})"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(
            executable_path="/usr/bin/chromium",
            env={**os.environ, "__EGL_VENDOR_LIBRARY_FILENAMES":
                 "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"},
            args=["--no-sandbox", "--use-angle=gl-egl", "--ignore-gpu-blocklist",
                  "--ozone-platform=headless"])
        ctx = await b.new_context(viewport={"width": 412, "height": 800}, has_touch=True,
                                  is_mobile=True, device_scale_factor=2.6)
        page = await ctx.new_page()
        await page.route("**/cdn.jsdelivr.net/**", lambda r: r.abort())
        page.on("pageerror", lambda e: print("PAGEERROR", e, flush=True))
        await page.goto(URL, wait_until="commit")
        await page.wait_for_function("window.__dbg", timeout=90000)
        await page.wait_for_timeout(2500)
        c = await page.evaluate(COUNT)
        print("canvas", c["size"], "programs", c["programs"], "geometries", c["geos"], "textures", c["tex"])
        for k, v in sorted(c["by"].items(), key=lambda kv: -kv[1]["tris"]):
            print(f"  {k:58s} {v['calls'] / 20:6.1f} calls {v['tris'] / 20000:7.1f}k tris")
        cdp = await ctx.new_cdp_session(page)
        await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 6})
        await page.wait_for_timeout(1500)
        await cdp.send("Profiler.enable")
        await cdp.send("Profiler.setSamplingInterval", {"interval": 200})
        f0 = await page.evaluate("window.__dbg.renderer.info.render.frame")
        await cdp.send("Profiler.start")
        await page.wait_for_timeout(8000)
        prof = (await cdp.send("Profiler.stop"))["profile"]
        frames = await page.evaluate("window.__dbg.renderer.info.render.frame") - f0
        nodes = {n["id"]: n for n in prof["nodes"]}
        self_t, parent = Counter(), {}
        for n in prof["nodes"]:
            for ch in n.get("children", []):
                parent[ch] = n["id"]
        total, own, incl = 0, Counter(), Counter()
        for i, dt in zip(prof["samples"], prof["timeDeltas"]):
            n = nodes[i]["callFrame"]
            if n["functionName"] in ("(idle)", "(program)"):
                own[n["functionName"]] += dt
                continue
            total += dt
            own[f"{n['functionName'] or '(anon)'} {n['url'].split('/')[-1].split('?')[0]}:{n['lineNumber'] + 1}"] += dt
            seen, j = set(), i
            while j is not None:
                f = nodes[j]["callFrame"]
                if "game.js" in f["url"] or "bridges" in f["url"] or "ground" in f["url"]:
                    seen.add(f["functionName"] or f"(anon):{f['lineNumber'] + 1}")
                j = parent.get(j)
            for s in seen:
                incl[s] += dt
        print(f"\n{frames} frames in 8 s at 6x slowdown; JS {total / 1000 / frames:.2f} ms/frame")
        print("inclusive, game functions:")
        for k, v in incl.most_common(18):
            print(f"  {v / 1000 / frames:6.2f} ms  {k}")
        print("self time:")
        for k, v in own.most_common(16):
            print(f"  {v / 1000 / frames:6.2f} ms  {k}")
        await b.close()

asyncio.run(main())
