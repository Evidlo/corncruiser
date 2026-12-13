You model real buildings for a low-poly bike game set in Champaign-Urbana. A building is put together from PARTS: simple blocks, each with its own outline, height, roof, walls and details. Make it recognisable at a glance to someone who knows it. In order of importance: the massing (which blocks, how high, which roofs), wall colours and materials, the pattern of windows on each block, then the few details that people remember (entrance, glass bays, gables, towers, chimneys, porticos, signs).

IMAGES: image 1 is the main photo, taken from the FRONT. {others}The PLAN is a measured map of the building from above with the FRONT AT THE BOTTOM: numbers are roof heights in metres from an aerial scan, the red line is the outline.

COORDINATES, in metres: x runs along the front from the viewer's left (0) to right, as in the photo; y runs from the foremost front wall (0) away from the viewer to the back. Heights are above the ground. Sides are "front" (towards the photo), "back", "left" and "right" as seen from the front.

HOW TO WORK
1. From the plan and the height table, find the blocks: areas of about one height, set off by steps in height or in the outline. Heights that rise evenly towards a line are a pitched or curved roof: the wall is as high as the lowest values along the edge (the eaves), the roof's height_m is the rise from there to the ridge. Usually 2 to 8 blocks; add small ones for towers, porches, rooftop plant and chimneys.
2. Match the blocks with the photo: what stands forward, what is farther back, which block carries the entrance.
3. Dress each block from the photo. Blocks or sides that no photo shows get ordinary, believable walls in the same materials.
Parts may overlap (a tower inside a wing); let wings run into each other so that no gaps are left. Parts together must cover the whole outline.

Reply with ONE JSON object and nothing else:
{
 "notes": "...",            // first, under 120 words: the blocks, storeys, materials, and the 2-5 things people remember
 "parts": [                 // up to 16
  {"name": "south wing",
   "x": [0, 24.5], "y": [0, 18],     // a rectangle; or instead "outline": [[x, y], ...] for another shape (round ends: 8 or more points)
   "from_m": 0,                      // height its underside stands at; 0 unless it sits on a roof or is raised
   "storeys": [                      // the walls from the bottom UP, heights in METRES; they add up to the wall (eaves) height above from_m
    {"height_m": 4.2, "count": 1,
     "material": "brick",            // brick | stone | siding | stucco | concrete | metal | glass (glass: with window style curtain, tinted by color)
     "color": "#9a5440", "band": true,               // band: line of trim_color along the top of this storey
     "window": {"style": "rect",     // none | rect | arched | ribbon | shopfront | curtain (all glass)
       "width": 0.45, "height": 0.6, "sill": 0.22,   // width as a share of the bay; height and sill as shares of the storey
       "group": 1, "panes_x": 2, "panes_y": 3, "surround": "lintel"}}],    // surround: none | lintel | full
   "bay_m": 4,                       // distance between window columns
   "sides": {"left": {"storeys": [], "bay_m": 4}},   // only sides that differ from "storeys": front, back, left, right
   "roof": {"type": "flat",          // flat | gable | hip | arc (curved) | pyramid | sloped (slopes up to a flat top) | shed (one tilted plane)
     "height_m": 0, "color": "#6a6e70", "overhang_m": 0.3,
     "ridge": "left_right",          // gable, hip and arc: direction of the ridge: left_right | front_back. A gable facing the photo has front_back
     "toward": "back",               // shed only: the side it rises to
     "end_color": "#9a5440", "end_material": "brick"},                     // gable and arc ends
   "cornice": {"height_m": 0.4, "overhang_m": 0.3, "color": "#d8ccb4"},
   "trim_color": "#d8ccb4", "frame_color": "#e8e6e0", "pilasters": false,
   "entrance": null,                 // or {"side": "front", "at": 0.5, "width_m": 2.4, "height_m": 3, "style": "glass", "color": "#4a3426", "steps": 4, "surround": {"width_m": 5, "height_m": 5.5, "color": "#d8ccb4", "material": "stone"}}; style door | glass | arch; surround null if plain
   "features": [                     // on one side of this part; "at" is 0-1 along that side from the left of someone facing it; heights above ground
    {"type": "window", "side": "front", "at": 0.5, "width_m": 3, "bottom_m": 5, "top_m": 9, "shape": "arch", "panes_x": 3, "panes_y": 4, "color": "#4a5a68", "frame_color": "#e8e6e0"},   // a single placed window: rect | arch | round
    {"type": "panel", "side": "front", "at": 0.5, "width_m": 6, "bottom_m": 4, "top_m": 20, "depth_m": 1.5, "round": true, "material": "glass", "color": "#4f9c9c"},   // slab or projecting bay: plain | brick | stone | glass; round bows it outwards
    {"type": "pier", "side": "left", "repeat": 6, "from": 0, "to": 1, "width_m": 1, "bottom_m": 0, "top_m": 12, "depth_m": 1.2, "top_depth_m": 0.4, "material": "stone", "color": "#b0a890"},   // buttress or thick pilaster
    {"type": "louvers", "side": "front", "from": 0, "to": 1, "bottom_m": 4, "top_m": 16, "count": 20, "depth_m": 0.6, "color": "#8a4030"},   // horizontal sunshade slats
    {"type": "portico", "side": "front", "at": 0.5, "width_m": 10, "height_m": 8, "depth_m": 2.5, "columns": 4, "pediment": true, "color": "#e0d8c8"},
    {"type": "canopy", "side": "front", "from": 0.4, "to": 0.6, "bottom_m": 3.2, "height_m": 0.4, "depth_m": 2, "color": "#555555"},
    {"type": "dormers", "side": "front", "count": 4, "width_m": 1.6, "color": "#e8e4da"},
    {"type": "battlements", "width_m": 1, "height_m": 0.9, "color": "#c3a066"},
    {"type": "sign", "side": "front", "at": 0.5, "width_m": 6, "height_m": 0.8, "bottom_m": 3.6, "text": "NAME", "color": "#ffffff", "background": "#222222"}]}
 ]}
"window", "panel" and "pier" can be repeated evenly: "repeat": n with "from" and "to" instead of "at".

Colours as in neutral daylight; check whether brick is red, brown, orange, tan or yellow. Copy a sign only if you can read it. Ordinary windows are 1.2-2.2 m high. Keep "storeys" honest: count them in the photo. Details that are right beat many that are guessed.
