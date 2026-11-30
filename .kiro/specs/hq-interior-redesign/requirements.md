# Requirements Document

## Introduction

This feature redesigns the inside of the HQ tower (`web/src/office/interior/`): the lobby (level 0), the office floors (1 to 25), the Amenity floor (26) and the CEO office (27). It answers this feedback from the user:

> "I really don't like the interior that much. Like the walls or floor or ceiling, it's all very basic and not that good appealing. Also, the lighting is kind of weird. Also, when the lift placement in the center is like a bad design, put it in like aside, not in the middle, like a center of one edge, not a corner also, and the CEO office is like very minimal, very bare, no textures, no like proper furniture and all. You can go ahead and download and put those things in there. And I noticed in like patio or some floor there are these walls like cabins. Don't put the solid walls, use glass walls if you want to ever put those."

Five changes:

1. **Lift core on the back edge.** The Core moves from the centre of the plate to the centre of the back face (the face opposite the lobby doorway), on every floor, with its doors facing into the floor.
2. **Glass partitions.** Every interior partition is a framed glass wall; no solid partition walls remain.
3. **A richer shell.** Wall finishes, zoned floor finishes, a designed ceiling with linear lights, columns and window reveals.
4. **Natural lighting.** Balanced ambient and environment light, warm emissive fixtures, soft daylight from the glass, without many real-time lights.
5. **An executive CEO suite.** Real furniture, textures, decor, lamps and plants, from CC0 or CC-BY sources.

Related specs: `hq-interior-lobby-lift-floors` (the First_Spec), `hq-ceo-office-dollhouse-amenity` (the Second_Spec) and `office-performance-and-feel` (the Perf_Spec). This spec amends the Core position, the lift numbers and the special floor layouts of the first two. The Perf_Spec's Group D interior tasks (16, 19, 23) are built on top of the layouts of this spec.

### Decisions made on the user's behalf

- **Which edge.** The back face (-z). It is straight ahead of anyone walking in through the lobby doorway, so the lift is the first thing they see, and the doors face the doorway (+z).
- **One shaft per plate.** The three plates have different back faces (z = -16.9, -13.5 and -10.1 at the wall line). The Core sits against the back face of each plate, so it is at the centre of an edge on every floor. During a Ride the doors are closed while the floor is swapped, so the player is moved to the new cabin unseen. (Level 26, now the Game Room, sits on Plate_0, so no floor uses Plate_1.)
- **The CEO Big_Window moves to the front face.** The back face of Plate_2 now holds the Core. The CEO sits with the front glass (the plaza and the city) behind, facing the lift.
- **Office floors keep their module code.** The seven outer cells keep the module generator of the First_Spec; the back cell becomes the lift lobby, and the freed centre becomes a seeded Commons module.

## Glossary

- **Core**: The solid block that holds the lift shaft and cabin, 8.0 m wide (x) by 4.4 m deep (z), against the back face of the plate.
- **Lift_Frame**: The Core, cabin, door line, Lift_Lobby, ride stand point, cabin zone and lift aisle of one plate, from `liftFrame(level)`.
- **Back_Line**: The z of a plate's back face at the wall line: `-(plate.half - WALL_INSET)`.
- **Commons**: The seeded module in the centre square of an office floor (the area the old Core used).
- **Glass_Partition**: An interior wall drawn as a pane of glass with slim aluminium mullions, a head rail and a base shoe.
- **Shell_Finish**: The wall, floor and ceiling surfaces of a floor: plaster, wood and acoustic panels, skirting, carpet tiles, wood, terrazzo, acoustic ceiling tiles, wood slats, columns and window reveals.
- **Big_Window**: The front face of the CEO office, with no posts inside the span and no sill.
- **CEO_Suite**: The CEO office (level 27).

## Requirements

### Requirement 1: Lift core on the back edge

**User Story:** As a user, I want the lift at the centre of one edge of the floor, so that the floor reads as one open space and the lift is easy to find.

