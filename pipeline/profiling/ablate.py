"""On the phone, during ordinary play at one spot: GPU and CPU load with parts switched off.

Usage: claude_sim_ablate.py [COND ...]   (default: all; baselines are repeated in between)
GPU work is busy time x clock, in millions of cycles per drawn frame.
"""
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).parent))
import phone
from trace_phone import record
from perfetto.trace_processor import TraceProcessor

SETUP = """(() => { if (window.__T) return; const D = window.__dbg, r = D.renderer, real = r.render.bind(r);
  const T = window.__T = { frames: 0, on: true };
  r.render = (s, c) => { T.s = s; T.c = c; T.frames++; D.state.v = 0; if (T.on) real(s, c); };
  const people = new Set(Object.values(D.traffic.ped));
  const cars = new Set([D.traffic.carBody, D.traffic.carTop, D.traffic.carHL, D.traffic.carTL]);
  T.is = { sky: (o) => o.renderOrder === -1, terrain: (o) => o.isMesh && o.renderOrder === -0.9,
    layers: (o) => o.isMesh && o.renderOrder > -0.9 && o.renderOrder < -0.5,
    buildings: (o) => o.isMesh && !!o.geometry.attributes.fac, people: (o) => people.has(o), cars: (o) => cars.has(o),
    trees: (o) => o.isInstancedMesh && /Icosa|Cylinder/.test(o.geometry.type) && !people.has(o), labels: (o) => o.isSprite };
  T.hide = (f) => { const off = T.s.children.filter((o) => o.visible && f(o));
    off.forEach((o) => { o.layers.disableAll(); }); T.undo = () => off.forEach((o) => o.layers.set(0)); };
  T.plain = (f) => { const was = T.s.children.filter(f).map((o) => [o, o.material]);
    const B = T.s.children.find((o) => o.isSprite).material.constructor; // any light-free material will do
    const cache = new Map();
    was.forEach(([o, m]) => { if (!cache.has(m)) { const k = m.clone(); k.onBeforeCompile = (sh) => {
      sh.fragmentShader = 'uniform vec3 diffuse; void main() { gl_FragColor = vec4(diffuse, 1.0); }'; };
      k.customProgramCacheKey = () => 'plain'; k.defines = {}; cache.set(m, k); } o.material = cache.get(m); });
    T.undo = () => was.forEach(([o, m]) => { o.material = m; }); };
  T.sun = () => T.s.children.find((o) => o.isDirectionalLight);
})()"""
import os
RATIO = os.environ.get("RATIO", "2")   # 3 keeps the GPU saturated, so gpu ms are comparable
R = "window.__dbg.renderer"
CONDS = {
    "base": "0",
    "no drawing at all": "T.on = false; T.undo = () => { T.on = true; }",
    "HUD hidden": "{ const st = document.createElement('style'); st.textContent = 'body > *:not(canvas#view){display:none !important}'; document.head.append(st); T.undo = () => st.remove(); }",
    "no sky": "T.hide(T.is.sky)",
    "sky last": "{ const s = T.s.children.find(T.is.sky); s.renderOrder = 5; T.undo = () => { s.renderOrder = -1; }; }",
    "no ground layers": "T.hide(T.is.layers)",
    "plain ground": "T.plain((o) => T.is.layers(o) || T.is.terrain(o))",
    "no buildings": "T.hide(T.is.buildings)",
    "plain buildings": "T.plain(T.is.buildings)",
    "no trees": "T.hide(T.is.trees)",
    "no people": "T.hide(T.is.people)",
    "no cars": "T.hide(T.is.cars)",
    "no labels": "T.hide(T.is.labels)",
    "no shadow lookups": "{ const s = T.sun(); s.castShadow = false; T.undo = () => { s.castShadow = true; }; }",
    "shadow map frozen": f"{{ const m = {R}.shadowMap; Object.defineProperty(m, 'needsUpdate', {{ get: () => false, set() {{}}, configurable: true }}); T.undo = () => {{ delete m.needsUpdate; m.needsUpdate = true; }}; }}",
    "1.5x resolution": f"{{ {R}.setPixelRatio(1.5); T.undo = () => {R}.setPixelRatio(2); }}",
    "1x resolution": f"{{ {R}.setPixelRatio(1); T.undo = () => {R}.setPixelRatio(2); }}",
}
MHZ = {}


