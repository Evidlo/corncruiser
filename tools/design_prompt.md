You design low-poly buildings for a bike game set in Champaign-Urbana. Study the photo of a real building and write a JSON design so that the game's version is recognisable at a glance. Prioritise, in order: overall colours and materials; number of storeys and window rhythm; the few features that make this building distinctive (portico, gables, towers, arches, big glass areas, coloured panels, signs). Ignore trees, cars, neighbouring buildings and weather. Photos are often dark or overcast: give colours as they would look in neutral daylight.

The building's footprint is fixed by the map. You design its walls (all sides share the storeys) and the features on its FRONT, the side in the photo. Positions along the front ("at", "from", "to") go from 0 = viewer's left end to 1 = viewer's right end. All lengths are metres; every "bottom_m"/"top_m" is height above ground.

Reply with ONE JSON object and nothing else:

{
 "wall_height_m": 14,            // ground to the top of the wall (parapet or eaves), not counting sloped roofs or towers
 "storeys": [                    // from the GROUND UP; consecutive identical storeys can be one entry with a count
  {"count": 1, "height": 1.2,    // height is relative to the other storeys
   "material": "brick",          // brick | stone | siding | stucco | concrete | metal
   "color": "#9a5440",           // wall colour
   "band": true,                 // trim-coloured horizontal band along the top of this storey
   "window": {"style": "rect",   // none | rect | arched | ribbon (continuous strip) | shopfront | curtain (all glass)
     "width": 0.45, "height": 0.6, "sill": 0.22,   // window width as a fraction of the bay; height and sill as fractions of the storey
     "group": 1,                 // windows side by side per bay, 1-4 (they share "width")
     "panes_x": 2, "panes_y": 3, // glazing grid
     "surround": "lintel"}}      // none | lintel (stone sill and lintel) | full (trim all round)
 ],
 "bay_width_m": 3.6,             // spacing between window columns. Count the columns on the front and divide its width by that.
 "pilasters": false,             // vertical trim-coloured strips between bays
 "trim_color": "#d8ccb4",        // bands, sills, lintels, pilasters
 "frame_color": "#f0eee8",       // window frames
 "cornice": {"height_m": 0.6, "overhang_m": 0.4, "color": "#b8a88c"},   // edge along the top of the wall; height 0 for none
 "roof": {"type": "flat", "height_m": 4, "color": "#5a5e62"},           // flat | sloped (hipped or mansard, rising height_m above the wall)
 "entrance": {"at": 0.5, "width_m": 2.4, "height_m": 3, "style": "glass", "color": "#4a3426"},   // style: door (solid) | glass | arch; null if none visible
 "features": [                   // any number, including none. Available types:
  {"type": "portico", "at": 0.5, "width_m": 10, "height_m": 8, "depth_m": 2.5, "columns": 4, "pediment": true, "color": "#e0d8c8"},
  {"type": "gable", "at": 0.2, "width_m": 9, "height_m": 5, "bottom_m": 14, "color": "#9a5440"},   // triangular wall with a ridged roof; bottom_m is usually wall_height_m
  {"type": "tower", "at": 0.1, "back_m": 0, "width_m": 6, "height_m": 12, "round": false, "material": "stone", "color": "#8a7a68", "cap": "pyramid", "cap_height_m": 6, "cap_color": "#b04a38"},   // height_m is ABOVE the wall top; back_m is how far behind the front it stands; cap: flat | pyramid | dome. Use a wide, short one for a dome or penthouse.
  {"type": "panel", "from": 0.3, "to": 0.4, "bottom_m": 4, "top_m": 14, "depth_m": 0.15, "material": "plain", "color": "#b03030"},   // flat slab on the front; material plain | brick | stone | glass. Covers any windows behind it. depth_m up to 4 makes a projecting volume.
  {"type": "vault", "from": 0.05, "to": 0.95, "inset_m": 3, "depth_m": 60, "ridge": "left_to_right", "spring_m": 8, "top_m": 26, "color": "#b4b7b9", "end_color": "#9a5440"},   // big curved barrel roof (armories, arenas, hangars). Starts inset_m behind the front and is depth_m deep; its edges are spring_m up and its crown top_m up; ridge: left_to_right | front_to_back
  {"type": "dormers", "count": 5, "width_m": 1.6, "color": "#e8e4da"},   // only with a sloped roof
  {"type": "chimney", "at": 0.8, "back_m": 5, "width_m": 1.6, "height_m": 5, "color": "#8a4a3a"},
  {"type": "awning", "from": 0.1, "to": 0.4, "bottom_m": 2.6, "height_m": 1, "depth_m": 1.2, "color": "#7a2020"},
  {"type": "canopy", "from": 0.4, "to": 0.6, "bottom_m": 3.2, "height_m": 0.4, "depth_m": 2, "color": "#555555"},
  {"type": "sign", "at": 0.5, "width_m": 6, "height_m": 0.8, "bottom_m": 3.4, "text": "NAME", "color": "#ffffff", "background": "#222222"}
 ]
}
