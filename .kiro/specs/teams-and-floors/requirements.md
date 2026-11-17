# Requirements Document

## Introduction

This stage builds on real agents (`agents-one-real-agent`) and the Chief of Staff (`command-center`). The user gives the Chief a goal. The Chief proposes a team: a name, members and roles, what will be delivered and what needs sign-off. The user approves or edits it. An approved team gets its own HQ floor with a Team Lead and up to 6 agents. Teams never share a floor, and the lift lists each floor by team name.

The Lead splits the goal into tasks and assigns them. Members report back and message each other. The Lead collects the results. Each floor has a wall task board. The same data shows as a flat Teams view in the user's tablet. Finished work is handed to the user with a summary. The user keeps or dismisses the team. A dismissed team's floor empties. If the user talks to a member directly, the Lead is told.

**Terms.** Team: a Lead and 1 to 5 other members, up to 6 agents in all. Goal: the user's request in plain words. Task: one piece of work with an owner and a status. Handoff: the finished-work summary for the user. Sign-off: a step the user must approve before the team goes on.

## Requirements

### 1. Propose a team

1. The user SHALL be able to give the Chief a goal in chat or by voice.
2. The Chief SHALL propose a team with: a team name, members (name, role, harness), which member is the Lead, what will be delivered, and what needs sign-off.
3. The proposal SHALL show on screen as a card the user can read in under a minute.
4. The user SHALL be able to approve, edit (rename, add or remove a member, change role or harness, change deliverables and sign-offs) or reject it.
5. A team SHALL have at least a Lead and at most 6 agents. The app SHALL refuse a proposal outside this range and say why.
6. Names SHALL be unique across all staff. If a name clashes, the app SHALL ask for another.
7. Nothing SHALL be created until the user approves.

### 2. Floors

1. An approved team SHALL get its own HQ floor with a desk for each member.
2. Teams SHALL NOT share a floor. A floor SHALL hold one team.
3. The lift SHALL list each team floor by its team name.
4. The floor SHALL be ready (desks, characters, board) before the lift opens there. This SHALL use the existing ride readiness check.
5. IF no free floor exists, the app SHALL say so and keep the approved team saved but waiting.
6. A floor and its team SHALL survive an app restart.

### 3. Work

1. The Lead SHALL split the goal into tasks, each with a title, an owner and a status.
2. Statuses SHALL be: to do, doing, blocked, review, done.
3. The Lead SHALL assign tasks to members. A member SHALL be able to report progress or a result back to the Lead.
4. Members SHALL be able to message each other. The Lead SHALL be able to see these messages.
5. The Lead SHALL collect the results and mark the team finished when all tasks are done.
6. WHEN a step needs sign-off, the team SHALL pause at that step until the user approves. It SHALL show in Needs you.
7. A member's permission asks SHALL show in Needs you, as for any agent.
8. IF a member is stuck or offline, its tasks SHALL show as blocked and the Lead SHALL be told.
9. The user SHALL be able to pause and stop a whole team.

### 4. Task board

1. Each team floor SHALL have a wall task board showing every task, its owner and its status.
2. The Teams tab in the user's tablet SHALL show the same data as a flat list or columns, with the same statuses.
3. Both views SHALL come from one source and SHALL match within 1 second.
4. The board SHALL be readable from the lobby side of the floor and zoom into a full screen on click.
5. The Teams tab slot left in `command-center` SHALL become enabled.

### 5. Handoff and dismiss

1. WHEN the team is finished, it SHALL hand work to the user with a summary: what was done, files made, open points.
2. The handoff SHALL show in Needs you and in the Teams tab.
3. The user SHALL be able to keep or dismiss the team.
4. Keep SHALL leave the floor and agents as they are, idle.
5. Dismiss SHALL ask for confirmation, stop all member sessions, remove the members from staff and empty the floor. Files the agents made SHALL stay on disk.
6. The Chief SHALL stay and SHALL NOT belong to any team.

### 6. Talking to a member

1. The user SHALL be able to chat with any member directly, as with any agent.
2. WHEN the user does, the Lead SHALL be told with a short note of what was said and what the member replied.
3. The Lead SHALL NOT block the user's chat. The note is a message to the Lead, not a gate.

### 7. Quality

1. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser.
2. All text SHALL be in plain language.
3. The backend SHALL stay on `127.0.0.1` and token-protected.
4. A team's work SHALL stop when its members stop. A dismissed team SHALL leave no process behind.
5. Team state SHALL be saved to disk so a restart shows the same teams, tasks and floors. Running work SHALL NOT restart on its own.
