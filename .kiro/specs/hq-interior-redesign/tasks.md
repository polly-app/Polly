# Implementation Plan: HQ Interior Redesign

## Overview

All code is TypeScript in `web/src/office/interior/`; assets go to `web/public/models/interior/` and `web/public/textures/interior/`. Pure modules first, tested in Node; drawing second, checked in the browser at `office.html` with before and after screenshots of the lobby, an office floor, the Amenity floor and the CEO office. The Perf_Spec Group D interior tasks (16, 19, 23) follow on top of these layouts.

## Tasks

- [ ] 1. Lift_Frame
  - [ ] 1.1 Create `interior/liftFrame.ts` with `liftFrameFor(plate)` and `liftFrame(level)`; remove `CORE`, `LIFT_LOBBY`, `CABIN`, `CABIN_FRONT_Z`, `RIDE_STAND`, `LIFT_CABIN_ZONE` from `dimensions.ts` and `LIFT_AISLE` from `specialFloors.ts`
    - _Requirements: 1.1, 1.2, 1.3_
  - [ ] 1.2 `coreBlockers(frame, height)` in `shell.ts`; `c11` in `GridCellId`, `CELL_IDS`, `cellAt`
    - _Requirements: 1.1, 1.5_
  - [ ] 1.3 Read the frame of the level in `Lift.tsx`, `InteriorRuntime.tsx` (stand point, cabin zone), `interiorWalkable.ts`, `LobbyDecor.tsx`, `decorLayout.ts`, `dressing.ts`, `FloorShell.tsx`
    - _Requirements: 1.4, 1.5_
  - [ ]* 1.4 Write `__tests__/liftFrame.test.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.6_

- [ ] 2. Floor plans
  - [ ] 2.1 Office floors: arrival in `c10`, Commons in `c11`, seven outer cells, desk order, aisle and reachability from the lift lobby
    - _Requirements: 2.2, 2.3_
  - [ ] 2.2 Lobby: walkway, reception, lounges, coffee point, bookshelves, no back partition
    - _Requirements: 2.1, 2.5_
  - [ ] 2.3 Amenity floor around the new Core
    - _Requirements: 2.4, 2.5_
  - [ ] 2.4 CEO_Suite layout, Big_Window on the front face
    - _Requirements: 6.1, 6.5_
  - [ ] 2.5 Update the tests that pinned the old Core: `layout.floor`, `lobby.layout`, `special.shell`, `special.content`, `special.layout`, `special.walkable`, `panelPosts`, `dressing`
    - _Requirements: 1.6, 2.3, 2.4, 2.5_

- [ ] 3. Glass partitions
  - [ ] 3.1 Glass on every partition (Amenity walls), mullions, head rail, base shoe and manifestation in `shellGeometry.ts`; glass and frost materials with the environment map
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [ ] 3.2 Glass-fronted focus booths in `furnitureKit.ts`
    - _Requirements: 3.5_
  - [ ]* 3.3 Write `__tests__/glass.partitions.test.ts`
    - _Requirements: 3.1, 3.2_

- [ ] 4. Shell_Finish and lighting
  - [ ] 4.1 `shellFinish.ts`: Core cladding (portal, slats, plaster, skirting), zone floor patches, acoustic ceiling, linear lights, soffit, slat rafts, corner columns, head band
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 7.2_
  - [ ] 4.2 Floor and wall textures (ambientCG `Carpet012`, `WoodFloor051`, `Terrazzo013`; existing Poly Haven maps) as WebP ≤ 1024 px
    - _Requirements: 4.2, 6.3, 6.4_
  - [ ] 4.3 Lighting: environment map on shell materials, hemisphere ground colour while inside, warm fixtures, daylight band in `FloorShade`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 4.4 Halloween palette roles for every new surface
    - _Requirements: 4.5_
  - [ ]* 4.5 Write `__tests__/shellFinish.test.ts`
    - _Requirements: 7.2_

- [ ] 5. CEO_Suite furniture and decor
  - [ ] 5.1 Download and convert the Poly Haven models (meshopt, WebP ≤ 1024 px), add them to `CREDITS.md`
    - _Requirements: 6.2, 6.3, 6.4_
  - [ ] 5.2 New furniture types and decor specs in `types.ts`, `furniture.ts`, `furnitureKit.ts`, `modelKit.ts`, `decorLayout.ts`; free yaw on placements and `angle` on blockers
    - _Requirements: 6.1, 2.6_

- [ ] 6. Checkpoint
  - Before and after screenshots of the lobby, an office floor, the Amenity floor and the CEO office in both Themes; draw calls and triangles from `gl.info.render`; `pnpm typecheck` and `pnpm test` exit 0
  - _Requirements: 4.5, 7.1, 7.3_
