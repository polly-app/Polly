# Design Document: teams-and-floors

## Overview

The backend owns teams, their chats and their floors. The Chief proposes through its `propose_team` tool (`chief/mcp_server.py`). A team works in one group chat: the Lead and members tag each other with @Name, and only the people a post tags are woken. They use a small set of team tools served by the `polly-team` MCP server (`teams/mcp_server.py`). The web office seats teams on their floors, names the floors in the lift, and shows each team as a group chat in the tablet's staff list, all from one teams store.

**To confirm in implementation:** how floors are defined today (`interior/layouts.ts`, `specialFloors.ts`, `floorKey.ts`, `floorCache.ts`, `roster.ts`, `assignment.ts`, `deskStore.ts`, `Lift.tsx`, `liftCounter.ts`, `floorLabel.ts`); whether a floor level can be added at run time or the set is fixed; how many desks a floor layout can hold; how `rideGate.ts` and `destinationReady.ts` decide readiness. These decide the "Floor allocation" section. Confirmed: levels are added at run time, and a floor has 8 desks (`polly_backend/floors.py`).

## Architecture

```mermaid
flowchart LR
  subgraph BE["backend/src/polly_backend/teams"]
    DR[drafter.py] --> SV[service.py]
    SV --> ST[store.py teams.json]
    SV --> BD[board.py team board space]
    SV --> FL[floors.py]
    TL[tools.py team tools] --> SV
    MCP[mcp_server.py polly-team] --> TL
    SV --> GW[engine.py agent engine]
  end
  CH[Chief] -- propose_team post_to_team --> SV
  LEAD[Lead] -- team_say report_to_chief --> MCP
  MEM[Members] -- team_say team_read --> MCP
  subgraph Web["web/src/office/teams"]
    TS[teamsStore] --> TV[TeamsView team chat]
    TS --> SR[TeamStaffRow in staff list]
    TS --> FS[floorSync seats]
    TS --> FN[floorNames lift labels]
    PC[TeamProposalCard] --> TS
  end
  SV -- /ws team.* events --> TS
```

## Data model

```
Team   { id, name, goal, floor, leadId, memberIds[], people[], status,
         routine|null, summary, createdAt, lastAt }
Status: quiet | working | needs_you | paused | stuck
Proposal { id, goal, name, members[], routine|null, status, teamId, cardAgentId, cardId }
Status: pending | approved | rejected
Post   { id, teamId, fromId, kind, text, mentions[], at, files[] }
Kind:  message | system | routine | report
TeamPerson { id, name, role: lead | member, title, about, studio, apps[] }
```

Stored in `teams.json` in the data folder, written through a temp file and a rename. Members are normal agents of the engine with a `teamId` and `role` field. Tasks are not backend records: they live in the team board space (see `board.py`).

## Backend

New package `backend/src/polly_backend/teams/`.

| File | Job |
| --- | --- |
| `models.py` | Pydantic models above. |
| `drafter.py` | Pure: `draft` fills a proposal from the goal; `problems` checks it (one Lead, 1 to 6 members, one-word unique names, the Lead not in a studio). |
| `floors.py` | `pick_floor`: the lowest free level from 2 up (`polly_backend/floors.py`). |
| `store.py` | Persist proposals, teams and posts. |
| `service.py` | Propose, edit, approve, reject, the chat (post, wake, digest), the routine, report to the Chief, rename, remove a member, dismiss. Creates agents through the gateway. |
| `board.py` | The team board space made at approval (`board.html`): lanes of task cards as JSON, one task per line. |
| `gateway.py`, `engine.py` | The service's view of the agent engine, and the real one. |
| `hub.py` | Event hub; `/ws` forwards its events. |
| `tools.py` | The team tools and who may call each. |
| `mcp_server.py` | The `polly-team` stdio MCP server; forwards calls to `POST /teams/tools/{name}`. |
| `router.py`, `wiring.py` | Routes, and `install` (tool servers, auto-approve of team tools, routine loop). |

### Tools

| Who | Tool | Effect |
| --- | --- | --- |
| Chief | `propose_team(goal, name, members[], routine)` | Drafts and stores as `pending`, shows a card in the Chief's chat, emits `team.proposed`. |
| Lead, member | `team_info()` | The team, its people with their @tag, role, studio and apps, and its routine. |
| Lead, member | `team_read(limit)` | The chat's latest messages. |
| Lead, member | `team_say(text)` | Posts in the chat now; tags wake people. |
| Lead, member | `set_routine(...)`, `remove_routine()` | The team's one routine. |
| Lead | `report_to_chief(summary)` | Saves the summary, posts it as a report and tells the Chief. |

The MCP server carries the caller's agent id from its environment (`POLLY_AGENT_ID`), and `tools.call_tool` refuses a tool the caller's role may not use. Tasks are edited with the space tools on the team board.

### Flow

