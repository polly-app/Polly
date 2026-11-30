# Design Document: command-center

## Overview

Three parts sit on top of real agents:

1. A **command tablet** in the web office. It reads the same agent store as the desk chats.
2. A **Chief of Staff**, a normal agent with a fixed id and a small set of Polly tools served by the backend.
3. A **voice layer**. The backend holds a Gemini Live session and relays between the web page (mic and speaker) and the target agent's text chat.

Rule from the first stage still holds: decisions that vary with input are pure functions with tests.

**To confirm in implementation:** existing keys in `explore/input.ts` and `interior/tabletKeys.ts` so the open key does not clash; how `interior/Tablet.tsx` is drawn today, so the command tablet reuses its look; the `google-genai` Live API surface (model name, audio formats); whether ACP `session/new` in each harness accepts `mcpServers` over HTTP, and which transport each harness supports; `WKUIDelegate` media capture in `WebSurface.swift`.

## Architecture

```mermaid
flowchart LR
  subgraph Web["web/src/office/command"]
    TB[CommandTablet] --> PT[PeopleTab]
    TB --> NT[NeedsYouTab]
    TB --> CT[ChiefTab]
    VC[VoiceController] --> AW[AudioWorklet mic 16k]
    VC --> SP[Speaker 24k]
  end
  subgraph Swift["apps/macos"]
    KC[Keychain] --> BR[Bridge: key, mic permission]
  end
  subgraph BE["backend/src/polly_backend"]
    VS[voice/session.py] -- Live API --> G[(Gemini)]
    VS --> SV[agents/service.py]
    MCP[chief/tools.py local tool server] --> SV
    SV --> RT[Chief and other agents over ACP]
  end
  VC -- /ws/voice --> VS
  RT -- tool calls --> MCP
  BR -- PUT /settings/gemini-key --> BE
```

## Command tablet (web)

New folder `web/src/office/command/`.

| File | Job |
| --- | --- |
| `CommandTablet.tsx` + `command.css` | Frame, tabs, open and close animation, focus trap. |
| `tabs.ts` | Tab list. `map` and `teams` are entries with `enabled: false`. Stage 3 flips `teams`. |
| `PeopleTab.tsx` | Cards. Uses `sortPeople`. |
| `sortPeople.ts` | Pure: order by state rank then name. |
| `NeedsYouTab.tsx` | Ask list, inline answer, keyboard. |
| `asks.ts` | Pure: selectors for open asks, oldest first, count. |
| `ChiefTab.tsx` | Reuses `ChatScreen` from stage 1 with the Chief id. |
| `openKey.ts` | Pure: should this key open or close the tablet, given focus target and mode. |
| `DeskTablet.tsx` | The prop on the user's desk. Shows the badge. |

