# Implementation Plan: game-room-server

## Overview

Part 2 of the Game Room: shared rules, messages, the office room's game host, the pad route and the phone pad page. TypeScript in `web/src/shared/net/`, `server/` and `web/src/pad/`. No backend or Swift changes. Can run beside `game-room-floor`.

## Tasks

- [ ] 1. Shared base
  - [ ] 1.1 Add `chess.js` (exact 1.x pin) to `web/` and `server/`; check its BSD-2 licence
  - [ ] 1.2 `games/rand.ts`, `games/index.ts`
    - _Requirements: 1.1-1.4, 2.1_
- [ ] 2. Chess rules and tests
    - _Requirements: 2.1-2.7_
- [ ] 3. Darts board, rules, flick and pull-push readers, tests
    - _Requirements: 3.1-3.4_
- [ ] 4. Bowling sim, score, rules, swipe reader, tests (determinism, banned math)
    - _Requirements: 4.1-4.6_
- [ ] 5. Draw & guess words, match, rules, views, tests
    - _Requirements: 5.1-5.10_
- [ ] 6. Messages and guards in `shared/net/gameRoom.ts`, exported from `index.ts`
    - _Requirements: 1.5_
- [ ] 7. Game host
  - [ ] 7.1 `server/src/games.ts`
  - [ ] 7.2 Wire into `officeRoom.ts` (game messages, welcome, moved, gone)
  - [ ] 7.3 Pad sockets, codes, tokens
  - [ ] 7.4 `GET /pad/<code>` and `run_worker_first`
  - [ ] 7.5 `server/test/games.test.ts`
    - _Requirements: 6.1-6.10, 7.1-7.3, 7.5_
- [ ] 8. Phone pad page
  - [ ] 8.1 `web/pad.html`, `web/src/pad/` (main, socket, three modes), Vite entry
  - [ ] 8.2 Check in a mobile-sized headless browser against `wrangler dev`
    - _Requirements: 7.4, 7.6, 7.7_
- [ ] 9. `cd web && pnpm typecheck && pnpm test`; `cd server && pnpm typecheck && pnpm test`
