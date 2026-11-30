# Requirements Document

## Introduction

Phase 4 of `docs/plans/meeting-floor.md`. The host brings one of their own agents into a meeting. It sits in the agent's seat as its avatar, reads only what the host gave it, answers typed asks in the meeting chat, and puts boards (dashboards, timelines, takeaways, action items) on the meeting screens with a new `polly-meeting` tool server.

The agent runs on the host's Mac, through the host's backend. Guests never reach the host's backend: their asks and the agent's boards pass through the office room (`server/`), with the host's office page as the bridge.

Builds on `meetings`, `meeting-screens`, `spaces` (frame and kit), `agents-one-real-agent` (ACP sessions) and `connected-apps` (the gate).

**Out of scope:** talking to the agent by voice (`meeting-agent-voice`), captions, the transcript and notes (`meeting-notes`), "Show the agent this screen" (`meeting-notes`).

**Terms.**
- Meeting agent: the one agent the host brought in.
- Brief: title, goal and agenda, set by the host.
- Attachments: context the host gave the agent for this meeting.
- Board: a page the agent puts on a meeting screen, on the space kit.
- Meeting session: a fresh ACP session of the agent for this meeting only.
- Bridge: the host's office page, which passes messages between the office room and the host's backend.

## Requirements

### 1. Bringing an agent

**User story:** As a host, I want to bring one of my agents into the meeting, so it can help everyone with boards and answers.

1. The host SHALL be able to pick one of their agents at the start or during the meeting, and remove it.
2. Bringing an agent SHALL need the host to be in the Mac app with the backend running. In a browser, the pick SHALL be shown off with "Agents need the Polly app".
3. The agent SHALL sit in the agent's seat as its own avatar, with no camera disc, and a name tag "<Name>, agent".
4. Its state SHALL show in words above its head ("Listening", "Thinking", "Putting up a timeline", "Ready"). No dots.
5. The agent SHALL work in a fresh meeting session, so its private chat and past turns never reach the meeting. Its main chat SHALL be left as it was.
6. To show it to guests, only the agent's name, look and state words SHALL go to the office room.
7. If the host leaves or hands over the host role, the agent SHALL leave the meeting, and the host's backend SHALL end the meeting session.

### 2. Brief and context (host only)

**User story:** As a host, I want to choose exactly what the agent knows, so nothing private reaches a shared room.

1. The host SHALL set a brief: title, goal and agenda, before or during the meeting.
2. The brief's "Context" list SHALL let the host attach: their spaces, office memory or one of their agents' memory, files or folders on their Mac, and connected apps the agent may already use. Each SHALL be removable at any time. (Not built: a team's or department's memory.)
3. The agent SHALL also get, automatically: the meeting chat, who's here (names only), and what each screen shows.
4. Guests SHALL NOT attach anything. They SHALL be able to press "Suggest context" with a note; the host SHALL see it and add context or ignore it.
5. Vault items SHALL never be given in a meeting.
6. The meeting header SHALL say "Agent in this meeting" while the agent is in.

### 3. Meeting mode

1. The meeting session SHALL be told that everything it says or shows is seen by everyone, and to use only what is attached.
2. It SHALL be read-only by default: no file edits, no shell commands, no messages sent, no purchases. Permission asks of those kinds SHALL be refused without asking, and connected apps SHALL allow reads only.
3. The host SHALL be able to allow more for one meeting ("Let the agent make changes"), which then asks the host each time, as outside meetings.
4. Tools of other areas that write (spaces, teams, departments) SHALL not be offered in the meeting session, except the `polly-meeting` tools.

### 4. Asking the agent by typing

1. A meeting chat SHALL sit in a HUD meeting panel (people, chat, screens). People's messages SHALL go to everyone present.
2. A message starting with @<Name> SHALL be an ask to the agent.
3. Host setting "Who can ask the agent": Everyone (default) or Only me. A guest's ask under Only me SHALL be refused with a note.
4. Guests' asks SHALL go through the office room to the host's page, then to the host's backend. The host SHALL see every ask in the chat.
5. Answers SHALL be written into the meeting chat as "<Agent>: …". Long work SHALL show progress in the agent's state words.
6. Asks SHALL queue one at a time; a new ask while busy SHALL say "Queued".

### 5. Boards on screens

1. The `polly-meeting` tool server SHALL give: `meeting_context()`, `put_board(title, html, screen)` (with no `screen`, the board goes on a free screen), `clear_board(screen)` and `write_notes(markdown)`.
2. The tool server SHALL take the meeting and agent ids from its environment, never from the arguments.
3. The space kit SHALL gain board templates: dashboard (KPI tiles and charts), timeline, key takeaways, action items (owner and due date), decisions, compare table, agenda. The agent SHALL fill a template or write free HTML within the kit.
4. A board SHALL render with the spaces frame as it is: a picture from afar, live HTML up close, sandboxed, no network.
5. A board SHALL be at most 200 KB. A larger one SHALL be refused to the agent with the size.
6. The host's page SHALL send each board through the office room to everyone. The room SHALL hold boards only while the meeting lasts.
7. A board put on a screen with a share SHALL wait under the share and show when the share ends (`meeting-screens` rule).
8. `write_notes` SHALL keep a running notes draft in the meeting record on the host's backend; it is not shown on screens. `meeting-notes` uses it.

### 6. Record and limits

1. The host's backend SHALL keep a meeting record: brief, attachments list, chat, asks and answers, boards, notes draft.
2. Asks SHALL be rate-limited per person and boards per screen in the office room. Chat lines SHALL be at most 1,000 characters.
3. Nothing the host did not attach SHALL reach the agent. No agent data SHALL pass through the Worker except the agent's name, look, state, answers and boards.
4. Tests SHALL need no real key or harness (`POLLY_PRACTICE_HARNESS=1`).
