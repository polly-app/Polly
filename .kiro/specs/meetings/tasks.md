# Implementation Plan: meetings

## Overview

Phase 2 of `docs/plans/meeting-floor.md`. Start, invite, join, seats, the seated view, hall voice and camera discs. TypeScript only (`web/`, `server/`). Needs `meeting-floor` merged first.

## Tasks

- [x] 1. Check the code before building
  - [x] 1.1 Read `officeRoom.ts` presence, ghost alarm and screen lock; `hearing.ts`, `lkSession.ts`, `mix.ts`, `VoiceMarks.tsx`
  - [x] 1.2 Find the camera bubble material; confirm the disc can reuse it with one program
  - [x] 1.3 Grep `onShortcut(` and `code === "Digit` for digit keys in the world
    - _Requirements: 4.2, 6.1, 8.3_
- [x] 2. Wire protocol
  - [x] 2.1 `web/src/shared/net/meeting.ts`: messages, `MeetingView`, guards, `MEETING_HALL` rect shared with the layout
  - [x] 2.2 Tests
    - _Requirements: 8.1_
- [x] 3. Office room
  - [x] 3.1 Meeting state in storage; start, invite, ask and let in, host hand-off, end
  - [x] 3.2 Present from presence; seats; 60 s empty grace on the ghost alarm
  - [x] 3.3 Host-only checks, rate limits
  - [x] 3.4 `server/test/meeting.test.ts`
    - _Requirements: 1.3, 1.4, 2.3 to 2.6, 3.1 to 3.4, 8.2, 8.3_
- [x] 4. Tablet and HUD
  - [x] 4.1 `meetingStore`, `meetingApi`
  - [x] 4.2 Meetings section through `registerHubSlot`: start, running meeting, invite more, end, hand over, copy link, single-player note
  - [x] 4.3 Invite card and the host's ask cards
  - [x] 4.4 Join: to level 28, walk to the seat, sit
  - [x] 4.5 Hall doorway gate and "Ask to join"
    - _Requirements: 1.1, 1.2, 1.5, 2.1, 2.2, 2.4_
- [x] 5. Seated view
  - [x] 5.1 Seat camera; 1 to 4 turn to a screen, 0 back; stand with Esc or E
    - _Requirements: 4.1 to 4.3_
- [x] 6. Hall voice
  - [x] 6.1 `ROOMS` in `hearing.ts`, members for the hall; `linkStep` company per room
  - [x] 6.2 `lkSession.ts` on the rooms list; boardroom share still works
  - [x] 6.3 Tests
    - _Requirements: 5.1 to 5.5_
- [x] 7. Camera discs
  - [x] 7.1 `CameraDisc.tsx`: rim, name, yaw billboard, height, talking rim, shrink away from the table
  - [x] 7.2 Name tag hidden while the disc shows; bubble elsewhere unchanged
  - [x] 7.3 `pickCameras` cap 16 in a meeting
  - [x] 7.4 Perf: 12 discs on the floor, programs after load
    - _Requirements: 6.1 to 6.10_
- [x] 8. Sign and screens
  - [x] 8.1 Foyer sign and the screens' empty state show the meeting
    - _Requirements: 7.1, 7.2_
- [x] 9. Checks
  - [x] 9.1 Two tabs and a bot: start, invite, join, seats, hall voice, discs (headless Chrome with fake media)
  - [x] 9.2 `pnpm test` and `pnpm typecheck` in `web/` and `server/`
  - [x] 9.3 Steering (`product.md`, `structure.md`, `design.md`, `livekit-voice.md`, `cloudflare-worker.md` budget line) and the specs index
    - _Requirements: 8.5_
