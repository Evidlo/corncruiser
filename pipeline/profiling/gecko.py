"""Profile the game page's main thread on the phone with the Gecko profiler.

Usage: claude_sim_gecko.py [SECONDS]
"""
from pathlib import Path
import json
import sys
import time
from collections import Counter

sys.path.insert(0, str(Path(__file__).parent))
import phone

secs = float(sys.argv[1]) if len(sys.argv) > 1 else 6
t = phone.Tab()
root = t.ask("root", "getRoot")
perf = root["perfActor"]
t.ask(perf, "startProfiler", entries=8000000, duration=0, interval=1,
      features=["js", "stackwalk", "leaf"], threads=["GeckoMain"])
f0 = float(t.js("__T.frames"))
time.sleep(secs)
f1 = float(t.js("__T.frames"))
import gzip
r = t.ask(perf, "startCaptureAndStopProfiler")
data = t.ask(perf, "getPreviouslyCapturedProfileDataBulk", handle=r["value"])["bulk"]
p = json.loads(gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data)
json.dump(p, open("/tmp/claude_sim_gecko.json", "w"))
frames = f1 - f0


def threads(q):
    yield from ((q, th) for th in q.get("threads", []))
    for sub in q.get("processes", []):
        yield from threads(sub)


best = None
for q, th in threads(p):
    strings = th["stringTable"]
    if th.get("name") == "GeckoMain" and any("game.js" in s for s in strings):
        best = th
if not best:
    raise SystemExit("no game thread in the profile")
S, F, K = best["stringTable"], best["frameTable"], best["stackTable"]
loc = F["schema"]["location"]
pre, fr = K["schema"]["prefix"], K["schema"]["frame"]
rows, st = best["samples"]["data"], best["samples"]["schema"]["stack"]
own, incl, n = Counter(), Counter(), 0


def short(s):
    return s.split("/", 3)[-1][:100]


for r in rows:
    k, seen, names = r[st], set(), []
    while k is not None:
        names.append(short(S[F["data"][K["data"][k][fr]][loc]]))
        k = K["data"][k][pre]
    if any("epoll" in x or "poll" == x.split(" ")[0] or "pthread_cond" in x for x in names[:4]):
        continue
    n += 1
    own[names[0]] += 1
    js = next((x for x in names if ".js" in x), "(no js)")
    own["JS: " + js] += 1
    incl.update(set(names))
print(f"{frames:.0f} frames, {n} busy samples = {n / frames:.2f} per frame")
print("by innermost JS function (samples per frame):")
for k, v in [(k, v) for k, v in own.most_common(400) if k.startswith("JS: ")][:24]:
    print(f"  {v / frames:6.2f}  {k[4:]}")
print("inclusive:")
for k, v in [(k, v) for k, v in incl.most_common(140) if ".js" in k or "::" in k][:60]:
    print(f"  {v / frames:6.2f}  {k}")
