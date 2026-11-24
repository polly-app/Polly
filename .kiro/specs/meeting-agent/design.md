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
| `models.py` | `MeetingRecord` (id, title, goal, agenda, hostAgentId, attachments, chat, asks, boards, notesDraft, startedAt, endedAt), `Attachment` (kind: space, memory, files, app; ref; label), pydantic payloads |
| `store.py` | One JSON file per meeting under `<data>/meetings/<id>.json` |
| `service.py` | Start and end a meeting record; set brief; attach and detach; bring and remove the agent; queue asks; build `meeting_context()`; take boards |
| `session.py` | The meeting session: a new ACP session on the chosen agent (same harness, folder and config), with the meeting-mode preamble, the attachments rendered into the first prompt, and the `polly-meeting` tool server. Ended on remove or meeting end |
| `preamble.py` | Meeting-mode text (heard by everyone, use only what is attached, read-only unless allowed) |
| `routes.py` | `POST /meetings`, `GET /meetings`, `GET /meetings/{id}`, `PUT /meetings/{id}/brief`, `POST /meetings/{id}/attachments`, `DELETE /meetings/{id}/attachments/{aid}`, `POST /meetings/{id}/agent`, `DELETE /meetings/{id}/agent`, `POST /meetings/{id}/asks`, `POST /meetings/{id}/chat`, `POST /meetings/{id}/end`, `POST /meeting-tools/{name}` |
| `tools.py`, `mcp_server.py` | `polly-meeting`: `meeting_context`, `put_board`, `clear_board`, `write_notes`; ids from `POLLY_MEETING_ID` and `POLLY_AGENT_ID` |
| `wiring.py` | `install(app, require_token, agents, ...)`; registers the tool server only for meeting sessions |

All routes use `require_token`. Events over `/ws`: `meeting.agent.state`, `meeting.agent.answer`, `meeting.board.put`, `meeting.board.clear`.

### Read-only rules

- The session's permission handler, in meeting mode, rejects ACP permission requests whose tool kind is `edit`, `delete`, `move`, `execute` or `fetch` with no ask. Read kinds pass. With "Let the agent make changes" on, they go to the host's Needs you as usual.
- Other areas' `mcp_providers` are skipped for a meeting session; only `polly-meeting` and read-only memory access are added. Connected apps go through the gate with a `readOnly` flag that refuses write actions.
- Attachments are rendered as text into the first prompt: a space's extracted text (`spaces/extract.py`), memory sections (task 1 checks which scopes exist: today `memory/` has an agent scope and `office`; team or department memory may not exist yet, then that option is left out and noted), file and folder paths the session may read, and app names it may read from.
- Vault (`sandboxes/vault.py`) is never attached; the meeting session gets no vault tools.

### Boards

`put_board(screen, title, html)`: checks size (≤ 200 KB UTF-8), runs `spaces/extract.py` for the picture (title, summary, highlights), stores the board in the record, and emits `meeting.board.put { screen, boardId, title, html, picture }`. Free HTML is accepted as for spaces; the frame is the safety line.

## Office room additions (`web/src/shared/net/meeting.ts`)

| Message | From | Notes |
| --- | --- | --- |
| `meeting-agent { agent \| null }` | host | `{ name, look, seat }`; look is the avatar id from the character catalog |
| `agent-state { words }` | host | at most 40 chars |
| `meeting-chat { text }` | present person | ≤ 1,000 chars; broadcast as `meeting-chat-line { from, text, at }` |
| `agent-ask { text }` | present person | checked against `askPolicy`; forwarded to the host only as `agent-asked { from, name, text }` |
| `agent-say { text, askId }` | host | broadcast as a chat line from the agent |
| `board-put { screen, boardId, title, html, picture }` | host | ≤ 200 KB; stored under `board:<n>`, not in the `meeting` object |
| `board-clear { screen }` | host | |
| `meeting-settings { askPolicy }` | host | `"everyone" \| "host"` |
| `suggest-context { note }` | guest | ≤ 300 chars; to host only |

- `limits.ts`: a host-only larger frame cap (256 KB) for `board-put`; everyone else keeps the normal cap.
- Chat is kept in memory only (last 200 lines) and resent to people who join; losing it on hibernation is accepted, since the host's backend keeps the full record.
- Boards are deleted from storage on `meeting-end`.
- Rate: `agent-ask` 1 per 3 s, `meeting-chat` 1 per s, `board-put` 1 per s per screen.

## Web

| File | Job |
| --- | --- |
| `meeting/agentBridge.ts` | Host only: office room `agent-asked` → `POST /meetings/{id}/asks`; `/ws` `meeting.*` events → `agent-state`, `agent-say`, `board-put`, `board-clear` |
| `meeting/BriefPanel.tsx` | Host: brief, Context list (pickers for spaces, memory, files, apps), allow changes, who can ask; guests: Suggest context |
| `meeting/MeetingPanel.tsx` | HUD panel: people, chat, @agent asks, screens list |
| `meeting/MeetingAgent.tsx` | The agent avatar in its seat, name tag, state words; turns toward the asker |
| `meeting/MeetingScreens.tsx` | `board` slots: the picture from afar, `SpaceFrame` up close |
| `spaces/kit/` | Board templates as kit classes and an example per template in the kit docs the agent reads |

## Testing

- Backend: routes and service with `POLLY_PRACTICE_HARNESS=1`; the practice agent learns a meeting path that calls `put_board` with a template. Read-only refusal of an `edit` permission. Size cap. Context never includes unattached spaces or vault items. Tool server ids come from env.
- Server: chat broadcast, ask policy, host-only board messages and size cap, boards gone after end.
- Web: bridge forwards both ways (fake socket and fake `/ws`), board slots render picture and frame.
