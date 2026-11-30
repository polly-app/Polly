# Design: Meeting agent

## Overview

```
guest ask ──► office room ──► host's page (bridge) ──► POST /meetings/{id}/asks ──► meeting session
agent put_board ──► polly-meeting tool server ──► host backend ──► /ws event ──► host's page ──► office room ──► everyone
```

The host's backend gets a new area, `backend/src/polly_backend/meetings/`, holding meeting records and the meeting session. The office room holds the agent's public face (name, look, state), the chat and the boards while the meeting lasts. The host's office page is the only bridge: it listens to the office room for asks and to the backend's `/ws` for answers and boards.

## Backend (`backend/src/polly_backend/meetings/`)

| File | Job |
| --- | --- |
| `models.py` | `MeetingRecord` (id, title, goal, agenda, agentId, agentName, allowChanges, askPolicy, attachments, chat, asks, boards, notesDraft, people, hostId, screens, startedAt, endedAt), `Attachment` (kind: space, memory, files, app; ref; label; detail), pydantic payloads |
| `store.py` | One JSON file per meeting under `<data>/meetings/<id>.json`; each board's page under `<data>/meetings/<id>/boards/<boardId>.html`; the session's empty working folder `<data>/meetings/<id>/room/` |
| `service.py` | Start and end a meeting record; set brief; attach and detach; bring and remove the agent; queue asks; build `meeting_context()`; take boards |
| `session.py` | The meeting session: a new ACP session for the chosen agent on the office's harness with the office's model and effort (`harness_setup.run()`), in the meeting's empty `room/` folder, with the meeting-mode preamble, the attachments rendered into the first prompt, and the `polly-meeting` tool server. Asks run one at a time. Ended on remove or meeting end |
| `preamble.py` | Meeting-mode text (heard by everyone, use only what is attached, read-only unless allowed); the first prompt (rules, who the agent is, brief, attachments, room, board how-to) and the changes sent in later prompts |
| `boards.py` | Board kinds (`KINDS`), the how-to text and one example per template (`EXAMPLES`) the agent gets in its first prompt; `kind_of(html)` reads `data-board` |
| `routes.py` | `POST /meetings`, `GET /meetings`, `GET /meetings/{id}`, `PUT /meetings/{id}/brief`, `GET /meetings/{id}/context-options`, `POST /meetings/{id}/attachments`, `DELETE /meetings/{id}/attachments/{aid}`, `POST /meetings/{id}/agent`, `DELETE /meetings/{id}/agent`, `PUT /meetings/{id}/settings`, `PUT /meetings/{id}/room`, `POST /meetings/{id}/asks`, `POST /meetings/{id}/chat`, `POST /meetings/{id}/end`, `GET /meeting-tools`, `POST /meeting-tools/{name}` |
| `tools.py`, `mcp_server.py` | `polly-meeting`: `meeting_context`, `put_board`, `clear_board`, `write_notes`; ids from `POLLY_MEETING_ID` and `POLLY_AGENT_ID` |
| `wiring.py` | `install(app, require_token, manager, token)`; adds nothing to `manager.mcp_providers`: the tool servers go only to meeting sessions |

All routes use `require_token`. Events over `/ws`: `meeting.agent.state`, `meeting.agent.answer`, `meeting.board.put`, `meeting.board.clear`, `meeting.ask.queued`.

### Read-only rules

- The session's permission handler (`judge` in `session.py`) lets the `polly-meeting` and `polly-apps` tools pass. Read kinds (`read`, `search`, `think`) pass only when every path is inside an attached file or folder or the meeting's `room/` folder; otherwise they are refused. Every other kind is rejected with no ask. With "Let the agent make changes" on, those go to the host's Needs you as usual.
- Other areas' `mcp_providers` are skipped for a meeting session; only `polly-meeting` and a limited `polly-apps` (the attached apps only) are added. There are no memory tools: memory reaches the agent as text in the first prompt. Connected apps go through the gate with a read-only limit that refuses write actions, lifted while changes are allowed.
- Attachments are rendered as text into the first prompt: a space's extracted text (`spaces/extract.py`), memory sections (office memory or one agent's memory; team and department memory do not exist, so they are left out and the attach error says so), file and folder paths the session may read, and app names it may read from.
- Vault (`sandboxes/vault.py`) is never attached; the meeting session gets no vault tools.