def js(text):
    for k in range(4):
        try:
            return phone.Tab().js(text)
        except OSError:
            time.sleep(2)
    raise RuntimeError("lost the phone")


def args(tp, name):
    rows = {}
    for r in tp.query(f"""select e.ts ts, a.key k, a.display_value v from ftrace_event e
                          join args a using(arg_set_id) where e.name='{name}'"""):
        rows.setdefault(r.ts, {})[r.k] = r.v
    return sorted(rows.items())


def measure(seconds=5):
    f0, t0 = js("__T.frames + ',' + performance.now()").split(",")
    path = record(seconds)
    f1, t1 = js("__T.frames + ',' + performance.now()").split(",")
    fps = (float(f1) - float(f0)) / (float(t1) - float(t0)) * 1000
    tp = TraceProcessor(trace=path)
    stats = [(ts, {k: float(v) for k, v in a.items() if k != "device_name"}) for ts, a in args(tp, "kgsl_pwrstats")]
    level = [(ts, int(a["pwrlevel"])) for ts, a in args(tp, "kgsl_buslevel") + args(tp, "kgsl_pwrlevel")]
    for _, a in args(tp, "kgsl_pwrlevel"):
        MHZ[int(a["pwrlevel"])] = float(a["freq"]) / 1e6
    level.sort()
    busy = cyc = total = ram = 0
    for ts, a in stats:
        now = [l for t, l in level if t <= ts][-1:] or [l for _, l in level[:1]] or [0]
        busy += a["busy_time"]
        total += a["total_time"]
        ram += a["ram_time"]
        cyc += a["busy_time"] * MHZ.get(now[0], 625)
    cpu = {}
    for r in tp.query("""select p.name p, t.name t, sum(s.dur) / 1e6 ms from sched s join thread t using(utid)
            join process p using(upid) where s.dur > 0 and p.name like '%iceraven%' group by p.name, t.name"""):
        key = "page" if r.t == "Web Content" and "tab" in r.p else "gpu" if ":gpu" in r.p or "_gpu" in r.p else "other"
        cpu[key] = cpu.get(key, 0) + r.ms
    mw = [r.v for r in tp.query("select avg(value) v from counter c join track t on c.track_id=t.id where t.name='batt.power_mw'")][0]
    tp.close()
    return {"fps": fps, "gpu": busy / max(total, 1), "mcyc": cyc / 1e6 / (fps * seconds) if total else 0,
            "ram": ram / 1e6 / (fps * seconds), "page": cpu.get("page", 0) / seconds / fps,
            "gpuproc": cpu.get("gpu", 0) / seconds / fps, "mw": mw}


def main(names):
    js(SETUP)
    was = js("localStorage.getItem('chambana-cruiser-resolution') || 'auto'")
    pick = "(() => {{ const e = document.getElementById('res-pick'); e.value = '{}'; e.dispatchEvent(new Event('change')); }})()"
    js(pick.format("2"))          # Auto would change the resolution under us
    js(f"{R}.setPixelRatio({RATIO}); 1")
    time.sleep(2)
    size = js("document.getElementById('view').width + 'x' + document.getElementById('view').height")
    base = []
    print(f"{'':20s} {'fps':>4s} {'GPU busy':>8s} {'GPU ms':>7s} {'Mcycles':>8s} {'bandw':>6s} {'page ms':>8s} {'gfx ms':>7s}")
    for i, n in enumerate(names):
        if n != "base" and (i == 0 or i % 4 == 0):
            base.append(one("base"))
        one(n)
    one("base")
    js(pick.format(was))
    print("resolution setting restored to", was, "| canvas was", size)


def one(n):
    js(f"(() => {{ const T = __T; T.undo = null; {CONDS[n]}; }})()")
    time.sleep(2.5)
    m = measure()
    js("__T.undo && __T.undo()")
    time.sleep(0.5)
    print(f"{n:20s} {m['fps']:4.0f} {m['gpu']:8.0%} {m['gpu'] * 1000 / m['fps']:7.1f} {m['mcyc']:8.2f} {m['ram']:6.2f} {m['page']:8.1f} {m['gpuproc']:7.1f}", flush=True)
    return m


if __name__ == "__main__":
    main(sys.argv[1:] or [c for c in CONDS if c != "base"])
