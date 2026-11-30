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
    CAM[TabletZoom + tabletFocus] --> DK
    ST --> API[backend.ts]
  end
  API -- HTTP + WS --> BE
  subgraph BE["backend/src/polly_backend"]
    R[agents/routes.py] --> SV[agents/manager.py]
    SV --> STO[agents/store.py agents.json]
    SV --> RT[agents/session.py one ACP session per agent]
    RT -- stdio JSON-RPC --> CLI[(CLI harness)]
    SV --> EV[agents/events.py fan-out to /ws]
  end
```

## Backend

New package `backend/src/polly_backend/agents/`.

| File | Job |
| --- | --- |
| `models.py` | Pydantic models: `AgentRecord`, `CreateAgent`, `UpdateAgent`, `AgentState`, `Message`, `Activity`, `Approval`, `Decide`, `Transcript`. |
| `store.py` | Reads and writes `agents.json` in the app support folder (path from a `POLLY_DATA_DIR` setting). Writes to a temp file then renames. A damaged entry is skipped. Also keeps `transcripts/<id>.json` (the last 300 items) and `workspaces/<id>/`. |
| `state.py` | (Not built: states are set in `manager.py`) Pure: `next_state(state, event, now)` and `is_stuck(last_progress, now, limit)`. |
| `session.py` | Starts the harness command from `harnesses.py`, runs the ACP handshake, `session/new`, `session/prompt`, `session/cancel`. Turns ACP updates into messages and activities. Answers permission requests when the user decides. |
| `manager.py` | Hire, fire, list, send, cancel, clear the chat. Holds runtimes by agent id. (Not built) The stuck watchdog. |
| `events.py` | Fan-out of events to every connected `/ws` client. |
| `routes.py` | The FastAPI router for the routes below. |

### Routes (all `Depends(require_token)`)

| Route | Job |
| --- | --- |
| `GET /agents` | List staff with state. |
| `POST /agents` | Hire. Body: name, look, instructions (a harness id is not used: the office's harness is). |
| `DELETE /agents/{id}` | Fire. Stops the process. |
| `POST /agents/{id}/messages` | Send text. Queues if a turn runs. |
| `POST /agents/{id}/cancel` | Cancel the turn. |
| `DELETE /agents/{id}/messages` | Clear the chat and end the session. |
| `GET /agents/{id}/transcript` | Past messages of the current session. |
| `POST /approvals/{id}` | Body: `decision`, `allow` or `deny` (or one of the ask's own option ids). |

### WebSocket events

Types: `agent.created`, `agent.updated` (the record, with its state), `agent.removed`, `agent.message` (the whole message, with `delta` and `done`), `agent.activity` (tool, plan, thought or file step, with title and status), `approval.requested`, `approval.resolved`. On connect the server sends a `hello` snapshot. The client sends nothing new on `/ws`.

### State rules

```mermaid
stateDiagram-v2
  [*] --> idle: saved, not started
  [*] --> offline: office harness not set up
  idle --> working: message sent
  working --> needs_you: permission asked
  needs_you --> working: user answers
  working --> idle: turn ends ok
  working --> stuck: error or no progress limit
  stuck --> working: user sends again
  working --> stuck: process exits
