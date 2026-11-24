# Implementation Plan: meeting-floor

## Overview

Phase 1 of `docs/plans/meeting-floor.md`. Level 28 becomes the Meeting floor. TypeScript (`web/`) and a small Python change (`backend/`). No Swift or Worker changes.

## Tasks

- [x] 1. Check the code before building
  - [x] 1.1 List every caller of the level helpers on both sides; note which assume 28 is an office level
  - [x] 1.2 Read `Plate_0`'s core, columns and ceiling height; confirm a 4.8 x 2.7 m S1 fits above 2.2 m, or note the size that fits
  - [x] 1.3 Check the kit's chair, credenza and sofa models for reuse
    - _Requirements: 1.2, 3.1, 4.2_
- [x] 2. Level numbering
  - [x] 2.1 `officeLevels.ts` and `specialFloors.ts`: 28 is named; ordinals skip it
  - [x] 2.2 `floors.py`: `MEETING_LEVEL` in `NAMED_LEVELS`
  - [x] 2.3 Move saved teams, open offices and agents off 28 on load; drop stale `L28-S*` screen choices
  - [x] 2.4 Lift, map, floor stack and directory show "Meeting floor"
  - [x] 2.5 Tests on both sides
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
- [x] 3. Layout data
  - [x] 3.1 `MeetingSeat`, `MeetingScreen`, `meetingHall` in `interior/types.ts`
  - [x] 3.2 `interior/meetingFloor.ts`: zones, table, 12 seats (one agent seat), slat screens, ceiling, four screens; wired into `specialLayout(28)`
  - [x] 3.3 Export `MEETING_HALL`, `MEETING_SEATS`, `MEETING_SCREENS`, `DISC_TOP_SEATED`, `SCREEN_BOTTOM_MIN`
  - [x] 3.4 `meetingFloor.test.ts`: reach, zones, view angles, sightlines over discs; `validateSpecialLayout` passes
    - _Requirements: 2.1 to 2.10, 3.1, 3.3, 3.4, 3.6_
- [x] 4. Drawing
  - [x] 4.1 Round table, chairs, slat screens, ceiling slats (kit materials, merged or instanced)
  - [x] 4.2 Frameless screens with the shared empty picture
  - [x] 4.3 Foyer sign (static text for now), decor, plants
  - [x] 4.4 `CREDITS.md` lines for any new model
    - _Requirements: 2.2 to 2.9, 3.2, 3.5, 4.1, 4.2_
- [x] 5. Light and cost
  - [x] 5.1 Bake lightmap and AO for the floor
  - [x] 5.2 Benchmark: calls, triangles (all passes), programs after load, walk-in long frames
    - _Requirements: 4.3, 4.4_
- [x] 6. Checks
  - [x] 6.1 Screenshots: from the lift, a seat, the huddle corner; Halloween renders without errors
  - [x] 6.2 `pnpm test`, `pnpm typecheck`, `vite build`, `uv run pytest`, `uv run ruff check .`
  - [x] 6.3 Steering (`product.md`, `structure.md`, `design.md`) and the specs index
    - _Requirements: 2.9, 4.5_
