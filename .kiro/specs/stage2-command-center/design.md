# Design Document

## The shared contract (as this stage reads it)

Agent record: `id`, `name`, `appearance`, `harness`, `instructions`, `role` (`chief` | `lead` | `member`), `teamId` (nullable), `desk` (`{ level, index }`), `state` (`idle` | `working` | `needs_you` | `stuck` | `offline`), `currentTask`.

Routes, all behind `require_token`: `GET/POST /agents`, `DELETE /agents/{id}`, `POST /agents/{id}/messages` (`{ text }`), `POST /agents/{id}/cancel`, `POST /approvals/{id}` (`{ decision, text? }`).

`/ws` events: `agent.created`, `agent.updated`, `agent.removed` (carry `agent` or `agentId`), `agent.message` (`agentId`, `messageId`, `role`, `text`, `done`: chunks of one message share a `messageId`), `agent.activity` (`agentId`, `text`), `approval.requested` (`approval`), `approval.resolved` (`approvalId`, `decision`).

The contract does not spell out the approval shape or how a page first learns the pending list. This stage assumes:

- Approval: `{ id, agentId, kind: "approval" | "question", title, detail, options: [{ id, label, kind: "allow" | "deny" | "other" }], createdAt }`. A question has no options and is answered with `text`.
- `GET /approvals` returns the pending ones, and `GET /agents/{id}/messages` returns the history. Both are additions; if Stage 1 names them differently only `hub/connection.ts` changes.

## Backend: `backend/src/polly_backend/chief/`

- `contract.py`: pydantic models of the contract above.
- `service.py`: `AgentService`, the small interface the Chief and the voice layer need (list, create, remove, send message, cancel, resolve approval, subscribe to events). Stage 1's engine will implement it; until then the fake does.
- `chief.py`: makes sure the Chief exists (`ensure_chief`), holds its instructions, and builds the MCP server entry for its session (`chief_mcp_server`).
- `mcp_server.py`: the tool server. A stdio MCP server written with the standard library only (newline-delimited JSON-RPC: `initialize`, `tools/list`, `tools/call`). Tools: `list_agents`, `list_harnesses`, `hire_agent`, `brief_agent`, `remove_agent`. Each tool calls the backend's own HTTP routes with the token from its environment (`POLLY_URL`, `POLLY_TOKEN`), so hiring really goes through `POST /agents`.
- `settings_store.py`: voice settings in `~/Library/Application Support/Polly/settings.json` (mode 600). `POLLY_GEMINI_API_KEY` or `GEMINI_API_KEY` in the environment wins. Routes `GET/PUT /settings/voice` never return the key, only `hasKey`.
- `voice.py`: the interpreter. WebSocket `/voice?token=&agentId=`. The page sends 16 kHz PCM16 microphone audio as binary frames; the backend holds the Gemini Live session (the key never reaches the page) and sends 24 kHz PCM16 speech back, plus JSON frames for state and transcripts. Gemini gets one tool, `tell_agent(instruction)`: the backend posts the instruction to the agent, waits for the turn to end, and returns the reply cut to a short length with a note that the full text is on screen. The system instruction tells it to speak one or two sentences and never read long output.
- `fake/`: the stand-in for Stage 1, deleted at merge.
  - `store.py`: in-memory agents, messages, approvals, an event bus, and the contract routes.
  - `acp_session.py`: a minimal ACP client that runs the Chief on the first installed harness, with the MCP server attached. Permission requests become approvals. With no harness installed, a scripted responder answers and calls the same tools so the flow still works.
  - Other agents get a scripted responder (echo, plus a sample approval and question).

`main.py` gets three small additions: CORS for the web surfaces, `chief.mount(app, require_token, settings)`, and attaching `/ws` sockets to the event bus.

## Web: `web/src/office/hub/`

- `contract.ts`: the contract types.
- `connection.ts`: finds the backend (`?backend=&token=` in a browser, an `office.backend` bridge message in the app), wraps fetch and the `/ws` socket with reconnect.
- `hubStore.ts`: agents, approvals and chat history, fed by the backend or by `fake/fakeBackend.ts` when no backend answers. One interface (`HubSource`) covers both.
- `hubUi.ts`: open or closed, current tab, which agent's chat is open.
- `Hub.tsx` and `hub.css`: the flat tablet screen (DOM over the canvas, like the HUD). Tabs: `PeopleTab`, `NeedsYouTab`, `ChatPane`, `SlotTab` (Map, Teams), `SettingsTab`.
- `slots.ts`: `registerHubSlot("map" | "teams", Component)` for later stages.
- `hubKeys.ts`: pure key handling (testable): Tab and Esc, tab numbers, list navigation and option keys in Needs you.
- `HubCamera.tsx`: inside the canvas. Eases the camera field of view in while the tablet is open (a zoom that works whatever owns the camera) and back out on close.
- `HubButton.tsx`: the small HUD button with the Needs you count.
- `office/ChiefOffice.tsx`: mounted on the top floor from `InteriorAgents.tsx` (one added line). Draws the Chief at the assistant's desk and `DeskTablet.tsx`, a procedural tablet (a thin rounded slab with a lit screen, no logo, button or notch) on the executive desk. Click or E opens the hub.
- `voice/`: `voiceClient.ts` (microphone capture through an AudioWorklet, the `/voice` socket, gap-free playback), `voiceStore.ts`, `voiceTarget.ts` (open chat, else nearest desk, else Chief), `VoicePill.tsx`.

## Keys

Tab: tablet. Esc: close. 1 to 6: tabs. T: talk. E: use the desk tablet when next to it. Existing keys are untouched.

## Themes

The tablet screen uses the brand CSS variables only. The desk tablet body uses the interior palette's dark neutral and the screen glow uses `brand` from `brand.ts`, so both themes are covered without new palette entries.

## What cannot be checked here

- There is no Gemini key on this machine, so the live voice path is built and unit-tested against a stand-in session, not verified end to end.
- Microphone capture inside the app needs the web view to grant capture and a secure context; it is checked in a browser only.
