# Design Document

## Overview

The backend owns the truth about teams. The web page mirrors it through `/ws` events and draws it twice: as a group chat in the tablet's staff list and as a floor in the HQ, whose space screens show the team board. Agents are not run by this stage: the team service talks to "an agent engine" through a small interface. Since the merge the real engine stands behind it (`engine.py`); the fake is kept for the tests only.

```
Chief / user ──> POST /teams/proposals ──> Proposal ──approve──> Team + agents + floor
                                                                   │
Lead agent ──MCP tools──> POST /teams/tools/{name} ──> TeamService ─┤── team chat, @tags wake ──> member agents
                                                                   │
                                              /ws: team.*          └──> web teams store
                                                                          ├─ team chat in the staff list
                                                                          └─ team floor + team board space
```

## Backend (`backend/src/polly_backend/teams/`)

| File | What it holds |
| --- | --- |
| `models.py` | Pydantic models: `Proposal`, `ProposedMember`, `RoutineDraft`, `Team`, `TeamPerson`, `TeamRoutine`, `Post`, request bodies. |
| `drafter.py` | Fills the missing fields of a proposal from the goal: name, people, titles, what each does, studios. Checks a proposal (`problems`). Plain rules, no model call. |
| `floors.py` | Picks the lowest free level from 2 up, skipping the named levels 26 to 28 (level 1 is the general floor). Pure. |
| `gateway.py` | `AgentGateway`: the interface to the agent engine (create, remove, prompt, cancel, busy, cards, apps, spaces). `engine.py` implements it on Stage 1's engine. |
| `hub.py` | `EventHub`: `publish(event)` and `subscribe()`. Since the merge the service publishes on the engine's hub (`manager.hub`), so `/ws` carries one stream. |
| `service.py` | `TeamService`: proposals, teams, the group chat (posts, tags, one worker per agent), the routine, the report to the Chief, removing a member, dismissal. |
| `board.py`, `board.html` | The team board: a space made at approval, its tasks as JSON one per line. |
| `store.py` | `teams.json`: proposals, teams and posts, written through a temp file and a rename. |
| `tools.py` | The tool list (names, descriptions, JSON schemas, who may call each) and `call_tool(agent_id, name, args)`. |
| `mcp_server.py` | A stdio MCP server (`python -m polly_backend.teams.mcp_server`). It lists the tools for one agent and forwards each call to `POST /teams/tools/{name}`. No new dependency: it speaks the few JSON-RPC methods MCP needs. |
| `router.py` | FastAPI routes, all behind `require_token`. |
| `wiring.py` | `install(app, require_token, manager, token)` (routes, the `polly-team` tool server for team agents, auto-approval of team tools, the routine loop) and `mcp_config(agent_id, token)`. The only thing `main.py` touches. |
| `fake_agents.py` | (Removed: deleted at merge; the tests use `backend/tests/fake_team_agents.py`, a `FakeAgentGateway` with no routes) The fake engine: contract routes `/agents`, `/agents/{id}/messages`, `/agents/{id}/cancel`, `/approvals/{id}`, and scripted Lead and member behaviour that calls the real tools. |

### Records

- `Proposal`: `id`, `goal`, `name`, `members[]` (`name`, `role`: `lead` or `member`, `title`, `about`, `harness`, `instructions`, `studio`, `apps`), `routine`, `status` (`pending`, `approved`, `rejected`), `teamId`, `createdAt`, `cardAgentId`, `cardId`.
- `Team`: `id`, `name`, `goal`, `floor`, `leadId`, `memberIds[]`, `people[]`, `status` (`quiet`, `working`, `needs_you`, `paused`, `stuck`), `routine`, `summary`, `createdAt`, `lastAt`.
- `Task`: (Removed: tasks live in the team board space, with `id`, `title`, `who`, `tag`, `lane` (`todo`, `doing`, `review`, `done`), `due`, `blocked`; `board.py`) `id`, `teamId`, `title`, `detail`, `ownerId`, `status` (`todo`, `doing`, `blocked`, `done`), `note`, `result`, `updatedAt`.
- `Post` (was `TeamMessage`): `id`, `teamId`, `fromId`, `kind` (`message`, `system`, `routine`, `report`), `text`, `mentions[]`, `at`, `files[]`.
- Agents follow the shared contract. A team agent has `role` `lead` or `member`, `teamId`, and `desk` `{level, index}` with the Lead at index 0.

