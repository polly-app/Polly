# Design Document

## Overview

The redesign touches three layers of `web/src/office/interior/`:

- **Pure data** (`dimensions.ts`, `liftFrame.ts`, `shell.ts`, `layout.ts`, `lobby.ts`, `specialLayout.ts`, `furniture.ts`, `decorLayout.ts`, `dressing.ts` (Removed: deleted with the Themes)): where the Core is, what each floor holds, what blocks the body and the camera.
- **Shell drawing** (`FloorShell.tsx`, `shellGeometry.ts`, `shellFinish.ts`, `floorTextures.ts`, `sharedGfx.ts`, `surfaces.ts`, `palette.ts`, `InteriorFill.tsx`, `FloorShade.tsx`): walls, floors, ceilings, glass, light.
- **Furniture and decor** (`modelKit.ts`, `furnitureKit.ts`, `FurnitureKit.tsx`, `Decor.tsx`): the new CEO pieces and the focus pods.

Nothing outside `interior/` changes. The explore controller keeps reading `layoutFor(level, seed).walkable.blockers`.

## Lift_Frame

All lift numbers are offsets from the plate's Back_Line `B = -(plate.half - WALL_INSET)`:

| Item | Offsets | Plate_0 (B = -16.9) | Plate_1 (B = -13.5) | Plate_2 (B = -10.1) |
| --- | --- | --- | --- | --- |
| Core | x ±4.0, z B..B+4.4 | z -16.9..-12.5 | z -13.5..-9.1 | z -10.1..-5.7 |
| Cabin (inside) | x ±1.5, z B+0.3..B+3.3 | -16.6..-13.6 | -13.2..-10.2 | -9.8..-6.8 |
| Cabin front (door line) | z B+3.5, door ±0.9 | -13.4 | -10.0 | -6.6 |
| Door recess | x ±2.5, z B+3.5..B+4.4 | | | |
| Lift_Lobby | x ±2.5, z B+3.5..B+6.0 | -13.4..-10.9 | -10.0..-7.5 | -6.6..-4.1 |
| Ride stand | (0, B+2.3) | (0, -14.6) | (0, -11.2) | (0, -7.8) |
| Cabin zone | x ±1, z B+0.8..B+2.8 | | | |
| Lift aisle (special floors) | x ±1.5, z B+4.4..B+9.4 | | | |

```typescript
// interior/liftFrame.ts (pure)
export type LiftFrame = {
  back: number; core: Rect; cabin: Rect; cabinFrontZ: number; doorHalf: number;
  recess: Rect; liftLobby: Rect; rideStand: [number, number]; cabinZone: Rect; aisle: Rect;
};
export function liftFrameFor(plate: Plate): LiftFrame;  // cached per plate
export function liftFrame(level: number): LiftFrame;   // liftFrameFor(plateFor(level))
```

`coreBlockers(frame, height)` blocks the Core minus the recess and the cabin, as before. The old constants `CORE`, `LIFT_LOBBY`, `CABIN`, `CABIN_FRONT_Z`, `RIDE_STAND` and `LIFT_CABIN_ZONE` are removed so that no caller can use a Plate_0 number on a special floor.

The ride: `InteriorRuntime.standPoint(level)` reads `liftFrame(level).rideStand`; the swap at 0.5 s places the player at the destination's stand point (the doors are closed). `Lift.tsx`, the tablet zone (`cabinZone`), `nearestWalkable`'s fallback (`liftLobby` centre) and the validators' flood-fill start (`liftLobby` centre) all read the frame of the level.

## Office floors

The seven outer cells (`c01`, `c21`, `c12`, `c00`, `c20`, `c02`, `c22`) keep their module boxes and module code. `moduleAssignment` now fills these seven (the old arrival cell `c12` becomes a normal module cell).

- **Back cell `c10`**: the Core and the lift lobby. An arrival lounge sits either side of a 3.2 m aisle from the doors to the ring corridor (z = -6.3), in two seeded variants (sofas, or armchair pairs), with tall plants and planters. `ARRIVAL_AISLE = x ±1.6, z core front .. -6.3`.
- **Centre `c11`** (|x|, |z| <= 4.5, inside the 1.8 m ring corridor): the Commons, zone type `commons`, in three seeded variants: a lounge (two sofas facing across a rug), a communal table (two dining tables end to end with eight chairs and pendants), or a coffee island (a counter with stools and two lounge chairs). Its pieces keep 0.6 m from the edge of the square.
- Two of the three outer edge cells `c21`, `c12`, `c01` are work areas: one pod of four desks each (8 desks a floor, `DESKS_PER_FLOOR`), a talk nook by the window and a space wall. Desk ordinals run through the pods nearest the lift first: `c01`, `c21`, `c12`.

