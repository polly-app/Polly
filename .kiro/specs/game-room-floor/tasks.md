# Implementation Plan: game-room-floor

## Overview

Part 1 of the Game Room. Level 26 becomes the Game Room: names, layout, new kit pieces, the bowling lane, station data, bake. TypeScript in `web/` only. No server, backend or Swift changes.

## Tasks

- [x] 1. Check before building
  - [x] 1.1 Read `specialLayout.ts`, `furnitureKit.ts`, `furniture.ts`, `featureWalls.ts`, `meetingFloor.ts` (S4 panel), `FloorShade.tsx`, `bake/fixtures.ts`
  - [x] 1.2 Read the column blockers and `clearHeight(26)`; confirm the lane fits at 12 m, else pick the length that fits
    - _Requirements: 2.4, 3.1_
- [x] 2. Names
  - [x] 2.1 "Game Room" in `specialFloors.ts`, map, floor stack, directory, tablet entries; "Games" on the lift counter
  - [x] 2.2 Settings toggle reads "Game Room floor"
  - [x] 2.3 Update label tests
    - _Requirements: 1.1, 1.2, 1.3_
- [x] 3. Kit pieces
  - [x] 3.1 `chessTable`, `floorLamp`, `barStool`, `highTable`, `oche`, `gameScreen`, `screenStand`
  - [x] 3.2 `dartboard` with segments, rings, spider and number ring
  - [x] 3.3 `bowlingLane` (boards, gloss, dots, foul line, arrows, gutters, capping, pin deck spots, pit, curtain, masking unit glow), `ballReturn`, `ballRack`
  - [x] 3.4 Sizes, triangle budgets, palette entries (both themes)
    - _Requirements: 3.1-3.9, 4.1-4.5_
- [x] 4. Layout
  - [x] 4.1 New zone cells and types in `types.ts`
  - [x] 4.2 Rewrite `amenityFurniture`, `amenityFeatures`, `amenityZones`
  - [x] 4.3 Validator rules for the four areas
    - _Requirements: 2.1-2.9_
- [x] 5. Station data
  - [x] 5.1 `interior/gameRoom.ts` with `gameRoomLayout()` in the design's shape
  - [x] 5.2 Re-export `DRAW_CORNER_RECT`; keep `LANE.length` equal to the lane
  - [x] 5.3 `gameRoom.test.ts`
    - _Requirements: 5.1, 5.2_
- [x] 6. Bake and look
  - [x] 6.1 `pnpm bake --only amenity` (both themes), `pnpm bake:ao`
  - [x] 6.2 Screenshots of each area in the default theme (headless, `?skipIntro`), checked by eye
  - [x] 6.3 `?perf` draw calls and triangles on the floor
    - _Requirements: 6.1, 6.2_
- [x] 7. `pnpm typecheck` and `pnpm test` pass
