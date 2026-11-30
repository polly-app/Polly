# Implementation Plan: meeting-agent-voice

## Overview

Phase 5 of `docs/plans/meeting-floor.md`. Hold T to talk to the meeting agent; the answer is spoken in the room. TypeScript (`web/`, `server/`) and Python (`backend/chief/`). Needs `meeting-agent` merged first.

## Tasks

- [x] 1. Spike
  - [x] 1.1 Second audio track from the host under the current grant (WKWebView and Chrome)
  - [x] 1.2 Remote LiveKit track into `/voice` as 16 kHz PCM
  - [x] 1.3 Hold T with pointer lock
  - [x] 1.4 Write the findings into `design.md`; pick fallbacks where needed
    - _Requirements: 0.1, 0.2, 0.3_
- [x] 2. Agent floor
  - [x] 2.1 Messages and guards; room lock with releases and the 60 s cap
  - [x] 2.2 Tests
    - _Requirements: 1.1, 1.2, 1.5, 1.7_
- [x] 3. Backend
  - [x] 3.1 Meeting mode in `voice.py`: instruction, `voice.context`, `tell_agent` to the meeting session
  - [x] 3.2 Tests with `POLLY_VOICE_FAKE=1`
    - _Requirements: 2.4, 3.4, 4.1, 4.2, 5.2, 5.5_
- [x] 4. Web
  - [x] 4.1 Hold T and the agent button; unmute and restore; T toggle off while seated (`hubKeys.ts`)
  - [x] 4.2 Host: holder's track into `/voice`; speech out as the `agent` track; interrupt; 5 min quiet close
  - [x] 4.3 Hearing for the `agent` track at the agent's seat; mic rule skipped in meetings
  - [x] 4.4 Rim colour, "Listening" and "Thinking", name tag lights while speaking
  - [x] 4.5 Exchanges into the meeting chat; no-key hint
    - _Requirements: 1.3, 1.4, 1.6, 2.1 to 2.3, 3.1 to 3.3, 3.5, 5.1, 5.3, 5.4_
- [x] 5. Checks
  - [x] 5.1 Headless Chrome: guest asks, host answers on the `agent` track, guest hears it; interrupt
  - [x] 5.2 Tests and typechecks; `uv run pytest`
  - [x] 5.3 Steering (`livekit-voice.md` budget and track, `design.md` keys, `product.md`) and the specs index
    - _Requirements: 5.5_
