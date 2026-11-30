# Design Document

## Overview

```
web/src/office/agents/  --HTTP + /ws-->  backend/src/polly_backend/agents/  --ACP stdio-->  agent CLI
  agent store, chat screen,                 manager, session, store,                        (Claude Code, ...)
  staff panel, desk tablet                  routes, event hub
```

Polly does not write an agent loop. The backend is an ACP *client*: it spawns the harness command from `harnesses.py`, calls `initialize`, `session/new` and `session/prompt`, and turns the agent's `session/update` notifications and `session/request_permission` requests into `/ws` events.

## Shared contract

Stages 2 and 3 code against this. Field names are camelCase on the wire.

### Agent record

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | `agent-<8 hex>` |
| `name` | string | |
| `appearance` | string | character id from `characters/catalog.ts` |
| `harness` | string | harness id from `harnesses.py` |
| `instructions` | string | |
| `role` | `chief` \| `lead` \| `member` | default `member` |
| `teamId` | string \| null | |
| `desk` | `{ level, index }` | floor level (1 to 25) and 0-based desk index on that floor |
| `state` | `idle` \| `working` \| `needs_you` \| `stuck` \| `offline` | |
| `currentTask` | string | one line; empty when there is none |

Additive: `stateDetail` (string, why the agent is `stuck` or `offline`; empty otherwise).

### Routes (all behind `require_token`)

