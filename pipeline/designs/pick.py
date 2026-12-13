"""Put picked tries into the game. Usage: pick.py PICKS.txt

The file holds lines of `86=2 "a note"` from the picking page; it is kept in DESIGNS/picks. Numbers go
live, `now` keeps what is there, `hand` and `?` are only listed (run.py leaves `hand` buildings alone).
Then run pipeline/map/build_towers.py, as a new design can have another wall height.
"""
import json
import math
import re
import shutil
import sys
import time
from pathlib import Path

from PIL import Image, ImageOps

import city
import photos
import run
import state
from config import PAGES


def main():
    given = Path(sys.argv[1])
    state.PICKS.mkdir(exist_ok=True)
    if given.resolve().parent != state.PICKS.resolve():
        shutil.copy(given, state.PICKS / f"{time.strftime('%Y-%m-%d_%H%M')}.txt")
    tries = {r["b"]: r for r in state.lines(state.TRIES)}
    went = {(r["b"], json.dumps(r["spec"], sort_keys=True)) for r in state.lines(state.STATE) if r.get("picked")}
    for b, v in re.findall(r"^\s*(\d+)\s*=\s*(\w+|\?)", given.read_text(), re.M):
        r = tries[int(b)]
        if not v.isdigit():
            print(f"{r['name']}: {v}")
            continue
        assert v in r["tries"], (b, v)
        d = json.load(open(run.OUT / f"{b}_{v}.json"))
        if (int(b), json.dumps(d, sort_keys=True)) in went:
            continue
        s, f = run.make(r["b"], r["title"], r["face"]), photos.FILES[r["title"]]
        credit = f"{f['artist']}, {f['licence']}"
        strip = Image.new("RGB", (3 * 480 + 8, 360), "white")
        for k, src in enumerate((s["photo"], run.OUT / f"{b}_now_front.jpg", run.OUT / f"{b}_{v}_front.jpg")):
            strip.paste(ImageOps.pad(Image.open(src).convert("RGB"), (480, 360), color="#dddddd"), (k * 484, 0))
        strip.save(PAGES / f"b{b}.jpg", quality=82)
        c = s["cam"]
        state.progress({"b": s["b"], "name": s["name"], "win": True, "t": int(time.time()), "xy": [round(c["x"]), round(-c["z"])],
                        "h": round(-math.radians(c["bearing"]), 2), "credit": credit, "page": f["page"], "kept": False})
        state.add(state.STATE, {"b": s["b"], "key": s["key"], "status": "live", "spec": d, "src": "commons", "photo": f["page"], "credit": credit, "picked": v})
        print(f"{r['name']}: try {v} live")
    print(state.publish(), "designs live")
    run.page()


if __name__ == "__main__":
    main()
