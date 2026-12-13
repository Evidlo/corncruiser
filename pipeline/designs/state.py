"""What has been designed and what is in the game. state.jsonl has one line per decision."""
import gzip
import json
import os
import time

from config import DESIGNS, PAGES, SIM

STATE = DESIGNS / "state.jsonl"
TRIES = DESIGNS / "tries.jsonl"
PICKS = DESIGNS / "picks"          # lists copied from the picking page


def replace(path, data):
    """Write a file in one go, readable by the web server."""
    tmp = path.with_name(path.name + ".part")
    tmp.write_bytes(data)
    tmp.chmod(0o644)
    os.replace(tmp, path)


def lines(path):
    return [json.loads(line) for line in open(path)] if path.exists() else []


def add(path, record):
    with open(path, "a") as f:
        f.write(json.dumps({**record, "t": int(time.time())}) + "\n")


def live():
    return {r["key"]: r["spec"] for r in lines(STATE) if r["status"] == "live"}


def publish():
    """Put every accepted design into the game's folder; returns their number."""
    data = json.dumps(live(), separators=(",", ":")).encode()
    replace(SIM / "data/designs/live.json", data)
    replace(SIM / "data/designs/live.json.gz", gzip.compress(data, 9))
    return len(live())


def progress(entry):
    """Add or update one building on the progress page."""
    path = PAGES / "list.json"
    items = [x for x in json.loads(path.read_text()) if x["b"] != entry["b"]] + [entry]
    replace(path, json.dumps(items, separators=(",", ":")).encode())
