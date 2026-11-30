# Requirements Document

## Introduction

From `docs/plans/voice-mode.md` (2026-11-26). Voice mode lets the boss talk to an agent, most often the Chief of Staff, while it works: say what you want, keep talking while it is done, hear when it is done, and answer its questions out loud. The agent does the work. The live voice model in between only listens, passes things on and speaks.

Today (`backend/src/polly_backend/chief/voice.py`, `web/src/office/hub/voice/`) the one tool, `tell_agent`, blocks the live conversation for up to 90 s. A probe on 2026-11-26 (plan section 2) showed: talking during that time gets no answer, a result can be lost, work past 90 s is never reported, approvals cannot be answered by voice, a status question starts new work, the Chief's team results are never told, long calls drop, the first call takes 30 to 72 s to connect, files cannot be given during a call, and the pill has a status dot.

Out of scope: a voice picker, a language setting, a playback speed control. A call speaks in a voice that matches the agent's character (a woman's or a man's voice); without one, the voice in Settings › Voice. The meeting voice (`meeting-agent-voice`) and the notch companion (`notch-companion`) keep their own designs; shared code they use SHALL keep working for them.

Builds on `agents-one-real-agent`, `command-center` (the Chief, its voice), `home-hub` (the agent chat), `teams-and-floors`.

**Terms.**
- Boss: the user.
- Call: one voice session with one agent, from start (T or Talk) to End.
- Agent on the call: the agent the call was started with (`voiceTarget.ts`).
- Live model: the Gemini Live session the backend holds.
- News: a short update the backend gives the live model about the work (finished, needs you, stuck, handed off).
- Watcher: the backend part that follows the work and makes news.

## Requirements

### 1. Talking while the agent works

**User story:** As the boss, I want to keep talking while the agent works, so a call feels like talking to a colleague.

1. `tell_agent(instruction, files?)` SHALL return as soon as the agent has the message. It SHALL NOT wait for the agent's turn to end.
2. Before calling `tell_agent`, the voice SHALL say a few words ("Passing that to the Chief").
3. While the agent works, the voice SHALL answer the boss (small talk, questions it can answer, `check_work`).
4. While work runs, the voice SHALL stay quiet unless asked. No progress chatter.
5. Small talk the voice SHALL answer itself, without the agent.

### 2. Reading the work without starting new work

1. A `check_work()` tool SHALL return, without sending anything to the agent: its state, its current step, the last reply (cut to 900 characters), its open questions and approvals, and work it handed to others during this call.
2. The voice SHALL use `check_work` for "what have you done?", "where are we?" and the like, never `tell_agent`.

### 3. Answering approvals and questions by voice

**User story:** As the boss, I want to answer an agent's ask out loud, so I don't have to reach for the screen.

1. An `answer(approvalId, optionId | text)` tool SHALL answer an open approval or question of the agent on the call, through the same path as a click (`POST /approvals/{id}`).
2. It SHALL only pick an option the agent offered, or give the free text a question asks for. It SHALL never choose on its own. If the boss's words do not clearly match one option, the voice SHALL ask again.
3. The voice SHALL say the choice back in a few words before calling `answer`.
4. An approval of any agent other than the agent on the call SHALL be refused, and so SHALL an id that is not open.
5. A card answered by voice SHALL show "Answered by voice: <option>", so the record matches a click.

### 4. Stopping work

1. A `stop_work()` tool SHALL stop the agent's current turn (`POST /agents/{id}/cancel`).
2. The voice SHALL confirm before calling it.

### 5. News from the work

**User story:** As the boss, I want to hear when the work is done or needs me, however long it takes.