#### Acceptance Criteria

1. THE Core SHALL be centred on x = 0 with its back face on the Back_Line of the plate of the level, on every level from 0 to 27.
2. THE Core SHALL be 8.0 m wide and 4.4 m deep, and its lift doors SHALL face +z (into the floor).
3. THE Lift_Frame of a level SHALL place the cabin (3.0 m by 3.0 m), the cabin front, the Lift_Lobby, the ride stand point and the cabin zone at the same offsets from the Back_Line on every plate.
4. WHEN a Ride swaps the floor, THE Interior SHALL place the Player_Character at the ride stand point of the destination level's Lift_Frame.
5. THE interior walkability, the camera ray test, the reachability checks, the tablet zone, the Dollhouse and the floor validators SHALL use the Lift_Frame of the level.
6. THE Lift_Lobby SHALL be walkable and reachable from the cabin on every level and seed.

### Requirement 2: Floor plans around the new Core

**User Story:** As a user, I want every floor laid out around the new lift position, so that nothing overlaps the lift and every place can be reached.

#### Acceptance Criteria

1. THE lobby SHALL show the lift straight ahead of the doorway under the lit wordmark, with the reception, a waiting lounge, the directory, reading lounges and a coffee point, and a clear walkway from the doorway to the lift.
2. THE office floor generator SHALL keep its seven outer cells and module rules, use the back cell as the lift lobby with a clear 3.2 m aisle from the doors to the ring corridor, and fill the centre square with a seeded Commons module.
3. FOR ALL seeds and office levels, THE layout SHALL keep exactly one kitchen, at least one meeting room, two desk pods of four and 8 desks (`DESKS_PER_FLOOR`), all reachable from the lift.
4. (Removed: level 26 is now the open-plan Game Room of game-room-floor, with no meeting rooms or partitions) THE Amenity floor SHALL keep its cafeteria (3 tables, 12 chairs), two meeting rooms (each with a table, 4 or more chairs and a doorway of 1.4 m or more) and its game room, laid out around the new Core.
5. THE layouts of levels 0, 26 and 27 SHALL stay deterministic and independent of the seed.
6. THE `layoutFor(level, seed).walkable.blockers` list SHALL keep the shape `{ rect, height, kind, partition?, glass?, angle? }`, with `height` equal to the height of the thing it blocks.

### Requirement 3: Glass partitions

**User Story:** As a user, I want rooms divided by glass, so that the floor stays open and bright.

#### Acceptance Criteria

1. THE layouts SHALL contain no solid partition wall: every blocker with `partition` SHALL also have `glass`.
2. THE Glass_Partition SHALL be drawn with slim aluminium mullions at most 1.5 m apart, a head rail, a base shoe and a band of frosted manifestation at eye height.
3. THE glass material SHALL be a standard material with environment reflections, transparent and without a transmission pass.
4. WHILE the Dollhouse is active, THE Glass_Partitions SHALL stay below the Cut_Plane and render without sorting errors against the floor and the furniture.
5. THE focus booths SHALL be glass-fronted. *(Superseded by Requirement 8.1: the glass booths read as washrooms.)*

### Requirement 4: Richer shell

**User Story:** As a user, I want the walls, floors and ceilings to look like a premium office, so that the building feels finished.

#### Acceptance Criteria

