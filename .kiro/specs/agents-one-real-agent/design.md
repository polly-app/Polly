# Design Document: agents-one-real-agent

## Overview

The backend owns agents. It stores staff, runs one ACP session per active agent and pushes events over `/ws`. The web office renders staff from that state and shows the chat screen on the desk tablet. Swift only relays the backend port and token, as it does today.

Rule: every decision that varies with input (state from events, stuck timeout, desk choice, camera targets) is a pure function with tests. Components feed them input and apply output.

**To confirm in implementation** (not read when this was written): the exact API of the `agent-client-protocol` Python package (client class, how permission requests and file writes arrive); whether `web/src/office/interior/Tablet.tsx`, `deskStore.ts`, `roster.ts`, `InteriorAgents.tsx` and `agentBehavior.ts` can host real agents or only fake ones; how `OfficeScene.tsx` moves the camera for the Lift and Explore modes, so the tablet zoom reuses it.

## Architecture

```mermaid
flowchart LR
  subgraph Web["web/src/office"]
    CH[Chat screen] --> ST[agentStore]
    DK[Desk + Character + Tablet] --> ST
    CAM[tabletCamera] --> DK
    ST --> API[agentsApi.ts]
  end
  API -- HTTP + WS --> BE
  subgraph BE["backend/src/polly_backend"]
    R[routes in main.py] --> SV[agents/service.py]
    SV --> STO[agents/store.py staff.json]
    SV --> RT[agents/runtime.py one ACP session per agent]
    RT -- stdio JSON-RPC --> CLI[(CLI harness)]
    SV --> EV[agents/events.py fan-out to /ws]
  end
```

## Backend

New package `backend/src/polly_backend/agents/`.

| File | Job |
| --- | --- |
| `models.py` | Pydantic models: `Agent`, `AgentCreate`, `AgentState`, `ChatEvent`, `PermissionRequest`. |
| `store.py` | Reads and writes `staff.json` in the app support folder (path from a `POLLY_DATA_DIR` setting). Writes to a temp file then renames. Keeps a `.bak` copy of a damaged file. |
| `state.py` | Pure: `next_state(state, event, now)` and `is_stuck(last_progress, now, limit)`. |
| `runtime.py` | Starts the harness command from `harnesses.py`, runs the ACP handshake, `session/new`, `session/prompt`, `session/cancel`. Turns ACP updates into `ChatEvent`s. Answers permission requests when the user decides. |
| `service.py` | Hire, fire, list, send, stop, new session. Holds runtimes by agent id. Runs the stuck watchdog. |
| `events.py` | Fan-out of events to every connected `/ws` client. |
| `transcript.py` | Saves the current session's messages per agent as JSON lines, so a restart shows them. |

### Routes (all `Depends(require_token)`)

| Route | Job |
| --- | --- |
| `GET /agents` | List staff with state. |
| `POST /agents` | Hire. Body: name, look, harness id, instructions. |
| `DELETE /agents/{id}` | Fire. Stops the process. |
| `POST /agents/{id}/messages` | Send text. Queues if a turn runs. |
| `POST /agents/{id}/stop` | Cancel the turn. |
| `POST /agents/{id}/session` | Start a new session. |
| `GET /agents/{id}/transcript` | Past messages of the current session. |
| `POST /agents/{id}/permissions/{request_id}` | Body: `allow` or `deny`. |

### WebSocket events

All carry `type` and `agentId`. Types: `agent.state`, `agent.message.delta`, `agent.message.done`, `agent.activity` (tool name, plain label, status), `agent.file` (path, action), `agent.permission` (id, plain text), `agent.permission.closed`, `agent.error`. The client sends nothing new on `/ws`.

### State rules

```mermaid
stateDiagram-v2
  [*] --> offline: saved, not started
  offline --> idle: process ready
  idle --> working: message sent
  working --> needs_you: permission asked
  needs_you --> working: user answers
  working --> idle: turn ends ok
  working --> stuck: error or no progress limit
  stuck --> working: user sends again
  working --> offline: process exits
```