### Boards

`put_board(title, html, screen?)`: with no `screen`, picks a free one (`free_screen`: an empty screen first, front first, never over a share while another will do). Checks size (≤ 200 KB UTF-8), runs `spaces/extract.py` (`read_facts`) for the picture (title, summary, highlights), stores the board in the record and its page on disk, and emits `meeting.board.put { screen, boardId, title, kind, html, picture }`. Free HTML is accepted as for spaces; the frame is the safety line.

## Office room additions (`web/src/shared/net/meetingAgent.ts`, room rules in `server/src/meeting.ts`)

| Message | From | Notes |
| --- | --- | --- |
| `meeting-agent { agent \| null }` | host | `{ name, look }`; look is the avatar id from the character catalog; the seat is always `MEETING_AGENT_SEAT` (0) |
| `agent-state { words }` | host | at most 40 chars |
| `meeting-chat { text }` | present person | ≤ 1,000 chars; broadcast as `meeting-chat-line { line }` (`line`: id, from, name, text, at, kind, askId) |
| `agent-ask { text }` | present person | must start with @<Name>; checked against `askPolicy`; broadcast as a chat line, and forwarded to the host only as `agent-asked { askId, from, name, text }` |
| `agent-say { text, askId }` | host | broadcast as a chat line from the agent |
| `ask-status { askId, status }` | host | `queued`, `working`, `answered`, `failed`; broadcast |
| `board-put { screen, boardId, title, html, picture }` | host | ≤ 200 KB; stored under `board:<boardId>`, not in the `meeting` object; broadcast as `board { ... }` |
| `board-clear { screen }` | host | |
| `meeting-settings { askPolicy }` | host | `"everyone" \| "host"` |
| `meeting-brief { title, agenda }` | host | title and agenda into the view, for the screens' picture |
| `suggest-context { note }` | guest | ≤ 300 chars; to host only as `context-suggested { from, name, note, at }` |

- `limits.ts`: a host-only larger frame cap (256 KB) for `board-put`; everyone else keeps the normal cap.
- Chat is kept in memory only (last 200 lines) and resent to people who join as `meeting-chat-log`; losing it on hibernation is accepted, since the host's backend keeps the full record.
- Boards are deleted from storage on `meeting-end`, and as soon as no screen shows one and none waits under a share.
- Rate: `agent-ask` 1 per 3 s, `meeting-chat` 1 per s, `board-put` 1 per s per screen.

## Web

| File | Job |
| --- | --- |
| `meeting/agentBridge.ts` | Host only: office room `agent-asked` → `POST /meetings/{id}/asks`; people's chat lines → `POST /meetings/{id}/chat`; view changes → `PUT /meetings/{id}/room`; `/ws` `meeting.*` events → `agent-state`, `agent-say`, `ask-status`, `board-put`, `board-clear` |
| `meeting/BriefPanel.tsx` | In the tablet's Meetings section. Host: brief, Context list (pickers for spaces, memory, files, apps), allow changes, who can ask; guests: Suggest context |
| `meeting/MeetingPanel.tsx` | HUD panel: people, chat, @agent asks, screens list |
| `meeting/MeetingAgent.tsx` | The agent avatar in its seat, name tag, state words; turns toward the asker |
| `meeting/screens/MeetingScreens.tsx`, `screens/BoardFace.tsx`, `screens/FullBoard.tsx` | `board` slots: the picture from afar, `SpaceFrame` up close and in the full view |
| `spaces/kit/boards.css` | Board templates as kit classes; the how-to and one example per template the agent reads are in `backend/.../meetings/boards.py` |