### Routes

| Route | Use |
| --- | --- |
| `GET /teams/snapshot` | Proposals, teams and their posts, for a page that just loaded. |
| `POST /teams/proposals` | Body: `goal` plus any proposal fields. Returns the proposal. This is what the Chief calls. |
| `PATCH /teams/proposals/{id}` | Edit a pending proposal. |
| `POST /teams/proposals/{id}/approve` | Creates the team, its agents and its floor, and starts the Lead. |
| `POST /teams/proposals/{id}/reject` | Drops the proposal. |
| `GET /teams`, `GET /teams/{id}` | Teams, and one team with its posts. |
| `POST /teams/{id}/goals` | (Removed: a follow-up goal is a post, `POST /teams/{id}/posts`) A follow-up goal for a kept team. |
| `POST /teams/{id}/keep`, `POST /teams/{id}/dismiss` | Wrap-up. Only `dismiss` was built; there is no keep. |
| `PATCH /teams/{id}`, `POST /teams/{id}/posts`, `POST /teams/{id}/files`, `GET /teams/{id}/files/{fileId}`, `POST /teams/{id}/chief-posts`, `PUT`, `PATCH`, `DELETE /teams/{id}/routine`, `POST /teams/{id}/routine/run`, `POST /teams/{id}/members/remove` | Rename, the chat and its files, the Chief's posts, the routine, removing a member. |
| `POST /teams/tools/{name}` | Body: `agentId`, `args`. Called by the MCP server. |
| `GET /teams/tools?agentId=` | The tools that agent may use (the MCP server reads it). |

### Events on `/ws`

`team.proposed`, `team.proposal_updated`, `team.proposal_rejected`, `team.created`, `team.updated`, `team.post`, `team.dismissed`. Each carries the full record (`proposal`, `team` or `post`), so the page never has to ask again. (Removed: sign-offs were removed when teams became group chats) Sign-offs use the contract's `approval.requested` (with `teamId` set, options `allow` and `deny`) and `approval.resolved` (`id`, `agentId`, `decision`), in the shapes Stage 1 wrote down for its own approvals.

### Tools

