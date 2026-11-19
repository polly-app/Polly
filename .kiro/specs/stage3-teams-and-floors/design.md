# Design Document

## Overview

The backend owns the truth about teams. The web page mirrors it through `/ws` events and draws it twice: as a flat Teams view and as a floor in the HQ with a wall board. Agents are not run by this stage: the team service talks to "an agent engine" through a small interface. Until Stage 1 merges, a fake engine stands behind that interface.

```
Chief / user ──> POST /teams/proposals ──> Proposal ──approve──> Team + agents + floor
                                                                   │
Lead agent ──MCP tools──> POST /teams/tools/{name} ──> TeamService ─┤── mailbox ──> member agents
                                                                   │
                                              /ws: team.*, task.*  └──> web teams store
                                                                          ├─ flat Teams view
                                                                          └─ team floor + wall board
```

## Backend (`backend/src/polly_backend/teams/`)

| File | What it holds |
| --- | --- |
| `models.py` | Pydantic models: `Proposal`, `ProposedMember`, `Team`, `Task`, `TeamMessage`, `Signoff`, request bodies. |
| `drafter.py` | Fills the missing fields of a proposal from the goal: name, roles, deliverables, sign-offs. Plain rules, no model call. |
| `floors.py` | Picks the lowest free level in 3 to 25 (levels 1 and 2 are the general floors). Pure. |
| `gateway.py` | `AgentGateway`: the interface to the agent engine (create, remove, prompt, cancel, set state). Stage 1's engine implements it at merge. |
| `hub.py` | `EventHub`: `publish(event)` and `subscribe()`. `/ws` forwards hub events. At merge it is pointed at Stage 1's bus. |
| `service.py` | `TeamService`: proposals, teams, tasks, mailboxes, sign-offs, nudges, hand-over, dismissal, direct-message notice. |
| `tools.py` | The tool list (names, descriptions, JSON schemas, who may call each) and `call_tool(agent_id, name, args)`. |
| `mcp_server.py` | A stdio MCP server (`python -m polly_backend.teams.mcp_server`). It lists the tools for one agent and forwards each call to `POST /teams/tools/{name}`. No new dependency: it speaks the few JSON-RPC methods MCP needs. |
| `router.py` | FastAPI routes, all behind `require_token`. |
| `wiring.py` | `install(app, require_token)` (routes, CORS for the page), `forward_events(ws)` for `/ws`, and `mcp_config(agent_id, token)`. The only thing `main.py` touches. |
| `fake_agents.py` | The fake engine: contract routes `/agents`, `/agents/{id}/messages`, `/agents/{id}/cancel`, `/approvals/{id}`, and scripted Lead and member behaviour that calls the real tools. Deleted at merge. |

### Records

- `Proposal`: `id`, `goal`, `name`, `members[]` (`name`, `role`: `lead` or `member`, `title`, `harness`, `instructions`), `deliverables[]`, `signoffs[]`, `status` (`pending`, `approved`, `rejected`), `teamId`.
- `Team`: `id`, `name`, `goal`, `floor`, `leadId`, `memberIds[]`, `deliverables[]`, `signoffs[]`, `status` (`working`, `needs_you`, `stuck`, `delivered`, `kept`), `summary`, `result`, `createdAt`.
- `Task`: `id`, `teamId`, `title`, `detail`, `ownerId`, `status` (`todo`, `doing`, `blocked`, `done`), `note`, `result`, `updatedAt`.
- `TeamMessage`: `id`, `teamId`, `fromId`, `toId`, `kind` (`message`, `assignment`, `result`, `direct_notice`, `nudge`, `signoff`), `text`, `at`.
- Agents follow the shared contract. A team agent has `role` `lead` or `member`, `teamId`, and `desk` `{level, index}` with the Lead at index 0.

### Routes

| Route | Use |
| --- | --- |
| `GET /teams/snapshot` | Proposals, teams, tasks and recent messages, for a page that just loaded. |
| `POST /teams/proposals` | Body: `goal` plus any proposal fields. Returns the proposal. This is what the Chief calls. |
| `PATCH /teams/proposals/{id}` | Edit a pending proposal. |
| `POST /teams/proposals/{id}/approve` | Creates the team, its agents and its floor, and starts the Lead. |
| `POST /teams/proposals/{id}/reject` | Drops the proposal. |
| `GET /teams`, `GET /teams/{id}` | Teams, and one team with its tasks and messages. |
| `POST /teams/{id}/goals` | A follow-up goal for a kept team. |
| `POST /teams/{id}/keep`, `POST /teams/{id}/dismiss` | Wrap-up. |
| `POST /teams/tools/{name}` | Body: `agentId`, `args`. Called by the MCP server. |
| `GET /teams/tools?agentId=` | The tools that agent may use (the MCP server reads it). |

### Events on `/ws`

`team.proposed`, `team.proposal_updated`, `team.proposal_rejected`, `team.created`, `team.updated`, `team.message`, `team.delivered`, `team.dismissed`, `task.created`, `task.updated`. Each carries the full record (`proposal`, `team`, `task` or `message`), so the page never has to ask again. Sign-offs use the contract's `approval.requested` (with `teamId` set, options `allow` and `deny`) and `approval.resolved` (`id`, `agentId`, `decision`), in the shapes Stage 1 wrote down for its own approvals.

### Tools

