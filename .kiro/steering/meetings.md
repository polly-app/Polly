---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/meeting/**", "backend/src/polly_backend/meetings/**", "server/src/meeting.ts", "web/src/shared/net/meeting*.ts", "web/src/office/interior/meetingFloor.ts", "backend/tests/test_meeting*.py"]
---

# Meetings on the Meeting floor

HQ level 28. People in a shared office meet around a round table for 12, share screens onto four walls, and can bring one of the host's agents to the table. Specs: `.kiro/specs/meetings/`, `meeting-screens/`, `meeting-agent/`, `meeting-agent-voice/`, `meeting-notes/`, `meeting-floor/`. Voice and video between people is LiveKit (`#livekit-voice`); the room itself is the multiplayer server (`#multiplayer-aws`).

## What it does

- **Meetings.** One per shared office. Start one from the tablet's Meetings section, invite people; they get a card and Join takes them to a seat. The hall hears as one room; cameras float as discs over the heads.
- **Screens.** Four (S1 to S4). Each shows the meeting (title, host, who's here) or someone's shared desktop. F at a screen shares onto it, stops, or opens full view; the host also clears or moves. One share at a time unless the host allows two. Seated, 1 to 4 turn to a screen.
- **The agent.** The host brings one of their agents into the agent's seat (Polly app only), sets a brief (title, goal, agenda) and attaches context (spaces, memory, files or folders, connected apps read only). Anyone present (or only the host) asks it with @Name in the meeting chat; it answers there and puts boards (dashboard, timeline, takeaways, action items, decisions, compare, agenda) on the screens.
- **Voice.** Seated, hold T and ask out loud. One person at a time. The host's Gemini Live voice hears the question, hands real work to the agent's meeting session and answers in the agent's voice from its seat. Every exchange is written into the chat. Without a Gemini key, typed asks still work.
- **Notes.** While the agent is in, "Transcript on": the host's backend turns each present person's mic into captions for the host's record (one Gemini Flash-Lite call per spoken segment). When the host ends the meeting, the agent writes the notes (summary, decisions, action items with owners and due dates) within 60 s, saved as a space "Meeting notes: <Title>". Each action item can become a task for one of the host's agents, one at a time after the host checks it. Past meetings keep notes, transcript, chat, boards and brief.

## Hard rules

- **Agents run only on the host's Mac.** Guests never reach the host's backend: their asks and the agent's answers, state words and boards pass through the office room, and the host's page (`meeting/agentBridge.ts`) is the only bridge.
- **Only the host attaches context.** Vault items are never given in a meeting.
- **Read-only by default.** The session is told everything it says or shows is seen by everyone. Edit, delete, move, execute, fetch and unknown permission kinds are refused without asking unless the host turned on "Let the agent make changes"; reads are allowed only inside attached files or folders (`meetings/session.judge`).
- **Ids from the environment.** The `polly-meeting` tools take the meeting and agent ids from the tool server's environment, never from arguments.
- **Boards are untrusted HTML.** At most 200 KB (UTF-8), rendered only in the spaces frame (`#spaces`).
- **Captions.** Only the host's page hears people's call mics, only while the agent is in and the transcript is on, never for someone who stopped captions or holds the agent floor. The server passes caption lines on and stores none; records stay on the host's Mac.
- **Host-only sends.** A still of a screen and an action item's task go out only on the host's press.
- **No `webkitSpeechRecognition`** in the Mac app: it has no `NSSpeechRecognitionUsageDescription`, and TCC kills an app that asks without one.

## Backend (`backend/src/polly_backend/meetings/`)

- The record (`<data>/meetings/<id>.json`): brief, attachments, chat, asks, boards, notes draft, who came, the transcript, the notes and their action items.
- The session (`session.py`): a fresh ACP session of the chosen agent in an empty `<data>/meetings/<id>/room` folder, with only `polly-meeting` and a read-only `polly-apps`; restarts itself if the harness dies.
- `captions.py`: `/hear` turns one spoken segment (16 kHz PCM, at most 15 s) into words with one Gemini Flash-Lite `generateContent` call on the voice's key and keeps nothing; the last ~10 minutes reach `meeting_context()`.
- `notes.py`: the end asks the session for the notes in a fixed Markdown shape (60 s, else the draft, else plain notes from the record) and saves them as a group space `meeting-<id>`.
- `preamble.py` (meeting mode, the brief, attachments as text), `boards.py` (templates and the examples the agent reads), `tools.py` + `mcp_server.py` (polly-meeting).
- A still goes to the session as an ACP image block when the harness takes images.
- Events: `meeting.agent.state`, `meeting.agent.answer`, `meeting.board.put`, `meeting.board.clear`, `meeting.notes`.
- Routes: `/meetings` (`?past=1`), `/meetings/{id}` (GET, DELETE), `/brief`, `/context-options`, `/attachments`, `/agent`, `/settings`, `/room`, `/chat`, `/asks`, `/end`, `/hear`, `/captions`, `/actions/{n}/task`, `/still`, `/boards/{bid}`, `/meeting-tools`.
- Voice: `/voice?token=&mode=meeting&meetingId=`, opened only by the host's page; refused unless the meeting is live and has an agent. The floor marks turns (`voice.activity {on}`, Gemini's own detection off), `voice.context {talker}` names who talks, `tell_agent` goes to `MeetingService.ask` in the talker's name and waits up to 90 s; finished lines come back as `voice.line` and into the chat with `voice: true`.

## Web (`web/src/office/meeting/`)

- `meetingStore`, `meetingApi`, rules, the tablet section, HUD cards and panel, join (lift or teleport, walk, sit), seat camera and keys, the hall's doorway gate, camera discs.
- Screens: `screens/` (picture and shares), `ScreenHud`, `screenRules`, `screenUi`, `screenKeys`, `screenActions`, `screenPrompt`, `shareToScreen`, `MeetingSign`.
- The agent: `agentBridge` (office room ↔ host backend), `meetingBackend`, `agentStore`, `BriefPanel`, `MeetingPanel`, `MeetingAgent` (seat 0), `screens/BoardFace`, `FullBoard`.
- Voice: `agentFloor` (hold T), `agentVoiceHost` (the host's `/voice` bridge, publishes the `agent` LiveKit track, closes after 30 s of quiet), `AgentVoiceHint`.
- Notes: `captions` + `captionSegments`, `notesStore`, `NotesView`, `NotesCard`, `notesData`, `PastMeetings`, `stillShot`.
- Layout data: `interior/meetingFloor.ts` (hall, seats, screens, disc heights). Wire: `web/src/shared/net/meeting.ts`, `meetingAgent.ts`, `meetingNotes.ts`.

## The floor's look

- Lift mark "Meeting", badge "MT", tablet key M. Warm, light and calm: light oak floor, white plaster, oak slat screens, a deep green accent wall, glass on the facade side, plants, daylight. The one dark element is the screens' thin black edge.
- Four frameless 16:9 video walls `L28-M1` to `L28-M4` (`FloorLayout.meetingScreens`), topped just under the ceiling: S1 on the green wall (4.1 m), S2 and S3 face to face on the side screens, S4 on a free-standing panel by the glass (3.6 m each). The disc of the seat across the table never reaches a screen's top third.
- No meeting: all four show one shared picture (a compass emblem, "Meeting floor", "No meeting right now"); the foyer sign says the same in brass letters. During one: "Meeting in progress", the title, the host and who is in the hall.
- A share fills its screen as a mipmapped video texture, letterboxed on the wall's own black. Nothing is drawn over it in the world: who shares is said in the HUD. Put a board's key content in its upper two thirds.

## The UI

All state in words; nothing pulses; no dots.

- **Tablet, Meetings (key 8)** via `registerHubSlot("meetings")`: not shared yet → "Meetings need a shared office" and Share this office; no meeting → Start a meeting (Title, an Invite list with Everyone, Copy office link, the accent "Start and invite N"); running → a card (In progress, title at 22 px, host, how many are here, faces, Join / Take your seat / Ask to join), "In the hall", "Invited", "Invite more", End meeting behind a confirm.
- **HUD cards, top right** (340 px, white at 94% with a blur, 16 px radius): "Maya invited you to / Q4 launch review", Not now and Join. The host gets "Priya asks to join" with Let in.
- **Meeting panel, top left**: who hosts and how long, the title, faces (the talker ringed in their colour), seat keys while seated (1 to 4, 0 Table), Stand up (Esc), Invite or Details, the host's End (a second click ends it). Tabs People, Chat, Screens (and Transcript for the host); an accent-soft "Agent in this meeting" strip.
- **At a hall doorway**, not invited: "Meeting in progress" and an accent "E Ask to join". The doorways block until the host lets you in.
- **Screens**: a hint over the dock ("F Screen 1 | Ada's screen"); the F menu (360 px floating card: Share my screen here, Stop sharing, Full view; under "Host", Clear screen and Move to screen 1 to 4; disabled rows say why in words); full view (a white card 64% of the window high, 16:9, the room still visible below).
- **The agent**: its own character in the head seat, a white tag "Ava, agent | Ready" whose words turn the accent while it works; it turns toward whoever asked. Chat answers in a soft accent bubble with an Agent tag; an ask shows "Queued" or "Answering". The host's tablet: Agent (bring one, Who can ask, "Let the agent make changes"), Brief, Context, Suggested context. In a browser: "Agents need the Polly app".
- **Boards** (`spaces/kit/boards.css`): 16:9 pages in the tablet's light look; KPI tiles, timeline, takeaways, action items, compare, decisions, agenda. From afar the space card; up close the live page.
- **Agent voice**, brand purple throughout: the hold-T pill ("T Hold to ask Ava", filling purple while held, "Ava is listening", the last 10 s count down; "Theo is talking to Ava"; "Ava is speaking | Hold to cut in"); with no voice, "Agent voice needs a Gemini key in the host's Settings | Type @Ava in the chat". The tag says "Listening to Theo" with a purple ring, "Speaking" filled purple. Spoken lines carry a quiet "Spoken" chip.
- **Notes**: "Transcript on" line with "Stop my captions"; optional live captions (last two lines above the dock); at the end a card "Meeting ended · Title", "Ava is writing the notes", a thin 60 s bar; then a 720 px sheet with the summary, Close, Open in Spaces, the accent Download Markdown. Make a task: "Send to" face chips, the exact message, "Send to Otto"; sent, a green "Task for Otto".
- **Self view** bottom right: my disc and round mic, camera and share buttons (error red with a slash while off).
- **Camera discs** (this floor only): 0.7 m, a light rim, the name inside the bottom edge, the rim in the person's colour while they talk; initials on their colour with the camera off, never a black frame. Person colours (`meeting/personColour.ts`): brand blue, status green, amber, teal, brand yellow; no pink. **Purple is the meeting agent's colour, never a person's.**

## Testing

- `cd backend && uv run pytest tests/test_meetings.py tests/test_meeting_voice.py` (end to end on the stand-ins, refusals, retries).
- `cd web && pnpm test` (`meeting/__tests__/`), `cd server && pnpm test` for the room side.
- Multi-person checks: `#dev-mcp` peers (bots join the office room).
