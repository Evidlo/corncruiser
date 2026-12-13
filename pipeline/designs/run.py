"""Design buildings from Wikimedia photos: a draft and two corrections, for a person to choose from.

Nothing goes into the game from here. Tries are kept in DESIGNS/tries, logged in tries.jsonl, and laid
out on the picking page (pick_page.html is its layout). Safe to stop and rerun; finished buildings are
skipped. To redo one, delete its line in tries.jsonl.

Usage: run.py [LIMIT]         in the foreground
       run.py --start         as the systemd user unit chambana-designs, logging to DESIGNS/run.log
"""
import html
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

import city
import game
import parts
import photos
import state
import which_side
from config import DESIGNS, PAGES, SIM, log

OUT = DESIGNS / "tries"
ROUNDS, GROUP = 3, 6
# modelled in js/landmarks.js, which overrides any design made here
LANDMARKS = {"Altgeld Hall", "Armory", "Foellinger Auditorium", "Illini Union", "Hilton Garden Inn", "Champaign County Courthouse",
             "University of Illinois Observatory", "State Farm Center", "McFarland Memorial Bell Tower", "Gies Memorial Stadium",
             "Krannert Center for the Performing Arts"}


def by_hand():
    """Buildings made in handmade.py, or picked to be."""
    made = set(json.load(open(SIM / "data/designs/handmade.json")))
    picked = {int(m[1]) for f in state.PICKS.glob("*.txt") for m in re.finditer(r"^(\d+)=hand", f.read_text(), re.M)}
    return {i for i in range(len(city.B)) if city.key(i) in made} | picked


def make(i, title, face=None):
    s = photos.site(i, title, face)
    s["cam"] = city.roomy(s)
    return s


def todo():
    """[(building, photo titles, whether the photo is already chosen)]."""
    page = {r["page"]: t for t, r in photos.FILES.items()}
    past = state.lines(state.STATE)
    before = {r["b"]: page[r["photo"]] for r in past if r.get("src") == "commons"}
    skip = {r["b"] for r in state.lines(state.TRIES)} | {r["b"] for r in past if r.get("pilot")} | by_hand()
    found = {i: [t] for i, t in before.items()}
    found.update({i: t for i, t in photos.matched().items() if i not in before})
    return [(i, t, i in before) for i, t in found.items()
            if i not in skip and city.label(i) not in LANDMARKS and not city.B[i].get("x")]


def sheet(s, rounds, how):
    """Photo, the game now, and each try, from the front (top) and an angle."""
    w, h = 400, 300
    out = Image.new("RGB", (w * 5, h * 2 + 26), "white")
    draw = ImageDraw.Draw(out)
    out.paste(ImageOps.pad(Image.open(s["photo"]).convert("RGB"), (w, 2 * h), color="#dddddd"), (0, 26))
    for k, v in enumerate(("now", *rounds), 1):
        for j, view in enumerate(("front", "angle")):
            out.paste(Image.open(OUT / f"{s['b']}_{v}_{view}.jpg").resize((w, h)), (w * k, 26 + h * j))
        draw.text((w * k + 6, 3), "Now" if v == "now" else f"Try {v}", fill="black", font_size=18)
    draw.text((6, 3), s["name"][:44], fill="black", font_size=18)
    if how == "guess":
        draw.text((6, 596), "side uncertain", fill="#b02010", font_size=22)
    (PAGES / "pick").mkdir(exist_ok=True)
    out.save(PAGES / f"pick/{s['b']}.jpg", quality=85)


def page():
    """The picking page; picks come out of it as lines of `86=2 "a note"`."""
    e, rows, hand = html.escape, [], by_hand()
    for r in reversed([r for r in state.lines(state.TRIES) if r["b"] not in hand]):
        name, b = e(r["name"]), r["b"]
        spots = "".join(f'<button type="button" data-v="{v}" style="left:{20 * k}%" aria-pressed="false" aria-label="{name}: {label}"><span>Picked</span></button>'
                        for k, (v, label) in enumerate([("now", "keep what the game shows now"), *((t, f"try {t}") for t in r["tries"])], 1))
        # a redone building gets a new id, so that an old pick doesn't carry over
        rows.append(f'<article data-b="{b}" data-id="{b}:{r["t"]}"><h2>{name} <small>#{b}</small></h2><div class="wide"><div class="sheet">'
                    f'<img src="pick/{b}.jpg?{r["t"]}" alt="{name}: photo, the game now and the tries" width="2000" height="626" style="height:auto" loading="lazy">{spots}</div></div>'
                    f'<div class="more"><button type="button" data-v="hand" aria-pressed="false">Do it by hand</button>'
                    f'<input type="text" maxlength="300" aria-label="Note on {name}" placeholder="Note, e.g. photo shows the north side">'
                    f'<a href="pick/{b}.jpg" target="_blank" rel="noopener">Full size</a>'
                    f'<small>Photo: <a href="{e(r["photo"])}">{e(r["credit"])}</a></small></div></article>')
    layout = (Path(__file__).parent / "pick_page.html").read_text()
    state.replace(PAGES / "pick.html", layout.replace("COUNT", str(len(rows))).replace("ROWS", "\n".join(rows)).encode())


