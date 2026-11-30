# Implementation Plan: game-floor

## Overview

Needs `multiplayer-presence` finished. Order: confirm, kit and physics, server, client netcode, view, phone page, checks. Language: TypeScript (`web/`, `server/`). No Swift or backend changes.

## Tasks

- [ ] 1. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Read the code and docs, confirm design assumptions
  - Check every item in the design "To confirm" list
  - Record the table's world pose on level 26 and the paddle boxes
  - Pick the QR library and the phone dev setup (tunnel or preview)
  - Write the findings into `design.md`
  - Done for the game side; PartyServer's second party, the QR library, the phone HTTPS setup and WebSocket request counting are under "Still to confirm" in `design.md`, to settle before 3.2, 7.1 and 7.5
  - _Requirements: 1.5, 6.3, 10.1_

- [ ] 2. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Kit and table tennis in `web/src/shared/net/games/`
  - [ ] 2.1 `kit.ts`, `registry.ts`, `StateHistory`
    - _Requirements: 9.1, 9.2, 9.3_
  - [ ] 2.2 `tableTennis/constants.ts`, `physics.ts` with tests
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 11.1_
  - [ ] 2.3 `rules.ts` with tests
    - _Requirements: 4.1, 4.2, 4.3, 11.1_
  - [ ] 2.4 `hit.ts`: outgoing ball and `checkClaim`, with tests
    - _Requirements: 3.4, 3.5, 11.1_
  - [ ] 2.5 `paddleMap.ts` with tests
    - _Requirements: 5.1, 5.2, 6.4, 6.5_
  - [ ] 2.6 `codec.ts`, guards, `index.ts`
    - _Requirements: 2.2_
  - Also `types.ts`, `match.ts` (init, step, phases), `vec.ts`, and `__tests__/bot.ts` (scripted bots for a full match; reuse in 3.7)

- [ ] 3. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Server
  - [ ] 3.1 Office object: `table-take`, `table-leave`, `table`, match start, spectate ticket, end report
    - _Requirements: 1.1, 1.2, 1.4, 7.1_
  - [ ] 3.2 `gameRoom.ts`: join by token, 60 Hz loop, 30 and 10 Hz sends, events, inputs, rate limit
    - _Requirements: 2.1, 2.2, 7.2, 7.3, 8.1_
  - [ ] 3.3 Claims, rewind, point grace, ping
    - _Requirements: 3.4, 3.5, 4.4_
  - [ ] 3.4 End, forfeit, rematch, idle shutdown
    - _Requirements: 1.3, 4.5, 8.2, 8.4_
  - [ ] 3.5 `pairing.ts`, `/paddle/<code>` redirect, `/api/paddle/redeem`, phone relay
    - _Requirements: 6.2, 6.4_
  - [ ] 3.6 wrangler binding and migration for `GameRoom`
  - [ ] 3.7 Pool-workers tests, including a scripted bot match to 11
    - _Requirements: 11.2, 11.3_

- [ ] 4. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Checkpoint: the bot match passes on the server
  - Two scripted bots play to 11 through real claims in pool-workers (`/internal/start` `speed`), and two Node bots played a match against `wrangler dev`

- [ ] 5. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Client netcode `web/src/office/games/`
  - [ ] 5.1 `tableStore.ts`, `TableSpot.tsx`
    - _Requirements: 1.1, 1.3_
  - [ ] 5.2 `matchClient.ts`: socket, clock offset, ping
    - _Requirements: 4.4_
  - [ ] 5.3 `predict.ts` with tests: extrapolate, blend, snap, rollback
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ] 5.4 `mouseInput.ts`: paddle box, velocity, 30 Hz on change
    - _Requirements: 5.1, 5.2, 8.1, 8.2_
  - [ ] 5.5 Local hit detection and optimistic hit
    - _Requirements: 3.4, 3.6_

- [ ] 6. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) View
  - [ ] 6.1 `GameLayer.tsx`, `TableTennisView.tsx`: avatar placement, walk lock, camera
    - _Requirements: 1.5, 5.3_
  - [ ] 6.2 `Paddle.tsx`, `Ball.tsx` with brand colors and a shadow blob
    - _Requirements: 10.1, 10.2, 10.3_
  - [ ] 6.3 `Hud.tsx`: score, server, ping, end screen, rematch
    - _Requirements: 4.4, 4.5_
  - [ ] 6.4 Spectator view at 10 Hz, smoothed
    - _Requirements: 7.1, 7.2_
  - [ ] 6.5 Check both themes and the perf benchmark
    - Both themes checked in the browser; the perf benchmark is not run yet
    - _Requirements: 10.2, 10.3_

- [ ] 7. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Phone paddle
  - [ ] 7.1 `PairQr.tsx`: QR, countdown, connected state
    - _Requirements: 6.1, 6.2_
  - [ ] 7.2 `web/paddle.html`, `web/src/paddle/main.tsx`, `vite.config.ts` entry
    - _Requirements: 6.3, 6.6_
  - [ ] 7.3 `orientation.ts`: permission on tap, calibrate, 30 Hz on change, wake lock
    - _Requirements: 6.3, 6.4, 6.5, 8.1_
  - [ ] 7.4 Fall back to the mouse on phone disconnect
    - _Requirements: 6.7_
  - [ ] 7.5 Try on iOS Safari and Android Chrome over HTTPS
    - Needs the deployed Worker (or a tunnel to `wrangler dev`); redeem, single use and the "motion turned down" path checked in a desktop browser
    - _Requirements: 6.8_

- [ ] 8. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Docs
  - Update `.kiro/steering/structure.md` with `shared/net/games/`, `office/games/`, `paddle.html`

- [ ] 9. (Removed: table tennis was taken out in `f82ea3e`; the Game Room in game-room-server and game-room-play replaced it) Final checks
  - `cd web && pnpm typecheck && pnpm test`, `cd server && pnpm test`, `make web-build`
  - Manual: two machines play to 11, one with a phone paddle, about 50 ms ping
  - Typecheck, tests and the web build pass; the manual run waits for the deployed Worker and a phone
  - _Requirements: Done when_
