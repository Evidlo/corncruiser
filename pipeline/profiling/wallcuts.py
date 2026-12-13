"""Time variants of the wall shader on the phone at a GPU-saturating resolution.

Usage: claude_sim_wallcuts.py [VARIANT ...]
"""
from pathlib import Path
import json
import os
import sys
import time

os.environ.setdefault("RATIO", "3")
sys.path.insert(0, str(Path(__file__).parent))
import ablate as a

# each variant: [from, to] pieces of the fragment shader to replace ("" to = drop up to `to`)
SKIP_ALL = ["    // split the wall into bays and floors", "    diffuseColor.rgb = mix(col,"]
V = {
    "branch skips all": [["sub", "  } else if (vFac.y > -0.5) {", "  } else if (vFac.y > -0.5 && vWallP.y > 1e6) {"]],
    "half precision": [["sub", "    float seed = vFac.x, H", "    precision mediump float;\n    float seed = vFac.x, H"]],
    "skip beyond 60 m": [["sub", "  } else if (vFac.y > -0.5) {", "  } else if (vFac.y > -0.5 && distance(vWallP, cameraPosition) < 60.0) {"]],
    "skip beyond 30 m": [["sub", "  } else if (vFac.y > -0.5) {", "  } else if (vFac.y > -0.5 && distance(vWallP, cameraPosition) < 30.0) {"]],
    "full": [],
    "only base colour": [["cut", "    // split the wall into bays and floors", "  }\n`END"]],
    "no design lookup": [["sub", "bool spec = vFac2.x < -1.5", "bool spec = false"]],
    "no storey loop": [["sub", "for (int i = 1; i < 24; i++) {", "for (int i = 1; i < 1; i++) {"]],
    "no wall material": [["sub", "if (brick) {\n      float row", "if (false) {\n      float row"],
                         ["sub", "} else if (siding) {", "} else if (false) {"], ["sub", "} else if (stone) {", "} else if (false) {"]],
    "no surrounds": [["sub", "if (!shop && !garage && on > 0.5 &&", "if (false &&"]],
    "no reflections": [["sub", "    if (glass > 0.0 || far > 0.0) {", "    if (false) {"]],
    "no frames": [["sub", "    if (glass > 0.0) {\n    frame", "    if (false) {\n    frame"]],
    "no sun in windows": [["sub", "float sunlit = glass > 0.0 && sunN > 0.0 ?", "float sunlit = false ?"]],
    "medium precision": [["mediump"]],
    "no lighting": [["sub", "#include <lights_fragment_begin>", ""]],
    "no shadow": [["sub", "#include <lights_fragment_begin>", "\n#undef USE_SHADOWMAP\n#include <lights_fragment_begin>"]],
}
JS = """((edits, key) => { const T = __T, D = window.__dbg;
  const o = T.s.children.find(T.is.buildings), m = T.wallMat ||= o.material, base = T.wallHook ||= m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { base(sh, r); let f = sh.fragmentShader; const miss = [];
    for (const e of edits) {
      if (e[0] === 'sub') { if (!f.includes(e[1])) miss.push(e[1]); f = f.replace(e[1], e[2]); }
      if (e[0] === 'cut') { const i = f.indexOf(e[1]), j = f.indexOf('#include <alphamap_fragment>'); if (i < 0 || j < 0) miss.push(e[1]); else f = f.slice(0, i) + '  }\\n' + f.slice(j); }
      if (e[0] === 'mediump') f = 'precision mediump float;\\n' + f; }
    T.miss = miss; T.len = f.length; sh.fragmentShader = f; };
  m.customProgramCacheKey = () => key; m.needsUpdate = true; })"""


def main(names):
    a.js(a.SETUP)
    was = a.js("localStorage.getItem('chambana-cruiser-resolution') || 'auto'")
    pick = ("(() => {{ const e = document.getElementById('res-pick'); e.value = '{}';"
            " e.dispatchEvent(new Event('change')); }})()")
    a.js(pick.format("2"))
    a.js(f"{a.R}.setPixelRatio({a.RATIO}); 1")
    try:
        for n in names:
            a.js(JS + f"({json.dumps(V[n])}, {json.dumps('cut ' + n)})")
            time.sleep(4)
            miss = a.js("JSON.stringify(__T.miss)")
            err = a.js(f"String({a.R}.info.programs.filter((p) => p.diagnostics && !p.diagnostics.runnable).length)")
            m = a.measure(4)
            print(f"{n:20s} {m['gpu'] * 1000 / m['fps']:6.1f} ms  fps {m['fps']:3.0f} busy {m['gpu']:.0%}"
                  f"{'  MISSING ' + miss if miss != '[]' else ''}{'  BROKEN' if err != '0' else ''}", flush=True)
    finally:
        a.js(JS + "([], 'cut full')")
        a.js(pick.format(was))


if __name__ == "__main__":
    main(sys.argv[1:] or [*V, "full"])
