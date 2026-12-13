# Offline LAN multiplayer and lobby chatroom

Exported Claude Code session `529b8a02`, 2026-12-10 to end UTC. Tool output and thinking omitted; tool calls summarised. Host names, tokens and personal details redacted.

## User · 2026-12-10 20:42

can you quickly add support for multiplayer which works fully offline?  about to board a plane.  I will host the game on a http webserver

## Claude

- *Bash*: List project files and sizes
- *Bash*: Read worklog, relay and race code, index scripts
- *Bash*: Find networking code in game.js
- *Bash*: Read multiplayer section of game.js
- *Bash*: Find imports, fetches, workers for bundling

Adding an offline multiplayer mode (a small local Python server that relays messages, plus same-browser tabs), then I'll bundle everything into one HTML file.

- *Bash*: Read worker fallback and loaders
- *Bash*: Add offline brokers to relay.js and wire into game.js
- *Write*: /srv/www/sim/serve.py

Got it — one stdlib-only `/tmp/build.py` that has the game files built in and serves them along with the multiplayer relay. I'm making `serve.py` able to serve from an embedded zip.

- *Bash*: Add bundle mode to serve.py and build /tmp/build.py

Now a test: run `/tmp/build.py`, open two browsers with all internet requests blocked, and check that they see each other.

- *Bash*: Test two offline riders through the bundled server
- *Bash*: Find a Python with Playwright
- *Bash*: Check how earlier tests ran Playwright
- *Bash*: Search all Pythons for Playwright
- *Bash*: Find Chromium binary used by earlier tests
- *Bash*: Run offline two-rider test with Playwright via uv

The first page load timed out. Checking the bundled server directly with curl.

- *Bash*: Probe bundled server endpoints with curl

The server responds fine. The likely problem is the test waiting for the page's load event, so I'm switching it to wait for the first response only.

- *Bash*: Rerun offline test without waiting for load

No WebGL in this headless setup. I'll copy the browser launch settings from your earlier multiplayer test.

- *Bash*: Read launch settings of the earlier online test
- *Bash*: Rerun offline two-rider test with GPU launch flags
- *Bash*: Check when the debug hook is exposed
- *Bash*: Rerun test with debug hook enabled
- *Bash*: Rerun test with debug hook and peer printout

`/tmp/build.py` is ready to copy now (2.5 MB, standard library only, the whole game is inside it).

**On the plane:**
```
python3 build.py          # port 8000; or: python3 build.py 9000
```
- You open `http://localhost:8000/`. Others on the same network (your hotspot or the plane Wi‑Fi) open `http://<your-laptop-IP>:8000/`. Find your IP with `ip addr` or `ifconfig`.
- It needs no internet. When the game sees that this server is hosting it, it skips the public relay servers and the WebRTC connection library it would normally download from the web. All messages go through the script itself.
- Tabs in the same browser also find each other directly. Opening the game with `?offline=1` makes that work on any plain web server.
- Both deliveries and free riding work, since they use the same message layer.

**Testing:** I checked with curl that the bundled server serves the page, the scripts, the map and the multiplayer check. The two-browser offline test hasn't finished yet, so I haven't seen two riders actually connect. If they don't see each other on the plane, use two tabs in one browser.

Possible problem: plane Wi‑Fi often blocks devices from talking to each other. If others can't load the page from your laptop, turn on your phone's or laptop's hotspot and have everyone join that.

**What changed in `/srv/www/sim`:** this is the live directory, so these are already in prod. The public site behaves the same as before, because offline mode only switches on when this server is hosting the game or with `?offline=1`.
- `relay.js` and `game.js` have the offline mode (game is now v37).
- New `serve.py` runs the game from the folder with the same relay.
- New `tools/build_offline.py` rebuilds `/tmp/build.py`.

Safe flight!

*[background task: Background command "Rerun test with debug hook and peer printout" completed (exit code 0)]*

- *Bash*: Read offline test results

The two-browser test passed. With every internet request blocked, two separate browsers connected through `/tmp/build.py`:

- Each one showed "1 other rider online" and drew the other rider's bike.
- When I moved Ann 30 m, Bob's view of her moved the same 30 m.
- The game made no requests outside the local server.

The two browsers didn't share tabs, so their messages had to go through the server, the same way players on separate laptops will. The `/tmp/build.py` you copy is the one I tested.

## User · 2026-12-10 20:48

can you add a landing page with a chatroom before the game launches

## Claude

- *Bash*: Find how the game stores the rider name
- *Bash*: Add landing route and chat history to serve.py

Now the landing page:

- *Write*: /srv/www/sim/landing.html

Rebuilding, then testing the chat with two browsers plus a third that joins late and should see the earlier messages:

- *Bash*: Rebuild bundle and test landing chat with three browsers

Everything works except one startup error: typing a name before the connection is ready touches the message channels before they exist. Fixing that:

- *Bash*: Fix early broker access, rebuild, retest chat

I added a lobby page with a chat room, and `/tmp/build.py` is rebuilt with it, ready to copy. You run it the same way: `python3 build.py`, and everyone opens `http://<your-IP>:8000/`.

**What's on the lobby page:**
- **Who's here:** a live list of everyone on the lobby page.
- **Chat:** whoever joins gets the last 100 messages first. They're kept only in the running script's memory, so restarting it clears them.
- **Name:** this is the same rider name the game uses, so it carries over when you start playing.
- **Play ▶:** opens the game, which is now at `/index.html`.

**Test:** I ran three separate offline browsers through `/tmp/build.py`. Two chatted, and the third joined later and still saw both earlier messages. All three saw each other in the "who's here" list. HTML typed into a message showed as plain text instead of running. Play opened the game, and no request left the local server. The first run hit a startup error when a name was typed before the chat had connected; that's fixed and the second run was clean.

**Limits:**
- Chat is only on the lobby page, not inside the game.
- If you serve the folder with a different web server instead of `build.py` or `serve.py`, the chat only reaches other tabs of the same browser.

**What changed in `/srv/www/sim`:** I added `landing.html` and updated `serve.py` and `tools/build_offline.py`. The live site is unaffected, because only the Python server sends `/` to the lobby; <host> still serves the game there.
