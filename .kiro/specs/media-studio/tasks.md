# Implementation Plan: media-studio

## Overview

Needs `departments-design-studio` finished. Five steps from the plan, each shipping on its own: rename and engine, editors, four screens, audio, games. Languages: Python (`backend/`) and TypeScript (`web/`). No Swift changes expected.

## Tasks

- [x] 1. Read and confirm
  - Read the current department code listed in the design's "What exists today"
  - Install HyperFrames on the Mac by hand; confirm CLI commands, offline flag, telemetry off, player and timeline parts load locally
  - Time a 20 s 1080p render with screenshot capture
  - Write findings into `design.md`
  - _Requirements: 3.1, 3.8, 5.11_

- [x] 2. Rename to Media Studio (step 1)
  - [x] 2.1 `kinds/media_studio.py`, registry alias, catalog text, tests
    - _Requirements: 1.1, 1.5_
  - [x] 2.2 `store.migrate()`: kind id and `image` to `poster`, schema 2, safe to run twice
    - _Requirements: 1.2, 1.3, 1.4_
  - [x] 2.3 `ItemKind`, `Format`, `JobInput`, new job and item fields, in Python and `types.ts`
    - _Requirements: 2.1, 2.3, 2.4_
  - [x] 2.4 Job inputs copied into the job folder; escape refused
    - _Requirements: 2.5, 10.2_

- [x] 3. Engine (step 1)
  - [x] 3.1 `engine/port.py`, `fake.py`, `POLLY_ENGINE_FAKE`
    - _Requirements: 10.6_
  - [x] 3.2 `refusal.py` and `checks.py` with tests
    - _Requirements: 3.3, 3.4_
  - [x] 3.3 `hyperframes.py`: find, not-installed message, offline, telemetry off, folder only
    - _Requirements: 3.1, 3.2, 10.2_
  - [x] 3.4 Stills, render, file checks, render report
    - _Requirements: 3.5, 3.6, 3.7, 3.8_
  - [x] 3.5 One render per department, progress events, cancel, restart marks failed
    - _Requirements: 3.9, 3.10, 10.8_
  - [x] 3.6 Move raea behind `POLLY_RAEA=1`
    - _Requirements: 3.11_

- [x] 4. Residents and the loop (step 1)
  - [x] 4.1 (Removed: replaced by three peer media makers, Iris, Theo and Juno.) Producer and Motion designer in config, with know-how
    - _Requirements: 7.1, 7.2, 7.3_
  - [x] 4.2 Tools: `write_plan`, `assign`, `new_composition`, `check`, `stills`, `render` (`assign` later removed)
    - _Requirements: 4.1, 4.2, 4.3, 4.5_
  - [x] 4.3 Video and poster items land on the existing canvas; progress and cancel shown
    - _Requirements: 3.9, 4.3_
  - [x] 4.4 Backend tests: full loop with fakes, refusal fixed and saved again
    - _Requirements: 4.1, 10.6_

- [x] 5. Notes and editors (step 2)
  - [x] 5.1 `Note` model, routes, still and element from the report, events
    - _Requirements: 5.4, 5.5, 10.5_
  - [x] 5.2 `notes_for`, `mark_note`; a note makes a new version
    - _Requirements: 4.4, 5.5, 5.6_
  - [x] 5.3 Signed file paths; token never in a frame (`sandboxFrame.ts` later removed; the web plays files from blob URLs)
    - _Requirements: 10.3, 10.4_
  - [x] 5.4 `EditorShell`, `NotesLayer`, `notes.ts` with tests
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.6_
  - [x] 5.5 `VideoEditor` and `Timeline`
    - _Requirements: 5.7_
  - [x] 5.6 `PosterEditor`
    - _Requirements: 5.8_
  - [x] 5.7 Same shell in `StudioFullScreen` and the tablet; demo data; both themes
    - _Requirements: 5.1, 5.11, 10.7_

- [ ] 6. Four screens per floor (step 3)
  - [x] 6.1 `screenLayout.ts` with tests: same on every floor
    - _Requirements: 6.1, 6.2_
  - [x] 6.2 `MediaWall` per wall; `MediaWallScreen.tsx` shows one piece in its editor's view (Video and Posters)
    - _Requirements: 6.3, 6.4_
  - [x] 6.3 Live play up close on the picked Video screen; current floor only
    - _Requirements: 6.5, 6.6_
  - [x] 6.4 F prompt per screen, opens the shown piece in its editor; dashboard with a Videos / Posters switch
    - _Requirements: 6.7, 6.8_
  - [ ] 6.5 Benchmark against the single screen
    - _Requirements: 6.9, 11.2_

- [x] 7. Audio (step 4)
  - [x] 7.1 `voice_over`, `captions`, `audio_check` for the media makers (Sound designer removed)
    - _Requirements: 7.1, 8.1, 8.2_
  - [x] 7.2 (Removed: with audio items.) `AudioEditor`
    - _Requirements: 5.9_
  - [x] 7.3 Music and effects tools answer "not set up"
    - _Requirements: 8.3_

- [x] 8. Games (step 5)
  - [x] 8.1 (Removed: games are no longer made.) Game maker; game template; `play_test`
    - _Requirements: 7.1, 9.1, 9.2_
  - [x] 8.2 (Removed: with games.) Game lands with cover and controls help
    - _Requirements: 9.3_
  - [x] 8.3 (Removed: with games.) `GameEditor` with Note and restart
    - _Requirements: 5.10_

- [ ] 9. Checks
  - [x] 9.1 `cd backend && uv run ruff check . && uv run pytest`
  - [x] 9.2 `cd web && pnpm typecheck && pnpm test`
  - [x] 9.3 `make web-build`
  - [ ] 9.4 Manual with HyperFrames: old studio data opens as Media Studio; a 15 s video and a poster; a note at a moment gives a new version that deals with it; a game play-tested and played; cancel a render
    - _Requirements: 1.2, 4.4, 5.5, 9.2, 3.9_
