# Design: Voice mode

## Overview

```
mic ─► page (voiceClient) ─/voice─► backend: VoiceCall ─► Gemini Live (or FakeLive)
                                       │   tools: tell_agent, check_work, answer, stop_work
                                       ├─► AgentService (send, cancel, approvals)  ─► the agent's ACP session
                                       └─◄ Watcher (agent events) ─► news queue ─► live model, when idle
speaker ◄─ page ◄─ voice.audio / voice.caption / voice.work / voice.ask ◄─┘
```

The live model is the voice of the agent, never the worker. The backend owns the call: the session, its tools, the watcher, the news queue, resumption and the call memory. The page draws the card or the bar and sends mic frames.

## Today (what changes)

| Part | File | Today | After |
| --- | --- | --- | --- |
| Tool | `chief/voice.py` `tell_agent` | Blocks up to 90 s (`TURN_TIMEOUT`), returns the reply cut to 900 chars | Returns on send; news carries the reply |
| Tools | `chief/voice.py` `tool_declaration` | One tool | Four tools |
| Session | `gemini_session` | No compression, no resumption | Both on; handle kept |
| Import | `from google import genai` inside the call | Cold import on the first call | Warmed in the background at start |
| Stand-in | `chief/fake_live.py` | Speaks after a tool result | Also takes news turns, sends `going_away`, holds resumption handles |
| Page | `hub/voice/VoicePill.tsx` | Pill at the top of the HUD with a dot | `VoiceCard.tsx` (chat, Home) and `VoiceBar.tsx` (office) |
| Store | `hub/voice/voiceStore.ts` | State, last line | Call time, speaker, caption words, work line, ask, mute flags, collapsed |

The meeting voice (`tell_meeting`, `manual_activity`) and the companion's Live (`companion/live.py`) share `gemini_session`. Compression and resumption are added behind arguments so their calls do not change.

## Backend

### Module layout

A new `chief/call/` package, so `voice.py` stays the socket and the meeting path:

| File | Job |
| --- | --- |
| `call/tools.py` | The four declarations and their handlers |
| `call/watcher.py` | Follows agent events, makes news |
| `call/news.py` | The news queue and the idle gate |
| `call/memory.py` | Call memory: asks, pending work, hand-offs; the text given after a reconnect |
| `call/session.py` | `VoiceCall`: the live session lifecycle, resumption, reconnect, events to the page |
| `call/warm.py` | Background import of `google.genai` at backend start |

`voice.py` keeps `mount()` and the meeting interpreter. Its Chief / agent branch hands the socket to `VoiceCall`.

### Tools

| Tool | Arguments | Handler | Result to the model |
| --- | --- | --- | --- |
| `tell_agent` | `instruction: str`, `files?: bool` (send the files attached in this call) | `service.send_message(agent_id, text, files, via="voice")`; memory records the ask; the page gets `voice.instruction` | `{received: true, note}`: the note says the agent has it and to say nothing more; news will come |
| `check_work` | none | Reads `AgentManager`: state, current step title, last reply (cut to 900), open approvals of this agent, hand-offs in this call | The read, as short JSON |
| `answer` | `ask_id: str`, `option_id?: str`, `text?: str` | Checks the approval is open and belongs to the agent on the call (or, for the Chief, an agent it handed to in this call), and that `option_id` is one it offered; then the same path as `POST /approvals/{id}` with `by: "voice"` | `{ok}` or `{error: "not-open" \| "not-this-agent" \| "no-such-option" \| "no-answer"}` |
| `stop_work` | none | `manager.cancel(agent_id)` | `{ok}` |

The system instruction tells the model: say a few words before `tell_agent`; say the choice back before `answer`; confirm before `stop_work`; never pick an option the boss did not clearly say; ask again when unsure; use `check_work` for status questions; stay quiet while work runs.

