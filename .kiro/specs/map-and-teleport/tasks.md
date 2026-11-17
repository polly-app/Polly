# Implementation Plan: map-and-teleport

## Overview

Needs `command-center` and `teams-and-floors` finished. Web only. Order: read and confirm, pure logic, teleport, map view, keys, checks. Language: TypeScript (`web/`). No backend or Swift changes.

## Tasks

- [x] 1. Read the code and confirm design assumptions
  - Read the files listed in the design "To confirm" note
  - Find how to set the player's position and facing from outside, and how floors report ready
  - Find where agent live positions come from
  - Choose the next-need key and check it against `hubKeys.ts` and the explorer keys
  - Write the findings into `design.md`
  - _Requirements: 1.3, 2.5, 2.7, 3.8, 4.5_

- [ ] 2. Pure logic
  - [ ] 2.1 Add `mapModel.ts` with tests
    - Projection, places, dots, spread, cap, team markers, state signs
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.9_
  - [ ] 2.2 Add `nextNeed.ts` with tests
    - Order by `createdAt`, dedupe by agent, wrap
    - _Requirements: 3.1, 3.4, 3.5_
  - [ ] 2.3 Add `landingSpot.ts` with tests
    - Ring search, facing, fallbacks
    - _Requirements: 2.1, 2.7_
  - [ ] 2.4 Add `mapKeys.ts` with tests
    - Text field and modifier rules; no clash with `hubKeys`
    - _Requirements: 3.2, 3.3, 3.8_

- [ ] 3. Teleport
  - [ ] 3.1 Add the small outside API to set the player pose if task 1 found none
    - _Requirements: 2.1, 2.2_
  - [ ] 3.2 Add `teleport.ts`
    - Close blocking view, wait for floor ready, land, close map
    - _Requirements: 2.4, 2.5, 2.8, 2.9_
  - [ ] 3.3 Add `DustEffect.tsx`
    - Mounted only while playing; under 1 second total
    - _Requirements: 2.3, 4.1_

- [ ] 4. Map view
  - [ ] 4.1 Add `MapTab.tsx` and `map.css`
    - SVG island, floor stack, dots, team markers, player marker, hover card
    - _Requirements: 1.1, 1.2, 1.6, 1.7, 1.8_
  - [ ] 4.2 Keyboard and focus
    - Tab to a dot, Enter to teleport, Esc to close
    - _Requirements: 5.2_
  - [ ] 4.3 Dimmed dots and plain messages
    - _Requirements: 2.6, 5.3_
  - [ ] 4.4 Register the slot in `map/index.ts`
    - `registerHubSlot("map", MapTab)`; do not edit `Hub.tsx` for the tab
    - _Requirements: 1.1_

- [ ] 5. Next that needs me
  - [ ] 5.1 Wire the key into the hub key handling
    - Works with the tablet open or closed
    - _Requirements: 3.1, 3.2_
  - [ ] 5.2 Arrival prompt or jump to the Needs you item
    - _Requirements: 3.6_
  - [ ] 5.3 Show the key in the map and the key help
    - _Requirements: 3.7_

- [ ] 6. Checks
  - [ ] 6.1 `cd web && pnpm typecheck && pnpm test`
  - [ ] 6.2 `make web-build`
  - [ ] 6.3 Check both themes and a plain browser with demo data
    - _Requirements: 5.1_
  - [ ] 6.4 Manual: frame rate with the map closed is unchanged; dots match real agents and update on state change; a click lands facing the right agent on another floor; the key walks through Needs you oldest first and wraps
    - _Requirements: 1.6, 2.1, 3.1, 3.4, 4.1, 4.4_