**Open key.** Default `Option+Space` was tentative in the Home Hub spec and may be system-wide; here it is app-only, so a plain `` ` `` (backtick) is the default, configurable in settings. `openKey` ignores the key when focus is in an input, textarea or contenteditable, except Esc.

**Needs-you source.** `agentStore` already holds pending permissions and agent questions. Stage 1 sends permissions. This stage adds `agent.question` (the agent asks the user a free-text question) if the harness exposes it; otherwise only permissions are listed and the gap is noted in the UI code comments.

**Badge.** A selector over the store drives the tablet tab, the desk tablet screen and a native app-bar badge through one bridge message `needsYou.count` (native sets the Dock badge too).

**Camera.** Reuse `TabletZoom` from stage 1 with the user's desk as target. The command tablet is an overlay while the camera stays; if the user is in a mode where the camera moves (Explore), the overlay just covers the window and does not move the camera.

**Empty slots.** `Map` and `Teams` render as disabled tab buttons with "Coming soon". They are excluded from tab order.

## Chief of Staff (backend)

New package `backend/src/polly_backend/chief/`.

- `chief/seed.py` makes sure the agent with id `chief` exists on startup. It has `locked: true` in the staff file. Hire dialog and fire routes refuse locked agents.
- `chief/tools.py` serves a small tool server on `127.0.0.1` with a per-session random token. It is handed to the Chief's ACP `session/new` as an MCP server. If a harness cannot take an HTTP MCP server, a stdio shim script `chief/stdio_shim.py` forwards to the same service.
- Tools:

| Tool | Effect |
| --- | --- |
| `list_agents` | Names, states, tasks. |
| `create_agent(name, look, harness, instructions)` | Calls `service.hire`. Returns the new agent. |
| `brief_agent(name, message)` | Calls `service.send`. |
| `remove_agent(name)` | Creates a **confirmation ask** for the user. Removes only after the user allows it. |

- Every tool call also emits `agent.activity` so the chat shows a line like "Hired Mia (Claude Code)".
- Chief instructions are a fixed system text in `chief/prompt.md`. They say what the tools are for and to ask the user before big changes.
- The Chief cannot call tools outside this list through Polly. Its harness may have its own tools, as for any agent.

The `remove_agent` confirmation uses the same permission path as stage 1, with `kind: "polly.remove_agent"`, so it appears in Needs you.

## Voice

### Backend: `backend/src/polly_backend/voice/`

- `session.py`: one Live API session per voice connection, using `google-genai`. The system instruction tells the model to act as an interpreter: pass the user's request to the agent without changing its meaning, then speak a short version of the reply.
- The Live model gets two function tools: `send_to_agent(text)` and `show_on_screen(note)`. When the user finishes talking, the model calls `send_to_agent`. The backend sends that text to the target through `agents/service.send`.
- When the agent's turn ends, the backend gives the model a summary request with the reply text. `speakable.py` decides what to speak (pure): if the reply is over 400 characters, or has a code fence, a table or more than 5 list lines, the model is told to say one short line and that details are on screen.
- Target is set by the client message `voice.target {agentId}`. The web sends `chief` when the Chief tab is open, otherwise the standing agent id. If none, voice says so.
- Barge in: the Live API's interruption signal stops playback; the backend also sends `voice.interrupted`.
- The key is held in memory only (see Settings).
- Transcript text (user and speech) is sent to the page as `voice.transcript` events. It is not logged.

### Route

`WS /ws/voice?token=…`. Binary frames: PCM audio, 16 kHz mono from the page; 24 kHz mono back. JSON frames: `voice.start`, `voice.stop`, `voice.target`, `voice.state` (listening, thinking, speaking, off, error), `voice.transcript`.

### Web: `web/src/office/command/voice/`

| File | Job |
| --- | --- |
| `VoiceController.ts` | Opens `/ws/voice`, runs mic capture and playback, exposes state. |
| `micWorklet.ts` | AudioWorklet that resamples to 16 kHz PCM. |
| `player.ts` | Gapless playback with a flush for barge in. |
| `voiceTarget.ts` | Pure: choose the target from tablet tab and standing agent. |
| `VoiceBar.tsx` | Shows target name, state and live transcript; button and key to start and stop. |

Voice key: `V` while the tablet is open and no text field has focus, and `Cmd+Shift+V` anywhere in the office (confirm no clash).

### Answers to asks by voice (Requirement 5.11)

Voice cannot answer an ask on its own. If the user says "allow", the page highlights the ask and shows "Say 'confirm' or press Enter". Only an explicit Enter or the spoken word "confirm" while the ask is highlighted sends the answer. Remove-agent asks always need a key press.

### Swift

- `NSMicrophoneUsageDescription` in `Info.plist` (through `project.yml`).
- `WebSurface.swift` implements the WebKit media capture permission callback. It allows capture only for `polly://` pages, and only after the user started voice once, and macOS has the permission.
- New file `apps/macos/Polly/Backend/KeychainStore.swift`: get, set, delete the Gemini key.
- New settings row in the app's settings screen: key field (masked), save, remove.
- After the backend ready line, the app sends `PUT /settings/gemini-key` with the Keychain value, and again after each change. The key is never put in an env var or argument. `DELETE /settings/gemini-key` removes it from memory.
- Bridge messages: `voice.permission` (native tells web mic state), `needsYou.count`.

## Data and API additions

| Route | Job |
| --- | --- |
| `PUT /settings/gemini-key`, `DELETE …` | Memory-only key. Response never echoes the key. |
| `GET /settings/voice` | `{ available: bool, reason }` so the UI can say why voice is off. |
| `WS /ws/voice` | See above. |

## Error handling

| Case | Result |
| --- | --- |
| No key | `available: false`, UI shows "Add your Gemini key in Settings". |
| Mic denied | Voice off with a link to System Settings. |
| Live link drops | State `error`, chat stays, retry button. |
| Chief tool call fails | Tool returns a plain error text; chat shows it. |
| Two `remove_agent` asks for one agent | One ask only. |
| Agent removed while an ask is open | Ask closes. |
| Tablet open key pressed in a text field | Ignored. |

## Testing

- Pure: `sortPeople`, `asks` selectors, `openKey`, `voiceTarget`, `speakable` (Python), all with property tests where they fit (sort is stable and total; count equals list length).
- Backend: Chief tools against a fake `service`; remove needs confirm; locked agent refuses fire.
- Voice: a fake Live session to test relay and barge in. One manual run with a real key.
- Manual: both themes, keyboard only, plain browser, mic denied, no key.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

This plan was built as stage2-command-center. Ticked tasks were built in the form below.