1. User sends a goal to the Chief. Chief calls `propose_team`.
2. The proposal card shows in the Chief's chat. User approves, edits or declines.
3. On approve, `service.approve`: checks again (names must not clash with staff), picks a floor, creates the agents with role instructions and team context, grants their apps, makes the team board space, and sets the routine if any.
4. The chat opens with a Polly note and the Chief's brief to the Lead, which wakes the Lead.
5. Work flows through the chat. A post wakes only the people it tags. An agent's reply at the end of its turn is posted as its message. A post from the user that tags nobody goes to the Lead.
6. A post that tags @You sets the team to `needs_you` until the user replies.
7. After 30 agent posts in a row without the user or the routine, the team goes `paused` until the user replies.
8. The Lead calls `report_to_chief` when the goal is done.
9. The user dismisses the team when it is no longer needed.

### Lead told about direct chat (Requirement 6)

(Removed: built in stage3 as `notify_direct_message`, removed when teams became group chats) A hook in `agents/service.send` checks the target's `teamId`. If the message comes from the user and the agent is a non-Lead member, the service queues a short note for the Lead (`"User told Mia: …" and the reply when it ends`), limited to 500 characters each. The note is a normal message to the Lead's queue and never blocks the member's turn.

### Pause and stop

(Not built) `pause` stops sending new messages to members and cancels no turns; `stop` cancels every member turn through the stage-1 stop route. Built instead: the automatic pause after 30 agent posts (`RUN_LIMIT` in `service.py`).

### Dismiss

Order: confirm in UI, cancel running turns, remove the agents, delete the team and its chat, free the floor. The team record is not kept. The Chief is untouched. The Chief can also take one member off a team (`POST /teams/{id}/members/remove`).

### Restart

Teams, proposals and chats load from disk. `working` and `stuck` become `quiet` on load. Nothing restarts until someone posts.

### Routes (all `require_token`)

`GET /teams/snapshot`, `POST /teams/proposals`, `GET /teams/proposals`, `PATCH /teams/proposals/{id}`, `POST /teams/proposals/{id}/approve`, `POST /teams/proposals/{id}/reject`, `GET /teams/tools?agentId=`, `POST /teams/tools/{name}`, `GET /teams`, `GET /teams/{id}`, `PATCH /teams/{id}`, `POST /teams/{id}/posts`, `POST /teams/{id}/files`, `GET /teams/{id}/files/{fileId}`, `POST /teams/{id}/chief-posts`, `PUT|PATCH|DELETE /teams/{id}/routine`, `POST /teams/{id}/routine/run`, `POST /teams/{id}/members/remove`, `POST /teams/{id}/dismiss`.

Events: `team.proposed`, `team.proposal_updated`, `team.proposal_rejected`, `team.created`, `team.updated`, `team.post`, `team.dismissed`.

## Floors

**Floor allocation** depends on the finding from the code. Two cases:

- **Levels can be added at run time.** `rules.next_floor` picks the lowest unused team level above the existing floors. The lift reads the floor list from the team store. Built: `teams/floors.py` `pick_floor` takes the lowest level from 2 up that no team and no Open office agent uses, skipping the named levels 26 to 28.
- **Levels are a fixed set.** (Not built) Reserve a fixed number of team floor slots (set in design after the check). `waiting_floor` is used when all are taken.

In both cases:

- A team floor uses the standard office layout with 8 desks. The Lead sits at the first desk and the members who work in the HQ at the next ones (`teamFloors.ts`). Members who work in a studio sit on the team's floor in that studio's tower. Unused desks stay empty.
- The floor label is the team name, through the existing label code (`floorLabel.ts`), truncated safely if long.
- The floor key is the level and the seed (`floorKey.ts`); it does not include the team id.
- A dismissed floor is reset to empty: its seats are cleared and its label goes back to an Open office name.
- `destinationReady` waits for the floor's characters and board to mount. It keeps the single ready gate and widens "ready".

## Web

New folder `web/src/office/teams/`.

| File | Job |
| --- | --- |
| `api.ts`, `connect.ts`, `teamsStore.ts`, `types.ts` | HTTP, WS reducer, selectors; falls back to the in-page demo (`fake/fakeTeams.ts`). |
| `TeamProposalCard.tsx` | Approve, edit, decline. Edit is an inline form. Shows in the Chief's chat. |
| `TeamsView.tsx` | The team's group chat, with its people, routine, space and floor in a side panel, and Dismiss with a confirmation. |
| `TeamStaffRow.tsx` | Teams as rows in the tablet's staff list, beside one-to-one chats. |
| `TeamChatNote.tsx`, `teamHeader.ts` | In a team agent's own chat, the note of what it was shown from the team chat. |
| `mentions.ts`, `look.ts`, `studioChoices.ts`, `teamsUi.ts` | Tags, faces, studio choices, chat UI state. |
| `teamFloors.ts`, `floorSync.ts`, `floorNames.ts` | Team seats, roster entries and floor names for the lift and the directory. |
| `TeamsPanel.tsx` | Starts the connection and the floor sync. |

