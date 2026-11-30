# Requirements Document

## Introduction

This stage builds on real agents (`agents-one-real-agent`) and the Chief of Staff (`command-center`). The user gives the Chief a goal. The Chief proposes a team: a name, members and roles, what will be delivered and what needs sign-off. The user approves or edits it. An approved team gets its own HQ floor with a Team Lead and up to 6 members. Teams never share a floor, and the lift lists each floor by team name.

The team works in one group chat. The Lead splits the goal and hands out the pieces by tagging members with @Name. Members report back and tag each other in the same chat. The Lead collects the results. Each team starts with a team board space, shown on its floor's space screens. The Lead reports the finished work to the Chief of Staff with a summary. The user dismisses the team when it is no longer needed. A dismissed team's floor empties. (Removed: telling the Lead when the user talks to a member directly; it was built in stage3 and removed when teams became group chats.)

**Terms.** Team: a Lead and 1 to 6 other members, up to 7 agents in all. Goal: the user's request in plain words. Task: one card on the team board with an owner and a lane. Handoff: the Lead's report to the Chief of Staff (`report_to_chief`). Sign-off (Removed: taken out when teams became group chats): a step the user must approve before the team goes on.

## Requirements

### 1. Propose a team

1. The user SHALL be able to give the Chief a goal in chat or by voice.
2. The Chief SHALL propose a team with: a team name, the goal, members (name, role, title, what they do, harness, studio, apps), which member is the Lead, and at most one routine when the work must run on a schedule.
3. The proposal SHALL show on screen as a card the user can read in under a minute.
4. The user SHALL be able to approve, edit (rename the team, change a member's name, title or what they do, leave out an app, remove the routine) or decline it.
5. A team SHALL have exactly one Lead and 1 to 6 other members. The app SHALL refuse a proposal outside this range and say why.
6. Names SHALL be unique across all staff. If a name clashes, the app SHALL ask for another.
7. Nothing SHALL be created until the user approves.

### 2. Floors

1. An approved team SHALL get its own HQ floor with a desk for each member. A member whose work needs a studio sits on the team's floor in that studio's tower instead.
2. Teams SHALL NOT share a floor. A floor SHALL hold one team.
3. The lift SHALL list each team floor by its team name.
4. The floor SHALL be ready (desks, characters, board) before the lift opens there. This SHALL use the existing ride readiness check.
5. A new team SHALL always get a floor: team levels start at 2 and have no top.
6. A floor and its team SHALL survive an app restart.

### 3. Work

1. The Lead SHALL split the goal into pieces, hand them out in the team chat, and put them on the team board as tasks, each with a title, an owner and a lane.
2. Lanes SHALL be: todo, doing, review, done. A task can also be marked blocked.
3. The Lead SHALL assign work by tagging members with @Name. A member SHALL report progress or a result back in the chat and tag whoever acts next.
4. Members SHALL talk in one shared team chat. Only the people a post tags are woken. The Lead sees every message.
5. The Lead SHALL collect the results and, when the goal is done, report to the Chief of Staff with a short summary.
6. (Removed: sign-offs were built in stage3 and removed when teams became group chats) WHEN a step needs sign-off, the team SHALL pause at that step until the user approves. It SHALL show in Needs you. Built instead: a post that tags @You sets the team to needs you until the user replies.
7. A member's permission asks SHALL show in Needs you, as for any agent.
8. IF a member cannot run (stuck or offline), Polly SHALL say so in the team chat and the team SHALL show as stuck.
9. (Not built) The user SHALL be able to pause and stop a whole team. Built instead: the team pauses by itself after 30 agent messages in a row without a word from the user or the routine, until the user replies.

### 4. Task board

1. Each team SHALL start with a team board space showing every task, its owner and its lane. The space screens on the team's floor show it.
2. (Removed: there is no Teams tab; teams are group chats in the tablet's staff list, and the chat's side panel shows the team's space) The Teams tab in the user's tablet SHALL show the same data as a flat list or columns, with the same statuses.
3. The board SHALL be one space, so every screen that shows it shows the same page.
4. The board SHALL be readable from the lobby side of the floor and zoom into a full screen on click.
5. (Removed: teams sit in the staff list as group chats; the Teams slot is not in the tablet's tabs) The Teams tab slot left in `command-center` SHALL become enabled.

### 5. Handoff and dismiss

1. WHEN the goal is done, the Lead SHALL report to the Chief of Staff with a summary of what the team made and where it is. The Chief tells the user.
2. The report SHALL show in the team chat and be kept as the team's summary.
3. The user SHALL be able to dismiss the team. A team that is not dismissed stays.
4. (Removed: there is no Keep step; a team stays on its floor until it is dismissed) Keep SHALL leave the floor and agents as they are, idle.
5. Dismiss SHALL ask for confirmation, stop all member sessions, remove the members from staff, delete the team chat and empty the floor. Files the agents made SHALL stay on disk.
6. The Chief SHALL stay and SHALL NOT belong to any team.

### 6. Talking to a member

1. The user SHALL be able to chat with any member directly, as with any agent.
2. (Removed: built in stage3 as a notice to the Lead, removed when teams became group chats) WHEN the user does, the Lead SHALL be told with a short note of what was said and what the member replied.
3. (Removed: with the notice above) The Lead SHALL NOT block the user's chat. The note is a message to the Lead, not a gate.

### 7. Quality

1. Everything SHALL work in both themes, use brand tokens only and not break in a plain browser.
2. All text SHALL be in plain language.
3. The backend SHALL stay on `127.0.0.1` and token-protected.
4. A team's work SHALL stop when its members stop. A dismissed team SHALL leave no process behind.
5. Team state SHALL be saved to disk so a restart shows the same teams, chats and floors. Running work SHALL NOT restart on its own.