- New folder `web/src/office/command/` -> the tablet lives in `web/src/office/hub/` (`Hub.tsx`, `PeopleTab.tsx`, `NeedsYouTab.tsx`, `ChatPane.tsx`, `SlotTab.tsx`, `SettingsTab.tsx`). `web/src/office/hub/Hub.tsx`
- `sortPeople.ts`, `asks.ts`, `openKey.ts` -> `sortPeople` in `hubState.ts` and pure key handling in `hubKeys.ts`. `web/src/office/hub/hubState.ts`, `web/src/office/hub/hubKeys.ts`
- Open key backtick -> Tab (Esc closes). `web/src/office/hub/hubKeys.ts`
- Map and Teams as disabled "Coming soon" tabs -> `registerHubSlot` slots; Map is filled by map-and-teleport, and there is no Teams tab (teams are group chats in the sidebar's Staff list). `web/src/office/hub/slots.ts`, `web/src/office/hub/hubUi.ts`
- Badge through a `needsYou.count` bridge message and a Dock badge -> not built; the count shows on the Needs you tab, the desk tablet and the HUD dock's Tablet button. `web/src/office/explore/Hud.tsx`, `web/src/office/hub/office/DeskTablet.tsx`
- `chief/seed.py` and a `locked` flag -> `ensure_chief` in `chief/chief.py` makes the one agent with `role: chief`; a removal guard keeps it. `backend/src/polly_backend/chief/chief.py`, `backend/src/polly_backend/chief/__init__.py`
- HTTP tool server with a per-session token, stdio shim if needed -> a stdio MCP server (`chief/mcp_server.py`) that calls the backend's routes with `POLLY_URL` and `POLLY_TOKEN`. `backend/src/polly_backend/chief/mcp_server.py`, `backend/src/polly_backend/chief/chief.py`
- Tool `create_agent` -> `hire_agent` (also `list_harnesses`). `backend/src/polly_backend/chief/mcp_server.py`
- `remove_agent` confirmation ask `kind: "polly.remove_agent"` -> the harness's own permission request, which the Chief's auto-approver leaves to the user (`_ASK_FIRST`). `backend/src/polly_backend/chief/__init__.py`
- `chief/prompt.md` -> `CHIEF_INSTRUCTIONS` in `chief/chief.py`. `backend/src/polly_backend/chief/chief.py`
- Backend `voice/` package and `WS /ws/voice` -> `chief/voice.py` on `WS /voice?token=&agentId=`, later `chief/call/` (voice-mode). `backend/src/polly_backend/chief/voice.py`
- Live tools `send_to_agent` and `show_on_screen` -> one tool `tell_agent` (four in voice-mode). `backend/src/polly_backend/chief/call/tools.py`
- `speakable.py` (400 characters, code fence, table, 5 list lines) -> not built; the reply is cut to 900 characters and the system instruction keeps long text off the voice. `backend/src/polly_backend/chief/call/tools.py`
- `voice.target` message -> the target is the socket's `agentId`. `backend/src/polly_backend/chief/voice.py`
- `voice.transcript` -> `voice.caption` for calls (`voice.transcript` stays for meetings). `backend/src/polly_backend/chief/call/session.py`
- Web `command/voice/` (`VoiceController.ts`, `micWorklet.ts`, `player.ts`, `VoiceBar.tsx`) -> `hub/voice/` (`voiceClient.ts`, `voiceStore.ts`, `voiceTarget.ts`, `VoiceCard.tsx`, `VoiceBar.tsx`). `web/src/office/hub/voice/voiceClient.ts`
- Voice keys `V` and `Cmd+Shift+V` -> T. `web/src/office/hub/hubKeys.ts`
- Voice target: Chief tab, else the standing agent -> the open chat, else the Chief tab, else the desk within 3 m, else the Chief. `web/src/office/hub/voice/voiceTarget.ts`
- Voice answers to asks with "confirm" or Enter -> the voice-mode `answer` tool, which says the choice back first. `backend/src/polly_backend/chief/call/tools.py`
- `KeychainStore.swift`, a native settings row and `PUT`/`DELETE /settings/gemini-key` -> not built; the key is set in Settings › Voice (`web/src/office/settings/VoiceForm.tsx`) and kept in `settings.json` in the app-support folder (mode 600), or comes from `POLLY_GEMINI_API_KEY` / `GEMINI_API_KEY`; `GET`/`PUT /settings/voice` never return it. `backend/src/polly_backend/chief/settings_store.py`
- `GET /settings/voice` `{available, reason}` -> `{hasKey, source, model, voiceName, provider, project, location, signedIn, ready}`. `backend/src/polly_backend/chief/settings_store.py`
- Mic capture only for `polly://` after the first voice start -> granted for `polly://`, `localhost` and `127.0.0.1` pages; `NSMicrophoneUsageDescription` is in `Info.plist`; no `voice.permission` bridge message. `apps/macos/Polly/Web/WebSurface.swift`, `apps/macos/Polly/Resources/Info.plist`

