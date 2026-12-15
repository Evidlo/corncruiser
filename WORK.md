# 2026-12-06 - Initial build through v16 (Chambana Cruiser)

(History: session `ffb7c438` in the `carruthers/pyao` Claude project, 02:18-08:54 UTC.)

- Live at `<host>/sim/`. User wants edits made directly in prod
  (`/srv/www/sim`), no staging copy. Bump `#version` in game.js on deploy.
- User priorities: **perf matters most** ("blocky is fine"); must work on phones; no hosted
  backend on `<host>` (multiplayer is WebRTC via Trystero). Baseline ~250k tris, 60 fps.
- Data outside the web root: `/large/resources/lidar_uc_2019/` (heights, roofs, terrain,
  trees), `/large/resources/facades_uc/` (Mapillary photos, crops, gemma4 answers, merge).
- Facades are a per-pixel shader grammar seeded per building. Decided against WFC (needs
  solving/shipping millions of cells) and per-building photo textures (download size).
- Photo-derived `fx`/`k` per building: 13% own photo, 67% borrowed from a neighbour, 20%
  default. User wanted >= 60% coverage "even if crappy". gemma4 is bad at counting
  floors/bays, so only material/colour/arches/shopfront flags are trusted.
- Google Street View ruled out (ToS). Mapillary needs the CC BY-SA credit in the corner.
- Known rough edges: houses get a door on every long wall; borrowed facades can be wrong.

# 2026-12-08 - Facade overhaul

- User dislikes the v16 facades; goal is better-looking buildings, iterating interactively.
- v17 (live): facade shader rewritten into `facade.js`
  (metre-based, parallax-recessed windows, material textures), plus eaves and cornices.
  60 fps, +5-10% tris.
- Pavement drew over lamp/wall bases because slope-scaled polygonOffset won the depth test.
  Ground layers now use renderOrder + `depthWrite: false`; don't re-enable depth writes.
- facade.js and game.js are cache-busted by `?v=`; bump both (import in game.js, index.html).
- Headless testing: `chromium --screenshot --virtual-time-budget` hangs on multiplayer
  sockets; use Playwright in real time, abort cdn.jsdelivr.net (else tests join the live
  world), and set `__EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/10_nvidia.json`
  (else llvmpipe).
- Model-designed buildings: `custom.js` draws JSON specs (format: `pipeline/designs/prompts/`).
  Default set is `data/designs/live.json.gz`, written by the scripts, so never edit it by
  hand; `?specs=none` turns designs off, `?specs=<name>` previews `data/designs/<name>.json`.
- User chose Qwen (free, Lumen `qwen3.8-flash`) over Haiku after a 20-building pilot.
  Revision rounds did not reliably help, so it's one design
  plus a blind better-than-generic check.
- The first design run went over ~1860 buildings photographed from the street, nearest ECEB first
  (finished 2026-12-09, 1062 accepted; script retired). Its results are in `state.jsonl`, pictures at
  `/www/buildings/progress.html`.
- Qwen guessed walls at 0.72x LiDAR height (squat buildings). Fixed by measuring the roof
  edge along the photographed wall and forcing that height; `b.h` is the 90th percentile of
  the whole roof, so it is not the wall height on big buildings.
- Seven landmarks keep designs made from Wikimedia photos (marked `pilot` in state.jsonl).
- Lumen vision models (qwen3.8-flash, qwen3.6-35b-a3b, gemma-4-31b-it) accept images over
  HTTP although pi's model list says text-only (pi strips them).
- User: phone performance is really important. Phones get a lighter wall shader (`LITE`),
  PCF shadows redrawn every other frame, and everyone gets adaptive resolution
  (`adaptResolution`). Sign lettering is pooled (5 on phones). Not yet tried on a real phone.
- Business labels come from `places.json`, delivery food from `food.json` (OSM via
  Overpass; rebuild with `pipeline/map/build_places.py`, `pipeline/map/build_food.py`).
- Deliveries: five orders, $10 max tip each, copyable Wordle-style result. `parTime` (3 s +
  d/17.5) was fitted to a user shift they rated ~85% of fast; 2x par is late. `?timing=1`
  lists seconds per order with no time limit, for recalibrating.

