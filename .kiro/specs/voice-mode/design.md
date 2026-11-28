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
| `tell_agent` | `instruction: str`, `files?: bool` (send the files attached in this call) | `manager.send(agent_id, text, files, meta={"via": "voice"})`; memory records the ask | `{received: true}` plus "Say nothing more now; news will come." |
| `check_work` | none | Reads `AgentManager`: state, current step title, last reply (cut to 900), open approvals of this agent, hand-offs in this call | The read, as short JSON |
| `answer` | `approvalId: str`, `optionId?: str`, `text?: str` | Checks the approval is open and belongs to the agent on the call (or, for the Chief, an agent it handed to in this call), and that `optionId` is one it offered; then the same path as `POST /approvals/{id}` with `by: "voice"` | `{ok}` or `{error: "not-open" \| "not-this-agent" \| "no-such-option"}` |
| `stop_work` | none | `manager.cancel(agent_id)` | `{ok}` |

The system instruction tells the model: say a few words before `tell_agent`; say the choice back before `answer`; confirm before `stop_work`; never pick an option the boss did not clearly say; ask again when unsure; use `check_work` for status questions; stay quiet while work runs.

`answer` from voice is recorded on the approval (`answeredBy: "voice"`, the option label). The approval wire and the `agent.approval` event gain the field; the chat's card reads it.

Scope of `answer` for the Chief: the agent on the call and the agents it handed work to during this call. Nothing else. A hidden agent (the companion's brain) is never reachable: `require_staff` applies.

### Watcher and news

The watcher subscribes to `AgentService` events (as `tell_agent` does today) for a set of agent ids: the agent on the call, plus any agent the Chief hands work to during the call. Hand-offs are read from the Chief's own tool events (`teams/` and `chief/mcp_server.py` tools that send work to an agent or a team): each adds that agent to the set and makes a **handed off** news item.

| Event | News |
| --- | --- |
| A followed agent's turn ends with a reply | **finished**: `who`, reply cut to 900, "the full text is in the chat" |
| A followed agent goes `needs_you` | **needs you**: `who`, `approvalId`, the question, options numbered with ids, the recommendation if the ask carries one |
| A followed agent goes `stuck` | **stuck**: `who`, one line from the error |
| The Chief hands work out | **handed off**: who took it |

Replies are gathered per agent from `agent.message` deltas, as today. A reply that arrives after any delay is told: there is no timeout.

**Idle gate.** News waits in a FIFO queue. It is sent when all hold:
- the boss is not speaking: no input transcription and no `activityStart` for the last 1.2 s;
- the voice is not speaking: no audio out since its last `turnComplete`, and no tool call in flight;
- the page is not muted-voice in a way that would hide it: news is still sent; muted voice only drops audio on the page.

Two news items for one agent that are both waiting merge into the later one (a finished reply after a needs-you that was already answered drops the needs-you).

### Delivering news: the decision

The plan left two paths open. Chosen: **every update is a backend turn** (`send_client_content` with one user-role text part, `turn_complete=True`), wrapped as `<news>…</news>` and marked in the system instruction as "from Polly, not the boss". One path for the first answer and for later news (approvals mid-turn, team results), and it does not depend on a pending tool call.

The probe proved the other path (a non-blocking tool's result scheduled "when idle") for the first reply only. Task 1 confirms the chosen path with the same probe before the rest is built. If a backend turn is not spoken reliably (the model answers it as if the boss spoke, or stays silent), the fallback is: the first reply as the scheduled result of a `NON_BLOCKING` `tell_agent` (`scheduling: WHEN_IDLE`), later news as backend turns. The probe's numbers go into this file under "Probe findings".

### Call memory

`memory.py` keeps, per call, in memory only: each instruction passed on (time, text cut to 200), pending work (agent, since when), open asks, hand-offs, and the last news told. After a reconnect the backend sends it once as a `<call-memory>` turn with "do not speak about this". It is dropped when the call ends. Nothing of it goes to disk except what the chat already keeps (section "Chat record").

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

Automatic voice detection stays on. `realtime_input_config.automatic_activity_detection` gets `end_of_speech_sensitivity` and `silence_duration_ms` from settings (`POLLY_VOICE_EOS_SENSITIVITY`, `POLLY_VOICE_SILENCE_MS`), left at the model's defaults until the measurement in task 6 says otherwise.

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
| `voice.speaker` | `you \| agent` | header's "who is speaking" |
| `voice.caption` | `role`, `text`, `final` | caption of the current turn (replaces `voice.transcript` for the card; `voice.transcript` stays for the meeting path) |
| `voice.work` | `line`: `working` (with `since`), `waiting`, `reconnecting`, `null`; `error?` with `fix` | the work line |
| `voice.ask` | `approvalId`, `who`, `question`, `options[{id,label,n}]`, `recommended?` | the compact card in the office |
| `voice.call.start` / `.end` | `at`, `minutes` | dividers |
| `voice.files.sent` | `ids` | clear the composer |

### Caption timing

Gemini's output transcription arrives in chunks roughly ahead of the audio. The page keeps the caption's words with the audio chunk count they arrived with and marks words spoken as the matching audio plays (`AudioContext.currentTime` against the queued chunk start times). Words not yet spoken use `--pf-muted` (muted text). On `interrupted`, unspoken words are dropped.

## Page

### Files

| File | Job |
| --- | --- |
| `hub/voice/voiceStore.ts` | Call state: agent, started at, speaker, caption, work line, ask, mic and voice mute, collapsed |
| `hub/voice/voiceClient.ts` | Socket, worklet, new messages, mute mic stops frames, mute voice drops output |
| `hub/voice/captionClock.ts` | Pure: words against audio time (tested) |
| `hub/voice/VoiceCard.tsx` | The card above a composer (chat, Home), its collapsed line |
| `hub/voice/VoiceBar.tsx` | The office bar above the dock, and its compact approval card |
| `hub/voice/CallLine.tsx` | "On a call with Chief · Go to call · End" in another agent's chat |
| `hub/voice/voice.css` | Their styles on `--pf-*` tokens |
| `hub/chat/render/` | Call dividers with the folded transcript, the "Said" label, the approval card's "Say an option, or pick one" and "Answered by voice: …" |

`VoicePill.tsx` is removed; `Hub.tsx`, `HomeTab.tsx` and `AgentChat.tsx` mount the card instead. The office HUD mounts `VoiceBar` when the tablet is closed.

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
- Bar (office): the same card, fixed above the dock, at most 560 px wide, two caption lines, white at 94% with a blur like the HUD cards. The compact ask sits above it: the question, then rows "1 Yes, once", "2 Yes, for this conversation", "3 No", the recommended one with a "Suggested" tag.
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
| Approval by voice | Practice agent asks; news carries options; FakeLive calls `answer`; the approval resolves with `answeredBy: "voice"`; wrong agent and wrong option are refused |
| Status question | `check_work` sends nothing to the agent (message count unchanged) |
| Reconnect mid-call | FakeLive sends `go_away`; a new session opens with the handle; the call memory turn is sent; the page socket stays open |
| Idle gate | News while the boss "speaks" waits until 1.2 s after |
| Caption clock | vitest on `captionClock.ts` |
| Mute mic | No frames posted while muted |

**Opt-in probe** (`backend/scripts/voice_probe.py`, needs `POLLY_VOICE_PROBE=1` and the real voice settings; never in `pytest`): spoken lines made with `say`, a stand-in agent that replies after 15 s; runs the four cases (talk while working, late result, approval, reconnect) and prints the table from plan section 2.

## Probe findings

To be filled in by task 1 (news as a backend turn) and task 6 (in-app latency, echo, first connect).