| Tool | Who | What it does |
| --- | --- | --- |
| `propose_team` | Chief | Makes a proposal for a goal. |
| `list_team` | Lead, member | Teammates, their roles and the task board. |
| `assign_task` | Lead | Creates a task for a member and puts it in their mailbox. |
| `update_task` | owner, Lead | Sets status and a note. |
| `message_teammate` | Lead, member | Puts a message in a teammate's mailbox. |
| `report_result` | owner | Marks the task done with its result and tells the Lead. |
| `request_signoff` | Lead | Asks the user. The team shows "needs you" until answered. |
| `deliver` | Lead | Hands over the result and summary. Refused while tasks are open. |

### Mailbox and turns

Each agent has a queue. One worker per agent takes everything waiting, joins it into one prompt and awaits `gateway.prompt(agent, text)`, which returns when the agent's turn ends. So a busy agent gets its mail at the end of its turn, and two prompts never overlap for one agent.

After every turn the service checks the team: if all mailboxes are empty, nobody is in a turn, and the team is still `working`, the Lead is nudged (at most 3 times in a row, the counter resets on any progress). After that the team becomes `stuck`.

### How a real agent gets the tools

At session start the engine asks `teams.mcp_config(agent_id)`. It returns the stdio command for `mcp_server.py` with the backend URL, token and agent id in its environment, which the engine passes as `mcp_servers` in ACP `session/new`. The instructions of a team agent (built in `service.py`) tell it its role, the goal and which tools to use.

### Merge points for Stage 1

1. `main.py`: replace `FakeAgentGateway` with the real engine's gateway; drop the `fake_agents` router.
2. `hub.py`: publish to Stage 1's event bus.
3. Stage 1's `POST /agents/{id}/messages` calls `teams.service.notify_direct_message(agent_id, text)`.
4. Stage 1's `POST /approvals/{id}` passes ids starting with `signoff-` to `teams.service.resolve_signoff`.
5. Stage 1's session start passes `teams.mcp_config(agent_id)` as an MCP server.

## Web (`web/src/office/teams/`)

| File | What it holds |
| --- | --- |
| `types.ts` | The records above, and the event union. |
| `teamsStore.ts` | The store: `apply(event)`, `load(snapshot)`, selectors. Pure reducer plus a subscribe API. |
| `api.ts` | `TeamsApi` interface, and `HttpTeamsApi` (fetch plus `/ws`). Finds the backend from `?backend=` and `?token=`, else `127.0.0.1:8765` with token `dev` in development. |
| `connect.ts` | Starts the HTTP api; if the backend cannot be reached, starts the fake instead. |
| `fake/` | `fakeAgents.ts` (contract-shaped agent store) and `fakeTeams.ts` (a `TeamsApi` that plays a team through its life with timers). Deleted or kept for the plain browser at merge. |
| `teamFloors.ts` | Pure: desk ids for a team's agents on its floor, floor names by level. |
| `floorSync.ts` | Mirrors team agents into the roster store and the desk store, and removes them on dismissal. |
| `boardRows.ts`, `boardCanvas.ts` | What the wall board shows and how it is drawn. Pure, tested with a fake context. |
| `TaskBoard.tsx` | The wall board: a canvas texture on a plane over the meeting room's display, redrawn on change only. |
| `TeamFloorExtras.tsx` | What a team floor adds in 3D (the board, and the optional models). Mounted by `Interior.tsx` with one line. |
| `TeamsView.tsx`, `teams.css` | The flat Teams view. One component, no props needed. Stage 2 mounts it as its Teams tab. |
| `TeamsPanel.tsx` | A temporary launcher (a "Teams" button and the key `T`) so this branch can be used before Stage 2's tablet exists. |

### Floor and seating

- `assignDesks` gets one more optional argument: team seats (agent id to desk id). Those agents sit exactly there. The levels of those desks are reserved: other agents are never placed on them, and anyone else found there is moved.
- Desk index `i` of a team maps to the desk with the `i`-th lowest ordinal on the level. Every office floor has 12 to 18 desks, so 7 always fit.
- `floorLabel` gets an optional map of level to name, checked first, so a team floor shows the team's name in the lift picker and the directory.
- The roster store gets `upsert` and `remove`. The demo status ticker skips team agents.
- Agent state maps to the demo roster's two states: `working` is busy, everything else is idle. Stage 1's body language replaces this.

### Wall board

The board hangs over the display of the floor's meeting room (every office floor has one). It is a 2.8 by 1.575 m plane with a 1792 by 1008 canvas. Columns: To do, Doing, Done. Each card shows the title and the owner. The header shows the team name, the goal and a count. It subscribes to the teams store and redraws only when the rows for its team change (compared by a short key).

### Flat Teams view

Three parts on one page: proposals waiting for an answer (edit in place, approve, reject), a goal box that makes a new proposal, and one card per team (status, floor, people, task board in three columns, activity, and when delivered the summary and result with Keep and Dismiss).

## Assets

Time-boxed polish, done last, each through Blender to GLB with a triangle budget. Imported: the hanging monitor's housing as the board's frame (2,360 triangles) and two binders as the hand-over object on the Lead's desk (328 triangles), both in `TeamProps.tsx`. Not imported in this stage: desk clutter, the break corner and the 84 MB meeting table (the meeting room already has a table).

## Testing

- Backend: plain `unittest` tests in `backend/tests`, run with `uv run python -m unittest discover -s tests`, covering the drafter, floors, permissions, the mailbox and a whole team run against the fake engine, plus the MCP server over real stdio.
- Web: vitest for the store reducer, team floors, seating with reserved levels, floor labels, board rows and the board canvas.
- By hand: backend on port 8765, Vite on 5173, a real browser: propose, approve, ride the lift to the team floor, watch the board, hand-over, dismiss. Both themes. Then the same with no backend (the fake).