1. A watcher SHALL follow the agent on the call. For the Chief it SHALL also follow the agents and teams it handed work to during this call.
2. It SHALL make news for: **finished** (the reply cut down, plus "the full text is in the chat"), **needs you** (the ask, its options numbered, the agent's recommendation if any), **stuck** (one line), **handed off** (Chief only: who took the work).
3. News SHALL be given to the live model only when the boss is not speaking and the voice is not speaking. Otherwise it SHALL wait, in order.
4. The voice SHALL turn each piece of news into one or two spoken sentences.
5. A result SHALL be told however long the work took (no 90 s limit).
6. A result SHALL NOT be lost when the boss talks while it arrives.

### 6. A call that lasts

1. Context window compression SHALL be on.
2. The backend SHALL keep the session resumption handle and reconnect on a "going away" notice, or a dropped connection, without the page's socket closing.
3. The page SHALL show "Reconnecting" only if a reconnect takes more than 2 s.
4. The backend SHALL keep a short call memory (what was asked, what is pending) and give it to the live model again after a reconnect.
5. A 30-minute call SHALL not drop.

### 7. Connecting fast

1. The backend SHALL import the live SDK in the background when it starts, so the first call does not wait on the import.
2. The app's backend run SHALL write bytecode (no `PYTHONDONTWRITEBYTECODE` from `BackendProcess`).
3. The first call SHALL connect in a few seconds. Time from Talk to "Listening" SHALL be measured in the app.

### 8. Turn taking

1. The live model's own voice detection SHALL stay on (open mic, no key to hold).
2. Talking over the voice SHALL cut it off (kept as today: queued audio dropped on `interrupted`).
3. End of speech to hand-off SHALL be measured with a real mic. If above about 2 s, end-of-speech sensitivity and silence length SHALL be tuned.
4. Mute mic SHALL stop sending audio frames (not silence).

### 9. Files during a call

1. Files added to the chat composer during a call (paperclip, paste, drop) SHALL be told to the voice ("The boss attached brand-guide.pdf").
2. They SHALL go with the next `tell_agent`, then be cleared from the composer.
3. Pressing Send SHALL still send them at once as a typed message, as today.

### 10. What the chat keeps

1. A divider SHALL mark the call's start ("Voice call · 3:52 PM") and end ("Voice call ended · 6 min").
2. The call's transcript (the boss's lines and the voice's lines) SHALL fold under the end divider.
3. Messages the voice passed on SHALL show as the boss's messages with a small "Said" label.
4. The voice's own spoken lines SHALL NOT become chat messages.

### 11. The voice card (tablet open)

1. In an agent's chat, a voice card SHALL sit directly above the composer, the composer's width.
2. Header: who is speaking now ("You" or the agent's name), the call time, and the controls Mute mic, Mute voice, Collapse, End (T).
3. Body: the live caption of the current turn only. The voice's words SHALL appear in step with its audio; words not spoken yet in the muted text colour.
4. A work line, only when there is something to say: "Chief is working · 0:38", "Waiting for your answer", "Reconnecting", or an error with its fix ("Finish the Google Cloud setup in Settings").
5. Collapsed: one line, "On a call with Chief · 1:42", with the same controls.
6. The composer SHALL stay usable while a call is on.
7. Home's Talk SHALL show the same card above Home's composer.

### 12. Approvals during a call

1. The approval card SHALL stay where it is, above the voice card.
2. While a call is on, the voice SHALL read it (the question, the options in short, the recommendation), and the card SHALL say "Say an option, or pick one".
3. After a voice answer the card SHALL show "Answered by voice: …".

### 13. The bar in the office (tablet closed)

1. T at an agent's desk, or anywhere for the Chief, SHALL open the same card as a bar at the bottom of the screen above the dock: the header line, a two-line caption, the same controls.
2. When the agent needs an answer, a compact approval card with numbered options SHALL appear above the bar. It SHALL answer by voice, click or number key.
3. The bar SHALL replace the pill at the top of the HUD (`VoicePill.tsx`).
4. Number keys SHALL go to the approval card only while it shows and the tablet is closed.

### 14. Another agent's chat during a call

1. Another agent's chat SHALL show a slim line at the top: "On a call with Chief · Go to call · End".
2. Starting a call there SHALL end the other call first.

### 15. Look and limits

1. No status dot, glow or waveform anywhere in the voice UI. State in words.
2. Light theme, the tablet's look (`#design`), brand tokens only, no pink.
3. The live model SHALL never get the agent's tools, keys or the Google key. Keys stay in the backend.
4. Tests SHALL need no real key or network (`POLLY_VOICE_FAKE=1`, `chief/fake_live.py`, `POLLY_PRACTICE_HARNESS=1`).
5. An opt-in probe against the real live model SHALL exist and SHALL NOT run in the normal test suite.
