"""The vision model, served by Lumen. Its address is read from ~/.config/chambana/lumen_url and the
key from pi's login, so that neither is kept here."""
import base64
import json
import subprocess
import time
import urllib.error
import urllib.request
from functools import cache
from pathlib import Path

from config import MODEL, log


@cache
def key():
    return subprocess.run(["pi", "auth", "print-api-key", "--provider", "lumen"],
                          capture_output=True, text=True, check=True).stdout.strip()


@cache
def address():
    return (Path.home() / ".config/chambana/lumen_url").read_text().strip()


def ask(model, prompt, images, max_tokens=24000, timeout=900):
    """Return (answer text, usage dict)."""
    content = [{"type": "image_url", "image_url": {
        "url": "data:image/jpeg;base64," + base64.b64encode(open(p, "rb").read()).decode()}}
        for p in images] + [{"type": "text", "text": prompt}]
    body = {"model": model, "max_tokens": max_tokens,
            "messages": [{"role": "user", "content": content}]}
    req = urllib.request.Request(address(), json.dumps(body).encode(), {
        "Content-Type": "application/json", "Authorization": "Bearer " + key()})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            d = json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read()[:400]}") from None
    return d["choices"][0]["message"]["content"], d.get("usage")


def attempt(prompt, images, parse):
    """Ask until the answer parses; waits out service problems rather than giving up."""
    bad, wait = 0, 15
    while bad < 2:
        try:
            text, _ = ask(MODEL, prompt, images)
        except Exception as e:
            log("service:", repr(e)[:160], f"retrying in {wait} s")
            time.sleep(wait)
            wait = min(wait * 2, 1800)
            continue
        try:
            return parse(text)
        except Exception:
            bad += 1
    return None
