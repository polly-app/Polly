# Implementation Plan: dev-mcp

## Overview

A dev-only MCP tool server, `polly-dev` (`tools/dev-mcp/`, Node), plus one page hook (`web/src/office/dev/`). Order: task 1 first. Then 2 and 3 in parallel. Then 4, 6 and 7 in parallel (4 needs 2 and 3; 6 and 7 need 2). Then 5 (needs 4). Task 8 last.

## Tasks

- [x] 1. Probe: headless Chrome on this Mac
  - [x] 1.1 Open `office.html?skipIntro` from the Vite dev server with `playwright-core` and the installed Chrome
  - [x] 1.2 Try ANGLE Metal and SwiftShader; record time to first frame, P95 frame time, draw calls outdoors
  - [x] 1.3 Check fake mic and camera reach LiveKit with the flags in `#livekit-voice`
  - [x] 1.4 Write the chosen flags under "Chrome" in `design.md`
    - _Requirements: 3.1, 3.4, 7.5_
- [x] 2. Tool server and stack
  - [x] 2.1 `tools/dev-mcp/` project, `src/main.ts`, `src/run.ts` (run folder, clipping, scrubbing), `.gitignore` entry for `.runs/`
  - [x] 2.2 `stack_up`, `stack_down`, `stack_status`: spawn, ready lines, process groups, reuse of running ports, fakes on by default, own `POLLY_DATA_DIR`
  - [x] 2.3 `.kiro/settings/mcp.json` entry
  - [x] 2.4 vitest: scrubbing, fake env, ready-line parsing
    - _Requirements: 1.1 to 1.5, 2.1 to 2.9, 11.1 to 11.4_
- [x] 3. Page hook
  - [x] 3.1 `web/src/office/dev/` (`enabled`, `install`, `areas`, `go`, `view`, `settle`, `perfBridge`), dynamic import from `main.tsx`
  - [x] 3.2 `registerDevArea` readers next to their stores: player, tablet, map, meeting, voice, multiplayer, games, departments, agents
  - [x] 3.3 vitest for `areas` and `enabled`; check a production build has no `__polly` in its main chunk
    - _Requirements: 10.1 to 10.5, 4.1_
- [x] 4. Page, moving, looking
  - [x] 4.1 `page_open`, `page_close` (fake media, size, scale), `logs` (page, backend, server)
  - [x] 4.2 `go_to`, `do` (key, hold, walkTo, look, click, type, wait), `state`
  - [x] 4.3 `screenshot` (view, element, settle), `contact_sheet`
    - _Requirements: 3.1 to 3.6, 4.1 to 4.4, 5.1 to 5.3, 6.1 to 6.5_
- [x] 5. Perf
  - [x] 5.1 `budgets.ts` from `#3d-performance`; `perf`, `benchmark`, `perf_compare`
  - [x] 5.2 vitest for budget checks and compare
    - _Requirements: 7.1 to 7.5_
- [x] 6. Agents
  - [x] 6.1 `client.ts`, `turn.ts`; `agents_list`, `agent_send`, `agent_events`, `agent_cancel`, `approvals_list`, `approval_answer`
  - [x] 6.2 vitest for turn folding from recorded `/ws` events; one live run on the practice harness
    - _Requirements: 8.1 to 8.6_
- [x] 7. Multiplayer bots
  - [x] 7.1 `bot.ts` on `@polly/net`; `office_share`, `peers_add`, `peers_do`, `peers_remove`
  - [x] 7.2 vitest for message shapes and the change-only loop; one live run: 3 bots join a meeting a page hosts
    - _Requirements: 9.1 to 9.7_
- [x] 8. Docs and a full loop
  - [x] 8.1 `.kiro/steering/dev-mcp.md` (manual, `#dev-mcp`): tools, a loop per area (3D, agents, multiplayer), what it cannot test
  - [x] 8.2 `structure.md`, `tech.md` entries
  - [x] 8.3 One end-to-end run: stack up, page, go to the Meeting floor, 2 bots join, screenshot, perf, an agent turn with an approval, stack down
    - _Requirements: 12.1 to 12.3_