- (Removed: replaced by the team board space on the floor's space screens, `spaces/screens/screenChoice.ts`) Wall board click zooms to a full-screen board, with the stage-1 zoom code. Esc returns.
- (Removed: there is no Teams tab) Teams tab and wall board both read `teamStore`, so they match (Requirement 4.3).
- (Removed: taken out when teams became group chats) Handoff and sign-off asks join the stage-2 Needs you list through the same ask selector.
- Themes: board colors use `var(--polly-*)` in DOM and `brand` in textures. No brand hex added. Plain browser: the store runs on the in-page demo.

## Error handling

| Case | Result |
| --- | --- |
| Proposal invalid | Approve returns the reasons; the card shows them. |
| Name clash | Reason shown; user picks another. |
| No floor free | Does not happen: team levels have no top. |
| Member in a studio the office does not have | Approve is refused for that member. |
| Member cannot run | Polly posts why in the chat; team `stuck`. |
| Agents talk too long without the user | Team `paused` after 30 posts; the user's reply resumes it. |
| User dismisses mid-work | Confirm text says the agents leave and the chat is deleted. |
| Backend restarts | Teams load `quiet`. |

## Testing

- Backend (`unittest`): `tests/test_teams.py` covers proposals and the card, approval, tags that wake people, replies posted back, the routine, the report to the Chief, saving, and the tools over MCP, on a fake engine (`tests/fake_team_agents.py`). `tests/test_team_board.py` covers the board.
- Web (vitest): `teams.store.test.ts` (store, tags, the demo) and `teams.floors.test.ts` (seats, floor names, desk assignment).
- Manual: goal to team to floor to report to dismiss, both themes, keyboard only, plain browser, restart in the middle.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- A team of Lead plus up to 5 members -> Lead plus 1 to 6 members (`backend/src/polly_backend/teams/drafter.py`, `models.py` `MAX_MEMBERS`).
- Members message each other through a bus and tools -> one group chat where @Name tags wake people (`backend/src/polly_backend/teams/service.py`).
- Proposal with deliverables and sign-offs -> proposal with members' title, about, studio and apps, and at most one routine (`backend/src/polly_backend/teams/models.py`).
- Tools `add_task`, `assign_task`, `update_task`, `report`, `message`, `read_board`, `request_signoff`, `finish_team` -> `team_info`, `team_read`, `team_say`, `set_routine`, `remove_routine`, `report_to_chief` (`backend/src/polly_backend/teams/tools.py`).
- Tasks as backend records with statuses -> task cards in the team board space, lanes todo, doing, review, done, plus blocked (`backend/src/polly_backend/teams/board.py`, `service.py` `CHAT_RULES`).
- `rules.py` and `bus.py` -> not made; checks are in `drafter.py`, floor choice in `floors.py`.
- Team statuses proposed .. dismissed -> quiet, working, needs_you, paused, stuck (`backend/src/polly_backend/teams/models.py`).
- Sign-off pause -> removed; a post tagging @You sets the team to needs you (`backend/src/polly_backend/teams/service.py` `_post_and_wake`).
- User pause and stop -> not built; the team pauses itself after 30 agent posts (`service.py` `RUN_LIMIT`).
- Member stuck makes tasks blocked and tells the Lead -> Polly posts why and the team is stuck (`service.py` `_deliver`).
- Handoff card with summary, files and open points, keep or dismiss -> Lead's `report_to_chief` summary; dismiss only, with a confirmation (`service.py` `report_to_chief`, `web/src/office/teams/TeamsView.tsx`).
- Dismiss keeps the team record -> the team and its chat are deleted (`service.py` `dismiss`).
- Lead told about direct chat -> removed; it was built in stage3 as `notify_direct_message` and taken out in commit d8d3176 (no such hook in `backend/src/polly_backend/` at c85d54e).
- Restart loads `working` as `paused` -> `working` and `stuck` load as `quiet` (`service.py` `__init__`).
- Routes and events -> as listed above (`backend/src/polly_backend/teams/router.py`, `service.py` `_emit`).
- `waiting_floor` when no floor is free -> team levels have no top (`backend/src/polly_backend/floors.py`).
- Floor key with the team id -> level and seed only (`web/src/office/interior/floorKey.ts`).
- Lead desk plus 5 -> 8 desks a floor; studio members sit in their studio's tower (`web/src/office/teams/teamFloors.ts`, `backend/src/polly_backend/floors.py`).
- Wall board and Teams tab -> team board space on the floor's space screens, and teams as group chats in the staff list (`web/src/office/spaces/screens/screenChoice.ts`, `web/src/office/teams/TeamStaffRow.tsx`, `web/src/office/hub/hubUi.ts`).
- Web files `teamApi.ts`, `teamStore.ts`, `ProposalCard.tsx`, `proposalForm.ts`, `WallBoard.tsx`, `boardLayout.ts`, `TeamsTab.tsx`, `HandoffCard.tsx` -> `api.ts`, `teamsStore.ts`, `TeamProposalCard.tsx`, `TeamsView.tsx`, `TeamStaffRow.tsx` and the others listed above (`web/src/office/teams/`).
- Backend tests with Hypothesis, web with fast-check -> plain `unittest` and vitest cases (`backend/tests/test_teams.py`, `web/src/office/teams/__tests__/`).
