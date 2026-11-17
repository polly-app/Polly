# Design Document: teams-and-floors

## Overview

The backend owns teams, tasks and floors. The Chief proposes through a new tool. The Lead and members work through a small set of team tools served by the same local tool server that stage 2 added for the Chief. The web office draws floors, the wall board and the Teams tab from one team store.

**To confirm in implementation:** how floors are defined today (`interior/layouts.ts`, `specialFloors.ts`, `floorKey.ts`, `floorCache.ts`, `roster.ts`, `assignment.ts`, `deskStore.ts`, `Lift.tsx`, `liftCounter.ts`, `floorLabel.ts`); whether a floor level can be added at run time or the set is fixed; how many desks a floor layout can hold; how `rideGate.ts` and `destinationReady.ts` decide readiness. These decide the "Floor allocation" section.

## Architecture

```mermaid
flowchart LR
  subgraph BE["backend/src/polly_backend/teams"]
    PR[proposal.py] --> SV[service.py]
    SV --> ST[store.py teams.json]
    SV --> BD[board.py tasks]
    SV --> MSG[bus.py member messages]
    TL[tools.py team tools] --> SV
    SV --> AG[agents/service.py]
  end
  CH[Chief] -- propose_team --> TL
  LEAD[Lead] -- add_task assign update --> TL
  MEM[Members] -- report message --> TL
  subgraph Web["web/src/office"]
    TS[teamStore] --> TV[TeamsTab]
    TS --> WB[WallBoard on floor]
    TS --> FL[floor allocation]
    FL --> LIFT[Lift labels]
    PC[ProposalCard] --> TS
  end
  SV -- /ws team.* events --> TS
```

## Data model

```
Team   { id, name, goal, status, leadId, memberIds[], floorLevel|null,
         deliverables[], signoffs[], createdAt }
Status: proposed | approved | waiting_floor | working | paused | finished | kept | dismissed
Task   { id, teamId, title, ownerId, status, note, updatedAt }
Status: todo | doing | blocked | review | done
Signoff { id, teamId, label, state: pending | approved }
Handoff { teamId, summary, files[], openPoints[] }
```

Stored in `teams.json` in the data folder, written atomically like `staff.json`. Members are normal agents with a `teamId` and `role` field added to the stage-1 agent model.

## Backend

New package `backend/src/polly_backend/teams/`.

| File | Job |
| --- | --- |
| `models.py` | Pydantic models above. |
| `rules.py` | Pure: `validate_proposal` (size 1 to 6, one Lead, unique names), `next_floor`, `team_finished(tasks)`, `blocked_tasks(tasks, agent_states)`. |
| `store.py` | Persist teams, tasks, handoffs. |
| `service.py` | Propose, approve (with edits), reject, start, pause, stop, finish, keep, dismiss. Creates agents through `agents/service.hire`. |
| `board.py` | Add, assign, update tasks. Emits `team.task`. |
| `bus.py` | Member to member and member to Lead messages. Stored, so the Lead can read them. Delivered to a target agent as a message turn. |
| `tools.py` | Tools on the local tool server. |

### Tools

| Who | Tool | Effect |
| --- | --- | --- |
| Chief | `propose_team(goal, name, members[], deliverables[], signoffs[])` | Validates, stores as `proposed`, emits `team.proposed`. Returns "waiting for user". |
| Lead | `add_task(title)`, `assign_task(taskId, member)`, `update_task(taskId, status, note)` | Board edits. |
| Lead | `request_signoff(label)` | Creates an ask; pauses the team until approved. |
| Lead | `finish_team(summary, files, openPoints)` | Only if `team_finished`. Creates the handoff. |
| Member | `report(taskId, status, note)` | Updates a task they own and tells the Lead. |
| All members | `message(to, text)` | Delivers to another member or the Lead. |
| All members | `read_board()` | Returns tasks and members. |

Tool calls carry the caller's agent id from the per-session token, so a member cannot act as another. A member can only update tasks it owns.

### Flow

1. User sends a goal to the Chief. Chief calls `propose_team`.
2. `team.proposed` reaches the web. The proposal card shows. User approves with edits or rejects.
3. On approve, `service.approve`: validates again, picks a floor, hires members with role instructions and team context, sets the Lead's instructions to split the goal and use the team tools, and moves the team to `working`.
4. The Lead starts with the goal as its first message.
5. Tasks, reports and messages flow through tools. Each change emits `team.*` events.
6. At a sign-off, `team` goes `paused` and an ask appears. Approve resumes by sending the Lead a "go on" message.
7. Lead calls `finish_team`. Status `finished`. Handoff ask appears in Needs you.
8. User chooses keep or dismiss.

