# Implementation Plan: HQ Interior Redesign

## Overview

All code is TypeScript in `web/src/office/interior/`; assets go to `web/public/models/interior/` and `web/public/textures/interior/`. Pure modules first, tested in Node; drawing second, checked in the browser at `office.html` with before and after screenshots of the lobby, an office floor, the Amenity floor and the CEO office. The Perf_Spec Group D interior tasks (16, 19, 23) follow on top of these layouts.

## Tasks

- [x] 1. Lift_Frame
  - [x] 1.1 Create `interior/liftFrame.ts` with `liftFrameFor(plate)` and `liftFrame(level)`; remove `CORE`, `LIFT_LOBBY`, `CABIN`, `CABIN_FRONT_Z`, `RIDE_STAND`, `LIFT_CABIN_ZONE` from `dimensions.ts` (`LIFT_AISLE` stays in `specialFloors.ts`, unused)
    - _Requirements: 1.1, 1.2, 1.3_
  - [x] 1.2 `coreBlockers(frame, height)` in `shell.ts`; `c11` in `GridCellId`, `CELL_IDS`, `cellAt`
    - _Requirements: 1.1, 1.5_
  - [x] 1.3 Read the frame of the level in `Lift.tsx`, `InteriorRuntime.tsx` (stand point, cabin zone), `interiorWalkable.ts`, `LobbyDecor.tsx`, `decorLayout.ts`, `dressing.ts`, `FloorShell.tsx`
    - _Requirements: 1.4, 1.5_
  - [x]* 1.4 Write `__tests__/liftFrame.test.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.6_

- [x] 2. Floor plans
  - [x] 2.1 Office floors: arrival in `c10`, Commons in `c11`, seven outer cells, desk order, aisle and reachability from the lift lobby
    - _Requirements: 2.2, 2.3_
  - [x] 2.2 Lobby: walkway, reception, lounges, coffee point, bookshelves, no back partition
    - _Requirements: 2.1, 2.5_
  - [ ] 2.3 (Removed: level 26 is now the Game Room of game-room-floor) Amenity floor around the new Core
    - _Requirements: 2.4, 2.5_
  - [x] 2.4 CEO_Suite layout, Big_Window on the front face
    - _Requirements: 6.1, 6.5_
  - [x] 2.5 Update the tests that pinned the old Core: `layout.floor`, `lobby.layout`, `special.shell`, `special.content`, `special.layout`, `special.walkable`, `panelPosts`, `dressing`
    - _Requirements: 1.6, 2.3, 2.4, 2.5_

- [x] 3. Glass partitions
  - [x] 3.1 Glass on every partition (office and CEO_Suite meeting rooms; the Amenity walls were removed with the Amenity floor), mullions, head rail, base shoe and manifestation in `shellGeometry.ts`; glass and frost materials with the environment map
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [ ] 3.2 (Removed: replaced by the booth sofas of task 8.1) Glass-fronted focus booths in `furnitureKit.ts`
    - _Requirements: 3.5_
  - [x]* 3.3 Write `__tests__/glass.partitions.test.ts`
    - _Requirements: 3.1, 3.2_

- [x] 4. Shell_Finish and lighting
  - [x] 4.1 `shellFinish.ts`: Core cladding (portal, slats, plaster, skirting), zone floor patches, acoustic ceiling, linear lights, soffit, slat rafts, corner columns, head band
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 7.2_
  - [x] 4.2 Floor and wall textures (Poly Haven `laminate_floor_02`, `wood_floor`, `herringbone_parquet`; ambientCG `Terrazzo013`; existing Poly Haven maps) as WebP ≤ 1024 px
    - _Requirements: 4.2, 6.3, 6.4_
  - [x] 4.3 Lighting: environment map on shell materials, hemisphere ground colour while inside, warm fixtures, daylight band in `FloorShade`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 4.4 (Removed: the Themes were removed; seasons dress the CEO office only) Halloween palette roles for every new surface
    - _Requirements: 4.5_
  - [x]* 4.5 Write `__tests__/shellFinish.test.ts`
    - _Requirements: 7.2_

- [x] 5. CEO_Suite furniture and decor
  - [x] 5.1 Download and convert the Poly Haven models (meshopt, WebP ≤ 1024 px), add them to `CREDITS.md`
    - _Requirements: 6.2, 6.3, 6.4_
  - [x] 5.2 New furniture types and decor specs in `types.ts`, `furniture.ts`, `furnitureKit.ts`, `modelKit.ts`, `decorLayout.ts`; free yaw on placements and `angle` on blockers
    - _Requirements: 6.1, 2.6_

- [x] 6. Checkpoint
  - Before and after screenshots of the lobby, an office floor, the Amenity floor and the CEO office in both Themes; draw calls and triangles from `gl.info.render`; `pnpm typecheck` and `pnpm test` exit 0
  - _Requirements: 4.5, 7.1, 7.3_

- [x] 7. CEO_Suite second pass: zoned so no stretch of floor is bare
  - [x] 7.1 Arrival (assistant desk, waiting bench, plants), library wall behind the desk (bookcases, credenza with lamps and leaning art), a larger lounge (two leather sofas face to face on a large rug, lounge chair, side tables, floor lamps) facing the media wall, a reading nook, a sitting group on the walk to the desk
    - _Requirements: 6.1_
  - [x] 7.2 A glass-walled meeting room from the glass partition kit, a coffee bar with stools and pendants, a credenza dividing the meeting room from the library corner, art on the Core's side faces
    - _Requirements: 3.1, 6.1_
  - [x] 7.3 Lobby floor in large-format Carrara (ambientCG Marble012), warmed to sit with the oak and the terrazzo walkway
    - _Requirements: 4.2, 6.3_

- [x] 8. Furniture that reads as furniture
  - [x] 8.1 Focus pods: rebuild the `booth` kit piece as a two-seat booth sofa (high tufted back and side wings, oak caps and legs, no roof), two face to face across a coffee table as a meeting nook, two seats in each booth; contact-shadow stamp re-baked (`pnpm bake:ao --only kit:booth`)
    - _Requirements: 8.1_
  - [x] 8.2 Wall pieces hang from their back face (`mount: "wall"`); the office floors' clock moves onto the faces of the Core flank slats; art on the Core's side faces and leaning on credenzas backs onto its surface
    - _Requirements: 8.2_
  - [ ] 8.3 (Removed: replaced by the Game Room of game-room-floor) Amenity game room: table-tennis table replaces the game table, a watching sofa and lounge chairs on rugs replace the arcade cabinets; `arcadeCabinet` removed; stamp re-baked (`pnpm bake:ao --only kit:gameTable`)
    - _Requirements: 8.3_
  - [x] 8.4 CEO_Suite: the west library credenza (bust, vase, leaning art) gives way to a reading chair and side table mirroring the east corner
    - _Requirements: 8.4_
