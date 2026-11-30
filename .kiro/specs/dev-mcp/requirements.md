# Requirements Document

## Introduction

A dev-only MCP tool server, `polly-dev`, that lets a coding agent (Kiro, in the IDE or Kiro Crew) run Polly, drive it, look at it and measure it, then fix what it finds in the same turn. Asked for by the owner on 2026-11-30.

Today every check is a one-off: a script to open headless Chrome, a console line to read a store (`window.__explore`, `__map`, `__meeting`, `__games`, `__departments` and others, each different), the perf benchmark started by hand (`web/src/office/perf/`), two browser tabs and Node bots for multiplayer, and the owner telling the agent what broke. The 14 `*/mcp_server.py` tool servers are for Polly's own agents, not for the agent building Polly.

Three areas matter most:
- **3D:** go to a place, look (one picture), and measure against the budgets in `#3d-performance`.
- **ACP agents:** send a message to an agent, follow its turn step by step, answer its approvals and asks.
- **Multiplayer:** add bot people to a shared office, have them walk, join a meeting, share a screen.

Out of scope: driving the Mac app's `WKWebView` or its Swift (the computer-use tool covers a few hand checks), real-display numbers (ProMotion), shipping any part of this in the app or the web build for users, a test runner that replaces vitest or pytest.

Builds on `agents-one-real-agent`, `office-performance-and-feel`, `multiplayer-presence`, `meetings`, `meeting-screens`, `map-and-teleport`. Works against the AWS server from `aws-move`, which replaced the Cloudflare Worker.

