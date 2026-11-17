# Implementation Plan: teams-and-floors

## Overview

Needs `agents-one-real-agent` and `command-center` finished. Order: backend rules and tools, floors, web, handoff. Languages: Python (`backend/`) and TypeScript (`web/`). Swift changes are not expected.

## Tasks

- [ ] 1. Read the floor code and confirm design assumptions
  - Read the files listed in the design "To confirm" note
  - Decide the floor allocation case and write it into `design.md`
  - _Requirements: 2.1, 2.2, 2.3, 2.5_

- [ ] 2. Backend rules and storage
  - [ ] 2.1 Add `models.py` and `rules.py` with tests
    - Proposal validation, floor choice, finished check, blocked tasks
    - _Requirements: 1.5, 1.6, 3.5, 3.8_
  - [ ] 2.2 Add `store.py`
    - Atomic write; load `working` as `paused`
    - _Requirements: 2.6, 7.5_
  - [ ] 2.3 Add `team` fields to the agent model
    - `teamId`, `role`; keep stage-1 data readable
    - _Requirements: 1.2_

- [ ] 3. Backend service and tools
  - [ ] 3.1 Implement `board.py` and `bus.py`
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [ ] 3.2 Implement `service.py`
    - Propose, approve with edits, reject, start, pause, stop, finish, keep, dismiss
    - _Requirements: 1.4, 1.7, 3.9, 5.3, 5.4, 5.5, 5.6, 7.4_
  - [ ] 3.3 Implement `tools.py` and register them on the local tool server
    - Caller identity from the session token; owner-only task updates
    - _Requirements: 3.3, 3.4, 3.6_
  - [ ] 3.4 Add the Lead-told hook
    - In `agents/service.send`; 500 character cap; non-blocking
    - _Requirements: 6.1, 6.2, 6.3_
  - [ ] 3.5 Add sign-off and handoff asks
    - Join the Needs you source
    - _Requirements: 3.6, 3.7, 5.1, 5.2_
  - [ ] 3.6 Add routes and WS events
    - All `require_token`
    - _Requirements: 7.3_
  - [ ] 3.7 Write service tests with fake agents
    - Approve, sign-off pause, member stuck, dismiss leaves no process
    - _Requirements: 3.6, 3.8, 5.5, 7.4_
  - [ ] 3.8 Checkpoint: `cd backend && uv run ruff check . && uv run pytest`

- [ ] 4. Floors
  - [ ] 4.1 Add team floor layout and level allocation
    - Lead desk plus 5; label from team name; floor key with team id
    - _Requirements: 2.1, 2.2, 2.3_
  - [ ] 4.2 Widen the ready check
    - Characters and board mounted before the lift opens
    - _Requirements: 2.4_
  - [ ] 4.3 Empty a dismissed floor and handle `waiting_floor`
    - _Requirements: 2.5, 5.5_

- [ ] 5. Web data and proposal
  - [ ] 5.1 Add `teamApi.ts` and `teamStore.ts`
    - _Requirements: 4.3, 7.1_
  - [ ] 5.2 Add `proposalForm.ts` with tests
    - Same rules as the backend
    - _Requirements: 1.4, 1.5, 1.6_
  - [ ] 5.3 Build `ProposalCard.tsx`
    - Approve, edit, reject; plain language; keyboard
    - _Requirements: 1.2, 1.3, 1.4, 1.7, 7.2_

- [ ] 6. Board and Teams tab
  - [ ] 6.1 Add `boardLayout.ts` with tests
    - _Requirements: 4.1_
  - [ ] 6.2 Build `WallBoard.tsx` on each team floor
    - Readable from the lobby side; click zooms to full screen
    - _Requirements: 4.1, 4.4_
  - [ ] 6.3 Build `TeamsTab.tsx` and enable the slot
    - Same data as the wall; pause and stop buttons
    - _Requirements: 3.9, 4.2, 4.3, 4.5_

- [ ] 7. Handoff, keep and dismiss
  - [ ] 7.1 Build `HandoffCard.tsx`
    - Summary, files, open points; shows in Needs you and Teams tab
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 7.2 Wire keep and dismiss with confirmation
    - _Requirements: 5.4, 5.5, 5.6_

- [ ] 8. Checkpoint
  - `make web-build`, backend lint and tests, `make build`
  - Manual: goal to Chief, edit and approve, floor in the lift, tasks on the wall and in the tablet, sign-off pause, handoff, keep, dismiss, restart mid-work, talk to a member and see the Lead told
  - Check both themes, keyboard only, plain browser
  - _Requirements: 1.4, 2.6, 4.3, 6.2, 7.1_
