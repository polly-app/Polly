# Requirements Document

## Introduction

Stage 3 of the agent plan: teams and floors. The user gives a goal. A short team proposal comes back. When the user approves it, a team (one Lead and up to 6 members) gets its own office floor in the HQ and one group chat. The Lead splits the goal and hands out the pieces by tagging members, the members do them and report back in the chat, and the Lead reports the finished work to the Chief of Staff with a summary. The user never has to coordinate the team and never has to walk anywhere: everything can be done from flat screens.

Stage 1 (the real agent engine) and Stage 2 (the user's tablet and the Chief of Staff) are built on other branches at the same time. This stage codes against the shared contract (agent record, `/agents` routes, `/ws` events) and reaches the agent engine through a small interface (`gateway.py`). Since the merge it runs on the real engine (`engine.py`); the fake of the engine is kept only for the tests (`backend/tests/fake_team_agents.py`).

Words used here:
- **Proposal**: a draft team for a goal, waiting for the user's answer.
- **Team**: a Lead plus 1 to 6 members, created from an approved proposal.
- **Task**: one piece of the goal, owned by one team member.
- **Sign-off** (Removed: taken out when teams became group chats): a point where the team must stop and ask the user.
- **Hand-over**: the Lead's report to the Chief of Staff (`report_to_chief`), kept as the team's summary.
- **Tablet**: the device on a desk or in the user's hand. Never called anything else.

## Requirements

### 1. Team proposal

1. Given a goal (plain text), the backend returns a proposal with: a team name, the people on it with their roles (exactly one Lead, 1 to 6 members), each one's title, what they do, studio and apps, and at most one routine.
2. The caller (the Chief of Staff) may supply any of these fields. Fields it leaves out are filled in by a simple built-in drafter. The drafter never adds a routine.
3. The proposal is reachable as a backend route and as a tool the Chief can call.
4. The user can edit a pending proposal (name, each person's name, title and what they do, the apps, the routine) and can approve or decline it from a card in the Chief's chat.
5. A proposal with no Lead, more than 6 members, no members, or an empty goal is refused with a clear message.
6. Approving a proposal creates the team and its agents, and starts the work. Approving twice does nothing the second time.
7. Rejecting a proposal removes it and creates nothing.

### 2. Team floor

1. Each team gets one office floor (levels 2 and up, skipping the named levels 26 to 28) for itself. Two teams never share a floor, and agents that are not on the team are never seated on a team's floor.
2. A new team gets the lowest free level that no team and no Open office agent uses. Levels have no top, so a level is always free.
3. The Lead and the members are seated at desks on that floor, the Lead at the first desk. A member whose work needs a studio sits on the team's floor in that studio's tower instead.
4. The lift's floor picker and the lobby directory show the floor with the team's name.
5. Level 1 stays the general floor for agents without a team.

### 3. The Lead runs the work

1. After approval the Lead receives the goal and splits it into tasks without the user's help.
2. The Lead and the members have tools: read the team, read the chat, post in the chat, set or remove the routine. The Lead also has: report to the Chief of Staff. Work is handed out by tagging people with @Name in the chat.
3. The tools are delivered to the agents as an MCP tool server, so any ACP harness can use them.
4. A message to a teammate who is busy waits in that teammate's mailbox and is delivered when they are free. Nothing is lost.
5. Only the Lead can report to the Chief. (Removed: tasks moved into the team board space) A member can only change tasks they own.
6. There is no nudge. When an agent cannot run, Polly says why in the chat and the team is marked stuck, never left silently hanging. After 30 agent posts in a row without a word from the user or the routine, the team pauses until the user replies.
7. (Removed: taken out when teams became group chats) A sign-off stops only what depends on it, shows up as "needs you", and continues once the user answers. Built instead: a post that tags @You marks the team "needs you" until the user replies.
8. The backend sends `team.*` events on `/ws` for every change.

### 4. Task board

1. Each team starts with a team board space that shows every task of that team with its owner and lane. The space screens on the team's floor show it.
2. (Removed: the board is a space page, no longer a canvas texture) The board is drawn to a canvas texture only when the team's data changes, never per frame.
3. Each team is a group chat in the tablet's staff list, opened as one component (`TeamScreen`) with its people, routine, space and floor beside the chat. Proposals show as cards in the Chief's chat.
4. Both work in the default and the Halloween theme.

### 5. Hand-over and wrap-up

1. When the Lead reports, the summary is posted in the team chat, kept on the team, and sent to the Chief of Staff, who tells the user. There is no delivered status.
2. The team stays on its floor until it is dismissed. A follow-up goal is a new post in its chat.
3. Dismissing a team removes its agents, empties its floor and frees the level for the next team.
4. The user can also dismiss a team that is still working. Its running work is cancelled first.

### 6. Talking to a member directly

1. (Removed: taken out when teams became group chats) When the user sends a message straight to a team member, the Lead is told who was spoken to and what was said.
2. (Removed: taken out when teams became group chats) The notice shows in the team's activity so the user can see the Lead was told.
3. (Removed: taken out when teams became group chats) Messages to the Lead itself, or to agents without a team, cause no notice.

### 7. General

1. Nothing requires walking somewhere: every action is available on a flat screen.
2. The office page still loads and works in a plain browser with no backend: it falls back to a local fake with one team whose chat is going and one proposal waiting; the fake Lead answers posts.
3. All new backend routes need the token. The backend stays bound to `127.0.0.1`.
4. Edits to shared files (`main.py`, `Interior.tsx`, `Tablet.tsx`, `Directory.tsx`, `roster.ts`, `deskStore.ts`, `assignment.ts`, `floorLabel.ts`, `OfficeScene.tsx`, `CREDITS.md`) are small and additive.
5. Imported 3D models are optional polish. Each is a GLB under about 5k triangles, has no logo or real-product look, and is listed in `CREDITS.md`. A model that cannot be made light is skipped.
