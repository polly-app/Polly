# Implementation Plan: pages-screens

## Overview

Two Pages screens on every HQ office floor and one more screen on every studio floor, for the coming Pages feature. TypeScript (`web/`) only. No backend or Swift changes.

## Tasks

- [x] 1. Layout data
  - [x] 1.1 `SpaceScreen` and `FloorLayout.spaceScreens` in `interior/types.ts`; shared sizes in `interior/spaceScreens.ts`
    - _Requirements: 1.7, 2.1_
  - [x] 1.2 HQ: the Pages wall, bezel, credenza and standing places in the `desks` module; pod moved; ids by desk order
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [x] 1.3 Studios: the mirrored Pages wall, pod, plant and bookcases moved; `studioScreen` unchanged
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_
  - [x] 1.4 (Removed: the task board was replaced by the team board served from the backend.) Task board prefers the meeting room's display (`boardPlace.ts`)
    - _Requirements: 1.8_
  - [x] 1.5 Tests: `interior/__tests__/space.screens.test.ts`; existing layout, reachability, studio and team tests pass
    - _Requirements: 4.2_
- [x] 2. Drawing
  - [x] 2.1 (Removed: replaced by the `spaces` spec's `spaceCard.ts` and `emptyScreen.ts`.) `pages/screens/pagesPicture.ts`: the empty state drawn once per theme
    - _Requirements: 3.1, 3.2_
  - [x] 2.2 `spaces/screens/SpaceScreens.tsx` (one face per screen) and the live HTML on the shown floor, mounted from `Interior.tsx`
    - _Requirements: 3.3, 4.1_
  - [x] 2.3 Decor on the HQ credenzas
    - _Requirements: 1.3_
- [x] 3. Checks
  - [x] 3.1 Before and after screenshots: an HQ office floor (both screens, eye level and from the lift), the Media Studio and the UI Studio floors
    - _Requirements: 1.2, 2.2, 3.1_
  - [x] 3.2 Halloween renders without errors
    - _Requirements: 3.4_
  - [x] 3.3 Draw calls and programs on an office floor before and after
    - _Requirements: 4.1_
  - [x] 3.4 `pnpm test`, `pnpm typecheck`, `vite build` (the asset pipeline test needs `toktx`, not installed on the Windows machine used; it fails the same way without this change)
    - _Requirements: 4.3_
  - [x] 3.5 Steering (`design.md`, `product.md`, `structure.md`) and the specs index