**Terms.**
- Dev agent: the coding agent that calls `polly-dev` (not one of Polly's staff).
- Stack: the processes `polly-dev` starts: the backend, the Vite dev server, the multiplayer server.
- Page: one headless Chrome tab on the office page, driven by `polly-dev`.
- Hook: `window.__polly`, the one page object `polly-dev` talks to.
- Bot: a scripted person in a shared office, run by `polly-dev` over the real presence socket.
- Fakes: the `POLLY_*_FAKE` stand-ins and `POLLY_PRACTICE_HARNESS`.

## Requirements

### 1. One tool server, dev only

**User story:** As the dev agent, I want one tool server I can connect to, so every check uses the same tools.

1. `polly-dev` SHALL be a stdio MCP server in its own pnpm project, `tools/dev-mcp/`.
2. It SHALL NOT be part of `make build`, `make web-build`, the app bundle or `web/dist`.
3. The workspace SHALL list it in `.kiro/settings/mcp.json`, so Kiro in this repo can connect to it.
4. Each tool SHALL return short JSON and say what failed in words, never a bare stack trace.
5. Tool output SHALL NOT contain the backend token, an API key or a full invite code (`codeHint` only).

### 2. Starting and stopping the stack

**User story:** As the dev agent, I want to start the whole app with one call, so I do not set it up by hand each time.

1. `stack_up({ parts?, fakes? })` SHALL start any of `backend`, `web`, `server` (default all three) and return their addresses when each is ready.
2. The backend SHALL bind `127.0.0.1` with a fresh token per run, read from its `POLLY_BACKEND_READY port=<n>` line.
3. Fakes SHALL be on by default (all of `POLLY_PRACTICE_HARNESS`, `POLLY_VOICE_FAKE`, `POLLY_SANDBOX_FAKE`, `POLLY_APPS_FAKE`, `POLLY_IMAGES_FAKE`, `POLLY_COMPANION_FAKE`).
4. Turning a fake off SHALL need its name in `fakes.off`, and the result SHALL say which real services are now in use.
5. The backend SHALL use its own data folder under the run folder (`POLLY_DATA_DIR`), never `~/Library/Application Support/Polly/`, unless `dataDir` is passed.
6. A part already running on its port SHALL be reported and reused, not started twice.
7. `stack_down()` SHALL stop every process `polly-dev` started, and only those.
8. `stack_status()` SHALL say what runs, where, and since when.
9. When `polly-dev` exits, every process it started SHALL stop.

### 3. The page

**User story:** As the dev agent, I want a real office page I can drive, so I test what the user sees.

1. `page_open({ peer?, query? })` SHALL open the office in headless Chrome with `?skipIntro&dev&backend=…&token=…` and wait until the world is ready (the hook says `ready`).
2. It SHALL report load time, the time to ready, and any console errors on the way.
3. Several pages MAY be open at once (one per person); each has an id.
4. Chrome SHALL get fake media devices, with the flags in `#livekit-voice` (in-process audio service, a tonal fake mic, a fake camera picture).
5. The window size and device scale SHALL be settable, default 1440 x 813 at scale 2 (the benchmark's).
6. `page_close(id)` SHALL close one page.

### 4. Going places and doing things

**User story:** As the dev agent, I want to move and act like a person, so I can reach any feature.

1. `go_to(place)` SHALL teleport to any place id from `map/mapModel.ts` (`parsePlace`): the spawn, the plaza, a building, a floor, a person.
2. `do(actions)` SHALL run a list of steps in order: press a key, hold a key for a time, walk to a point, turn to look at something, click a tablet section, type text, wait for a time or for a condition.
3. Every step SHALL go through the same input path a person uses (keys, the tablet's DOM), not by setting a store.
4. `do` SHALL stop at the first step that fails and say which and why.

### 5. Reading state

**User story:** As the dev agent, I want to read what the app thinks, so I check facts and not only pictures.

1. `state(area?)` SHALL return a JSON copy of one area or all: player (position, floor, building, seated), tablet (open, section), map, meeting, voice link, multiplayer (peers), games, departments, agents as the page sees them.
2. The result SHALL be clipped to a size limit, and say so when clipped.
3. `logs({ since?, level? })` SHALL return console messages and page errors, and the backend's and server's log lines, each tagged with its source.

### 6. Looking

**User story:** As the dev agent, I want a picture of what the camera sees, so I can judge a look myself.

1. `screenshot({ page?, element?, view? })` SHALL save a PNG under the run folder and return its absolute path.
2. `view` SHALL accept a named camera (the follow camera, a fixed shot from a place id, a free position and target).
3. `element` SHALL accept a DOM selector, for a picture of one panel or card.
4. `screenshot` SHALL wait for loading to settle before it shoots (no pending textures, a set number of frames drawn).
5. `contact_sheet(shots)` SHALL take several views and tile them into one PNG (the preview loop in `#3d-assets`).

### 7. Measuring

**User story:** As the dev agent, I want numbers against the budgets, so I know a change did not make things slower.

1. `perf({ seconds?, place? })` SHALL report draw calls, triangles (every pass, shadows and probes included), programs, frame time P50 and P95, long frames over 50 ms, and texture memory.
2. Each number SHALL carry its budget from `#3d-performance` and say over or within.
3. `benchmark()` SHALL run the existing benchmark (`perf/benchmarkRun.ts`) and return its report.
4. `perf_compare(a, b)` SHALL show two saved reports side by side with the change.
5. Every result SHALL say it is headless Chrome, not a real display.

### 8. Agents over ACP

**User story:** As the dev agent, I want to drive Polly's agents, so I can test the agent engine and the chat end to end.

1. `agents_list()` SHALL list the staff (id, name, harness, state).
2. `agent_send({ agentId, text, wait? })` SHALL send a message and, with `wait`, return when the turn ends: the reply, each step (kind, title, status), plan entries, and any approval or ask raised.
3. `agent_events({ agentId, since? })` SHALL return the `/ws` events for that agent as a list.
4. `approvals_list()` and `approval_answer({ id, choice })` SHALL show and answer approvals and asks.
5. `agent_cancel(agentId)` SHALL stop a running turn.
6. With the practice harness, a full turn SHALL need no account and no network.

### 9. Multiplayer bots

**User story:** As the dev agent, I want other people in the office, so I can test shared features alone.

1. `office_share()` SHALL make a shared office on the local multiplayer server and return its invite (code shown only as `codeHint`).
2. `peers_add({ count, names? })` SHALL add bots that connect over the real presence socket, using `@polly/net`.
3. `peers_do({ id, actions })` SHALL make a bot walk a path, go to a floor, talk (voice state), sit, join or leave a meeting, ask to join, claim or release a screen.
4. Bots SHALL send at the same rate and with the same change rules as a client (100 ms, change-only).
5. A bot that needs real media (a share, a voice) SHALL be a page from requirement 3 instead.
6. `peers_remove(id?)` SHALL disconnect one bot or all.
7. The bots SHALL work against the local server and the deployed AWS server, by address only.

### 10. The page hook

**User story:** As a developer, I want one stable hook, so the tools do not break when a store's insides change.

1. `window.__polly` SHALL exist only when the page has `?dev`, and only in a dev server build or a build with `VITE_POLLY_DEV_HOOK=1`.
2. Its code SHALL load by dynamic import, so a normal build carries none of it in the main chunk.
3. It SHALL offer `ready`, `state(area)`, `goTo(place)`, `view(camera)`, `settle()`, `perf.sample(seconds)` and `perf.benchmark()`.
4. Each feature folder SHALL add its own area through `registerDevArea(name, read)`, like `registerHubSlot`.
5. The existing `window.__*` hooks MAY stay; the tools SHALL use only `__polly`.

### 11. Safety

1. The tool server SHALL talk only to `127.0.0.1` addresses it started or was given.
2. It SHALL NOT deploy, push, or run `cdk`, `make server-deploy` or anything that touches AWS.
3. It SHALL NOT read `settings.json`, `.env`, or `server/.dev.vars` values; it MAY check that they exist.
4. Run files (pictures, reports, logs, data folders) SHALL go under `tools/dev-mcp/.runs/` (git-ignored), or `POLLY_DEV_OUT`.

### 12. Docs

1. A manual steering doc, `.kiro/steering/dev-mcp.md` (`#dev-mcp`), SHALL list the tools, a check loop for each area, and what it cannot test.
2. `structure.md` and `tech.md` SHALL list `tools/dev-mcp/` and its commands.
3. `.kiro/specs/README.md` SHALL have a row for this spec.