```

A restart loads staff as **idle** (Requirement 7.2). The word "offline" is used only when the office's harness is missing or not set up. Saved staff with no process show as idle and start on the first message (Requirement 7.3).

### Process safety

- The harness is started with the argument list from the catalog, never through a shell. The working folder is a per-agent folder under the data directory.
- Instructions are sent as the first prompt context in the session, not as command arguments.
- On fire, stop, or backend exit, the session gets up to 6 seconds to end, then the process is killed. The existing orphan watcher stays.
- Logs hold ids and states only. No message text.
- Permission asks left open when the backend stops are cancelled.

## Web

New folder `web/src/office/agents/`.

| File | Job |
| --- | --- |
| `backend.ts` | Typed HTTP calls and the WebSocket client with reconnect. Reads URL and token from the native bridge. In a plain browser it reports `disconnected`. |
| `agentStore.ts` | One store of agents, messages, activity, files, pending permissions. Reduces WS events. |
| `stateBody.ts` | Pure: state to animation clip name and marker. |
| `DeskChat.tsx` | The flat chat UI: the tablet's chat (`hub/ChatPane.tsx`, `hub/chat/AgentChat.tsx`) beside the agent's files. Uses brand tokens through CSS variables. |
| `HireDialog.tsx` | (Not built: hiring is from the Marketplace, `marketplace/HireSheet.tsx`, or by asking the Chief) Name, look picker (reuses the avatar catalog and `AvatarPanel`), harness list, instructions. |
| `tabletFocus.ts` | Which agent's chat is open and the zoom phase (in, open, out). |
| `TabletZoom.tsx` | Runs the zoom in and out from the tablet's place, handles Esc and reduced motion. |

Existing files to extend, after checking them: desk placement in `interior/deskStore.ts` and `interior/assignment.ts` (free desk), characters in `interior/InteriorAgents.tsx` and `characters/pose.ts` (clips for the five states), the tablet in `interior/Tablet.tsx`. If the existing tablet is a different feature, a new `DeskTablet` is added beside it.

### Camera

1. Click on a desk tablet calls `tabletFocus.open(agentId, { fromTablet: true })`. Each frame `TabletZoom` blends the camera from where its owner put it and puts it back after rendering, so no pose is saved.
2. The camera eases to a point in front of the tablet over 700 ms. The chat screen fades in over the tablet and takes focus.
3. Esc or the close button reverses it. If a new click or a window close arrives mid-zoom, the zoom ends at the nearest valid pose (the saved pose when closing).
4. Reduced motion: a 220 ms cross-fade, no camera move.

### Themes and plain browser

Chat colors are `var(--polly-*)` variables. Marker colors in 3D come from `brand.ts`. No brand hex is added. In a plain browser the bridge `send` only logs, so the store starts in the `offline` mode and shows a banner. Nothing throws.

### Hire and desks

Free desk = the lowest free desk (8 a floor) on an open-office floor in use or floor 1, else desk 0 of the lowest floor nobody uses. Hire is never refused for want of a desk. (Removed: the harness list, since every agent runs on the office's harness) The hire dialog calls `GET /harnesses` and disables entries where `installed` is false.

### Swift

`OfficeView.swift` answers the page's `backend.get` with `backend.info { url, token }`, and sends it again when the backend is ready. The page side is `web/src/office/agents/backend.ts`.

## Error handling

| Case | Result |
| --- | --- |
| Harness missing or not set up | The agent shows as offline with "... Open Settings, Agent harness." |
| ACP handshake fails | Agent goes to stuck with the reason. |
| Process exits mid-turn | Agent goes to stuck with the reason, kept as a failed step. |
| `agents.json` damaged | Bad entries are skipped; an unreadable file starts empty. (Not built) Copy to `.bak` and a banner. |
| WS drops | Client reconnects with backoff, then reloads `GET /agents` and the transcript. |
| Two agents with one name | (Not built) Hire is refused. |

## Testing

- Backend: `pytest` suite in `backend/tests/` (for example `test_turn_failures.py`, `test_clear_chat.py`), with ACP stand-ins `agents/practice_agent.py` and `tests/fake_acp_agent.py`.
- Web: vitest in `web/src/office/agents/__tests__/body.test.ts`: a body for every state with existing clips, `setStance`, desks of real agents, the tablet's place, and tablet focus (no camera move with reduced motion or from a list).
- Manual: one real run with Claude Code or Kiro, one permission allow, one deny, one stop, restart, fire.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

This plan was built as `stage1-one-real-agent`. What was built differs here:

- Backend files `state.py`, `runtime.py`, `service.py`, `transcript.py` -> `session.py` (ACP), `manager.py` (staff, turns, states), `store.py` (staff and transcripts), `routes.py`; no pure state module and no stuck watchdog. `backend/src/polly_backend/agents/`
- `staff.json` with a `.bak` copy -> `agents.json`; bad entries are skipped, no copy, no banner. `backend/src/polly_backend/agents/store.py`
- Routes `/stop`, `/session`, `/permissions/{request_id}` -> `/cancel`, `DELETE /agents/{id}/messages` (clear the chat), `POST /approvals/{id}`. `backend/src/polly_backend/agents/routes.py`
- WS events `agent.state`, `agent.message.delta`, `agent.permission`... -> `agent.created`, `agent.updated`, `agent.removed`, `agent.message`, `agent.activity`, `approval.requested`, `approval.resolved`, and a `hello` snapshot. `backend/src/polly_backend/agents/manager.py`
- Missing harness -> offline with "Open Settings, Agent harness."; a process that exits mid-turn -> stuck, not offline. `backend/src/polly_backend/agents/manager.py`
- Stuck after 120 s with no progress -> not built; a turn becomes stuck only on an error. `backend/src/polly_backend/agents/manager.py` (`_turn`)
- Terminate, then kill after 3 s -> the session gets up to 6 s to end, then kill. Open asks at shutdown are cancelled, not denied. `backend/src/polly_backend/agents/session.py`, `backend/src/polly_backend/agents/manager.py`
- Harness chosen per agent at hire -> every agent runs on the office's harness from Settings. `backend/src/polly_backend/harness_setup.py`
- `HireDialog.tsx` -> not built; hiring is from the Marketplace or by the Chief, and name, look and instructions are edited on the profile. `web/src/office/marketplace/HireSheet.tsx`, `web/src/office/agents/profile/sections.tsx`
- Unique names -> not built. `backend/src/polly_backend/agents/manager.py` (`create`)
- Web files `agentsApi.ts`, `bodyLanguage.ts`, `ChatScreen.tsx`, `tabletCamera.ts` -> `backend.ts`, `stateBody.ts`, `DeskChat.tsx` (with `hub/chat/AgentChat.tsx`), `tabletFocus.ts`. `web/src/office/agents/`
- File rows reveal in Finder -> files are listed beside the chat with no click action. `web/src/office/agents/DeskChat.tsx`
- Body language: working typing -> seated at the desk; needs you hand up -> stands and waves; stuck head in hands -> on the phone; idle relaxed -> seated at the desk; offline empty chair -> seated and still. Each has its marker. `web/src/office/agents/stateBody.ts`
- Zoom 600 ms, reduced motion 150 ms -> 700 ms, and a 220 ms cross-fade; no saved camera pose. `web/src/office/agents/tabletFocus.ts`, `web/src/office/agents/TabletZoom.tsx`, `web/src/office/agents/agentsUi.css`
- No free desk refuses the hire -> a new floor is used. `backend/src/polly_backend/agents/manager.py` (`_free_desk`)
- Bridge message in `WebSurface.swift` -> `OfficeView.swift` answers `backend.get` with `backend.info`. `apps/macos/Polly/Features/Office/OfficeView.swift`
- Property tests for a state machine, the stuck rule and `tabletCamera` -> example tests for bodies, desks, the tablet place and tablet focus. `web/src/office/agents/__tests__/body.test.ts`
