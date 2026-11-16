# Requirements Document

## Introduction

Stage 3 of the agent plan: teams and floors. The user gives a goal. A short team proposal comes back. When the user approves it, a team (one Lead and up to 6 members) gets its own office floor in the HQ, the Lead splits the goal into tasks, the members do them and report back, and the finished work is handed to the user with a summary. The user never has to coordinate the team and never has to walk anywhere: everything can be done from flat screens.

Stage 1 (the real agent engine) and Stage 2 (the user's tablet and the Chief of Staff) are built on other branches at the same time. This stage codes against the shared contract (agent record, `/agents` routes, `/ws` events) and uses a small local fake of the agent engine, kept in its own files so it can be deleted at merge.

Words used here:
- **Proposal**: a draft team for a goal, waiting for the user's answer.
- **Team**: a Lead plus 1 to 6 members, created from an approved proposal.
- **Task**: one piece of the goal, owned by one team member.
- **Sign-off**: a point where the team must stop and ask the user.
- **Hand-over**: the finished result and its summary, given to the user.
- **Tablet**: the device on a desk or in the user's hand. Never called anything else.

## Requirements

### 1. Team proposal

1. Given a goal (plain text), the backend returns a proposal with: a team name, the people on it with their roles (exactly one Lead, 1 to 6 members), what will be delivered, and what needs the user's sign-off.
2. The caller (the Chief of Staff) may supply any of these fields. Fields it leaves out are filled in by a simple built-in drafter.
3. The proposal is reachable as a backend route and as a tool the Chief can call.
4. The user can edit a pending proposal (name, people, roles, deliverables, sign-offs) and can approve or reject it from a plain flat screen.
5. A proposal with no Lead, more than 6 members, no members, or an empty goal is refused with a clear message.
6. Approving a proposal creates the team and its agents, and starts the work. Approving twice does nothing the second time.
7. Rejecting a proposal removes it and creates nothing.

### 2. Team floor

1. Each team gets one office floor (levels 2 to 25) for itself. Two teams never share a floor, and agents that are not on the team are never seated on a team's floor.
2. A new team gets the lowest free level. When no level is free, approval is refused with a clear message.
3. The Lead and the members are seated at desks on that floor, the Lead at the first desk.
4. The lift's floor picker and the lobby directory show the floor with the team's name.
5. Level 1 stays the general floor for agents without a team.

### 3. The Lead runs the work

1. After approval the Lead receives the goal and splits it into tasks without the user's help.
2. The Lead and the members have tools: assign a task, update a task, message a teammate, report a result. The Lead also has: ask the user for a sign-off, and deliver the finished work.
3. The tools are delivered to the agents as an MCP tool server, so any ACP harness can use them.
4. A message to a teammate who is busy waits in that teammate's mailbox and is delivered when they are free. Nothing is lost.
5. A member can only change tasks they own. Only the Lead can assign tasks and deliver.
6. When every task is done and nobody acts, the Lead is nudged to collect the results and deliver. If the team still makes no progress, it is marked stuck and shown as such, never left silently hanging.
7. A sign-off stops only what depends on it, shows up as "needs you", and continues once the user answers.
8. The backend sends `team.*` and `task.*` events on `/ws` for every change.

### 4. Task board

1. Each team floor has a large board on a wall that shows every task of that team with its owner and status.
2. The board is drawn to a canvas texture only when the team's data changes, never per frame.
3. The same data is shown in a flat Teams view (proposals, teams, tasks, activity, hand-over) that another screen can mount as one component.
4. Both work in the default and the Halloween theme.

### 5. Hand-over and wrap-up

1. When the Lead delivers, the user gets the result and a short summary in the flat Teams view, and the team is marked delivered.
2. The user then keeps the team (it stays on its floor, ready for a follow-up goal) or dismisses it.
3. Dismissing a team removes its agents, empties its floor and frees the level for the next team.
4. The user can also dismiss a team that is still working. Its running work is cancelled first.

### 6. Talking to a member directly

1. When the user sends a message straight to a team member, the Lead is told who was spoken to and what was said.
2. The notice shows in the team's activity so the user can see the Lead was told.
3. Messages to the Lead itself, or to agents without a team, cause no notice.

### 7. General

1. Nothing requires walking somewhere: every action is available on a flat screen.
2. The office page still loads and works in a plain browser with no backend: it falls back to a local fake that plays a team through its whole life.
3. All new backend routes need the token. The backend stays bound to `127.0.0.1`.
4. Edits to shared files (`main.py`, `Interior.tsx`, `Tablet.tsx`, `Directory.tsx`, `roster.ts`, `deskStore.ts`, `assignment.ts`, `floorLabel.ts`, `OfficeScene.tsx`, `CREDITS.md`) are small and additive.
5. Imported 3D models are optional polish. Each is a GLB under about 5k triangles, has no logo or real-product look, and is listed in `CREDITS.md`. A model that cannot be made light is skipped.
