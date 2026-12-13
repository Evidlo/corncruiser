"""Phone load at four spots at fixed 2x, with the 30 fps lock on and off.

Usage: claude_sim_spotloads.py
Load is per second: GPU work in millions of cycles, CPU in ms. Settings are put back.
"""
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).parent))
import ablate as a

SPOTS = {"Green Street": (-330, 385, -1.57), "Springfield": (-160, 634, -1.57),
         "Main Quad": (-102, 80, 3.14), "Downtown": (-1535, 1245, 3.14)}
a.js(a.SETUP)
KEYS = ("chambana-cruiser-resolution", "chambana-cruiser-30fps")
was = [a.js(f"localStorage.getItem('{k}') || ''") for k in KEYS]
pick = ("(() => {{ const e = document.getElementById('res-pick'); e.value = '{}';"
        " e.dispatchEvent(new Event('change')); }})()")
a.js(pick.format("2"))
print(a.js("document.getElementById('version').textContent"), "| saved settings were", was)
try:
    for n, (x, y, h) in SPOTS.items():
        a.js(f"Object.assign(window.__dbg.state, {{x: {x}, z: {-y}, h: {h}, y: 0, deck: -1}}); 1")
        time.sleep(4)
        for lock in (False, True):
            a.js(f"(() => {{ const e = document.getElementById('lock30'); if (e.checked !== {str(lock).lower()}) e.click(); }})()")
            time.sleep(3)
            m = a.measure(5)
            f = m["fps"]
            print(f"{n:14s} lock {'on ' if lock else 'off'} {f:3.0f} fps  GPU busy {m['gpu']:4.0%}"
                  f" work {m['mcyc'] * f:5.0f} Mcyc/s  page {m['page'] * f:4.0f} ms/s"
                  f"  graphics process {m['gpuproc'] * f:4.0f} ms/s", flush=True)
finally:
    a.js(pick.format(was[0] or "auto"))
    for k, v in zip(KEYS, was):
        a.js(f"localStorage.setItem('{k}', '{v}')" if v else f"localStorage.removeItem('{k}')")
print("levels", a.MHZ)