`GridCellId` gains `c11`; `cellAt` returns it for the centre square. The lobby uses all nine cells as open zones.

## Lobby

From the doorway (z = 17) the lift is 29.5 m straight ahead on the axis. A terrazzo runner band marks the walkway (|x| <= 2.6) from the doorway to the lift lobby. Reception stays left of the doorway and the waiting lounge right; the directory kiosk stays by the doorway. Midway, freestanding bookshelves stand either side of the axis (x ±7.2 to ±11.0, z -4.4): a reading lounge in front of the left ones, and a coffee point (a counter, three stools, two dining tables with chairs) in front of the right ones. Two window lounges sit either side of the Core, looking out of the back glass. Planters line the walkway. The bulkhead over the lift recess carries the wordmark. No partition wall closes the back of the lobby any more.

## Amenity floor

(Removed: level 26 is now the open-plan Game Room of game-room-floor, on Plate_0, with no partitions; see `specialLayout.ts` and `gameRoom.ts`.)

- Meeting rooms A and B keep their rooms (x -13.4..-6.5, z -5..5) and their door line; all six walls become Glass_Partitions.
- The game room keeps its place (x 6.9..13.3): a table-tennis table on its centre line (x 10.1), a sofa on a rug to the north and two lounge chairs round a side table on a rug to the south, both facing the table, a tall plant in each glass corner.
- The cafeteria moves to the front (z 5.4..12.6): three counters on z ≈ 5.9 facing the windows, three tables with four chairs on z ≈ 9.6.
- The common lounge takes the centre (x ±5.6, z -3..4.6), clear of the lift aisle; plants and a nook either side of the Core.

## CEO_Suite

Plate_2 is 20.2 m across. Layout (z toward the plaza):

- **Executive desk** at (0, 6.7), turned to face -z, the CEO chair behind it (the Big_Window behind the CEO). Two leather guest chairs in front, a rug under them, a desk lamp, books, a laptop and the monitor on the desk. Behind the CEO, a library wall: a low credenza (lamps, leaning art, a vase) between two bookcases, a tall plant at each end.
- **Arrival**: the assistant's desk east of the aisle out of the lift, a waiting bench (a sofa) west of it, tall plants framing the lift. A sitting group (two armchairs round a coffee table on a large rug) on the walk to the desk.
- **Lounge** (west): the Wall_Screen against the west glass, two leather sofas face to face on a large rug with a coffee table, a lounge chair closing the group, side tables and floor lamps at the sofa ends. A reading nook (two lounge chairs and a side table on a rug) by the window.
- **Meeting** (east): a glass-walled meeting room (north wall clad deep green with the display, a 1.6 m door in the west wall), a meeting table with seven chairs under a ring pendant. A coffee bar by the east window (a counter, a fridge, three stools, pendants). A low credenza with a bust and a vase divides the meeting room from the library corner.
- **Library**: two bookcases against each side face of the Core, styled with books and a vase, art above them; on each side a reading chair angled toward the shelves with a side table (x ±6.4 and ±7.4), about 1.4 m off the shelves.
- Plants only where they frame something: the desk and the lift.

New furniture types: `leatherSofa` (Poly Haven `sofa_02`), `loungeChair` (`mid_century_lounge_chair`), `guestChair` (`modern_arm_chair_01`), `credenza` (existing `credenza.glb`), `bookcase` (Poly Haven `wooden_display_shelves_01`), `sideTable` (existing `side_table.glb`). New decor: `books` (`book_encyclopedia_set_01`), `bust` (`marble_bust_01`), `vase_brass` (`brass_vase_01`), `chess` (`chess_set`, Not built), `plant_pot` (`potted_plant_04`). Each is converted with `gltf-transform optimize --compress meshopt --texture-compress webp --texture-size 1024` (decor at 512 px and simplified).

Pieces may carry a free yaw (`Placement.yaw`, radians) instead of quarter turns; their blockers carry `angle`.

## Glass_Partition

`partitionGeometry(layout)` builds, for every `glass` blocker: the pane (one merged geometry), and a frame of a head rail (50 mm), a base shoe (70 mm), end posts and intermediate mullions every ≤ 1.5 m (40 mm wide), all one merged geometry; and manifestation bands (frosted strips at 1.0 to 1.12 m and 1.42 to 1.48 m) as a third merged geometry. Materials: `glassMaterial` (MeshStandardMaterial, transparent, opacity 0.14, roughness 0.04, metalness 0.1, envMapIntensity 1.4, `depthWrite: false`, renderOrder 2) and `frostMaterial` (opacity 0.55, roughness 0.6). Both clip with the shared Cut_Plane only where HQ materials do (they are below the ceiling, so the Dollhouse never cuts them). The CEO_Suite meeting room and every office meeting room use them.

