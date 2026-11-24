# Implementation Plan: game-room-play

## Overview

Part 3 of the Game Room: the backend chess session, the client core, then the four games. Builds on `game-room-floor` and `game-room-server`. Part A can start with them.

## Tasks

- [x] 1. A. Backend chess session
  - [x] 1.1 `games/` area: routes, service, session, tools, `polly-games` tool server, wiring, `main.py`
  - [x] 1.2 Fallback, SAN to UCI, away, 60 s limit, idle cleanup
  - [x] 1.3 `tests/test_games_chess.py`; ruff clean
    - _Requirements: 2.7, 2.8, 2.9_
- [ ] 2. B. Client core
  - [ ] 2.1 `gameStore.ts`, `localHost.ts`, `stations.ts`
  - [ ] 2.2 `GameLayer.tsx`, `GameScreens.tsx` with `paintBoard`, `GameHud.tsx` (prompt, lobby, leave confirm, callouts), `games.css`
  - [ ] 2.3 `gameCamera.ts`, `seatPlayer.ts`, `padCard.tsx` (`uqr`)
  - [ ] 2.4 Stub folders for the four games; `registry.ts`
  - [ ] 2.5 Mount in the interior and the HUD; tests
    - _Requirements: 1.1-1.7, 6.1, 6.2, 7.1, 7.2, 7.4_
- [ ] 3. C1. Chess
  - [ ] 3.1 Pieces, board picking, rings, glide, captured rows
  - [ ] 3.2 HUD, promotion, draw offer, resign, end card, clock option
  - [ ] 3.3 Agent: picker, backend bridge, walk and sit, speech bubble, away, demo pick
    - _Requirements: 2.1-2.10_
- [ ] 4. C1. Draw & guess
  - [ ] 4.1 Panel, tools, strokes, guess bar and feed, reveal, end
  - [ ] 4.2 `paintDraw` for the corner screen
    - _Requirements: 5.1-5.5_
- [ ] 5. C2. Darts
  - [ ] 5.1 Camera, aim cross, mouse throw, pad aim
  - [ ] 5.2 Dart flight, stick, bounce, pull; `paintDartsScore`
    - _Requirements: 3.1-3.4_
- [ ] 6. C2. Bowling
  - [ ] 6.1 Pins, ball, replay from the shared sim, spin
  - [ ] 6.2 Pinsetter, ball return, camera, swipe input, callouts, `paintBowlingSheet`
    - _Requirements: 4.1-4.8_
- [ ] 7. Check
  - [ ] 7.1 Two headless browsers on `wrangler dev` finish each game; a phone-sized one uses the pad
  - [ ] 7.2 `?perf` on level 26 during a roll
  - [ ] 7.3 `pnpm typecheck`, `pnpm test` in `web/` and `server/`; `uv run pytest`, `ruff check` in `backend/`
    - _Requirements: 7.3_