## Testing

- Backend: routes and service with `POLLY_PRACTICE_HARNESS=1`; the practice agent learns a meeting path that calls `put_board` with a template. Read-only refusal of an `edit` permission. Size cap. Context never includes unattached spaces or vault items. Tool server ids come from env.
- Server: chat broadcast, ask policy, host-only board messages and size cap, boards gone after end.
- Web: bridge forwards both ways (fake socket and fake `/ws`), board slots render picture and frame.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- `MeetingRecord` had `hostAgentId` -> it has `agentId`, `agentName`, `allowChanges`, `askPolicy`, `people`, `hostId` and `screens`. `backend/src/polly_backend/meetings/models.py`
- Store held one JSON file per meeting -> it also keeps each board's page and an empty `room/` folder per meeting. `backend/src/polly_backend/meetings/store.py`
- Meeting session on the agent's own harness, folder and config -> on the office's harness, model and effort, in the meeting's empty `room/` folder. `backend/src/polly_backend/meetings/session.py`, `service.py`
- Routes gained `GET /meetings/{id}/context-options`, `PUT /meetings/{id}/settings`, `PUT /meetings/{id}/room` and `GET /meeting-tools`. `backend/src/polly_backend/meetings/routes.py`
- `install(app, require_token, agents, ...)` -> `install(app, require_token, manager, token)`. `backend/src/polly_backend/meetings/wiring.py`
- Events gained `meeting.ask.queued`. `backend/src/polly_backend/meetings/service.py`
- Refusing `edit`, `delete`, `move`, `execute`, `fetch` -> every kind but `read`, `search`, `think` is refused, and reads outside the attached files and the room folder are refused too. `backend/src/polly_backend/meetings/session.py`
- Read-only memory access as a tool -> no memory tools; memory is text in the first prompt. A limited `polly-apps` is added instead. `backend/src/polly_backend/meetings/wiring.py`, `session.py`
- Memory scopes to check -> office and agent memory only; team and department memory are left out. `backend/src/polly_backend/meetings/wiring.py`, `service.py`
- `put_board(screen, title, html)` -> `put_board(title, html, screen?)`, a free screen when none is given; the event carries `kind`. `backend/src/polly_backend/meetings/tools.py`, `service.py`
- Board how-to and examples in the web kit docs -> in `backend/src/polly_backend/meetings/boards.py`; the kit classes are in `web/src/office/spaces/kit/boards.css`.
- Agent messages in `web/src/shared/net/meeting.ts` -> in `web/src/shared/net/meetingAgent.ts`.
- `meeting-agent` carried `seat` -> `{ name, look }`, seat fixed at 0. `web/src/shared/net/meetingAgent.ts`
- `meeting-chat-line { from, text, at }` -> `meeting-chat-line { line }`, plus `meeting-chat-log` for joiners. `server/src/meeting.ts`
- `agent-asked { from, name, text }` -> `agent-asked { askId, from, name, text }`; an ask must start with @<Name>. `server/src/meeting.ts`
- Added messages that were built: `ask-status`, `meeting-brief`, `board` (the broadcast of `board-put`), `context-suggested`. `web/src/shared/net/meetingAgent.ts`
- Boards stored under `board:<n>` -> `board:<boardId>`, also dropped when no screen shows them. `server/src/meeting.ts`
- Bridge also posts chat lines and the room view to the backend. `web/src/office/meeting/agentBridge.ts`
- `meeting/MeetingScreens.tsx` -> `meeting/screens/MeetingScreens.tsx` with `BoardFace.tsx` and `FullBoard.tsx`. `web/src/office/meeting/screens/`
- Asks and boards rate-limited per person -> asks per person, `board-put` per screen. `server/src/meeting.ts`