## Focus pods and wall pieces

The `booth` kit piece is a two-seat booth sofa (2.1 x 0.95 x 1.45 m), facing its local +z: a high upholstered back and side wings with oak caps, the back channel-tufted in vertical panels with dark seams, two seat cushions and a long back cushion, on four oak legs; no roof and nothing in front. `layout.ts` sets two face to face across a coffee table as a meeting nook (`boothPair`) and gives each booth two seats (`POD.seat`, `POD.seats`). There is no ledge and no lamp.

Wall pieces (`art_1`, `art_2`, `clock`) carry `mount: "wall"` in `DECOR_SPECS`: `fitMatrix` puts their back face on z = 0 instead of centring them, so a prop placed `WALL_GAP` (5 mm) off a surface hangs proud of it at any depth. The office floors' clock hangs on the slats of the Core's west flank, `CORE_CLADDING.depth` (5 cm) in front of the Core's front face.

(Removed: the Game Room of game-room-floor replaced this; `gameTable` is gone and an `arcade` type is back.) The `gameTable` kit piece is a table-tennis table: two blue half tops with white lines, a net with a white tape on two clamp posts, and black leg frames on castors under each half; its height is the top of the net (0.9125 m). The `arcadeCabinet` type is gone.

## Shell_Finish

`shellFinish.ts` (imports three, no React) builds and caches per plate / layout:

- **Core cladding**: the front face split into a portal (bronze frame 0.14 m around the 1.8 m door opening and 2.6 m door height), a wood slat panel either side (vertical oak slats 40 mm wide at 80 mm pitch on a dark felt backing, one merged instanced-free geometry), and plaster on the sides and back; a 0.1 m dark skirting along every Core face.
- **Floor finishes** (`floorZones.ts`): the floor cap draws the base finish (light oak on office floors, Carrara stone in the lobby, smoked oak herringbone in the CEO_Suite). Zone patches (smoked oak under lounge, library, Commons and the arrival, polished concrete under the kitchens; terrazzo along the lobby walkway and light oak under its lounges) are drawn as one merged geometry per finish, 2 mm above the cap, clipped to the module boxes.
- **Ceiling**: an acoustic tile canvas texture (600 mm tiles, fine perforation, warm white) with a small emissive term standing for bounce light. Linear light fixtures (1.8 m × 0.07 m, warm white, emissive, one merged geometry) in rows 2.4 m apart, skipping the Core and the rafts. A soffit (0.32 m drop, 0.8 m deep) along the glass on every face. A wood slat raft (oak slats over the arrival and the Commons, lobby axis, CEO desk) as one merged geometry.
- **Columns and reveals**: a 0.5 m plaster column at each of the 8 facade corners (also a wall blocker to the ceiling, so collision and the camera ray match), the existing sill band, and a head band under the soffit (Not built).

Draw-call budget per office floor: floor cap 1, zone patches ≤ 2, ceiling 1, lights 1, soffit + head band 1, slat raft 1, columns 1, core cladding ≤ 4 (plaster, slats, frame, skirting), partitions 3. About 15 shell calls, against 10 before.

## Lighting

- `InteriorFill` keeps its ambient and key light (no new lights). While Interior_Active it also eases the scene's hemisphere light ground colour from the outdoor olive to a warm neutral and back on exit (colour only, no shader change). Found once by type from the scene; restored when the interior turns off.
- Shell materials (`themedMaterial`, floor finishes, glass) receive the interior environment map, as the furniture already does.
- Fixtures are `MeshBasicMaterial` glow (warm white, `toneMapped: false`), as the panels were.
- `FloorShade` adds a daylight gradient: a soft brighter band (additive, alpha 0.1) 0 to 2.5 m inside the glass, and keeps the contact shade.

## Footprints and collision (with Perf_Spec task 19)

`interior/footprint.ts` (pure): `footprintFromBounds`, `distanceToBox`, `pushOut` for oriented boxes. `interior/visualBounds.ts` (pure, generated): the visual footprint (w, d, centre offset) of every furniture type after the `modelKit.ts` fit, for model types measured in the browser by `__interior.dumpBounds()` and for kit types from the kit geometry. `furnitureBlockers` uses it, so blockers follow the visual bounds and the placement turn. `BODY_RADIUS = 0.3`; walkability tests the distance from the body centre to each blocker (rounded corners), not a grown square.