# 2026-12-09 - Online delivery rounds

- User's rules: picking Deliveries enters a lobby; a round starts when more than half of the
  *lobby* is ready (R), not-ready members included; same start (ECEB) and same five orders;
  late joiners ride freely until the next round; free riders see no Ready, only small grey
  news of who won each delivery and round. Gears are gone (fixed at old 7th); always online.
- `race.js` is serverless: each client broadcasts status and derives lobby, board and
  winners itself; the lowest peer id in the lobby starts the round. Clients silent 15 s, or
  racing over 12 min, stop counting, so nobody can block a lobby.
- `?room=name` joins a separate multiplayer world; use it for tests on the real network.
  Multi-rider tests can fake Trystero with BroadcastChannel.
- Delivery food: 74 models, ~300 dishes, 281 real businesses (user asked for 50+ of each).
  A new model goes in `food_more.js`, on a menu in `food.js` *and* in `FOOD_EMOJI` in game.js;
  orders with a model missing there are stripped when received from other riders. The
  OSM dump is kept at `/large/resources/facades_uc/pois.json`.
- LiDAR is from 2019: sites dug up then are pits with no roof returns. `pipeline/map/fix_pits.py` fills
  them (run after overhead.py).
- Overhead structures: `pipeline/map/overhead.py` lifts OSM bridges and roofs (107) off the ground in
  map.json; rerun it after any build_map.py. Bump `?v=` in loadMap when map.json changes.
  Delivery stops must pass `reachable()`; dorm courtyards (Scott, Hopkins, Weston, Snyder)
  fail because building passages are not modelled.
- User's laptop hit 85C. Profile (2880x1800, 60 fps, RTX 4070): ~0.7 core, about the same
  riding or idle (ThinkPad T14, Firefox). v22 caps 60 fps and 1.25x, idles behind the menu (13%),
  but made turning choppy for the user. v23 undoes half-rate shadows, caps only >83 Hz screens, and
  turns the minimap with CSS. Keep per-frame work even: alternating heavy and light frames judder.
  Next lever for heat is a 30 fps mode. `frame()` tests misbehave in background tabs.
- Multiplayer died because Trystero's default Nostr relays were down (4 of 5). `RELAYS` in
  game.js pins working ones; recheck with a two-browser test per relay if it fails again. Its
  MQTT strategy also works, but on ports that networks may block. Riders it can't connect
  use relay.js (below).
- `landmarks.js`: hand-built landmarks (bell tower, Union, Altgeld, Foellinger, State Farm Center,
  stadium, Observatory, round barns, courthouse, Krannert, Alma Mater). Placed from LiDAR; its wall
  designs override the grinder's. It finds buildings by name or by position *and height*, so a
  map rebuild that changes heights needs a recheck. Reference photos: `/large/resources/facades_uc/
  landmarks/` (Wikimedia rate-limits hard: >= 4 s between requests).
- z-fighting: `pipeline/map/fix_overlaps.py` hides (`b.x`) or shrinks (`b.s`) coinciding buildings. Map order:
  build_map, overhead, fix_pits, fix_overlaps. Never delete buildings from map.json: the photo
  pipeline refers to them by index.