| Route | Body | Result |
| --- | --- | --- |
| `GET /agents` | | list of agent records |
| `POST /agents` | `{ name, harness?, appearance?, instructions?, role?, teamId?, desk? }` | 201, the record (`harness` is not used: the office's harness is) |
| `DELETE /agents/{id}` | | 204 |
| `POST /agents/{id}/messages` | `{ text }` | 202, `{ messageId }` |
| `POST /agents/{id}/cancel` | | 202 |
| `POST /approvals/{id}` | `{ decision: "allow" \| "deny", optionId? }` | 200 |

Additive:
- `PATCH /agents/{id}` with any of `name, appearance, instructions, role, teamId, desk` (Stage 3 moves agents between teams and floors with it).
- `GET /agents/{id}/transcript` gives `{ messages, activities, files, approvals }` so a screen can reload a conversation.
- `GET /approvals` lists pending approvals.
- `GET /agents/{id}/messages` gives the conversation's messages only.
- `POST /approvals/{id}`: `decision` may also be the id of one of the approval's own options, and an optional `text` is passed on to stages that resolve their own kinds of approval.

### `/ws` events

Every event is JSON with a `type`. Messages and activities are *upserts*: an event carries the whole item, and a later event with the same `id` replaces it. A client never has to stitch deltas.

| `type` | Payload |
| --- | --- |
| `agent.created` | `agent` (record) |
| `agent.updated` | `agent` (record) |
| `agent.removed` | `id` |
| `agent.message` | `agentId`, `message: { id, role: "user" \| "agent", text, streaming, ts }` |
| `agent.activity` | `agentId`, `activity: { id, kind: "tool" \| "plan" \| "thought" \| "file", title, status: "pending" \| "running" \| "done" \| "failed", detail, files: string[], ts }` |
| `approval.requested` | `approval: { id, agentId, title, detail, options: [{ id, label, kind }], ts }` |
| `approval.resolved` | `id`, `agentId`, `decision: "allow" \| "deny" \| "cancelled"` |

Additive: on connect the server sends `{ type: "hello", agents, approvals }` (a snapshot, so a client needs no extra GET). `ping` / `pong` stay as they are. For clients written against slightly different names, some events carry aliases next to the fields above: `agent.message` also has `messageId`, `role`, `delta` (only the new text) and `done`; `agent.removed` also has `agentId`; `approval.resolved` also has `approvalId`.

### Hooks for the other stages (backend)

`AgentManager` (the `agents` object in `main.py`) has four optional lists a stage can append to, so the Chief and teams plug in without editing Stage 1 code:

- `mcp_providers`: `(record) -> list` of extra MCP servers for that agent's ACP session.
- `message_listeners`: `(agent_id, text)` called when the user messages an agent.
- `auto_approvers`: `(record, approval) -> option id or None`, asked before the user about a permission request.
- `approval_resolvers`: `(approval_id, body) -> bool`, asked about `POST /approvals/{id}` ids the manager does not know (a team sign-off).

`agents.prompt(agent_id, text)` sends a message and returns an awaitable that ends with the agent's turn.

## Backend (`backend/src/polly_backend/agents/`)

| File | Job |
| --- | --- |
| `models.py` | pydantic models of the contract |
| `events.py` | `EventHub`: every `/ws` socket subscribes; `publish(event)` fans out |
| `store.py` | staff and transcripts as JSON files in the data folder, written atomically |
| `session.py` | one ACP connection to one agent process: start, prompt, cancel, stop; maps ACP updates to events |
| `manager.py` | all agents: create, remove, update, send, cancel, approvals, state |
| `routes.py` | the FastAPI router |
| `practice_agent.py` | a tiny ACP agent used for checks (see "Practice harness") |

`main.py` changes are small: include the router, attach `/ws` to the hub, add CORS for the web surfaces, stop agents on shutdown.

- **Data folder.** `POLLY_DATA_DIR`, default `~/Library/Application Support/Polly`. `agents.json` is the staff; `transcripts/<id>.json` the last 300 items of each conversation; `workspaces/<id>/` the agent's working folder.
- **State.** `offline`: the office's harness is missing or not set up (`stateDetail` ends with "Open Settings, Agent harness."). `idle`: ready. `working`: a prompt is in flight. `needs_you`: an approval is pending. `stuck`: the last start or turn failed (`stateDetail` says why, for example "Claude Code is not signed in. Run `claude` in a terminal and sign in."). A new message from a stuck agent's user retries.
- **Instructions.** ACP has no system prompt field, so the first prompt of a session starts with a short preamble: who the agent is and its instructions.
- **Approvals.** `request_permission` creates an approval, publishes `approval.requested` and awaits a future. `POST /approvals/{id}` resolves it with the agent's own option: the first `allow_once` (or `allow_always`) option for allow, the first reject option for deny, or the given `optionId`. Cancel resolves pending approvals as cancelled.
- **Files.** Paths come from tool calls (locations and diffs of edit-type calls). After each turn the workspace folder is also compared with its state before the turn, so files made by shell commands are listed too.
- **Practice harness.** `practice` is a catalog entry that runs `practice_agent.py`, a real ACP agent over stdio that needs no account: it streams a reply, shows a tool call, asks permission and writes a file into its workspace. It is listed only when `POLLY_PRACTICE_HARNESS=1` (set by `make backend-dev`). It exists so the whole path can be checked on a machine where no harness is signed in.

## Web (`web/src/office/agents/`)

| File | Job |
| --- | --- |
| `types.ts` | the contract as TypeScript types |
| `backend.ts` | finds the backend, `api()` for HTTP, a reconnecting `/ws` |
| `agentStore.ts` | the agent store: agents, per-agent messages / activities / files, approvals; `useAgents()` and friends; actions `hire, fire, send, cancel, decide` |
| `rosterSync.ts` | feeds real agents into the interior roster (and their desks) while connected |
| `stateBody.ts` | the one mapping from agent state to body language and marker |
| `StatusMarker.tsx` | the marker over the head, drawn in code |
| `ChatScreen.tsx` | (Removed: replaced by `DeskChat.tsx`, the tablet's chat `hub/ChatPane.tsx` beside the agent's files) the flat chat screen |
| `StaffPanel.tsx` | (Removed: replaced by the tablet's People tab `hub/PeopleTab.tsx`, hiring in the Marketplace and "Let go" on the agent profile) staff list, hire form, fire |
| `DeskTablets.tsx` | the tablet on each agent desk |
| `tabletFocus.ts`, `TabletZoom.tsx` | which agent's tablet is open, and the camera move |
| `AgentsLayer.tsx` | the DOM layer that mounts the panels |

- **Finding the backend.** In the app the page asks over the bridge (`backend.get`) and the app answers `backend.info { url, token }`. In a plain browser, `?backend=<url>&token=<token>` is used; in the Vite dev server with neither, `http://127.0.0.1:8765` with token `dev` (what `make backend-dev` runs) is tried once. With no backend the store stays `disconnected`, the demo roster stays, and nothing errors.
- **Roster.** While connected, the interior roster is the real staff (`AgentSpec` gains optional `state`, `currentTask`, `appearance`, `desk`). `assignDesks` honours an agent's own `desk` first; a desk that does not exist on that floor falls back to the normal placement.
- **Body language** (`stateBody.ts`):

  | State | Body | Marker |
  | --- | --- | --- |
  | `idle` | sits at its desk (staff stay at their desks) | none |
  | `working` | sits at its desk (`sit`) | three dots |
  | `needs_you` | stands by its desk and waves (`wave`) | yellow `!` |
  | `stuck` | stands by its desk on the phone (`phone`) | purple `?` |
  | `offline` | sits at its desk, still | grey dash |

  `AgentBrain` gains one additive call, `setStance`, for "stand by your desk with this clip".
- **Chat screen.** The desk tablet shows the tablet's own chat (`hub/chat/AgentChat.tsx`) with the agent's files in a list beside it (`DeskChat.tsx`). Steps are grouped between messages and folded once done; approvals show inline where they happen; Send turns into Stop while the agent works. Colours come from the brand CSS variables; the Halloween theme swaps the surface colours through `[data-theme]` on the layer.
- **Desk tablet.** `tablet.glb` (see below) drawn once per agent desk on the mounted floor, at the sitter's right-hand end of the desk, turned toward them (`deskTabletPlace.ts`). A click sets `tabletFocus`. `TabletZoom` then moves the camera from where it is to a point in front of the tablet over 0.7 s, the chat fades in at the end, and Esc reverses it. With `prefers-reduced-motion` the camera is left alone and the chat cross-fades. Opening the chat from a list never moves the camera.

## Assets

- `~/Downloads/ipad_pro.fbx` is copied to an empty folder outside the repo and converted with Blender by `web/scripts/agents/convert_tablet.py`. The script keeps only the body shell, the front glass and the screen, drops the logo, camera cluster, front camera, buttons, connector and antenna lines, renames materials to `Body`, `Bezel`, `Screen`, adds a plain stand, and exports `web/public/models/interior/tablet.glb` (under 5k triangles). Source recorded in `CREDITS.md`.
- `~/Downloads/keyboard_mouse.max` is a 3ds Max scene. Blender cannot read it; if no converter is on this machine it is reported and left out.

## Native app

`OfficeView` answers `backend.get` with `backend.info`, and sends it again when the backend becomes ready. No other Swift change.

## Not in Stage 1

The user's own tablet and "Needs you" list, the Chief of Staff, voice (Stage 2); teams, leads and floors (Stage 3); resuming an ACP session after a restart (the conversation text comes back, the agent's memory of it does not); new animation clips.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Harness per agent -> every agent runs on the office's one harness, chosen in Settings; a harness sent to `POST /agents` is not used. `backend/src/polly_backend/harness_setup.py`, `backend/src/polly_backend/agents/manager.py` (`create`)
- `offline` meant "harness binary not found" -> it means the office's harness is missing or not set up, with "Open Settings, Agent harness." in `stateDetail`. `backend/src/polly_backend/agents/manager.py` (`_resting_state`)
- No backend: the demo roster stays -> the roster follows the tablet's demo staff. `web/src/office/agents/rosterSync.ts`
- Idle agents wander the floor -> every state keeps the agent at its desk. `web/src/office/agents/stateBody.ts`
- Stuck marker pink `?` -> purple `?`. `web/src/office/agents/StatusMarker.tsx`
- `ChatScreen.tsx` -> removed; the desk tablet shows the tablet's chat beside a files list. `web/src/office/agents/DeskChat.tsx`, `web/src/office/hub/chat/AgentChat.tsx`
- Approvals pinned above the text box -> shown inline in the chat; Send turns into Stop. `web/src/office/hub/chat/AgentChat.tsx`
- `StaffPanel.tsx` with a hire form and fire -> removed; staff are listed in the tablet's People tab, hired from the Marketplace or by the Chief, and let go from the profile with a confirm. `web/src/office/hub/PeopleTab.tsx`, `web/src/office/marketplace/HireSheet.tsx`, `web/src/office/agents/profile/sections.tsx`
- Tablet beside the monitor -> at the sitter's right-hand end of the desk, turned toward them. `web/src/office/agents/deskTabletPlace.ts`