1. THE Core faces SHALL carry a wood slat feature panel around the lift portal, plaster elsewhere, a skirting and a metal portal frame around the doors.
2. THE office floors SHALL lay light oak in work zones, smoked oak in social zones (lounge, library, Commons, arrival) and polished concrete in the kitchens; the lobby SHALL lay Carrara stone with a terrazzo walkway and light oak under its lounges; the CEO_Suite smoked oak herringbone. (Removed: the Amenity floor's terrazzo and wood; the Game Room has its own dark finishes.)
3. THE ceiling SHALL be an acoustic tile ceiling with linear light fixtures, a perimeter soffit along the glass and a wood slat feature over the arrival and the Commons.
4. THE shell SHALL add columns at the facade corners and window reveals (a sill band and a head band) along the glass. (Not built: the head band; only the sill band is drawn.)
5. (Removed: the Themes were removed; seasonal dressing now covers the CEO office only, in `interior/seasons/`) THE Shell_Finish SHALL exist in both Themes.

### Requirement 5: Natural lighting

**User Story:** As a user, I want the interior lit like a real office, so that nothing looks olive, flat or washed out.

#### Acceptance Criteria

1. WHILE Interior_Active, THE interior lighting SHALL give the ceiling a neutral or warm tint, never the green of the outdoor ground bounce.
2. THE interior surfaces of the shell SHALL receive the interior environment map.
3. THE light fixtures SHALL be warm emissive surfaces.
4. THE interior SHALL add at most two real-time lights to the scene and SHALL change neither the light count nor any shader when the player walks in or out.
5. WHILE Interior_Active, THE interior SHALL draw a soft daylight gradient on the floor near the glass and baked contact shade under furniture and along walls.

### Requirement 6: Executive CEO_Suite

**User Story:** As the CEO, I want an office that looks like an executive suite, so that it feels like the top of the company.

#### Acceptance Criteria

1. THE CEO_Suite SHALL hold an arrival zone (assistant desk, waiting bench, plants), an executive desk area (desk, executive chair, two guest chairs, desk lamp, decor) with a library wall behind it, a lounge (two sofas, lounge chair, large rug, coffee table, side tables, floor lamps) facing the Wall_Screen, a glass-walled meeting room, a coffee bar with stools, bookshelves and credenzas with decor, plants and art, with every zone anchored by a rug or a divider.
2. THE CEO_Suite furniture SHALL use textured models from Poly Haven (CC0), ambientCG (CC0) or Sketchfab (CC-BY, credited).
3. WHEN a model or texture is added, THE `web/public/models/interior/CREDITS.md` file SHALL name its source and licence.
4. THE added model files SHALL use meshopt geometry and WebP textures of at most 1024 px, except a hero piece of at most 2048 px.
5. THE CEO_Suite SHALL keep the Big_Window on the front face with at least 6.0 m between its end posts.

### Requirement 7: Cost

**User Story:** As a user, I want the nicer interior to run as smoothly as before.

#### Acceptance Criteria

1. WHILE inside, THE Interior SHALL keep its own triangles (furniture, shell, decor and agents) under 3.5 million on every floor, and THE shell SHALL add at most 15 draw calls to a floor.
2. THE shell SHALL draw each finish of a floor as one merged or instanced mesh.
3. THE `pnpm typecheck` and `pnpm test` commands SHALL exit with code 0.

### Requirement 8: Furniture that reads as furniture

**User Story:** As a user walking the floors, I want every piece to look like real office furniture, sit cleanly in its place and leave room to walk, so that nothing looks like a washroom, a placeholder or a pile.

#### Acceptance Criteria

1. THE focus booths SHALL be two-seat booth sofas (a high upholstered back and side wings, no roof, nothing in front, no glass), set in pairs facing each other across a coffee table as meeting nooks; each booth's two seats SHALL be seats that agents can use.
2. WHEN a piece hangs on a wall (the clock, framed art), THE piece SHALL hang from its back face on the surface in front of it (on the oak slats of the Core flanks, not the plaster behind them), so no part of it is sunk into the wall.
3. (Removed: replaced by the Game Room of game-room-floor, which has arcade cabinets again) THE Amenity floor game room SHALL hold a regulation table-tennis table (2.74 x 1.525 m, its top at 0.76 m, with net and lines) with run-off at both ends and seats to watch from on its long sides, and no arcade cabinets.
4. THE CEO_Suite library corners either side of the Core SHALL each hold their bookcases and one reading chair with a side table, with at least 1 m of clear floor between the chair and the shelves, and no credenza wedged between the bookcases and the glass.
