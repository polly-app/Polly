# Implementation Plan: meeting-agent

## Overview

Phase 4 of `docs/plans/meeting-floor.md`. The host's agent in the meeting: brief and context, meeting mode, typed asks, the `polly-meeting` tools, board templates and boards to everyone. Python (`backend/`) and TypeScript (`web/`, `server/`). Needs `meeting-screens` merged first.

## Tasks

- [x] 1. Check the code before building
  - [x] 1.1 How `spaces/wiring.py` adds a tool server (`manager.mcp_providers`); how to open a second ACP session for one agent
  - [x] 1.2 ACP permission request kinds the harnesses send; where to refuse them
  - [x] 1.3 Memory scopes that exist today (`memory/`); the connected-apps gate's read and write split
  - [x] 1.4 The size cap in `server/src/limits.ts`
    - _Requirements: 2.2, 3.2, 5.5_
- [x] 2. Backend area `meetings/`
  - [x] 2.1 Models, store, service, routes, wiring
  - [x] 2.2 Meeting session with preamble and attachments; ended on remove or end
  - [x] 2.3 Read-only rules; "Let the agent make changes"
  - [x] 2.4 `polly-meeting` tool server and tools
  - [x] 2.5 Practice agent's meeting path; pytest
    - _Requirements: 1.5, 1.7, 2.1 to 2.5, 3.1 to 3.4, 5.1, 5.2, 5.5, 5.8, 6.1, 6.4_
- [x] 3. Protocol and office room
  - [x] 3.1 Agent, state, chat, ask, say, board, settings and suggest messages; guards
  - [x] 3.2 Room rules: host-only, ask policy, board storage and cap, chat buffer, rates
  - [x] 3.3 Tests
    - _Requirements: 1.6, 4.3, 4.4, 5.6, 6.2_
- [x] 4. Board templates
  - [x] 4.1 Kit classes for dashboard, timeline, takeaways, action items, decisions, compare, agenda
  - [x] 4.2 Kit docs the agent reads, one example each
    - _Requirements: 5.3_
- [x] 5. Web
  - [x] 5.1 `agentBridge.ts` (host only)
  - [x] 5.2 `BriefPanel.tsx`, `MeetingPanel.tsx` with chat and @asks
  - [x] 5.3 `MeetingAgent.tsx`: avatar, tag, state words
  - [x] 5.4 Board slots on `MeetingScreens.tsx`
    - _Requirements: 1.1 to 1.4, 2.4, 2.6, 4.1, 4.2, 4.5, 4.6, 5.4, 5.7_
- [x] 6. Checks
  - [x] 6.1 Practice agent end to end: host in the app, guest in a browser tab, ask, board on S2
  - [x] 6.2 `uv run pytest`, `uv run ruff check .`, web and server tests and typechecks
  - [x] 6.3 Steering (`product.md`, `tech.md` routes table, `structure.md`, `design.md`) and the specs index
    - _Requirements: 6.3, 6.4_