- Strict networks (user's ICE failure, later Android Firefox vs. Safari): no TURN needed any
  more. `relay.js` is a tiny MQTT-over-WebSocket client; riders who can't connect directly use
  public brokers instead (~0.1 s, 3 updates/s, only while someone needs it). `?direct=0`
  forces it. Traffic is public.
- Commons photos (user's idea, now `pipeline/designs/run.py`): designs from photos in the
  "Buildings of the University of Illinois..." categories, matched by name (Commons has no
  building footprint link).
- Design features are the limit of what Qwen can express: it faked the Armory's vault with a dome
  until `vault` was added to custom.js and the prompt. When a design looks odd, check
  whether the toolkit lacks the shape.
- Top speed 120 km/h (v30): `vg` 46.5 in `step`, same launch; ~30 s to the top. Delivery
  `parTime` was fitted at the old speed and may now be too easy.
- Trees capped at 10.5 m (`TREE_TOP`, user: three storeys) and dropped from carriageways.
- Pedestrian pile-ups: footpaths were cut into islands because pieces < 3 m (crosswalks,
  junction stubs) were dropped and X-crossings of two paths weren't junctions. Now
  `splitAtJunctions`, `joinPaths` (loose ends within 8 m), and spawning/recycling only on
  pieces of >= 250 m (`walkable`). Worst crowd within 6 m went from 5-11 to 3-5.
- Horizon flicker: shadow map slid with the rider, so distant ground/building bases flipped
  between lit and shadowed. `followSun` now moves it in whole texels. Test: fixed camera,
  3 cm nudges, diff the horizon band.

# 2026-12-09 - LiDAR TIN terrain

- Ground is a TIN (Delatin, 0.5 m max error, user's choice) in `terrain.bin(.gz)`, built by
  `pipeline/map/build_tin.py` MAP.json POINTS.npz`, which now runs *last* in the map order (after
  fix_overlaps). It replaces map.json's `terrain` grid with a stub; build_map still writes the
  grid, build_tin rebuilds from LiDAR. Format in its docstring. 25k vertices, 50k tris, 116 kB gz.
- Creek channels: 2.6 m median depth in game vs 2.8 m real (was 0.7 m with the 20 m grid).
- Pydelatin returns vertex y counted from the *last* raster row. 3 m raster of mean ground;
  holes filled by a coarse-to-fine membrane (much fewer triangles than filling from the grid).
- build_tin refills the fix_pits SITES (fix_pits now only sets building heights) and levels
  roads/paths/rails crossing mapped waterways: deck straight between the banks, 45 degree
  sides (26 crossings; culverts and decks LiDAR already saw as ground are skipped).
- `ground.js`: TIN decode, `gy` (bucket grid, last-hit cache, ~20-40 ns), and the ground layers.
  Layers are cut along TIN edges where the TIN leaves them by > 4 cm up / 25 cm down, built in a
  module worker during buildBuildings (main-thread fallback). Cut edges stay straight where
  the neighbour is uncut, else hairline cracks show. Ribbon joints are bevels + fans at shared
  way ends (no more wedge gaps). Clipping on the main thread cost ~130 ms of load; the worker
  hides it.
- Building roofs: base is max(lowest corner, median corner - 1 m); the TIN's sharp dips
  (loading docks, banks) otherwise lowered roofs by up to 4.6 m.

# 2026-12-11 - Chat exports, small tweaks

- `chats/` holds redacted Markdown exports of the project's Claude sessions (exporter:
  scratchpad `export.py`, not kept). It sits in the web root, so it is public.
- v39: wind at 1/3 volume, GitHub link (github.com/evidlo/corncruiser) beside the version.
- Cars keep a gap behind the car ahead going the same way (`followSpeed`), and recycled cars
  are placed away from others. User wants this simple: no junction yielding or jam logic.
  Cars still overlap at junctions and when going opposite ways on narrow roads.
- Commons search so far: 76 categories (university *and* Champaign/Urbana buildings and
  churches), 719 files, 62 name matches; no geotag search; design batch not run.
- Horizon flicker still reported (2026-12-11), reproducible on the same roads. Suspect: the
  shadow box is only +/-90 m (`SH`), so building shadows pop in and out at its edge.
- v40-42: arrow/Enter menu navigation (controls inside a closed `<details>` still have an
  offsetParent in Chrome, so they are filtered by `details:not([open])`); bells are struck
  domes (inharmonic partials + click); rider height is ballistic (g 9.81, jump 6.57 m/s,
  launches where the ground drops below the arc, carrying the smoothed climb rate `state.gv`).
  Normal streets at 30 m/s give ~1 tiny hop per 8 s; Cunningham bridge gives no air.
- Tours removed from the menu (code kept; `?auto=quad` no longer finds a button). Settings
  has Resolution: Auto = up to 2x with `adaptResolution` (the pre-v22 default, user found
  1.25x fuzzy and not faster); fixed choices disable adapting. Stored in localStorage.
- Minimap: off-map destination and riders use the compass arrow at the rim (`mmPin`);
  riders are half the destination's size.
- Flicker hunt: headless Chromium rides on Springfield and Daniel (eastbound) showed no
  vanishing buildings; all mesh bounding spheres are correct; no discard/vertex displacement.
  One frame lost all trees once (not reproducible). Headless Firefox timed out loading.
- v43: `tombs.js` puts ~1800 headstones (770 on phones, ~29k/12k tris, 128 m tiles, cull
  240/150 m) in Mount Hope, Roselawn and St Mary's; outlines are hard-coded from OSM because
  map.json has no cemetery class. Stones join `treeGrid`, so they block below y 3 m like trees.
  `?tombs=0` turns them off for A/B tests. Cemetery lanes are 5 m 'r' roads not in `carNet`, so
  `onCarriageway` misses them; tombs.js indexes `data.roads` itself.
- `Math.hypot` and per-call closures made the slot scan ~150 ms; thinning to budget before the
  building/path/tree tests and plain sqrt got buildTombs to ~25 ms.
- Flicker reproduced headlessly at 2x on Springfield north of Grainger, but rarely (~2 real
  events in 7 min; user sees it often): for one frame the sky dome, or a few buildings/trees,
  leave no pixels although three issues exactly the same draws (checked via
  renderBufferDirect) and the same GL call counts. Forcing depthMask before render did not
  help; three r160 already restores it after each render. v44 adds `flicker.js`
  (`?flicker=1`): records one-frame blinks while riding, F9 downloads flicker.json.
- User's flicker spot: `xy=253.6,572.0`, heading west, 3rd person, creeping forward;
  their recording ran Firefox 140 at ratio 0.6 (Auto bottomed out), 15-20 fps. Headless at
  that spot: one-frame vanishings (rider body, buildings) only appeared while instrumentation
  stalled the GPU (getUniform/getParameter per draw); GL state at the draws was identical
  to neighbouring frames. Without stalls: 0 in 200 s. v48 adds diagnostics `?aa=0`,
  `?shadows=0`, `?near=N`, and the recorder badge shows depth bits / MSAA samples.
- Flicker cause found by user bisection: MSAA. `?aa=0` removed it on their laptop (FF and
  Chrome, 24-bit depth); shadows=0 and near=1 did not. v49: Settings > Antialiasing
  (auto/on/off, reloads); auto = off when devicePixelRatio >= 1.5, on otherwise.
- v50 removed the flicker recorder and the `?aa`, `?shadows`, `?near`, `?flicker` switches.

# 2026-12-12 - Vehicles

- v51-52: Customize your ride > vehicle picker (bike, onewheel, moped). Models, the shared rider and the menu
  icons are in `vehicles.js`; a new one is an entry in `VEHICLES`. Looks only: physics are the
  same for all, so delivery rounds stay fair. The choice travels in the multiplayer `hello`
  (`ride`); clients from before v51 see everyone on a bike.
- Open lawn for screenshots of the rider: `xy=268,571&h=1.664`.
- v53: hand-built landmarks get stone courses or bricks (`MASONRY` in landmarks.js, keyed by
  part colour); before, Altgeld's tower and turret were plain and looked smooth.
- v54: Hilton Garden Inn rebuilt by hand (tower + wings). Cause: one map outline for a tower
  and its low wing, so the measured wall was the wing's and Qwen filled the rest with a 16 m
  roof. Such heights are now capped at 0.8x the wall. Other such mix-ups: v55 below.
- Commons by location: `pipeline/designs/find_photos.py` (resumable; the API is often "too busy"),
  then `match_photos.py` (vision model picks the subject among nearby named places), then `run.py`.
- v55: `pipeline/map/build_towers.py` compares live designs with LiDAR and writes
  `data/designs/towers.json` (28 buildings); `addTowers` in custom.js continues the design's storeys
  up to it. **Rerun it after new designs go live**: entries are keyed to the design's wall
  height and ignored once that changes. The test is the height at the raised part's *edge*;
  flatness alone missed hipped roofs (IGB). Hand-designed buildings are excluded (`DONE`).
- A photo of a blank end wall gives a windowless building (Hendrick House, Gregory Towers:
  windows added by hand in state.jsonl, marked `edited`). Other tall blank ones, unchecked: 232,
  389, 655, 2482, 2510, 3215, 6152.
- **Tests must use `?room=...`**: blocking or faking cdn.jsdelivr.net is no longer enough,
  because relay.js then reaches the live world through the public brokers (a v56 test joined
  real riders' lobby and got ready there). The design scripts use a room as well.
- v56: off-map minimap arrows: riders 2x, destination 1.5x the dot (`big` in `mmPin`). The
  delivery panel's arrow is 33 px, positioned on the panel, not in the text line.

# 2026-12-12 - Phone profiling (Pixel 4a 5G, Iceraven/Firefox 150)

- Setup: phone on the user's laptop, `ssh -R 5038:localhost:5037` to here, `adb -P 5038`. Scripts
  in `pipeline/profiling/`; they open the game on localhost:8000 (`serve.py`, `adb reverse tcp:8000 tcp:8000`): `phone.py` (open a URL / run JS in the game's tab
  over the Firefox debugger socket), `trace_phone.py` (perfetto: GPU busy time and clock, CPU per
  thread), `ablate.py` (load with parts switched off), `wallcuts.py` (cut sections out of the
  wall shader live), `gecko.py` (JS profile), `spotloads.py` (four spots, 30 fps lock on/off),
  `lookdiff.py` (before/after pictures). Run with `uv run --with perfetto`.
- Method: frame times with readback are useless (the GPU changes clock mid-test). Use GPU
  busy x clock from kgsl trace events, and `RATIO=3` to saturate the GPU when comparing
  shaders. Fix Settings > Resolution first: Auto changes it under you.
- v57 at 2x on Green Street: 57 fps, GPU 99% busy. Savings when removed: walls' shader 31%,
  shadow lookups 26%, 1.5x resolution 30%, ground shading 14%, HUD 11%; sky, draw order, trees,
  people, cars, labels 0-2%. At RATIO=3 walls were 17 of 30 ms. The browser alone: 13-36%.
- The wall shader is costly all over (no single hot spot); half precision and skipping small
  blocks changed nothing, but skipping the whole shader by a branch works.
- Done: 4-tap shadows on phones instead of three's 17 (v58); per-wall constants in the vertex
  shader; rider meshes merged; HUD text set only on change; `scene.matrixAutoUpdate = false` and
  out-of-range objects taken out of `scene.children` (v59: an auto-updating scene forced 2800
  matrix updates a frame, 2 ms); a compact wall shader on phones (`LITE` in facade.js, v60-61;
  fewer shop-window bars, square surrounds on arches).
- 30 fps lock in Settings (v62), default on for phones. GPU work at 2x, lock off -> on, in
  Mcycles/s: Green St 334 -> 201, Springfield 307 -> 178, Main Quad 369 -> 204, Downtown
  551 -> 299. Page CPU time fell only 3-23% (perhaps a lower CPU clock). Downtown holds 60 fps at
  2x unlocked since v61 (29 in v60).
- Not done, if more is needed: bake wall designs into textures (largest), merge the ground
  layers, avoid wall overdraw (1.1-1.4x). A custom engine would not help the GPU side.
- v65: touch steering is `touchSteer`: 3% deadzone, then power 1.7 (user picked it out of five
  curves by riding). The old 12% deadzone jumped straight to 12%, at least ~19 deg/s at 120 km/h.
  Not chosen: also turning less with speed. Keyboard steering is unchanged.
- Beckman came out broken: features used one depth, at their centre, so on a front that steps back
  they hung in the air (80 of 1075 live designs had some overhang). Kit v2 (v66) fits features to
  front sections and adds `walls` for sides/back/sections, curved gables and bays, tinted glass.
- Findings, ten buildings: sections in the prompt helped most; a numbered massing picture and a
  correction round helped some and hurt others. The photographed side was guessed wrong on some;
  asking Qwen once fixes some and breaks others (Beckman), so a change needs a head-to-head vote.
  Qwen's judge often flips when the order is swapped: ask both ways, and don't trust 1-1.
- v66: the overhang fix also applies to the old designs. Raised blocks (towers.json) take only the
  `sides`/`back` walls of a design.
- Three models, same ten buildings, one try each: stayed with qwen3.8-flash.
  qwen4-35b-a3b is 4x faster but made the worst mistakes; deepseek-v4.1 (needs
  `chat_template_kwargs: {thinking: true}`) takes 5 min per design. Each Qwen's blind votes favour
  its own designs (26:15 both ways), so model votes can't compare models. pi's model list lags
  Lumen's `/v1/models`.
- The Commons run makes three tries per building, no model judge. Sheets go to
  `/www/buildings/pick.html`; **nothing goes live until someone picks**.
- Photographed side (v67 session): Qwen's pick contradicted the camera position in 5 of 7 cases where
  it overruled the default. `photos.sides()` now limits it to sides the camera could see
  (recorded positions are up to ~12 m off), then captions, else a guess marked "side uncertain".
- v67: nine buildings made by hand (DCL, Wesley, Salem, Community United, Beckman, CRCE, Chemistry
  Annex, LCL, Library & Information Science): `pipeline/designs/handmade.py` writes
  `data/designs/handmade.json`, one list of parts per building, read by `addParts` in custom.js. The
  run leaves them alone. Next to it, `look.py` (LiDAR plan + photos), `street.py` (Mapillary around a
  building), `refs.py` (photo search) and `shoot.py` (8 views) are the tools for doing more. Guesses: DCL's glass entrance on the east (from a LiDAR gap),
  and all sides no photo shows. Comparison: `/www/buildings/byhand.html`.
- Parts are scenery unless `solid`; collisions use the map outline. Storeys over 5 m are clamped by
  the kit, so handmade.py splits them.

# 2026-12-12 - Seasons, hats, coffee, roofs (v68)

- `season.js`: Nov-Feb winter, Mar-May spring, Jun-Aug summer (same look as spring), Sep-Oct fall;
  colours and uniforms only. Hats (Dec santa, Oct witch) follow the month, not the season setting.
  Tests: `?season=winter`, `?date=2026-10-31`. Pages with `?specs=` default to summer, so that the
  grinder's renders stay comparable with photos.
- `roofs.js`: riders land on any roof they clear (`state.alt` is the absolute height, `state.roof`
  what they stand on); walls only stop whoever is below the eaves. Off limits, with endless walls
  as before: `bare` outlines (landmarks, hand-made buildings), vaults, shaped roofs, State Farm
  Center. Towers, dormers and gables on roofs don't collide. About 635 of 7000 buildings are low
  enough for a plain hop; hops now add the climb rate, so slopes help.
- `coffee.js`: 1745 cups, one per 100 m square, per rider (not synced), back after 60 s; 33.5 m light
  beam each (user's choice), dots on the minimap. Shift used to
  be an unlimited 1.25x sprint and is now only the coffee (5 s, up to 150 km/h). Rounds start
  with a coffee in hand. `parTime` was not refitted.
- Crowns over 2.5 m radius shrink, up to 25% for the largest (`CROWN_MAX`).
- Two sessions edited game.js at once: compare the live files with the copy you started from
  before saving.
- Winter adds ~10% triangles (bare crowns); not measured on a phone.

# 2026-12-12 - Five more hand-made buildings, bus shelters (v72)

- Added to `pipeline/designs/handmade.py`: Grainger, ECEB, Siebel Center for Computer Science, Siebel Center
  for Design (SCD), Stock Pavilion. Kit: `shed` roofs (one tilted slab), `louvers`, and storeys of
  material `glass`, which tint a curtain wall by the storey's colour (plain ones stay grey).
- SCD is newer than the LiDAR, so its heights are guesses from the architects' photos. ECEB follows
  the elevations on ArchDaily. Photos from those sites and the university archive are not openly
  licensed: look at them, don't publish them. Guesses: backs of Siebel CS and the Stock Pavilion's
  south side.
- Bus shelters were solid 8 m blocks (LiDAR missed them, so they had the default height).
  `pipeline/map/fix_shelters.py` marks 42 shelters (`t: 'bus'`, `o`: bearing of the open side) and 10 park
  pavilions (`t: 'open'`) in map.json from `facades_uc/osm_shelters/shelters.json`; `shelters.js`
  draws them. Rerun it after rebuilding map.json, and bump `map.json?v=`.
- A map outline of the same name inside a hand-made
  building (ECEB's porch) is hidden by `addParts`.

# 2026-12-13 - Picks, doors (v73), AGENTS.md

- `/www/buildings/pick.html` is clickable. Save its copied list to a file and run
  `pipeline/designs/pick.py FILE` (puts the numbers live; 26 so far), then
  `pipeline/map/build_towers.py`. `=hand` there also takes a building out of the run.
- v73, entrances in custom.js: Qwen mostly read doors right, but the kit lost them behind stone
  panels or towers, under raised ground, or beside their porch. Doors now come to the front, stand
  on the ground, and porches and surrounds centre on them. New in a design: `entrance.steps` and
  `entrance.surround`. A step of under 1.2 m in the front no longer cuts features.
- `TOLD` in photos.py: the photographed side where the user has said it.
- v74: 29 more hand-made buildings, by a subagent (43 in all). Farm House's
  Commons photo shows Mumford House; #716 is the fraternity. iHotel's east wing is newer than the LiDAR.
- v75: designs in live.json may be `{parts: [...]}` like the hand-made ones; `handmade.json.gz` (43 kB)
  is what browsers load, written by handmade.py. v76-77: coffee button says BOOST, above HOP.
- Qwen with parts (`pipeline/designs/parts.py`, `prompts/parts.md`): it gets a LiDAR plan turned
  so that the photo side is at the bottom, a height table and up to 3 more photos; then a draft and two
  corrections, each with renders and a list of height differences. Drafts beat the one-block designs
  by far. Corrections bring heights closer (3.6 -> 1.7 m, 3.8 -> 1.6 m) but sometimes break things
  (Beckman round 2, Grainger round 3), so all three are offered as tries 1-3. They can ramble to the token limit:
  the prompt asks for quick decisions. Results: top of `/www/buildings/kit.html`.
- The design run uses this from about the 92nd building on; earlier sheets are one-block designs.

# 2026-12-13 - Git and one home for the source (v78)

- All source is in this folder, under git; the user commits and handles the remotes. New layout:
  `js/`, `data/`, `pipeline/` (`map/`, `designs/`, `facades/`, `profiling/`). The sections above
  use the new paths; older chats use the old ones (`tools/`, `grind/`, `kit/`).
- Removed: the single-file offline bundle (`serve.py` stays, for local play and tests), the
  Haiku/Qwen pilot designs and report, `sim-dev`, all `live_backup_*`. Everything as it was before:
  `/large/resources/chambana_backup_2026-12-13/` (two archives; can go once nobody misses anything).
- The scripts serve the game themselves on localhost (`game.py`) and hand trial designs to the page
  directly, so nothing temporary is written here and no address is needed. `SIM=/other/checkout` makes
  them use another copy of the game, e.g. a git worktree for trying kit changes. The model's address
  is in `~/.config/chambana/lumen_url`.
- Python for the design scripts: `/large/resources/facades_uc/env/bin/python`. The run:
  `pipeline/designs/run.py --start` (unit `chambana-designs`, log `facades_uc/designs/run.log`).
  State, tries and picks are in `/large/resources/facades_uc/designs/`.
- Pages moved to `/www/buildings/` (pick, byhand, progress, kit).

# 2026-12-13 - Collisions follow what is drawn (v79)

- Was: hand-made buildings and landmarks collided as their map outline, endlessly high (the stadium
  was one closed block). Now each part collides as drawn, and landmark models, vaults and shaped
  roofs by their triangles (`solids.js`). `bare` outlines only count for names, trees and stops.
  This replaces "off limits" and "parts are scenery unless `solid`" above; most of their roofs can
  be ridden on. Features (porch columns, gables, spires) still don't collide.
- So landmark models must meet the ground and have faces wound outwards: the stadium's field and
  stands floated ~2.5 m above the bowl, and its south seats faced down, unseen. Both fixed.
- A small step right in front of a slope stops riders (the body check starts 0.42 m up): make
  slopes start flush.
- Stadium: ride in at the north corners. The upper stands are behind 8-10 m walls.
- Headstones block to their own height (a hop clears all but the obelisks); bridge parapets to 1.05 m.
- Riding tests without real time: `?debug=1` has `__dbg.step(dt)`, `state`, `keys`. Cost of a step is
  unchanged within noise (~2 us, desktop); not measured on a phone.

# 2026-12-13 - Stadium video board (v80)

- `js/screen.js` plays a clip on the flat windowed wall above the south seats of Memorial Stadium while a rider is on
  the field. That wall is map building #5193, which OSM names `Scoreboard`: a 38 x 3.7 m outline, 28
  m high, which the grinder draws as a generic curtain wall, so what the building is for was in the
  data all along and only not understood; `BOARD` in landmarks.js holds its north edge rather than
  looking the building up at run time. The address and the names it tries are at the top of that file; the host is outside this
  project, and WebGL may only draw pixels its owner hands over with `Access-Control-Allow-Origin`,
  which it now sends (`*`, added the same day; earlier it sent none, then one hard-coded site). It
  still sends no `Content-Type`: browsers sniff the container and the clip played anyway. Where the
  host refuses, the board stays dark and one console warning says why.
- Nothing is fetched until a rider is within 260 m of the field. The clip loops, and
  pauses with the tab or when the rider leaves; only then does the quad draw, so off the field the
  cost is two compares a frame.
- Sound: one loudspeaker on the wall, its volume thinning from full at 45 m to nothing at 165 m. It
  stays muted until the game's own audio is awake, which is the same signal the bells use that the
  rider has touched a key, because a browser will not let sound out before that.
- The picture fills the wall, stretched: 37.3 x 18.2 m against a clip's usual 16:9, since the wall
  is far wider than any clip and showing all of one meant a small square in the middle. It stops
  8.7 m above the wall's foot, where the seats in front reach up: a lower picture hides behind them.
  The first try put it on the north-end panel, whose dark wall is not a billboard.
- The clip so far is 622 kB, 384x216, AV1 in WebM with opus sound, and its header carries no length: `loop` cannot
  restart a clip of unknown length, so an `ended` handler rewinds it by hand. AV1 WebM is also what
  leaves Safari on older iPhones unable to play it, which is why the names are tried in turn.
- `?board=0` turns the board off for A/B tests; `?debug=1` reaches it as `__dbg.screen()`.

# 2026-12-15 - Idle riders (v81)

- Bug: a rider idling in a round held the lobby up to 12 min (`LONGEST`): a background tab runs no
  frames, so its order timers stood still, while its 4 s status kept it alive as `race`.
- Now a round ends at a time every client computes from its orders (`roundTime`: countdown, each
  leg's 2x par from stop to stop, 30 s slack; ~3-10 min). Others stop counting a racer 5 s after
  that; the racer's own `race.tick` (a timer, so it runs in background tabs) marks the rest late.
  Riders who started from elsewhere than ECEB after a late order can be cut off by the slack.
  Older clients still use 12 min.
- After 10 min without input (keys, pointer, wheel; mouse movement counts) a rider leaves the
  multiplayer world (`stopMultiplayer`: Trystero `leave`, relay closed) and rejoins on the next
  input. A round they were in is finished as late first.
- Tests: Playwright's `page.clock.install()` + `fast_forward('11:00')` on one tab fakes the idle
  time; two tabs meet with `?offline=1&room=...`.

## TODO

- Redo the older one-block sheets that nobody has picked from with parts (finished before about
  01:22 UTC on 2026-12-13). Delete their lines in `facades_uc/designs/tries.jsonl` and start the run.
- Discuss splitting `game.js` (3300 lines). Suggested order, one piece at a time with a check of the
  game after each: (1) traffic, cars and pedestrians (~550 lines, the most self-contained); (2)
  minimap and HUD; (3) menus, settings and sound; (4) city building: buildings, roads, trees (the
  largest and most tangled). Riding physics, camera and main loop stay. The pieces share many
  variables, so each needs a clear way to reach what it uses. No speed gain, only easier to work on.
