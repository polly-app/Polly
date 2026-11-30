# Implementation Plan: agent-computers

## Overview

Needs `agents-one-real-agent`, `command-center` and `teams-and-floors` finished. Read `.kiro/steering/daytona-sandboxes.md` and the linked Daytona pages before coding. Order: read and confirm, provider and fake, service and tools, routes and stream, web pane, real-key check. Languages: Python (`backend/`) and TypeScript (`web/`). No Swift changes expected.

## Tasks

- [x] 1. Read and confirm design assumptions
  - Read the Daytona pages listed in the design, and the Python SDK page (parameter names differ from TypeScript)
  - Decide the live screen transport and write it into `design.md`
  - Read the agent removal path and how tool servers are hosted
  - `uv add "daytona<1"` in `backend/`
  - _Requirements: 4.1, 5.3_

- [x] 2. Provider layer
  - [x] 2.1 Add `provider.py` interface and models
    - _Requirements: 6.4_
  - [x] 2.2 Add `fake_provider.py` and `POLLY_SANDBOX_FAKE`
    - _Requirements: 6.4_
  - [x] 2.3 Add `daytona_provider.py` with `AsyncDaytona`
    - Labels, snapshot, auto-stop, network lists from settings
    - _Requirements: 1.2, 1.4, 2.1, 5.1_
  - [x] 2.4 Add settings in `config.py` and `.env.example`
    - Key never logged
    - _Requirements: 1.5, 5.6_

- [x] 3. Service
  - [x] 3.1 Add `store.py` and `service.py`
    - `ensure` with a per-agent lock, find by labels, atomic `computers.json`
    - _Requirements: 1.1, 1.3, 6.3_
  - [x] 3.2 Lifecycle: stop, delete, auto-restart, error handling
    - _Requirements: 1.6, 2.2, 2.6, 2.7_
  - [x] 3.3 Delete on agent removal and startup orphan cleanup
    - _Requirements: 2.3, 2.4, 2.5_
  - [x] 3.4 Control model: takeover, handback, 2 minute timer, agent note
    - _Requirements: 4.2, 4.3, 4.4, 4.6_
  - [x] 3.5 Tests with the fake provider
    - Parallel `ensure`, restart, cleanup, control timer
    - _Requirements: 6.4_

- [x] 4. Tools
  - [x] 4.1 Add `tools.py` and register on the local tool server
    - Caller identity from the session token; auto-start; wait while user controls; output capped
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.7_
  - [x] 4.2 `browser_type` refuses password fields
    - _Requirements: 3.6_
  - [x] 4.3 `request_login` through the approvals flow
    - Additions only; "Open computer" and "Not now"
    - _Requirements: 3.5_
  - [x] 4.4 Record last actions
    - _Requirements: 4.7_

- [x] 5. Routes and stream
  - [x] 5.1 Add routes with `Depends(require_token)` and `computer.*` events
    - _Requirements: 5.5_
  - [x] 5.2 Add `stream.py` live view proxy
    - Input only while `control == user`; frame cap; token never reaches the page
    - _Requirements: 4.1, 4.5, 5.3, 5.6_
  - [x] 5.3 Route and stream tests
    - _Requirements: 5.5_

- [x] 6. Web
  - [x] 6.1 Add `computerApi.ts`, `computerStore.ts`, `controlState.ts` with tests
    - _Requirements: 4.6, 6.1_
  - [x] 6.2 Add `ComputerPane.tsx` and `LiveView.tsx`; open the pane over the chat (`ComputerEntry.tsx`), with a chip in `PeopleTab`
    - States, buttons, last actions, delete confirm
    - _Requirements: 1.5, 1.6, 2.6, 2.7, 4.1, 4.2, 4.3, 4.7_
  - [x] 6.3 Wire the Needs you login ask to the pane
    - _Requirements: 3.5_
  - [x] 6.4 Themes, offline state, plain text
    - _Requirements: 6.1, 6.2_

- [x] 7. Checks
  - [x] 7.1 `cd backend && uv run ruff check . && uv run pytest`
  - [x] 7.2 `cd web && pnpm typecheck && pnpm test`
  - [x] 7.3 `make web-build`
  - [x] 7.4 Manual with a real key and a snapshot: an agent completes a task on its computer, the user logs in for it in its browser and hands back, the computer auto-stops, removing the agent deletes the sandbox, and the Daytona dashboard shows no `polly=1` leftovers
    - _Requirements: 2.1, 2.3, 4.1, 4.2, 4.3_
    - Done 2026-11-17 against the real account: the agent's tools were driven through its tool route (no LLM agent ran), and the sign-in was exercised by taking over and typing into GitHub's form without submitting it (no real credentials). Auto-stop, wake with files kept, orphan cleanup at startup, delete on removal and zero `polly=1` sandboxes afterwards were all checked. Findings are in design.md.
