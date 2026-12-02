# Implementation Plan: private-intelligence

## Overview

A local, private mode for the notch companion: two downloaded models, a nightly encrypted memory, Ask at the notch, Fill with triple Control, and suggestions on the local model. Python (`backend/`), Swift (`apps/macos/`), TypeScript (`web/`). Order: 1 first; then 2 and 3 in parallel (both work with no memory); then 4; then 5 and 6 in parallel; 7 last.

## Tasks

- [x] 1. M1: runtime and setup
  - [x] 1.1 Add the optional `local` extra (`mlx-lm`, `mlx-embeddings`, `sqlcipher3-wheels`) to `backend/pyproject.toml`; check Gemma 4 and EmbeddingGemma load
  - [x] 1.2 `companion/local/models.json`, `manifest.py` (RAM pick), `download.py` (resume, SHA-256), `runtime.py` (`MlxRuntime`, `FakeRuntime` under `POLLY_LOCAL_FAKE=1`)
  - [x] 1.3 `service.py` (the mode's state), `routes.py`, `wiring.py`: status, settings, consent, download, repair, delete; all behind `require_companion_on`; 409 `models-missing`
  - [x] 1.4 With the mode on: no brain in `brain.py`, `live.py` refuses with `private-mode`
  - [x] 1.5 Mac: Full Disk Access and Calendar in `Permissions.swift`, `LocalKey.swift`; delete data covers `companion/local/`
  - [x] 1.6 Web: Private Intelligence group and setup card (downloads, licence, sources, done), Repair, status line only on a problem
  - [x] 1.7 Tests: manifest pick, resume, checksum, Repair, switch rules
    - _Requirements: 1.1 to 1.7, 2.1 to 2.6, 3.1 to 3.5, 4.1, 4.2, 13.1 to 13.3_
- [x] 2. M2: Fill with triple Control (no memory)
  - [x] 2.1 Add the cases to `PollyTests/Fixtures/hotkey_cases.json` first: `privateMode`, three taps within 600 ms emit `fill`, hands-free untouched
  - [x] 2.2 `HotkeyState.swift` and `hotkeyState.ts` pass the cases
  - [x] 2.3 The text around the field (`FillController.around`); `fill.field_kind` names the field kind
  - [x] 2.4 `local.fill` over `/companion/native`; `local/fill.py` returns only the field's text
  - [x] 2.5 `FillController.swift`, the card in `web/src/overlay/fill/`, the consuming tap (Tab, Esc, triple Control), removed on close, app switch or 60 s
  - [x] 2.6 `PollyCompanionCore/FillGuard.swift` and `fill_guard_cases.json`; accept inserts in the app the way `type` does and logs it; refuse on a secure field, a deny-listed app or a changed field; never Return
    - _Requirements: 11.1 to 11.9_
- [x] 3. M3: Ask at the notch
  - [x] 3.1 `web/src/overlay/ask/`: hover 300 ms, Enter, Esc, answer in the existing panel
  - [x] 3.2 `OverlayPanel.swift`: key only while the box is open, non-activating
  - [x] 3.3 `local/ask.py` and `POST /companion/local/request`: text or actions through `computer.act` with the Allow card and log
    - _Requirements: 10.1 to 10.5_
- [x] 4. M4: Memory
  - [x] 4.1 `memory/store.py`: encrypted `memory.db`, the seven tables, key from the app over the native socket
  - [x] 4.2 `snapshot.py` and backend readers (`mail.py`, `messages.py`, `notes.py`, `contacts.py`, `folders.py`) and `skip.py`; deny list and password managers never read; a failed read is a reason, never empty
  - [x] 4.3 Mac `LocalSources.swift` (EventKit, Vision OCR) and `IdleWatch.swift`
  - [x] 4.4 `memory/build.py` and `graph.py`: chunk, embed, extract (wrapped as untrusted, JSON checked), link, profile; cursors; idle and power rules; Build now
  - [x] 4.5 `memory/search.py`: vectors plus one hop, token budget
  - [x] 4.6 Fixtures built by `backend/tests/local_fixtures.py`; tests for build, merge, cursors, budget; file scan extended (D1)
    - _Requirements: 5.1 to 5.5, 6.1 to 6.5, 7.1 to 7.4, 8.1 to 8.3, 14.1, 14.2_
- [x] 5. M5: Memory in fill and ask, Memory view
  - [x] 5.1 Fill and ask prompts take the profile and search results
  - [x] 5.2 Memory routes: list, search, edit, delete, Forget
  - [x] 5.3 Web Memory view: people, projects, facts, source links, edit, Forget
    - _Requirements: 8.3, 9.1 to 9.3, 11.4_
- [x] 6. M6: Suggestions on the local model; no network
  - [x] 6.1 `local_source` in `suggest.py`, with search results in the prompt; gate and cards unchanged
  - [x] 6.2 Suggestion tests on the local path
  - [x] 6.3 The no-network test over ask, fill, suggest and a build
    - _Requirements: 4.3, 12.1 to 12.4_
- [ ] 7. Checks
  - [x] 7.1 `cd backend && uv run ruff check . && uv run pytest`, `cd web && pnpm typecheck && pnpm test`, XCTest for `PollyCompanionCore`
  - [ ] 7.2 By hand on the owner's Mac (the smallest model is measured, see design.md; still to do: E4B and 26B A4B, an 8 GB Mac, the fill in Mail and Messages by hand): `backend/scripts/local_probe.py` with the smallest model (speed, draft quality); an 8 GB and a 24 GB Mac; the fill in Mail and Messages; write numbers under "Open questions" in `design.md`
  - [x] 7.3 Steering: `companion.md` (hard rule 3 exception, the mode, routes, files), `product.md`, `tech.md`, `structure.md`; the specs index
    - _Requirements: 14.3_
