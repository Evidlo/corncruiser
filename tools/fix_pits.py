"""Set the heights of buildings on construction sites that the 2019 LiDAR caught as pits.

Usage: fix_pits.py MAP.json

Run after build_map.py and overhead.py. Rewrites MAP.json and MAP.json.gz. The ground in
the pits themselves is refilled by build_tin.py, which imports SITES and MARGIN.
"""

import gzip
import json
import os
import sys

# building: height in metres (None keeps the map's)
SITES = {"Siebel Center for Design": 9.0}
MARGIN = 30.0  # metres around the footprint that were dug up


def main(path):
    m = json.load(open(path))
    for b in m["buildings"]:
        if b.get("n") in SITES:
            b["h"] = round((SITES[b["n"]] or b["h"] / 10) * 10)
            print(b["n"], f"height {b['h'] / 10} m")
    data = json.dumps(m, separators=(",", ":")).encode()
    for p, body in ((path, data), (path + ".gz", gzip.compress(data, 9))):
        with open(p + ".part", "wb") as f:
            f.write(body)
        os.replace(p + ".part", p)


if __name__ == "__main__":
    main(sys.argv[1])
