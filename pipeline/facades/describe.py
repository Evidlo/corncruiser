"""Ask a local vision model (ollama) for facade parameters of each cropped wall.

Usage: describe.py crops_dir [model] [limit]
Writes crops_dir/params.json: one record per crop with the model's JSON answer.
"""

import base64
import json
import os
import sys
import time
import urllib.request

DIR = sys.argv[1]
MODEL = sys.argv[2] if len(sys.argv) > 2 else "gemma4:latest"
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 10 ** 9

PROMPT = """Look at the main building facade in this street photo. Be critical: if you cannot tell, use "unknown" or false.
Reply with JSON only, with exactly these keys:
{"visible": is most of the facade clearly visible, not hidden by trees, vehicles or bus shelters (true/false),
 "material": main wall material: "brick", "limestone", "concrete", "glass", "siding", "stucco", "metal" or "wood",
 "wall_color": main wall colour "#rrggbb",
 "trim_color": colour of window frames and trim "#rrggbb",
 "arched_windows": do most upper windows have rounded/arched tops (true/false),
 "paired_windows": are upper windows clearly grouped two-by-two with wider wall between groups (true/false),
 "ribbon_windows": are windows continuous horizontal strips (true/false),
 "glass_wall": is the facade mostly glass (true/false),
 "window_fraction": roughly what fraction of the wall area is glass, 0.05-0.9,
 "shop_front": does the ground floor have large shop display windows with signage, like a store or restaurant (true/false),
 "shutters": do the windows have shutters beside them (true/false),
 "confidence": 0-1}"""

out_path = os.path.join(DIR, "params.json")
done = {r["crop"]: r for r in json.load(open(out_path))} if os.path.exists(out_path) else {}
views = json.load(open(os.path.join(DIR, "views.json")))[:LIMIT]
t0 = time.time()
for k, v in enumerate(views):
    if v["crop"] in done:
        continue
    img = base64.b64encode(open(os.path.join(DIR, v["crop"]), "rb").read()).decode()
    body = json.dumps({"model": MODEL, "prompt": PROMPT, "images": [img], "format": "json", "stream": False,
                       "think": False, "options": {"temperature": 0.1, "num_predict": 300}}).encode()
    req = urllib.request.Request("http://localhost:11434/api/generate", data=body,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            ans = json.loads(json.load(r)["response"])
    except Exception as e:  # malformed JSON or timeouts: record and move on
        ans = {"error": str(e)}
    done[v["crop"]] = {"crop": v["crop"], "b": v["b"], "wall": v["wall"], "name": v.get("name"), **ans}
    if k % 10 == 0:
        json.dump(list(done.values()), open(out_path, "w"))
        print(f"{k + 1}/{len(views)}  {time.time() - t0:.0f}s", flush=True)
json.dump(list(done.values()), open(out_path, "w"))
print("done", len(done))
