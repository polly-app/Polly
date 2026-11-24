# Implementation Plan: meeting-screens

## Overview

Phase 3 of `docs/plans/meeting-floor.md`. Four live screens, per-screen share, the F menu, theater per screen and full view. TypeScript only (`web/`, `server/`). Needs `meetings` merged first.

## Tasks

- [x] 1. Check the code before building
  - [x] 1.1 Read the boardroom share path (`lkSession.ts`, `Boardroom.tsx`, `theater.ts`, `videoTexture.ts`) and the room's lock
    - _Requirements: 2.1, 2.7_
- [x] 2. Protocol
  - [x] 2.1 `screen` on `screen-claim` / `screen-release`; `screens`, `twoShares`, `screen-clear`, `screen-move`, `meeting-settings`
  - [x] 2.2 Guard tests, old claim still parses
    - _Requirements: 2.1, 2.7, 5.3_
- [x] 3. Office room
  - [x] 3.1 Per-screen locks, share limit, default screen, board pushed aside and restored
  - [x] 3.2 Release on stop, leaving the hall, `left`, end
  - [x] 3.3 Host clear, move, settings
  - [x] 3.4 Tests
    - _Requirements: 2.2, 2.3, 2.5, 2.6, 3.3, 3.4_
- [x] 4. Web
  - [x] 4.1 `MeetingScreens.tsx`: empty, share
  - [x] 4.2 `shareToScreen.ts`: capture first, claim, publish or stop
  - [x] 4.3 Subscriptions to meeting shares in `lkSession.ts`
  - [x] 4.4 F hint and `ScreenMenu.tsx`
  - [x] 4.5 `theater.ts` per screen; `FullView.tsx` with Esc
    - _Requirements: 1.1 to 1.4, 2.4, 3.1, 3.2, 4.1 to 4.4_
- [x] 5. Checks
  - [x] 5.1 Headless Chrome, two tabs, fake media: share, refuse a second, full view, stop on leaving the hall
  - [x] 5.2 Boardroom share still works
  - [x] 5.3 Tests and typechecks in `web/` and `server/`
  - [x] 5.4 Budget line in `livekit-voice.md`; steering (`product.md`, `design.md`) and the specs index
    - _Requirements: 2.7, 5.1, 5.2, 5.3_