## Testing

Updated tests: `layout.floor`, `lobby.layout`, `special.shell`, `special.content`, `special.layout`, `special.walkable`, `panelPosts`, `dressing` (Removed: deleted with the Themes), `furnitureKit`. New: `liftFrame.test.ts` (offsets per plate, Core on the back edge centre, frame inside the octagon), `glass.partitions.test.ts` (no solid partitions on any level and seed, mullion spacing), `shellFinish.test.ts` (one mesh per finish, triangle budget).

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Level 26 on Plate_1 -> the Game Room (level 26) is drawn on Plate_0, so no floor uses Plate_1. `web/src/office/interior/specialFloors.ts`
- Three desk pods and 12 to 18 desks a floor -> two pods of four, 8 desks (`DESKS_PER_FLOOR`), in two of the edge cells `c21`, `c12`, `c01`; desk order `c01`, `c21`, `c12`. `web/src/office/interior/layout.ts`
- Lobby: two reading lounges and a coffee point with high tables -> one reading lounge and a coffee point (counter, three stools, two dining tables) in front of shelves at z -4.4, plus two window lounges by the Core; terrazzo walkway |x| <= 2.6. `web/src/office/interior/lobby.ts`, `web/src/office/interior/floorZones.ts`
- Amenity floor (glass meeting rooms, cafeteria, table-tennis game room) -> removed; level 26 is the open-plan Game Room with no partitions. `web/src/office/interior/specialLayout.ts`
- CEO_Suite first-pass layout -> the second-pass layout of task 7 (arrival, library wall behind the desk, two leather sofas face to face, reading nook, glass meeting room, coffee bar, dividing credenza). `web/src/office/interior/specialLayout.ts`, `web/src/office/interior/decorLayout.ts`
- Decor `books` from `decorative_book_set_01` -> from `book_encyclopedia_set_01`; `chess` decor not built; decor textures at 512 px. `web/public/models/interior/CREDITS.md`, `web/src/office/interior/modelKit.ts`
- Glass frame 40 / 60 / 25 mm and one band at 1.0 and 1.5 m -> head 50 mm, shoe 70 mm, mullions 40 mm, bands 1.0 to 1.12 m and 1.42 to 1.48 m; glass opacity 0.14, roughness 0.04, metalness 0.1, envMapIntensity 1.4. `web/src/office/interior/shellGeometry.ts`, `web/src/office/interior/shellMaterials.ts`
- Focus pod (1.2 x 1.2 x 2.2 m, ledge, lamp, roof light) -> two-seat booth sofa (2.1 x 0.95 x 1.45 m), in facing pairs as meeting nooks; no ledge or lamp. `web/src/office/interior/furnitureKit.ts`, `web/src/office/interior/furniture.ts`, `web/src/office/interior/layout.ts`
- `gameTable` table-tennis piece, no arcade cabinets -> removed with the Amenity floor; the Game Room has `arcade` and `pingPong` pieces. `web/src/office/interior/furniture.ts`, `web/src/office/interior/modelKit.ts`
- Floor finishes carpet / wood / terrazzo -> light oak base on office floors, smoked oak and polished concrete patches, Carrara lobby, smoked oak herringbone CEO_Suite. `web/src/office/interior/floorZones.ts`, `web/src/office/interior/floorTextures.ts`
- Portal frame 0.12 m -> 0.14 m; fixtures 0.08 m wide, instanced -> 0.07 m, one merged geometry; soffit 0.35 x 0.9 m -> 0.32 x 0.8 m. `web/src/office/interior/shellFinish.ts`
- Head band under the soffit -> not built. `web/src/office/interior/FloorShell.tsx`
- Two Themes (Halloween palette roles), `dressing.ts` and its test -> removed; seasons dress the CEO office only. `web/src/office/interior/palette.ts`, `web/src/office/interior/seasons/`
- Task 3.2 glass-fronted booths -> removed, replaced by the booth sofas (no glass). `web/src/office/interior/furnitureKit.ts`
- Task 1.1 removed `LIFT_AISLE` from `specialFloors.ts` -> it is still exported there, unused. `web/src/office/interior/specialFloors.ts`
- Task 4.2 textures `Carpet012`, `WoodFloor051` -> Poly Haven `laminate_floor_02` (light oak), `wood_floor` (smoked oak) and `herringbone_parquet`; `Terrazzo013` kept. `web/src/office/interior/floorTextures.ts`
