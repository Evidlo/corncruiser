"""Reference photos for hand-made buildings: search Commons and Openverse, download, lay out.

Usage: refs.py NAME "commons query|..." "openverse query|..." [MUST_MATCH_REGEX]
"""
import io, json, re, sys, time, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps
from config import AGENT as UA, DATA
D = DATA / "byhand_refs" / sys.argv[1]; D.mkdir(parents=True, exist_ok=True)
must = re.compile(sys.argv[4], re.I) if len(sys.argv) > 4 else re.compile("")
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=40).read()
found = {}
for q in filter(None, sys.argv[2].split("|")):
    u = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(dict(action="query", format="json", generator="search", gsrsearch=q, gsrnamespace=6, gsrlimit=30, prop="imageinfo|coordinates", iiprop="url|mime|extmetadata", iiurlwidth=960))
    for p in json.loads(get(u)).get("query", {}).get("pages", {}).values():
        i = p.get("imageinfo", [{}])[0]
        if i.get("mime") in ("image/jpeg", "image/png") and must.search(p["title"]): found[p["title"]] = (i["thumburl"], i["descriptionurl"], p.get("coordinates"))
for q in filter(None, sys.argv[3].split("|")):
    try:
        for r in json.loads(get("https://api.openverse.org/v1/images/?" + urllib.parse.urlencode(dict(q=q, page_size=20))))["results"]:
            if must.search(r["title"] or ""): found["OV " + (r["title"] or "")[:60] + r["id"][:4]] = (r["url"], r["foreign_landing_url"], None)
    except Exception as e: print("openverse", q, repr(e)[:120])
ims = []
for t, (u, page, gps) in list(found.items())[:24]:
    f = D / (re.sub(r"\W+", "_", t)[:80] + ".jpg")
    try:
        if not f.exists():
            im = Image.open(io.BytesIO(get(u))).convert("RGB"); im.thumbnail((1100, 1100)); im.save(f, quality=88); time.sleep(3)
        ims.append((t, Image.open(f)))
    except Exception as e: print("skip", t[:60], repr(e)[:80])
(D / "sources.json").write_text(json.dumps({t: v[1:] for t, v in found.items()}, indent=1))
print(sys.argv[1], len(ims)); [print(k, t, found[t][2]) for k, (t, _) in enumerate(ims)]
if ims:
    s = Image.new("RGB", (640 * 4, 480 * -(-len(ims) // 4)))
    for k, (t, im) in enumerate(ims):
        c = ImageOps.pad(im, (640, 480)); ImageDraw.Draw(c).text((6, 4), f"{k} {t[:48]}", fill="yellow", font_size=18); s.paste(c, (640 * (k % 4), 480 * (k // 4)))
    s.save(D.parent / f"{sys.argv[1]}.png")
