"""Fetch Mapillary image metadata for a bounding box (tiled, since the API caps box size).

Usage: fetch_meta.py W S E N out.json
The access token is read from ~/.config/chambana/mapillary_token and never written out.
"""

import json
import os
import sys
import time
import urllib.parse
import urllib.request

W, S, E, N = map(float, sys.argv[1:5])
OUT = sys.argv[5]
TOKEN = open(os.path.expanduser("~/.config/chambana/mapillary_token")).read().strip()
FIELDS = "id,computed_geometry,computed_compass_angle,compass_angle,captured_at,camera_type,camera_parameters,width,height"
STEP = 0.004

images = {}
lon = W
while lon < E:
    lat = S
    while lat < N:
        bbox = f"{lon:.5f},{lat:.5f},{min(lon + STEP, E):.5f},{min(lat + STEP, N):.5f}"
        q = urllib.parse.urlencode({"access_token": TOKEN, "fields": FIELDS, "bbox": bbox, "limit": 2000})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(f"https://graph.mapillary.com/images?{q}", timeout=60) as r:
                    data = json.load(r).get("data", [])
                break
            except Exception as e:  # transient API errors: back off and retry
                print("retry", bbox, e, flush=True)
                time.sleep(3)
                data = []
        for im in data:
            images[im["id"]] = im
        print(bbox, len(data), "total", len(images), flush=True)
        lat += STEP
    lon += STEP

json.dump(list(images.values()), open(OUT, "w"))
print("saved", len(images))
