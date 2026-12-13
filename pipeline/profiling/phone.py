"""Drive the game's tab in Iceraven on the phone through the laptop's adb server.

Usage: claude_sim_phone.py open URL | eval JS | wait JS [SECONDS]
Only tabs on the game's own address are looked at.
"""
import json
import socket
import subprocess
import sys
import time

PKG = "io.github.forkmaintainers.iceraven"
GAME = "localhost:8000/index.html"


def adb_stream(service):
    s = socket.create_connection(("127.0.0.1", 5038), 10)
    for cmd in ("host:transport-any", service):
        s.sendall(f"{len(cmd):04x}{cmd}".encode())
        if s.recv(4) != b"OKAY":
            raise RuntimeError(f"adb refused {service}")
    return s


class Tab:
    """Firefox remote debugging protocol: length-prefixed JSON packets."""

    def __init__(self):
        self.s, self.buf = adb_stream(f"localabstract:{PKG}/firefox-debugger-socket"), b""
        self.s.settimeout(60)
        self.read()
        tabs = self.ask("root", "listTabs")["tabs"]
        mine = [t for t in tabs if GAME in (t.get("url") or "")]
        if not mine:
            raise SystemExit("the game is not open on the phone")
        mine.sort(key=lambda t: bool(t.get("selected")))
        self.tab = mine[-1]
        self.target = self.ask(self.tab["actor"], "getTarget")["frame"]
        self.console = self.target["consoleActor"]

    def read(self):
        while b":" not in self.buf:
            self.buf += self.s.recv(65536)
        if self.buf.startswith(b"bulk "):          # raw data: "bulk ACTOR TYPE LENGTH:..."
            head, self.buf = self.buf.split(b":", 1)
            want = int(head.split(b" ")[-1])
            while len(self.buf) < want:
                self.buf += self.s.recv(1 << 20)
            data, self.buf = self.buf[:want], self.buf[want:]
            return {"from": head.split(b" ")[1].decode(), "bulk": data}
        n, self.buf = self.buf.split(b":", 1)
        while len(self.buf) < int(n):
            self.buf += self.s.recv(1 << 20)
        p, self.buf = self.buf[:int(n)], self.buf[int(n):]
        return json.loads(p)

    def ask(self, to, kind, **kw):
        d = json.dumps({"to": to, "type": kind, **kw}).encode()
        self.s.sendall(str(len(d)).encode() + b":" + d)
        while True:
            p = self.read()
            if p.get("from") == to and "type" not in p:
                if "error" in p:
                    raise RuntimeError(p)
                return p

    def string(self, v):
        if isinstance(v, dict) and v.get("type") == "longString":
            return self.ask(v["actor"], "substring", start=0, end=v["length"])["substring"]
        return v

    def js(self, text):
        rid = self.ask(self.console, "evaluateJSAsync", text=text)["resultID"]
        while True:
            p = self.read()
            if p.get("type") == "evaluationResult" and p.get("resultID") == rid:
                if p.get("exceptionMessage"):
                    raise RuntimeError(self.string(p["exceptionMessage"]))
                return self.string(p["result"])


def adb(*a):
    return subprocess.run(["adb", "-P", "5038", "shell", *a], capture_output=True, text=True).stdout


def open_url(url):
    adb(f"am start -a android.intent.action.VIEW -d '{url}' {PKG}")


if __name__ == "__main__":
    what, arg = sys.argv[1:3]
    if what == "open":
        open_url(arg)
    elif what == "eval":
        print(Tab().js(arg))
    else:
        end = time.time() + float(sys.argv[3] if len(sys.argv) > 3 else 240)
        while time.time() < end:
            try:
                if Tab().js(arg) is True:
                    print("ready")
                    break
            except (RuntimeError, SystemExit, OSError) as e:
                last = e
            time.sleep(4)
        else:
            print("gave up")
