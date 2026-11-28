# Implementation Plan: voice-mode

## Overview

From `docs/plans/voice-mode.md`. Talk to an agent (most often the Chief) while it works, hear news when it is done, answer asks out loud, and keep long calls up. Python (`backend/`), TypeScript (`web/`), and one small Swift change (`BackendProcess.swift`). Order: task 1 first; then 2 to 4 (backend) and 5 (page) can run in parallel once the socket messages in `design.md` are fixed; 6 last.

## Tasks

- [ ] 1. Probe: news as a backend turn
  - [x] 1.1 `backend/scripts/voice_probe.py` (opt-in, `POLLY_VOICE_PROBE=1`): spoken lines from `say`, a stand-in agent that replies after 15 s
  - [x] 1.2 Check a `<news>` backend turn is spoken when idle, and not answered as the boss's words; compare with the `WHEN_IDLE` tool result
  - [ ] 1.3 Write the result under "Probe findings" in `design.md`; switch to the fallback if needed
    - _Requirements: 5.3, 5.6, 15.5_
- [x] 2. Backend: tools
  - [x] 2.1 `chief/call/` package; `voice.py` hands the Chief / agent call to `VoiceCall`; meeting path unchanged
  - [x] 2.2 `tell_agent` non-blocking, with files and `meta.via = "voice"`
  - [x] 2.3 `check_work` (reads only), `answer` (checks open, agent, option; `answeredBy: "voice"` on the approval), `stop_work`
  - [x] 2.4 New system instruction (say a few words first, say the choice back, confirm stop, ask again when unsure, quiet while working)
    - _Requirements: 1.1 to 1.5, 2.1, 2.2, 3.1 to 3.5, 4.1, 4.2, 15.3_
- [x] 3. Backend: watcher and news
  - [x] 3.1 Watcher on the agent on the call, plus the Chief's hand-offs during the call
  - [x] 3.2 News kinds (finished, needs you, stuck, handed off); no timeout
  - [x] 3.3 Queue, idle gate, merge; delivery as chosen in task 1
    - _Requirements: 5.1 to 5.6_
- [x] 4. Backend: a call that lasts, fast connect, files, chat record
  - [x] 4.1 Compression and resumption behind `gemini_session` arguments; reconnect on `go_away` or a drop; 3 failures end the call
  - [x] 4.2 Call memory, sent once after a reconnect
  - [x] 4.3 `call/warm.py` import at start; `BackendProcess.swift` drops `PYTHONDONTWRITEBYTECODE`
  - [x] 4.4 Mute mic: `audio_stream_end`; end-of-speech settings (defaults kept)
  - [x] 4.5 `voice.files` and `voice.files.sent`
  - [x] 4.6 Call start and end entries with the folded lines in the transcript
  - [x] 4.7 FakeLive: news turns, `go_away`, handles; tests for the cases in `design.md`
    - _Requirements: 6.1 to 6.5, 7.1, 7.2, 8.1, 8.2, 8.4, 9.1 to 9.3, 10.1 to 10.4, 15.4_
- [x] 5. Page
  - [x] 5.1 `voiceStore` and `voiceClient` for the new messages; mute mic stops frames, mute voice drops output
  - [x] 5.2 `captionClock.ts` (tested); `VoiceCard.tsx` in the chat and on Home, collapsed line
  - [x] 5.3 `VoiceBar.tsx` in the office with the compact ask and number keys; remove `VoicePill.tsx`
  - [x] 5.4 `CallLine.tsx` in another agent's chat; starting a call there ends the other
  - [x] 5.5 Chat renderers: call dividers with folded lines, "Said" label, approval card's voice states
  - [x] 5.6 Composer files during a call go to the voice
    - _Requirements: 9.1 to 9.3, 10.1 to 10.4, 11.1 to 11.7, 12.1 to 12.3, 13.1 to 13.4, 14.1, 14.2, 15.1, 15.2_
- [ ] 6. Checks
  - [ ] 6.1 Tests and typechecks: `cd backend && uv run pytest && uv run ruff check .`, `cd web && pnpm test && pnpm typecheck`
  - [x] 6.2 Run the probe against the real live model (the four cases)
  - [ ] 6.3 In the app with a real mic: first connect time, end of speech to hand-off, echo; a 30-minute call; tune end of speech if above about 2 s; write the numbers under "Probe findings"
  - [ ] 6.4 Steering (`product.md`, `tech.md`, `structure.md`, `design.md`) and the specs index
    - _Requirements: 6.5, 7.3, 8.3, 15.5_