### Lead told about direct chat (Requirement 6)

A hook in `agents/service.send` checks the target's `teamId`. If the message comes from the user and the agent is a non-Lead member, the service queues a short note for the Lead (`"User told Mia: …" and the reply when it ends`), limited to 500 characters each. The note is a normal message to the Lead's queue and never blocks the member's turn.

### Pause and stop

`pause` stops sending new messages to members and cancels no turns; `stop` cancels every member turn through the stage-1 stop route.

### Dismiss

Order: confirm in UI, stop sessions, remove members from staff, set status `dismissed`, free the floor, keep the team record for history. Files stay on disk. The Chief is untouched.

### Restart

Teams load from disk. `working` becomes `paused` on load. Nothing restarts until the user resumes.

### Routes (all `require_token`)

`GET /teams`, `POST /teams/{id}/approve` (body: edited proposal), `POST /teams/{id}/reject`, `POST /teams/{id}/pause`, `/resume`, `/stop`, `POST /teams/{id}/keep`, `POST /teams/{id}/dismiss`, `GET /teams/{id}/tasks`, `POST /teams/{id}/signoffs/{sid}`.

Events: `team.proposed`, `team.state`, `team.task`, `team.message`, `team.handoff`.

## Floors

**Floor allocation** depends on the finding from the code. Two cases:

- **Levels can be added at run time.** `rules.next_floor` picks the lowest unused team level above the existing floors. The lift reads the floor list from the team store.
- **Levels are a fixed set.** Reserve a fixed number of team floor slots (set in design after the check). `waiting_floor` is used when all are taken.

In both cases:

- A team floor uses a standard layout with a Lead desk plus 5 member desks, built from the existing furniture kit. Unused desks stay empty.
- The floor label is the team name, through the existing label code (`floorLabel.ts`), truncated safely if long.
- The floor key includes the team id, so the floor cache never mixes teams.
- A dismissed floor is reset to empty: no characters, board cleared, label becomes the default "Empty floor" or hides from the lift.
- `destinationReady` waits for the floor's characters and board to mount. It keeps the single ready gate and widens "ready".

## Web

New folder `web/src/office/teams/`.

| File | Job |
| --- | --- |
| `teamApi.ts`, `teamStore.ts` | HTTP, WS reducer, selectors. |
| `ProposalCard.tsx` | Approve, edit, reject. Edit is an inline form. |
| `proposalForm.ts` | Pure: edit actions to a valid proposal, using the same rules as the backend (shared test cases). |
| `WallBoard.tsx` | 3D wall screen texture on the floor, drawn from a canvas. Reuses the wall screen code (`interior/WallScreen.tsx`, `wallScreenCanvas.ts`). |
| `boardLayout.ts` | Pure: lays tasks out into columns and rows, truncates text, caps at what fits. |
| `TeamsTab.tsx` | Enables the Teams slot in `command/tabs.ts`. Lists teams, columns per status, handoff card, keep and dismiss. |
| `HandoffCard.tsx` | Summary, files, open points, keep and dismiss buttons. |

- Wall board click zooms to a full-screen board, with the stage-1 zoom code. Esc returns.
- Teams tab and wall board both read `teamStore`, so they match (Requirement 4.3).
- Handoff and sign-off asks join the stage-2 Needs you list through the same ask selector.
- Themes: board colors use `var(--polly-*)` in DOM and `brand` in textures. No brand hex added. Plain browser: store shows an offline state.

## Error handling

| Case | Result |
| --- | --- |
| Proposal invalid | Tool returns the reason to the Chief; the Chief fixes it. Edits in the UI show the reason inline. |
| Name clash | Reason shown; user picks another. |
| No floor free | Team `waiting_floor`; card says so. |
| Member harness missing | Approve is refused for that member with the install hint. |
| Member stuck | Its tasks become `blocked`; Lead is told. |
| Lead stuck or offline | Team `paused`; Needs you shows "Lead needs you". |
| User dismisses mid-work | Confirm text says work will stop. |
| Backend restarts | Teams load paused. |

## Testing

- `rules.py`: validation, floor choice, finished check, blocked tasks (property tests with Hypothesis where they fit).
- `service.py`: approve, sign-off pause, finish, dismiss with fake agents.
- Tool permission test: a member cannot update another's task.
- Web: `proposalForm`, `boardLayout`, selectors, with fast-check.
- Manual: goal to team to floor to handoff to dismiss, both themes, keyboard only, plain browser, restart in the middle.
