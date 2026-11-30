# Implementation Plan: work-floors-and-talk

## Overview

TypeScript (`web/`) and one Python constant (`backend/`). No Swift. No re-bake (office-floor furniture is not baked).

## Tasks

- [x] 1. Work floors
  - [x] 1.1 Two pods of 4 on edge cells, a talk nook by each, `DESKS_PER_FLOOR = 8`, `FloorLayout.nooks`
    - _Requirements: 1.1_
  - [x] 1.2 Floor 1 always exists; the next floor opens New when the floors are full
    - _Requirements: 1.2, 1.3, 1.4_
  - [x] 1.3 Backend hands out 8 desks a floor
    - _Requirements: 1.5_
  - [x] 1.4 Update layout, desk-level and desk-store tests
    - _Requirements: 1.1, 1.2, 1.4_
  - [x] 1.5 Team floors start at 2 (web and backend), with their tests
    - _Requirements: 1.6_

- [x] 2. Agents stay at their desks
  - [x] 2.1 `atDesk` for every state
    - _Requirements: 2.1_
  - [x] 2.2 `AgentBrain.meetAt`, `standAt`, `letGo`, `Spot.stand`
    - _Requirements: 2.2, 4.4, 4.6_

- [x] 3. The talk scene
  - [x] 3.1 Store, seats, actions, keys
    - _Requirements: 3.1, 3.2, 3.5, 4.1_
  - [x] 3.2 Director: probe, dip, the user's body (`playerControl.puppet`), ending on leaving
    - _Requirements: 3.2, 3.5, 3.7, 5.1, 5.2_
  - [x] 3.3 Camera shots and the hand back
    - _Requirements: 3.3, 5.1_
  - [x] 3.4 Talk layout of the tablet; End button; Go to hidden; compact header
    - _Requirements: 3.4, 3.6, 5.5_
  - [x] 3.5 Floor agents and the Chief follow the store; called-in visitors; away agents hidden
    - _Requirements: 2.2, 4.4, 4.6, 4.7, 4.8_
  - [x] 3.6 Hint, desk bar, call list, name card; HUD steps back
    - _Requirements: 3.1, 3.4, 4.2, 4.3, 4.4, 5.3, 5.4_

- [x] 4. Checks
  - [x] 4.1 Tests: seats and reachability, the E picker, phases, meetings, the talk shot
  - [x] 4.2 Browser: talk on floor 1, with the Chief, sit at the desk, call an agent in, stand up
  - [ ] 4.3 Check in the app (WKWebView) on a real display
