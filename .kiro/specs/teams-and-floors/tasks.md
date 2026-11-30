# Implementation Plan: teams-and-floors

## Overview

Needs `agents-one-real-agent` and `command-center` finished. Order: backend rules and tools, floors, web, handoff. Languages: Python (`backend/`) and TypeScript (`web/`). Swift changes are not expected.

## Tasks

- [x] 1. Read the floor code and confirm design assumptions
  - Read the files listed in the design "To confirm" note
  - Decide the floor allocation case and write it into `design.md`
  - _Requirements: 2.1, 2.2, 2.3, 2.5_

- [x] 2. Backend rules and storage
  - [x] 2.1 Add `models.py`, `drafter.py` and `floors.py` with tests (`rules.py` not made)
    - Proposal validation in `drafter.problems`, floor choice in `floors.pick_floor`
    - _Requirements: 1.5, 1.6, 3.5, 3.8_
  - [x] 2.2 Add `store.py`
    - Atomic write; load `working` and `stuck` as `quiet` (in `service.py`)
    - _Requirements: 2.6, 7.5_
  - [x] 2.3 Add `team` fields to the agent model
    - `teamId`, `role`; keep stage-1 data readable
    - _Requirements: 1.2_

- [ ] 3. Backend service and tools
  - [x] 3.1 Implement `board.py` (the team board space). `bus.py` not made: the group chat is in `service.py`
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [x] 3.2 Implement `service.py`
    - Propose, edit, approve, reject, the chat, the routine, report to the Chief, remove a member, dismiss. Not built: user pause, stop, finish, keep
    - _Requirements: 1.4, 1.7, 3.9, 5.3, 5.4, 5.5, 5.6, 7.4_
  - [x] 3.3 Implement `tools.py` and serve them as the `polly-team` MCP server (`mcp_server.py`)
    - Caller identity from `POLLY_AGENT_ID`; tools by role
    - _Requirements: 3.3, 3.4, 3.6_
  - [ ] 3.4 (Removed: taken out when teams became group chats) Add the Lead-told hook
    - In `agents/service.send`; 500 character cap; non-blocking
    - _Requirements: 6.1, 6.2, 6.3_
  - [ ] 3.5 (Removed: replaced by @You tags and the Lead's `report_to_chief`) Add sign-off and handoff asks
    - Join the Needs you source
    - _Requirements: 3.6, 3.7, 5.1, 5.2_
  - [x] 3.6 Add routes and WS events
    - All `require_token`
    - _Requirements: 7.3_
  - [x] 3.7 Write service tests with fake agents
    - Approve, @You needs you, member stuck, dismiss removes the agents (no sign-off test)
    - _Requirements: 3.6, 3.8, 5.5, 7.4_
  - [ ] 3.8 Checkpoint: `cd backend && uv run ruff check . && uv run pytest`

- [ ] 4. Floors
  - [x] 4.1 Add team floor layout and level allocation
    - Lead desk plus the HQ members on an 8-desk floor; label from team name; floor key stays level and seed
    - _Requirements: 2.1, 2.2, 2.3_
  - [ ] 4.2 Widen the ready check
    - Characters and board mounted before the lift opens
    - _Requirements: 2.4_
  - [x] 4.3 Empty a dismissed floor (`waiting_floor` not needed: team levels have no top)
    - _Requirements: 2.5, 5.5_

- [ ] 5. Web data and proposal
  - [x] 5.1 Add `api.ts` and `teamsStore.ts`
    - _Requirements: 4.3, 7.1_
  - [ ] 5.2 (Not built) Add `proposalForm.ts` with tests
    - Same rules as the backend
    - _Requirements: 1.4, 1.5, 1.6_
  - [x] 5.3 Build `TeamProposalCard.tsx`
    - Approve, edit, decline; plain language; keyboard
    - _Requirements: 1.2, 1.3, 1.4, 1.7, 7.2_

- [ ] 6. (Removed: replaced by the team board space and team group chats in the staff list) Board and Teams tab
  - [ ] 6.1 (Removed: the board is a space, `board.py`) Add `boardLayout.ts` with tests
    - _Requirements: 4.1_
  - [ ] 6.2 (Removed: the floor's space screens show the team board) Build `WallBoard.tsx` on each team floor
    - Readable from the lobby side; click zooms to full screen
    - _Requirements: 4.1, 4.4_
  - [ ] 6.3 (Removed: replaced by `TeamsView.tsx` and `TeamStaffRow.tsx`) Build `TeamsTab.tsx` and enable the slot
    - Same data as the wall; pause and stop buttons
    - _Requirements: 3.9, 4.2, 4.3, 4.5_

- [x] 7. Handoff, keep and dismiss
  - [ ] 7.1 (Removed: replaced by the Lead's `report_to_chief`) Build `HandoffCard.tsx`
    - Summary, files, open points; shows in Needs you and Teams tab
    - _Requirements: 5.1, 5.2, 5.3_
  - [x] 7.2 Wire dismiss with confirmation (no Keep step)
    - _Requirements: 5.4, 5.5, 5.6_

- [ ] 8. Checkpoint
  - `make web-build`, backend lint and tests, `make build`
  - Manual: goal to Chief, edit and approve, floor in the lift, tasks on the wall and in the tablet, sign-off pause, handoff, keep, dismiss, restart mid-work, talk to a member and see the Lead told
  - Check both themes, keyboard only, plain browser
  - _Requirements: 1.4, 2.6, 4.3, 6.2, 7.1_
