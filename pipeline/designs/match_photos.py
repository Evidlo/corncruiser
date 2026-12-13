"""Work out which building each located Commons photo shows, for run.py.

A vision model sees the photo, its title and description, and the named buildings and
businesses around the camera, and picks the main subject or none. Writes matched_geo.json
({building index: [file titles]}) and labels.json (names for buildings the map leaves
unnamed). Answers are kept in subjects.jsonl, so it can be stopped and rerun.

Usage: match_photos.py
"""
import json
import re
import sys
import threading
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import city
import model
import photos
from config import COMMONS as D

ASK = """The photo is from Wikimedia Commons, taken in Champaign-Urbana, Illinois.
Title: {title}
Description: {desc}
Categories: {tags}

Named places near the camera:
{places}

Is this an outside, ground-level, daytime photo in which one building is clearly the main subject, with most of one side visible? If so, and the title, description, categories or a legible sign in the photo tell you which of the listed places it is, reply with that number only. In every other case (interiors, details, aerial or historic photos, events, people, landscapes, vehicles, or you cannot tell which building it is) reply 0."""
REACH = 160


def labels():
    """Names of buildings: the map's own, else a business or address inside the outline."""
    out = {i: [b["n"]] for i, b in enumerate(city.B) if b.get("n") and not b.get("x")}
    els = json.load(open(D.parent / "pois.json"))
    for e in els.get("elements", els) if isinstance(els, dict) else els:
        t, c = e.get("tags", {}), e.get("center", e)
        if not t.get("name") or "lat" not in c:
            continue
        q = np.array([(c["lon"] - city.LON0) * city.MX, (c["lat"] - city.LAT0) * city.MY])
        for i in np.where((city.LO <= q).all(1) & (q <= city.HI).all(1))[0]:
            if not city.B[i].get("x") and city.inside(q[None], city.RINGS[i])[0]:
                addr = f"{t.get('addr:housenumber', '')} {t.get('addr:street', '')}".strip()
                names = out.setdefault(int(i), [])
                names += [n for n in (t["name"], addr) if n and n not in names]
    return out


def main():
    files, names = photos.FILES, labels()
    ids = np.array(sorted(names))
    path, lock = D / "subjects.jsonl", threading.Lock()
    said = dict(json.loads(l) for l in open(path)) if path.exists() else {}
    todo = [t for t, r in files.items() if r.get("geo") and t not in said and not photos.NOT.search(t)
            and not re.match(r"1[89]\d\d", r["date"] or "")]
    print(len(todo), "photos to look at", flush=True)

    def subject(title):
        r = files[title]
        cam = np.array([(r["gps"][1] - city.LON0) * city.MX, (r["gps"][0] - city.LAT0) * city.MY])
        gap = np.maximum(np.maximum(city.LO[ids] - cam, cam - city.HI[ids]), 0)
        near = np.hypot(*gap.T)
        close = ids[np.argsort(near)][:40][np.sort(near)[:40] < REACH]
        best = 0
        if len(close):
            listing = "\n".join(f"{k + 1}. {'; '.join(names[i][:4])}" for k, i in enumerate(close))
            prompt = ASK.format(title=title[5:], desc=r["desc"] or "-", tags=r.get("tags") or "-", places=listing)
            with lock:          # one download at a time, as Wikimedia asks
                photo = photos.fetch(title)
            k = model.attempt(prompt, [photo], lambda s: int(re.findall(r"\d+", s)[-1])) or 0
            best = int(close[k - 1]) if 0 < k <= len(close) else -1
        with lock, open(path, "a") as f:
            f.write(json.dumps([title, best if len(close) else -1]) + "\n")

    def safe(title):
        try:
            subject(title)
        except Exception as e:
            print("skipped", title, repr(e)[:100], flush=True)

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(safe, todo))
    said = dict(json.loads(l) for l in open(path))
    out = defaultdict(list)
    for t, i in said.items():
        if i >= 0:
            out[i].append(t)
    json.dump(out, open(D / "matched_geo.json", "w"), indent=0)
    json.dump({i: names[i][0] for i in out}, open(D / "labels.json", "w"), indent=0)
    print(sum(map(len, out.values())), "photos of", len(out), "buildings")


if __name__ == "__main__":
    main()