| Tool | Who | What it does |
| --- | --- | --- |
| `propose_team` | Chief | Makes a proposal for a goal (in the Chief's own tools, `chief/mcp_server.py`). |
| `team_info` | Lead, member | The team, its people with their @tag, role, studio and apps, and its routine. |
| `team_read` | Lead, member | The chat's latest messages. |
| `team_say` | Lead, member | Posts in the chat now; the people it tags are woken. |
| `set_routine`, `remove_routine` | Lead, member | The team's one routine. |
| `report_to_chief` | Lead | Posts the summary as a report, keeps it on the team and tells the Chief. |

### Mailbox and turns

Each agent has a queue of the team chats it was tagged in. One worker per agent takes each, joins what is new in that chat into one prompt (at most 25 posts) and awaits `gateway.prompt(agent, text)`, which returns when the agent's turn ends. The reply is posted to the chat unless it is `NO_REPLY`. A busy agent is waited for (up to 30 minutes), and two prompts never overlap for one agent.

There is no nudge. An agent that cannot run gets a Polly note in the chat and the team becomes `stuck`. After 30 agent posts in a row without the user or the routine, the team becomes `paused` until the user replies.

### How a real agent gets the tools

At session start the engine asks its `mcp_providers`; the teams one calls `teams.mcp_config(agent_id)` for a team agent. It returns the stdio command for `mcp_server.py` with the backend URL, token and agent id in its environment, which the engine passes as `mcp_servers` in ACP `session/new`. The instructions of a team agent (built in `service.py`) tell it its role, the goal and which tools to use.

### Merge points for Stage 1

1. `main.py`: replace `FakeAgentGateway` with the real engine's gateway; drop the `fake_agents` router. Done: `teams.install(app, require_token, agents, token=...)` builds an `EngineGateway`.
2. `hub.py`: publish to Stage 1's event bus. Done: the service uses `manager.hub`.
3. (Removed: the direct-message notice was removed when teams became group chats) Stage 1's `POST /agents/{id}/messages` calls `teams.service.notify_direct_message(agent_id, text)`.
4. (Removed: sign-offs were removed when teams became group chats) Stage 1's `POST /approvals/{id}` passes ids starting with `signoff-` to `teams.service.resolve_signoff`.
5. Stage 1's session start passes `teams.mcp_config(agent_id)` as an MCP server. Done through `manager.mcp_providers`.

## Web (`web/src/office/teams/`)

| File | What it holds |
| --- | --- |
| `types.ts` | The records above, and the event union. |
| `teamsStore.ts` | The store: `apply(event)`, `load(snapshot)`, selectors. Pure reducer plus a subscribe API. |
| `api.ts` | `TeamsApi` interface, and `HttpTeamsApi` (fetch plus `/ws`). Finds the backend from `?backend=` and `?token=`, else `127.0.0.1:8765` with token `dev` in development. |
| `connect.ts` | Starts the HTTP api; if the backend cannot be reached, starts the fake instead. |
| `fake/` | `fakeTeams.ts` (a `TeamsApi` with one team whose chat is going and one proposal waiting; the fake Lead answers posts with timers). Kept for the plain browser. `fakeAgents.ts` is not there. |
| `teamFloors.ts` | Pure: desk ids for a team's agents on its floor, floor names by level. |
| `floorSync.ts` | Mirrors team agents into the roster store and the desk store, and removes them on dismissal. |
| `boardRows.ts`, `boardCanvas.ts` | (Removed: replaced by the team board space, `board.py`) What the wall board shows and how it is drawn. Pure, tested with a fake context. |
| `TaskBoard.tsx` | (Removed: replaced by the team board space on the floor's space screens) The wall board: a canvas texture on a plane over the meeting room's display, redrawn on change only. |
| `TeamFloorExtras.tsx` | (Removed: with the wall board) What a team floor adds in 3D (the board, and the optional models). Mounted by `Interior.tsx` with one line. |
| `TeamsView.tsx`, `teams.css` | A team's group chat (`TeamScreen`), with its people, routine, space and floor beside it. The tablet opens it from the staff list. |
| `TeamProposalCard.tsx`, `TeamStaffRow.tsx`, `TeamChatNote.tsx` | The proposal card in the Chief's chat, a team's row in the staff list, and the team note in a team agent's own chat. |
| `TeamsPanel.tsx` | Starts the connection and the floor sync; draws nothing. |

### Floor and seating

- `assignDesks` gets one more optional argument: team seats (agent id to desk id). Those agents sit exactly there. The levels of those desks are reserved: other agents are never placed on them, and anyone else found there is moved.
- Desk index `i` of a team maps to desk `L<level>-D<i+1>` (`teamFloors.ts`). Every office floor has 8 desks, so 7 always fit. Members who work in a studio are seated in its tower instead.
- `floorLabel` gets an optional map of level to name, checked first, so a team floor shows the team's name in the lift picker and the directory.
- The roster store gets `upsert` and `remove`. The demo status ticker skips team agents.
- Agent state maps to the demo roster's two states: `working` is busy, everything else is idle. Stage 1's body language replaces this.

### Wall board

(Removed: replaced by the team board space, which the space screens on the team's floor show; `board.py`, `board.html`, `web/src/office/spaces/screens/screenChoice.ts`) The board hangs over the display of the floor's meeting room (every office floor has one). It is a 2.8 by 1.575 m plane with a 1792 by 1008 canvas. Columns: To do, Doing, Done. Each card shows the title and the owner. The header shows the team name, the goal and a count. It subscribes to the teams store and redraws only when the rows for its team change (compared by a short key).

### Flat Teams view

Built as a group chat per team, opened from the tablet's staff list. The chat is in the middle; beside it are the team's people with what each does and their apps, its routine, its space and its floor, and Dismiss with a confirmation. A proposal waits as a card in the Chief's chat (edit in place, approve, decline) and opens in the same place until answered. There is no Keep.

## Assets

Time-boxed polish, done last, each through Blender to GLB with a triangle budget. (Removed: `TeamProps.tsx` went with the wall board; `team_board_frame.glb` is still in `web/public/models/interior/` but nothing loads it) Imported: the hanging monitor's housing as the board's frame (2,360 triangles) and two binders as the hand-over object on the Lead's desk (328 triangles), both in `TeamProps.tsx`. Not imported in this stage: desk clutter, the break corner and the 84 MB meeting table (the meeting room already has a table).

## Testing

- Backend: plain `unittest` tests in `backend/tests`, run with `uv run python -m unittest discover -s tests`, covering the drafter, floors, permissions, tags that wake people, the pause, a stuck agent, the routine, the report to the Chief, saving and dismissal against the fake engine (`fake_team_agents.py`), the board (`test_team_board.py`), plus the MCP server over real stdio.
- Web: vitest for the store reducer, tags, the fake, team floors, seating with reserved levels and floor names (`teams.store.test.ts`, `teams.floors.test.ts`). The board rows and canvas tests went with the wall board.
- By hand: backend on port 8765, Vite on 5173, a real browser: propose, approve, ride the lift to the team floor, watch the board, hand-over, dismiss. Both themes. Then the same with no backend (the fake).

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Engine behind a fake until merge -> the real engine through `EngineGateway`; the fake is test-only (`backend/src/polly_backend/teams/engine.py`, `wiring.py`, `backend/tests/fake_team_agents.py`).
- Mailboxes of tasks and messages -> one group chat per team where @Name tags wake people, and replies are posted back (`backend/src/polly_backend/teams/service.py`).
- Proposal with deliverables and sign-offs -> people with title, about, studio and apps, and at most one routine (`backend/src/polly_backend/teams/models.py`, `drafter.py`).
- Team statuses working, needs_you, stuck, delivered, kept -> quiet, working, needs_you, paused, stuck (`backend/src/polly_backend/teams/models.py`).
- `Task` and `TeamMessage` records -> tasks in the team board space and `Post` records (`backend/src/polly_backend/teams/board.py`, `models.py`).
- Tools `list_team`, `assign_task`, `update_task`, `message_teammate`, `report_result`, `request_signoff`, `deliver` -> `team_info`, `team_read`, `team_say`, `set_routine`, `remove_routine`, `report_to_chief` (`backend/src/polly_backend/teams/tools.py`).
- Floors 3 to 25 (stage plan) and 2 to 25 (requirements), refused when full -> from 2 up with no top, skipping 26 to 28 (`backend/src/polly_backend/floors.py`, `teams/floors.py`).
- Nudge the Lead 3 times, then stuck -> no nudge; stuck when an agent cannot run, paused after 30 agent posts (`service.py` `_deliver`, `_agent_post`).
- Sign-offs through `approval.requested` -> removed; a post tagging @You sets needs you (`service.py` `_post_and_wake`).
- Deliver and hand-over to the user -> the Lead's report to the Chief (`service.py` `report_to_chief`).
- Keep and follow-up goals (`/keep`, `/goals`) -> removed; the team stays until dismissed and a follow-up is a post (`backend/src/polly_backend/teams/router.py`).
- Direct-message notice to the Lead -> removed (no `notify_direct_message` in `backend/src/polly_backend/`).
- Events `team.message`, `team.delivered`, `task.*` -> `team.post` and no task events (`service.py` `_emit`).
- `wiring.py` with `forward_events` and CORS -> `install` with the engine's hub, tool servers, auto-approval and the routine loop; CORS is in `main.py` (`backend/src/polly_backend/teams/wiring.py`, `backend/src/polly_backend/main.py`).
- Wall board (`boardRows.ts`, `boardCanvas.ts`, `TaskBoard.tsx`, `TeamFloorExtras.tsx`, `TeamProps.tsx`) -> the team board space on the floor's space screens (`backend/src/polly_backend/teams/board.html`, `web/src/office/spaces/screens/screenChoice.ts`).
- Flat Teams view and the temporary launcher -> team group chats in the staff list and a proposal card in the Chief's chat (`web/src/office/teams/TeamsView.tsx`, `TeamStaffRow.tsx`, `TeamProposalCard.tsx`, `TeamsPanel.tsx`).
- Desk by i-th lowest ordinal on 12 to 18 desks -> desk `L<level>-D<i+1>` on 8-desk floors; studio members sit in their tower (`web/src/office/teams/teamFloors.ts`).
- Browser fake plays a whole life -> one team with a chat going and one proposal waiting (`web/src/office/teams/fake/fakeTeams.ts`).