`answer` from voice is recorded on the `approval.resolved` event (`by: "voice"`, `label`: the option's label). The chat shows "Answered by voice: <label>" where the card was, for 2 minutes.

Scope of `answer` for the Chief: the agent on the call and the agents it handed work to during this call. Nothing else. A hidden agent (the companion's brain) is never reachable: `require_staff` applies.

### Watcher and news

The watcher subscribes to `AgentService` events (as `tell_agent` does today) for a set of agent ids: the agent on the call, plus any agent the Chief hands work to during the call. A hand-off is an agent that gets a user message while the Chief is working or waiting on the boss: it is added to the set and makes a **handed off** news item.

| Event | News |
| --- | --- |
| A followed agent's turn ends with a reply | **finished**: `who`, reply cut to 900, "the full text is in the chat" |
| A followed agent asks (`approval.requested`) | **needs you**: `who`, `ask_id`, the question, the detail, options numbered with ids (asks carry no recommendation) |
| A followed agent goes `stuck` | **stuck**: `who`, one line from the error |
| The Chief hands work out | **handed off**: who took it |

Replies are gathered per agent from `agent.message` deltas, as today. A reply that arrives after any delay is told: there is no timeout.

**Idle gate.** News waits in a FIFO queue. It is sent when all hold:
- the boss is not speaking: no input transcription and no `activityStart` for the last 1.2 s;
- the voice is not speaking: no audio out since its last `turnComplete`, and no tool call in flight;
- the voice has answered the last news (audio or turn complete since), or 10 s passed;
- the page is not muted-voice in a way that would hide it: news is still sent; muted voice only drops audio on the page.

Two news items for one agent that are both waiting merge into one, the later text after the earlier. A finished or stuck item drops a waiting needs-you of that agent. An ask answered by click meanwhile is not told. The boss's attached files are a `files` news item.

### Delivering news: the decision

The plan left two paths open. Chosen: **every update is a backend turn** (`send_client_content` with one user-role text part, `turn_complete=True`), wrapped as `<news>…</news>` and marked in the system instruction as "from Polly, not the boss". One path for the first answer and for later news (approvals mid-turn, team results), and it does not depend on a pending tool call.

The probe proved the other path (a non-blocking tool's result scheduled "when idle") for the first reply only. Task 1 confirms the chosen path with the same probe before the rest is built. If a backend turn is not spoken reliably (the model answers it as if the boss spoke, or stays silent), the fallback is: the first reply as the scheduled result of a `NON_BLOCKING` `tell_agent` (`scheduling: WHEN_IDLE`), later news as backend turns. The probe's numbers go into this file under "Probe findings".

### Call memory

`memory.py` keeps, per call, in memory only: each instruction passed on (time, text cut to 200), pending work (agent, since when), open asks, hand-offs, and the last news told. After a reconnect the backend sends it once as `<call-memory>` context (`send_note`, a turn the voice does not answer) with "do not speak about it". It is dropped when the call ends. Nothing of it goes to disk except what the chat already keeps (section "Chat record").

### A call that lasts

- `context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow())` on the Chief / agent call.
- `session_resumption=types.SessionResumptionConfig(handle=<last>)`. The backend keeps the newest handle from `session_resumption_update` (only when `resumable`).
- On `go_away`, or a closed live connection while the page socket is open: open a new live session with the handle, then send the call memory. Mic frames that arrive meanwhile are dropped (the boss is told nothing unless it passes 2 s).
- The page gets `voice.work {line: "reconnecting"}` only when the reconnect passes 2 s, and `voice.work {line: null}` after.
- Three failed reconnects in a row end the call with `voice.error {code: "dropped"}`.

### Connecting fast

- `call/warm.py` starts a thread at backend start that imports `google.genai` and `google.genai.types`. Not in tests (`POLLY_VOICE_FAKE`).
- `BackendProcess.swift`: make sure the child environment does not carry `PYTHONDONTWRITEBYTECODE` (remove it if inherited), so `__pycache__` is written once.
- The page sends `voice.timing` with Talk-to-ready time; the backend logs it (no content). Task 6 measures it in the app.

### Turn taking

Automatic voice detection stays on. `realtime_input_config.automatic_activity_detection` gets `end_of_speech_sensitivity` and `silence_duration_ms` from the environment (`POLLY_VOICE_EOS_SENSITIVITY`, `POLLY_VOICE_SILENCE_MS`). End-of-speech sensitivity defaults to "high" (`DEFAULT_END_SENSITIVITY` in `chief/voice.py`, from the probe on 2026-11-26); silence length stays at the model's default.

Mute mic: the page stops posting frames. The backend sends `audio_stream_end` once so the model does not wait for more.

### Files during a call

The page sends `voice.files {names: [...], ids: [...]}` when the composer's attachments change during a call (ids from the existing chat upload path). The backend keeps them on the call and sends a news turn "The boss attached brand-guide.pdf" (names only, never contents). The next `tell_agent` with `files: true` (the model is told to set it when files are waiting) sends them with the message; the backend then emits `voice.files.sent` and the page clears them from the composer. Send in the composer still sends them as typed, and the page tells the backend they are gone.

### Chat record

- `voice.call.start` and `voice.call.end` events from the backend; the agent's transcript stores two `call` entries (`started`, `ended`, `minutes`) and, under the end one, the call's lines (role, text, time; the boss's heard lines and the voice's spoken lines). Lines are kept as text only, cut to 500 chars each, at most 400 per call.
- A message sent by `tell_agent` carries `meta.via = "voice"`; the chat shows it as the boss's message with a "Said" label.
- The voice's own lines are never chat messages.

### Socket messages

Page to backend (added): `voice.mute {mic: bool}`, `voice.files {...}`, `voice.timing {ms}`.

Backend to page (added or changed):

| Message | Fields | Use |
| --- | --- | --- |
| `voice.state` | `listening \| thinking \| speaking` | unchanged |
| `voice.ready` | `agentId`, `agentName`, `inputRate`, `outputRate`, `mode: "call"`, `callId` | the call is answered |
| `voice.speaker` | `who`: `you \| agent` | header's "who is speaking" |
| `voice.caption` | `role`, `text`, `final` | caption of the current turn (replaces `voice.transcript` for the card; `voice.transcript` stays for the meeting path) |
| `voice.work` | `line`: `working` (with `who`, `since`), `waiting` (with `who`), `stuck` (with `who`, `detail`), `reconnecting`, `null` | the work line |
| `voice.ask` | `ask`: `{approvalId, agentId, who, question, detail, options[{id,label,n}]}` or `null` | the compact card in the office |
| `voice.instruction` | `text` | what `tell_agent` passed on |
| `voice.error` | `code`, `message` | the card shows the message; `no_key` adds a Settings button |
| `voice.call.start` / `.end` | `at`, `minutes` | dividers |
| `voice.files.sent` | `ids` | clear the composer |

### Caption timing

Gemini's output transcription arrives in chunks roughly ahead of the audio. The page spreads the caption's words over the turn's queued audio (`AudioContext.currentTime` against the span from the first chunk's start to the end of what is queued), never faster than 0.32 s a word (`captionClock.ts`). Words not yet spoken use `--pf-muted` (muted text). On `interrupted`, unspoken words are dropped.

## Page

### Files

| File | Job |
| --- | --- |
| `hub/voice/voiceStore.ts` | Call state: agent, started at, speaker, caption, work line, ask, mic and voice mute, collapsed |
| `hub/voice/voiceClient.ts` | Socket, worklet, new messages, mute mic stops frames, mute voice silences output through one gain node |
| `hub/voice/captionClock.ts` | Pure: words against audio time (tested) |
| `hub/voice/VoiceCard.tsx` | The card above a composer (chat, Home), its collapsed line |
| `hub/voice/VoiceBar.tsx` | The office bar above the dock, and its compact approval card |
| `hub/voice/CallLine.tsx` | "On a call with Chief · Go to call · End" in another agent's chat |
| `hub/voice/voice.css` | Their styles on `--pf-*` tokens |
| `hub/chat/AgentChat.tsx` | Call dividers with the folded transcript, the "Said" label, the approval card's "Say an option, or pick one" and "Answered by voice: …" |

`VoicePill.tsx` is removed; `Hub.tsx`, `HomeTab.tsx` and `AgentChat.tsx` mount the card instead. `Hub.tsx` mounts `VoiceBar` in its HUD; it shows whenever no voice card is on screen.

### Look

```
┌───────────────────────────────────────────────────────────────┐
│ Chief · 1:42                      [mic] [speaker] [v]  [End T]│
│ Rhea finished the competitor research. The summary is on      │
│ the team board, and the full notes are in the chat.           │
│ Chief is working · 0:38                                       │
└───────────────────────────────────────────────────────────────┘
┌ composer ─────────────────────────────────────────────────────┐
```

- Card: white, 12 px radius, `--pf-card-shadow`, the composer's width. Header 13 px 600; caption 14 px; work line 12 px muted. Controls are quiet icon buttons (8 px radius); End is a soft button with the T keycap. Muted states say it in the button's label and tooltip ("Mic off"), no colour-only cue.
- Bar (office): the same card, fixed above the dock, at most 560 px wide, two caption lines, white at 94% with a blur like the HUD cards. The compact ask sits above it: the question, then rows "1 Yes, once", "2 Yes, for this conversation", "3 No", and the hint "Say an option, or pick one". Asks carry no recommendation, so there is no "Suggested" tag.
- No dot, glow, waveform or pulse. State in words.

### Keys

- T: start or end (unchanged; `hubKeys`). Not while seated in a meeting (unchanged).
- 1 to 9: answer the compact ask, only while it shows and the tablet is closed. Checked against `onShortcut(` users before taking them.

## Testing

All on the stand-in (`POLLY_VOICE_FAKE=1`), no key, no network.

| Case | How |
| --- | --- |
| Talk while the agent works | FakeLive hears a line, calls `tell_agent`; the practice agent replies after 3 s; FakeLive hears a second line meanwhile and answers it; then the news turn arrives and is spoken |
| A result after 90 s | Clock faked; the reply comes at 120 s; news is told |
| Approval by voice | Practice agent asks; news carries options; FakeLive calls `answer`; the approval resolves by voice (`by: "voice"`); wrong agent and wrong option are refused |
| Status question | `check_work` sends nothing to the agent (message count unchanged) |
| Reconnect mid-call | FakeLive sends `go_away`; a new session opens with the handle; the call memory turn is sent; the page socket stays open |
| Idle gate | News while the boss "speaks" waits until 1.2 s after |
| Caption clock | vitest on `captionClock.ts` |
| Mute mic | No frames posted while muted |

**Opt-in probe** (`backend/scripts/voice_probe.py`, needs `POLLY_VOICE_PROBE=1` and the real voice settings; never in `pytest`): spoken lines made with `say`, a stand-in agent that replies after 15 s; runs the four cases (talk while working, late result, approval, reconnect) and prints the table from plan section 2.

## Probe findings

To be filled in by task 1 (news as a backend turn) and task 6 (in-app latency, echo, first connect).

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- `answer` arguments `approvalId`, `optionId` -> `ask_id`, `option_id`, `text`; a question with no text returns `no-answer`. `backend/src/polly_backend/chief/call/tools.py`
- `tell_agent` result `{received: true}` plus a line -> `{received: true, note}`, and the page gets `voice.instruction`. `backend/src/polly_backend/chief/call/tools.py`
- `answeredBy: "voice"` on the approval wire -> `by: "voice"` and `label` on the `approval.resolved` event; the chat shows "Answered by voice" for 2 minutes. `backend/src/polly_backend/agents/manager.py`, `web/src/office/hub/chat/AgentChat.tsx`
- Hand-offs read from the Chief's tool events -> a user message to another agent while the Chief is working or waiting. `backend/src/polly_backend/chief/call/watcher.py`
- Needs-you news and `voice.ask` with a recommendation -> no recommendation (asks carry none); `voice.ask` is `{ask: {...} | null}` with `detail` and `agentId`. `backend/src/polly_backend/chief/call/watcher.py`
- Compact ask with a "Suggested" tag -> numbered options and "Say an option, or pick one". `web/src/office/hub/voice/VoiceBar.tsx`
- Idle gate -> also waits until the voice answered the last news, or 10 s. `backend/src/polly_backend/chief/call/news.py`
- News merge into the later item -> items for one agent merge into one; finished or stuck drops a waiting needs-you; files are their own news. `backend/src/polly_backend/chief/call/news.py`
- Call memory as a turn -> as context the voice does not answer (`send_note`). `backend/src/polly_backend/chief/call/session.py`, `backend/src/polly_backend/chief/voice.py`
- End of speech at the model's defaults -> sensitivity "high" by default (`DEFAULT_END_SENSITIVITY`), silence at the model's default. `backend/src/polly_backend/chief/voice.py`
- `voice.work` with `error?` and `fix` -> lines `working`, `waiting`, `stuck`, `reconnecting`, `null`; errors come as `voice.error {code, message}`, with a Settings button for `no_key`. `backend/src/polly_backend/chief/call/watcher.py`, `web/src/office/hub/voice/VoiceCard.tsx`
- Added frames `voice.ready` and `voice.instruction`; `voice.speaker` carries `who`. `backend/src/polly_backend/chief/call/session.py`
- Caption words matched to audio chunk counts -> words spread over the turn's queued audio, at most one per 0.32 s. `web/src/office/hub/voice/captionClock.ts`
- Mute voice drops output -> silences it through one gain node. `web/src/office/hub/voice/voiceClient.ts`
- Chat renderers in `hub/chat/render/` -> in `hub/chat/AgentChat.tsx`. `web/src/office/hub/chat/AgentChat.tsx`
- Office HUD mounts the bar when the tablet is closed -> `Hub.tsx` mounts it; it shows whenever no voice card is on screen. `web/src/office/hub/Hub.tsx`, `web/src/office/hub/voice/VoiceBar.tsx`
- The voice stays the one in Settings -> a call speaks in a voice that matches the agent's character, else the Settings voice. `backend/src/polly_backend/chief/call/voices.py`