A restart loads staff as **idle** (Requirement 7.2). The word "offline" is used only after a process exited, or when the CLI is missing. Saved staff with no process show as idle and start on the first message (Requirement 7.3).

### Process safety

- The harness is started with the argument list from the catalog, never through a shell. The working folder is a per-agent folder under the data directory.
- Instructions are sent as the first prompt context in the session, not as command arguments.
- On fire, stop, or backend exit, the process gets terminate, then kill after 3 seconds. The existing orphan watcher stays.
- Logs hold ids and states only. No message text.
- Permission asks left open when the backend stops are treated as denied.

## Web

New folder `web/src/office/agents/`.

| File | Job |
| --- | --- |
| `agentsApi.ts` | Typed HTTP calls and the WebSocket client with reconnect. Reads port and token from the native bridge. In a plain browser it reports `offline`. |
| `agentStore.ts` | One store of agents, messages, activity, files, pending permissions. Reduces WS events. |
| `bodyLanguage.ts` | Pure: state to animation clip name and marker. |
| `ChatScreen.tsx` + `chat.css` | The flat chat UI. Uses brand tokens through CSS variables. |
| `HireDialog.tsx` | Name, look picker (reuses the avatar catalog and `AvatarPanel`), harness list, instructions. |
| `tabletCamera.ts` | Pure: camera pose for a desk's tablet, plus the saved return pose. |
| `TabletZoom.tsx` | Runs the zoom in and out, handles Esc and reduced motion. |

Existing files to extend, after checking them: desk placement in `interior/deskStore.ts` and `interior/assignment.ts` (free desk), characters in `interior/InteriorAgents.tsx` and `characters/pose.ts` (clips for the five states), the tablet in `interior/Tablet.tsx`. If the existing tablet is a different feature, a new `DeskTablet` is added beside it.

### Camera

1. Click on a desk tablet sets `zoomTarget = agentId` and saves the current camera pose.
2. The camera eases to `tabletCamera(desk)` over 600 ms. The chat screen fades in over the tablet and takes focus.
3. Esc or the close button reverses it. If a new click or a window close arrives mid-zoom, the zoom ends at the nearest valid pose (the saved pose when closing).
4. Reduced motion: a 150 ms cross-fade, no camera move.

### Themes and plain browser

Chat colors are `var(--polly-*)` variables. Marker colors in 3D come from `brand.ts`. No brand hex is added. In a plain browser the bridge `send` only logs, so the store starts in the `offline` mode and shows a banner. Nothing throws.

### Hire and desks

Free desk = first desk with no agent, by stable order. If no desk is free, hire is refused with a clear message (more desks come with floors later). The hire dialog calls `GET /harnesses` and disables entries where `installed` is false.

### Swift

No new native code is required for chat. The window already passes backend port and token through the bridge; the design check confirms the web page can read them. If it cannot, add one bridge message `backend.info` in `WebSurface.swift` and `bridge.ts` on both sides in the same change.

## Error handling

| Case | Result |
| --- | --- |
| Harness binary missing | `POST /agents/{id}/messages` returns a clear error. The chat shows "Install `claude` to use this agent". |
| ACP handshake fails | Agent goes to stuck with the reason. |
| Process exits mid-turn | Agent goes to offline. Partial reply is kept. |
| `staff.json` damaged | Copy to `.bak`, start empty, banner to the user. |
| WS drops | Client reconnects with backoff, then reloads `GET /agents` and the transcript. |
| Two agents with one name | Hire is refused. |

## Testing

No test suites exist yet. This spec adds both.

- Backend: `pytest` added as a dev dependency. Tests for `state.py`, `store.py` (round trip, damaged file) and `service.py` with a fake ACP harness script that echoes, asks permission and exits.
- Web: vitest and fast-check (check whether `office-performance-and-feel` already added them). Properties: state machine never leaves the five states; the stuck rule; free-desk choice is stable; `tabletCamera` returns finite poses.
- Manual: one real run with Claude Code or Kiro, one permission allow, one deny, one stop, restart, fire.
