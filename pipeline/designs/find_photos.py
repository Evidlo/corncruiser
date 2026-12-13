"""Add Wikimedia Commons photos taken in Champaign-Urbana to files.json, found by location.

Covers the game's map with overlapping circles (the API returns at most 500 files each, so
full circles are split). Slow and polite; safe to rerun.

Usage: find_photos.py
"""
import json
import math
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from config import COMMONS, SIM

D = COMMONS
UA = {"User-Agent": "landmark-reference/0.1 (python-urllib)"}
LAT0, LON0 = 40.107, -88.226
MX, MY = 111320.0 * math.cos(math.radians(LAT0)), 110574.0

SEEN = D / "geo_found.json"
DONE = json.load(open(SEEN)) if SEEN.exists() else {"circles": [], "found": {}}


def api(**q):
    url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(
        {"action": "query", "format": "json", **q})
    for k in range(12):
        time.sleep(4)
        try:
            d = json.load(urllib.request.urlopen(
                urllib.request.Request(url, headers=UA), timeout=60))
            if "query" in d:
                return d
            print("retrying:", str(d.get("error", d))[:200], flush=True)
            time.sleep(15)
        except urllib.error.HTTPError as e:
            if e.code != 429 or k == 11:
                raise
            time.sleep(min(180, int(e.headers.get("Retry-After") or 30) + 5))
    raise RuntimeError("Commons kept returning errors")


def circle(x, y, r, found):
    """Collect files within r metres of map point (x, y)."""
    spot = f"{x:.0f},{y:.0f},{r:.0f}"
    if spot in DONE["circles"]:
        return
    hits = api(list="geosearch", gsnamespace=6, gslimit=500, gsradius=int(r),
               gscoord=f"{LAT0 + y / MY}|{LON0 + x / MX}")["query"]["geosearch"]
    if len(hits) == 500 and r > 60:
        for dx in (-r / 2, r / 2):
            for dy in (-r / 2, r / 2):
                circle(x + dx, y + dy, r * 0.71, found)
    found.update({h["title"]: [h["lat"], h["lon"]] for h in hits})
    DONE["circles"].append(spot)
    json.dump(DONE, open(SEEN, "w"))


def main():
    x0, y0, x1, y1 = json.load(open(SIM / "data/map.json"))["bounds"]
    step, found = 1400, DONE["found"]
    for i in range(math.ceil((x1 - x0) / step)):
        for j in range(math.ceil((y1 - y0) / step)):
            circle(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step, step * 0.71, found)
    files = json.load(open(D / "files.json"))
    new = [t for t in found if t not in files]
    print(len(found), "located files,", len(new), "new", flush=True)
    strip = lambda x, k, n: re.sub("<[^>]+>", "", x.get(k, {}).get("value") or "").strip()[:n]
    for k in range(0, len(new), 50):
        pages = api(titles="|".join(new[k:k + 50]), prop="imageinfo", iiurlwidth=960,
                    iiprop="url|extmetadata|mime|size")["query"]["pages"]
        for p in pages.values():
            i = p.get("imageinfo", [{}])[0]
            if (i.get("mime") not in ("image/jpeg", "image/png")
                    or min(i.get("width", 0), i.get("height", 0)) < 450):
                continue
            x = i["extmetadata"]
            files[p["title"]] = {
                "cats": [], "thumb": i["thumburl"], "page": i["descriptionurl"],
                "licence": x.get("LicenseShortName", {}).get("value"),
                "artist": strip(x, "Artist", 80), "desc": strip(x, "ImageDescription", 300),
                "date": x.get("DateTimeOriginal", {}).get("value", "")[:20],
                "gps": found[p["title"]], "geo": 1,
                "tags": strip(x, "Categories", 300)}
    json.dump(files, open(D / "files.json", "w"), indent=0)
    print(len(files), "files in all")


if __name__ == "__main__":
    main()
