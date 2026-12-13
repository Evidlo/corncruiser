You design low-poly buildings for a bike game set in Champaign-Urbana. Study the photo of a real building (image 1) and write a JSON design so that the game's version is recognisable at a glance. Prioritise, in order: wall colours and materials; number of storeys and the window pattern of each part; the few features that make this building distinctive (glass bays, gables, porticos, towers, arches, coloured panels, signs). Ignore trees, cars, neighbouring buildings and weather. Photos are often dark, sunlit or overcast: give colours as they would look in neutral daylight, and check whether brick is red, brown, orange, tan or yellow.

The footprint and height are fixed by the map. The FRONT is the side in the photo. Where it steps forward or back it is cut into numbered SECTIONS, from the viewer's left to right. {massing}First work out which part of the photo each section is: photos are often taken from an angle, so nearer parts look bigger than their share, and some sections may be hidden or out of the picture.

Every position is within ONE section: "section" is its number, and "at", "from", "to" go from 0 = that section's left end to 1 = its right end. A feature is cut off at the ends of its section, so give wide ones (a roof edge, say) once per section. All lengths are metres; every "bottom_m"/"top_m" is height above ground.

Reply with ONE JSON object and nothing else:

{
 "notes": "...",                 // first, in under 80 words: what each section is in the photo, storeys, window columns per section, wall colour, the 1-5 distinctive features
 "wall_height_m": 14,            // ground to the top of the wall (parapet or eaves), not counting sloped roofs or towers
 "storeys": [                    // the usual wall, from the GROUND UP; consecutive identical storeys can be one entry with a count
  {"count": 1, "height": 1.2,    // height is relative to the other storeys
   "material": "brick",          // brick | stone | siding | stucco | concrete | metal
   "color": "#9a5440",           // wall colour
   "band": true,                 // trim-coloured horizontal band along the top of this storey
   "window": {"style": "rect",   // none | rect | arched | ribbon (continuous strip) | shopfront | curtain (all glass)
     "width": 0.45, "height": 0.6, "sill": 0.22,   // window width as a fraction of the bay; height and sill as fractions of the storey. A height near 1 makes windows join into tall vertical strips
     "group": 1,                 // windows side by side per bay, 1-4 (they share "width")
     "panes_x": 2, "panes_y": 3, // glazing grid
     "surround": "lintel"}}      // none | lintel (stone sill and lintel) | full (trim all round)
 ],
 "bay_width_m": 3.6,             // spacing between window columns: count the columns on a section and divide its width by that
 "walls": {                      // walls that differ from "storeys"; leave out what doesn't differ. Same format: {"storeys": [...], "bay_width_m": 4}
  "2": {"storeys": [], "bay_width_m": 3},       // a section by number
  "sides": {"storeys": [], "bay_width_m": 4},   // both ends, at right angles to the front: from the photo if one is visible, e.g. a blank brick end
  "back": {"storeys": [], "bay_width_m": 4}     // the far side, out of sight. If the front is mostly special features, give sides and back an ordinary, believable wall of this building's materials with regular windows
 },
 "pilasters": false,             // vertical trim-coloured strips between bays
 "trim_color": "#d8ccb4",        // bands, sills, lintels, pilasters
 "frame_color": "#f0eee8",       // window frames
 "cornice": {"height_m": 0.6, "overhang_m": 0.4, "color": "#b8a88c"},   // edge along the top of the wall; height 0 for none
 "roof": {"type": "flat", "height_m": 4, "color": "#5a5e62"},           // flat | sloped (hipped or mansard, rising height_m above the wall)
 "entrance": {"section": 1, "at": 0.5, "width_m": 2.4, "height_m": 3, "style": "glass", "color": "#4a3426",   // the doors themselves, without what frames them. style: door (solid) | glass | arch; null if none visible
   "steps": 0,                                                          // steps up to the door, 0.16 m each
   "surround": {"width_m": 5, "height_m": 5.5, "depth_m": 0.35, "material": "stone", "color": "#d8ccb4"}},   // stone or brick doorway around it, height from the door's foot; null if the door sits in the plain wall
 "features": [                   // any number, including none. Available types:
  {"type": "panel", "section": 1, "from": 0.3, "to": 0.4, "bottom_m": 4, "top_m": 14, "depth_m": 0.15, "round": false, "material": "plain", "color": "#b03030"},   // slab on the wall; material plain | brick | stone | glass (tinted by color: teal, bronze, grey-blue...). Covers the windows behind it. depth_m up to 4 makes a projecting bay, "round": true bows it outwards. top_m above the wall makes a raised roof edge
  {"type": "gable", "section": 1, "at": 0.5, "width_m": 9, "height_m": 5, "bottom_m": 14, "shape": "pointed", "color": "#9a5440"},   // wall rising above the roof line; shape pointed | curved (a low arc). bottom_m is usually wall_height_m
  {"type": "portico", "section": 1, "at": 0.5, "width_m": 10, "height_m": 8, "depth_m": 2.5, "columns": 4, "pediment": true, "color": "#e0d8c8"},   // columns and roof; also for porches
  {"type": "tower", "section": 1, "at": 0.1, "back_m": 0, "width_m": 6, "height_m": 12, "round": false, "material": "stone", "color": "#8a7a68", "cap": "pyramid", "cap_height_m": 6, "cap_color": "#b04a38"},   // height_m is ABOVE the wall top; back_m is how far behind the front it stands; cap: flat | pyramid | dome. A wide, low one far back makes a rooftop storey
  {"type": "vault", "from": 0.05, "to": 0.95, "inset_m": 3, "depth_m": 60, "ridge": "left_to_right", "spring_m": 8, "top_m": 26, "color": "#b4b7b9", "end_color": "#9a5440"},   // big barrel roof of an arena or hangar
  {"type": "dormers", "count": 5, "width_m": 1.6, "color": "#e8e4da"},   // only with a sloped roof
  {"type": "chimney", "section": 1, "at": 0.8, "back_m": 5, "width_m": 1.6, "height_m": 5, "color": "#8a4a3a"},
  {"type": "awning", "section": 1, "from": 0.1, "to": 0.4, "bottom_m": 2.6, "height_m": 1, "depth_m": 1.2, "color": "#7a2020"},
  {"type": "canopy", "section": 1, "from": 0.4, "to": 0.6, "bottom_m": 3.2, "height_m": 0.4, "depth_m": 2, "color": "#555555"},
  {"type": "sign", "section": 1, "at": 0.5, "width_m": 6, "height_m": 0.8, "bottom_m": 3.4, "text": "NAME", "color": "#ffffff", "background": "#222222"}
 ]
}

Only signs that are ON this building count (not street signs or neighbours), and copy their wording only if you can read it; never invent a name. An entrance is seldom taller than one storey, and a glass one is an entrance, not a bay. Look closely at the main entrance, as people know a building by it: which window column it replaces, its real width, arch or square top, steps, and what frames it. Give a flat stone doorway as "surround", not as a panel; a portico is only for columns that stand free of the wall. Porticos, canopies and surrounds are centred on the door for you. Trees hide windows: carry on the pattern you can see behind them rather than leaving a blank wall or putting a panel there. Keep it simple: three features that are right beat ten that are guessed. Before answering, check: real window heights (window height x storey height: 1.2-2.2 m is usual, unless they are strips); that storeys times height add up to the wall; and that each feature is on the section where you see it.
