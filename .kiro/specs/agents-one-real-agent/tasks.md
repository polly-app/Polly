# Implementation Plan: agents-one-real-agent

## Overview

Backend first, so the web can be tested against real events. Language: Python for `backend/`, TypeScript for `web/`, Swift only if the design check finds it needed.

## Tasks

- [ ] 1. Read the existing code and confirm design assumptions
  - Read the `agent-client-protocol` package API, `interior/Tablet.tsx`, `deskStore.ts`, `roster.ts`, `InteriorAgents.tsx`, and how the web reads backend port and token
  - Write findings into the "To confirm" note in `design.md`
  - _Requirements: 1.1, 5.1, 6.3_

- [ ] 2. Backend foundation
  - [ ] 2.1 Add models and state rules
    - `agents/models.py`, `agents/state.py` with `next_state` and `is_stuck`
    - Add `pytest` dev dependency and tests for the state rules
    - _Requirements: 3.3, 4.2, 4.4_
  - [ ] 2.2 Add the staff store
    - `agents/store.py` with atomic write, `.bak` on damaged file, `POLLY_DATA_DIR` setting in `config.py`
    - Tests: round trip, damaged file, unique name
    - _Requirements: 6.5, 7.1, 7.2, 7.4_
  - [ ] 2.3 Add the event fan-out
    - `agents/events.py`; wire `/ws` to subscribe clients (keep `ping`)
    - _Requirements: 1.2, 4.3_

- [ ] 3. Run a real agent over ACP
  - [ ] 3.1 Implement `agents/runtime.py`
    - Start the harness, handshake, new session, prompt, cancel, map updates to `ChatEvent`
    - Handle permission requests with a pending future the user resolves
    - _Requirements: 1.1, 1.2, 2.2, 3.1, 3.2_
  - [ ] 3.2 Implement `agents/service.py`
    - Hire, fire, send with queue, stop, new session, stuck watchdog
    - Terminate then kill on stop; deny open asks on shutdown
    - _Requirements: 1.3, 1.4, 2.4, 3.4, 4.4, 6.4, 8.4_
  - [ ] 3.3 Add transcripts
    - `agents/transcript.py` and `GET /agents/{id}/transcript`
    - _Requirements: 1.5_
  - [ ] 3.4 Add routes in `main.py`
    - All with `Depends(require_token)`; pydantic bodies
    - _Requirements: 8.3_
  - [ ] 3.5 Add a fake ACP harness script and service tests
    - Echo, ask permission, exit mid-turn, missing binary
    - _Requirements: 1.3, 1.4, 3.1, 3.4_
  - [ ] 3.6 Checkpoint: run `cd backend && uv run ruff check . && uv run pytest`

- [ ] 4. Web data layer
  - [ ] 4.1 Add `agentsApi.ts` and `agentStore.ts`
    - Reducer for WS events; offline mode in a plain browser
    - _Requirements: 1.2, 8.2_
  - [ ] 4.2 Add `bodyLanguage.ts` with tests
    - _Requirements: 4.2_
  - [ ] 4.3 Add `tabletCamera.ts` with tests
    - Finite poses for every desk; return pose restore
    - _Requirements: 5.2, 5.3, 5.5_

- [ ] 5. Chat screen
  - [ ] 5.1 Build `ChatScreen.tsx` and `chat.css`
    - Messages, activity steps, file rows, stop button, Enter and Shift+Enter, queued message
    - Brand tokens only; both themes
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 8.1_
  - [ ] 5.2 Build the permission card
    - Plain-words ask, allow once, deny once, keyboard keys
    - _Requirements: 3.1, 3.2, 3.3_

- [ ] 6. Desks, bodies and camera
  - [ ] 6.1 Show real agents at desks
    - Replace fake roster entries with store agents; free-desk choice
    - _Requirements: 4.1, 4.5, 6.3_
  - [ ] 6.2 Play body language and markers
    - Clip per state; marker for needs you; update within 1 s
    - _Requirements: 4.2, 4.3_
  - [ ] 6.3 Add the tablet click and `TabletZoom.tsx`
    - Zoom in, focus input, Esc back, reduced motion, mid-zoom safety
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [ ] 7. Hire and fire
  - [ ] 7.1 Build `HireDialog.tsx`
    - Name, look, harness (disabled if not installed), instructions
    - _Requirements: 6.1, 6.2, 6.5, 6.6_
  - [ ] 7.2 Add fire with confirm
    - _Requirements: 6.4_

- [ ] 8. Checkpoint
  - `make web-build`, `cd backend && uv run ruff check .`, backend tests
  - Manual run with a real CLI: message, permission allow and deny, stop, restart, fire
  - Check both themes and a plain browser
  - _Requirements: 7.2, 7.3, 8.1, 8.2, 8.4_