def work(items):
    """Side, designs, pictures and sheet for a few buildings."""
    sites = [make(i, t) for i, t in items]
    how = {}
    for s in sites:
        s["allowed"], how[s["b"]] = photos.sides(s)
    which_side.decide(sites)
    sites = [{**make(s["b"], s["title"], s["face"]), "more": photos.extras(s)} for s in sites]
    for s in sites:
        for v in range(1, ROUNDS + 1):
            (OUT / f"{s['b']}_{v}.json").unlink(missing_ok=True)
    parts.run(sites, ROUNDS)
    views = lambda s, v: [(s["cam"], OUT / f"{s['b']}_{v}_front.jpg"), (s["side_cam"], OUT / f"{s['b']}_{v}_angle.jpg")]
    for s in sites:
        s["side_cam"] = game.angle(s["b"], s["face"], s["height_m"])
        for t in s["tries"]:
            kept = [{k: v for k, v in q.items() if k not in ("o", "name")} for q in t["parts"]]
            (OUT / f"{s['b']}_{t['round']}.json").write_text(json.dumps({"face": s["face"], "parts": kept}))
    game.shoot(None, [x for s in sites for x in views(s, "now")])
    for v in range(1, ROUNDS + 1):
        have = [s for s in sites if (OUT / f"{s['b']}_{v}.json").exists()]
        if have:
            game.shoot({s["key"]: json.load(open(OUT / f"{s['b']}_{v}.json")) for s in have}, [x for s in have for x in views(s, v)])
    for s in sites:
        done = [str(t["round"]) for t in s["tries"]]
        r = photos.FILES[s["title"]]
        sheet(s, done, how[s["b"]])
        state.add(state.TRIES, {"b": s["b"], "key": s["key"], "name": s["name"], "face": s["face"], "how": how[s["b"]], "tries": done, "title": s["title"],
                                "photo": r["page"], "credit": f"{r['artist']}, {r['licence']}"})
    page()


def start():
    """(Re)start in the background, outliving the session that asks for it."""
    subprocess.run(["systemctl", "--user", "stop", "chambana-designs"], capture_output=True)
    keep = ("PATH", "HOME", "PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "SIM", "CHAMBANA_DATA")
    subprocess.run(["systemd-run", "--user", "--unit=chambana-designs", "--collect", "--nice=10",
                    *(f"--property=Standard{x}=append:{DESIGNS}/run.log" for x in ("Output", "Error")),
                    *(f"--setenv={k}={os.environ[k]}" for k in keep if k in os.environ),
                    sys.executable, "-u", str(Path(__file__).resolve())], check=True)


def main():
    jobs = todo()[:int(sys.argv[1]) if len(sys.argv) > 1 else None]
    log(len(jobs), "buildings to go")
    ready = queue.Queue()

    def choose():
        for i, titles, chosen in jobs:
            try:
                title = titles[0] if chosen else (photos.choose((i, titles)) or {}).get("title")
            except Exception as e:
                title = log("no photo for", i, repr(e)[:100])
            if title:
                ready.put((i, title))
            else:
                log("no usable photo for", city.label(i) or i)
        ready.put(None)

    threading.Thread(target=choose, daemon=True).start()
    more = True
    while more:
        got = [ready.get()]
        while len(got) < GROUP and got[-1] is not None:
            got.append(ready.get())
        more = None not in got
        items, t = [x for x in got if x], time.time()
        for group in ([items] if items else []):
            try:
                work(group)
            except Exception as e:
                log("group failed, one at a time:", repr(e)[:200])
                for x in group:
                    try:
                        work([x])
                    except Exception as e:
                        log("failed:", city.label(x[0]) or x[0], repr(e)[:200])
        log(len(state.lines(state.TRIES)), f"done, last group took {time.time() - t:.0f} s")
    log("finished")


if __name__ == "__main__":
    start() if "--start" in sys.argv else main()
