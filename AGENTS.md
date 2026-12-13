# Chambana Cruiser

A low-poly bike game of Champaign-Urbana in the browser: ride around, deliver food, meet other
riders. Plain ES modules and three.js, no build step, no server code. Priorities, in order:
performance (phones included), small downloads, then looks. "Blocky is fine."

## Before you start

- **This folder is production.** Every file saved here is live at once, and public, including
  this one. No secrets, credentials or scratch files.
- **`WORK.md` is the worklog.** Read it first, at least the latest sections: it holds decisions,
  gotchas and measurements that the code doesn't show. After a piece of work, add a short section
  `# YYYY-MM-DD - topic` or extend the current one: findings, decisions and their reasons, what is
  guessed, where backups are. Leave out what the code says itself.
- **Keep hostnames and URLs out** of `WORK.md`, `AGENTS.md`, `chats/`, code and comments here: all of
  it is public. Write `<host>` for our server, and name pages by path (`/www/buildings_pick.html`).
  The same goes for IP and e-mail addresses, keys and tokens. Scripts that need the live address
  belong outside the web root (`grind.URL` in `facades_uc/grind/grind.py` has it). Addresses the
  game itself has to load from, and photo credits, are the exception. Before finishing, search what
  you wrote: `grep -nE 'https?://|[a-z0-9-]+\.(edu|com|org|net)' WORK.md AGENTS.md`.
- **`chats/` holds the exported conversations** behind that work, one file per topic
  (`YYYY-MM-DD_topic.md`): the messages and one line per tool call. Search them when the worklog
  says what was decided but not why. They are public: host names, addresses, keys and personal
  details are redacted, so check for leftovers when adding one. The exporter is
  `/large/resources/chambana_chats/export.py`, kept outside the web root as it lists what it hides.
- `notes.md` is the user's own list of ideas.

## How it fits together

Coordinates: in data and tools x is east and y north, in decimetres from `map.json`'s `origin`
(designs use metres). In three.js x is east, **z is south** and y is up, in metres.

`index.html` loads `game.js`, which fetches the data and builds the city:

| Part | Files |
|---|---|
| Main module: loading, buildings, roads, traffic, physics (`step`), camera, HUD, menus | `game.js` |
| Walls, drawn per pixel by a shader (phones get the compact `LITE` version) | `facade.js` |
| Designed buildings: the "kit" of roofs, porches, windows, doors, signs | `custom.js`, `designs/` |
| Landmarks modelled in code | `landmarks.js` |
| Ground as a triangle mesh, height queries (`gy`), road and path layers (also run as a worker) | `ground.js` |
| Bridges and underpasses; landing on roofs | `bridges.js`, `roofs.js` |
| Bus shelters; headstones; seasons; coffee boost | `shelters.js`, `tombs.js`, `season.js`, `coffee.js` |
| Bike, onewheel, moped and their rider | `vehicles.js` |
| Delivery orders and food models; online rounds | `food.js`, `food_more.js`, `race.js` |
| Multiplayer: WebRTC between browsers, with public relays as a fallback | `game.js`, `relay.js` |
| Offline play on a local network, with a chat room | `serve.py`, `landing.html`, `tools/build_offline.py` |

Multiplayer must not need a backend on our own server. Clients of different versions meet in the
same world, so messages have to stay compatible.

### A building's look, in order of precedence

1. `landmarks.js` (`prepareLandmarks`) hides or reshapes buildings it models itself.
2. `designs/handmade.json`: buildings made of parts. **Generated** by `tools/handmade.py`; edit that.
3. `designs/live.json`: one design per building, written by a vision model from a photo and chosen
   by a person. `designs/towers.json` adds taller blocks (rerun `tools/build_towers.py` after new
   designs). A design is one block (`tools/design_prompt_sections.md`) or made of parts
   (`tools/design_prompt_parts.md`).
4. Otherwise a generic wall, seeded per building, with colours and windows measured from photos.

Designs are keyed by the building's first vertex in `map.json` (`"x,y"`), so never delete or
reorder buildings there: hide one with `x: 1`.

### Data

`map.json` comes from OpenStreetMap and the 2019 LiDAR survey, through `tools/`, in this order:
`build_map`, `overhead`, `fix_pits`, `fix_overlaps`, `build_tin` (writes `terrain.bin`),
`fix_shelters`; `build_bridges` writes `bridges.json`. Each script's docstring has its usage.
`.gz` files next to the data are what browsers load, so regenerate both.

Large inputs and working files live outside the web root:

- `/large/resources/lidar_uc_2019/`: LiDAR points and trees. Anything built since is missing.
- `/large/resources/facades_uc/`: photos, and the design pipeline. `grind/` runs the vision model
  (`commons_tries.py`, `pick.py`); `kit/` is the sandbox for kit changes (`own.py` photographs
  buildings, `look.py` shows LiDAR and photos, `deploy.py` releases).
- `/large/resources/chambana_profiling/`: phone profiling.

## Changing things

- **Cache busting:** modules and data are loaded as `file.js?v=N`. When a file changes, raise its
  number wherever it is imported, and `game.js?v=` in `index.html`. Every import of a module must
  use the same number, or it loads twice. Raise the version shown in the menu (`$('version')`).
- **Several sessions may be at work.** Start from the live files, apply small edits, and check that
  nothing changed underneath before writing. `kit/deploy.py PATCH.py` does this: backup, patch,
  version bumps, syntax check.
- **Check in a real browser**, desktop and phone size, for console errors and by looking at it.
  Headless Chromium needs the GPU flags in `kit/own.py`. Block `cdn.jsdelivr.net` in tests, so that
  they don't appear as riders, or use `?room=something`.
- Useful in the URL: `?debug=1` (`window.__dbg`, with `studio()` to place the camera),
  `auto=free|deliver`, `xy=E,N&h=`, `specs=NAME|none` (another design file; implies summer),
  `season=`, `date=`, `night=`, `offline=1`.
- **Performance:** budget about 60 fps at 250k triangles. Geometry is merged per map tile; avoid new
  draw calls and per-frame allocation. On phones the GPU is the limit, mostly the wall shader:
  measure as described in WORK.md.

## Photos and credit

Publish only openly licensed photos (Wikimedia Commons, Mapillary), with author and licence. No
Google Street View. Architects' and archive pictures may be looked at, not copied. The in-game
credits for OpenStreetMap and Mapillary have to stay.
