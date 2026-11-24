# Implementation Plan: meeting-notes

## Overview

Phase 6 of `docs/plans/meeting-floor.md`. Captions, notes as a space, action items to tasks, past meetings, and "Show the agent this screen". Python (`backend/`), TypeScript (`web/`, `server/`), and Swift only if the spike picks option A. Needs `meeting-agent` merged first; `meeting-agent-voice` is not required.

## Tasks

- [x] 1. Spike: speech-to-text
  - [x] 1.1 Option A in WKWebView, Chrome and Safari
  - [x] 1.2 Option B with one candidate service
  - [x] 1.3 Write the choice into `design.md`
    - _Requirements: 0.1, 0.2, 0.3_
- [x] 2. Captions
  - [x] 2.1 Messages, guards, room pass-through, stop flag, rate limit
  - [x] 2.2 `captions.ts` source; "Transcript on"; live captions setting
  - [x] 2.3 `POST /meetings/{id}/captions`; recent transcript in `meeting_context()`
  - [x] 2.4 Mac app permission if option A
    - _Requirements: 1.1 to 1.6, 6.1_
- [x] 3. Notes
  - [x] 3.1 Notes turn on end, saved as a space; fallback to the draft
  - [x] 3.2 `meeting-notes` to people present; `NotesCard.tsx` with Download
    - _Requirements: 2.1 to 2.4_
- [x] 4. Action items and past meetings
  - [x] 4.1 Make a task, one at a time, host's OK
  - [x] 4.2 Past meetings list, record view, delete
    - _Requirements: 3.1, 3.2, 4.1 to 4.3, 6.2_
- [x] 5. Show the agent this screen
  - [x] 5.1 Still from the share, `POST /meetings/{id}/still`, image block; chat note
    - _Requirements: 5.1 to 5.3_
- [x] 6. Checks
  - [x] 6.1 Tests and typechecks on all sides; `uv run ruff check .`
  - [x] 6.2 Steering (`product.md`, `tech.md`, `structure.md`) and the specs index
    - _Requirements: 6.3_
