# Implementation Plan: notch-companion

## Overview

Six milestones, each built, tested and committed by its own worker. This host is Windows: Swift cannot be compiled here, so each milestone splits into what runs here (`cd web && pnpm test`, `pnpm typecheck`, `cd backend && uv run pytest`, `uv run ruff check .`) and what needs a Mac (`make build`, XCTest, permissions, real apps). A worker on Windows writes the Swift to the letter of the design, keeps logic in small pure types, and lists the Mac checks as open in its commit message.

Order: M1, then M2, then M3, M4 and M5 in any order or in parallel, then M6 (needs M4's `type`).

```
M1 shell --> M2 talk + brain --> M3 guide
                             --> M4 computer use --> M6 proactive
                             --> M5 explainers
```

## Shared files (edited by more than one milestone)

Each is owned by one milestone. A later milestone adds only the one named line, so merges are trivial. Nothing else is shared.

| File | Owner | Later milestones add |
| --- | --- | --- |
| `apps/macos/Polly/Features/Companion/CompanionFeatures.swift` | M1 | one line per feature handler (M2, M3, M4, M6) |
| `apps/macos/project.yml` | M1 | nothing (new Swift files are picked up) |
| `web/src/overlay/features.ts` | M1 | one registration line per folder (M2 to M6) |
| `backend/src/polly_backend/companion/wiring.py` | M1 | one import line per module that registers tools or routes (M2 to M6) |
| `backend/src/polly_backend/main.py`, `config.py`, `backend/.env.example` | M1 | nothing |
| `backend/src/polly_backend/companion/tools.py` (the tool registry) | M2 | nothing (modules register themselves) |
| `.kiro/steering/*.md`, `.kiro/specs/README.md` | the last milestone to land (M6) | none |

## Milestones

- [ ] 1. M1 Notch shell, Control + Fn, permissions, settings, off switch
  - Needs: nothing.
  - Owns:
    - Swift: `Features/Companion/CompanionController.swift`, `CompanionView.swift`, `Permissions.swift`, `OverlayPanel.swift` (becomes the D2 panel; the new `Notch/NotchPanel.swift` replaces it and the old file is deleted), `CompanionFeatures.swift`, `CompanionSettings.swift`, `Notch/NotchGeometry.swift`, `Hotkey/HotkeyMonitor.swift`, `Hotkey/HotkeyState.swift`, `apps/macos/project.yml` (an XCTest target `PollyTests`), `apps/macos/PollyTests/HotkeyStateTests.swift`, `NotchGeometryTests.swift`
    - Web: `web/src/overlay/main.tsx`, `overlay.css`, `features.ts`, `notch/` (shape, states, panel, hit rects, `dither.ts`, parrot sprite, reducer), `demo/`
    - Backend: `companion/__init__.py`, `models.py` (settings and base events), `store.py` (settings, deny list, data delete), `routes.py` (settings, consent, data), `service.py` (the off switch), `wiring.py`; the `install(...)` call in `main.py`; `POLLY_COMPANION_*` in `config.py` and `.env.example`; `tests/test_companion_settings.py`
  - Does: the notch shape and its four states, hold 250 ms Control + Fn, Esc, first-run permission and consent screens, the Settings and menu bar switches, the `403 companion-off` rule, `POLLY_COMPANION_FAKE` flag read.
  - Windows can test: `HotkeyState` and `NotchGeometry` logic restated as a spec in the Swift tests (not run here); the web notch reducer and hit-rect maths (vitest); backend settings, consent, data delete and the 403 (pytest); `pnpm typecheck`; `ruff`.
  - Needs a Mac: `make build`; XCTest; the permission rows with real grants; the notch fit on a notch and a non-notch display; full-screen app, Spaces, two displays; focus never leaves the front app; Control + Fn on a laptop keyboard with the Globe setting; mic indicator.
  - Checks: `cd web && pnpm test && pnpm typecheck`, `cd backend && uv run pytest tests/test_companion_settings.py && uv run ruff check .`, `make web-build`.
  - _Requirements: 1.1 to 1.8, 8.1, 8.2, 8.4, 8.5, 8.6, 9.1, 9.2, 9.4, 10.3_
- [ ] 2. M2 Talk layer, brain, screen context
  - Needs: M1.
  - Owns:
    - Backend: `companion/live.py`, `brain.py`, `native.py`, `fake.py`, `tools.py`, `mcp_server.py`, the `/companion/live`, `/companion/native` and `/companion-tools` routes (in a new `live_routes.py`, so `routes.py` stays M1's), `tests/test_companion_live.py`, `test_companion_brain.py`. If the Chief's `Interpreter` needs a small seam to be reused, M2 lifts it in `chief/voice.py` with the Chief's tests unchanged and green.
    - Swift: `Context/ContextReader.swift`, `AXSnapshot.swift`, `ScreenGrab.swift`, `NativeBridge.swift`, `PollyTests/AXSnapshotTests.swift` (caps and secure-field redaction on a stub tree)
    - Web: `web/src/overlay/live/` (client, captions, states into the notch), `web/src/overlay/notch/StepRows.tsx` (progress rows)
  - Does: a turn end to end: key down, audio to Gemini Live, spoken reply, `look`, `ask_brain` on the chosen harness with `polly-companion`, step rows, the AX snapshot and the single screenshot, the context text format, transcript save, the fake path.
  - Windows can test: the Live tool loop with the scripted session; the brain through `fake_acp_agent.py`; context formatting and caps; the 5 s native timeout; the web client with a fake socket; all with `POLLY_COMPANION_FAKE=1`.
  - Needs a Mac: real AX trees of Safari, Chrome, Slack, FL Studio; Chromium `AXManualAccessibility`; ScreenCaptureKit excluding Polly's windows; a real Gemini turn; mic in the WKWebView.
  - Checks: `uv run pytest tests/test_companion_live.py tests/test_companion_brain.py tests/test_chief*.py`, `ruff`, `pnpm test`, `pnpm typecheck`.
  - _Requirements: 2.1 to 2.8, 3.1 to 3.6, 9.3, 9.6, 9.7, 9.8, 10.1_
- [ ] 3. M3 Guide overlay drawing
  - Needs: M2.
  - Owns:
    - Backend: `companion/guide.py`, `tests/test_companion_guide.py`
    - Swift: `Guide/GuideAnchors.swift`, `PollyTests/GuideAnchorsTests.swift` (coordinate conversion)
    - Web: `web/src/overlay/guide/` (guards, `anchors.ts`, `sequencer.ts`, `GuideLayer.tsx`, `Pointer.tsx`, shapes, progress bar, tests)
  - Does: the `guide` tool, the shape set, anchors from AX ids with the screenshot fallback, the sequencer with the voice, walk mode, Esc, app-switch and idle clear, following a moved window, the look in `design.md`.
  - Windows can test: guards and clamps; anchor resolution; sequencer with fake timers; walk-mode advance; shape layout (chip placement off-screen, contrast halo); a browser demo on the demo turn, with screenshots.
  - Needs a Mac: arrows landing on real buttons in FL Studio, Blender and a sheet; click-through; Retina and mixed displays; a moving window; light and dark apps.
  - Checks: `pnpm test`, `pnpm typecheck`, `uv run pytest tests/test_companion_guide.py`, `ruff`.
  - _Requirements: 4.1 to 4.9, 8.1, 9.8_
- [ ] 4. M4 Computer use
  - Needs: M2.
  - Owns:
    - Backend: `companion/computer.py`, `risk.py`, `tests/test_companion_computer.py`, `tests/test_companion_risk.py`, `tests/fixtures/companion_risk.json`
    - Swift: `Act/AXActions.swift`, `EventSynth.swift`, `RiskGuard.swift`, `ActionLog.swift`, `PollyTests/RiskGuardTests.swift` (the same fixture, copied into the test bundle by the generator)
    - Web: `web/src/overlay/act/` (the Allow / Deny card, the stop control, tests)
  - Does: the `polly-companion` action tools, `risk()`, approvals through the engine and the tablet, limits, stop, idle check, injection rule, the action log, the "Let Polly use my Mac" switch.
  - Windows can test: `risk()` against the fixture; limits; the approval path with `fake_acp_agent.py`; the fake native bridge running a scripted multi-step task; prompt-injection text from a fake screen starting no action; the web card.
  - Needs a Mac: AXPress and typing into Notes, Mail, Safari and a web form; the pasteboard restore; secure fields refused; Esc and the 2 s hold stop mid-run; the typing-idle wait; Swift `RiskGuard` against the fixture in XCTest.
  - Checks: `uv run pytest tests/test_companion_computer.py tests/test_companion_risk.py`, `ruff`, `pnpm test`, `pnpm typecheck`.
  - _Requirements: 5.1 to 5.9, 9.5, 9.7_
- [ ] 5. M5 Explainers, 3D and interactive
  - Needs: M2.
  - Owns:
    - Backend: `companion/explain.py`, `tests/test_companion_explain.py`
    - Web: `web/src/overlay/explain/` (line guards, `builder.ts`, scene, materials, controls, card, drag, tests, a fixtures folder of canned scenes)
  - Does: the `explain` tool, the JSON-lines schema and guards, the streaming builder, the Three.js card with labels and arrows, steps with voice, controls bound to parts, a different direction on retry, limits, mount-only-when-open.
  - Windows can test: the line guard and the backend builder with canned lines; the scene builder headless; control bindings; step reveal order; limits; a browser demo with the canned F-35 and Pi scenes and screenshots; a draw-call check in headless Chrome against the budgets in `#3d-performance`.
  - Needs a Mac: the card over a full-screen video and a browser, in the real WKWebView; drag and rotate while the app below keeps focus; a real streamed model build and its first-part latency; the optional polish pass (kept or cut on that number).
  - Checks: `pnpm test`, `pnpm typecheck`, `uv run pytest tests/test_companion_explain.py`, `ruff`, `make web-build`.
  - _Requirements: 6.1 to 6.8, 8.8, 9.8_
- [ ] 6. M6 Proactive suggestions, docs
  - Needs: M2 and M4 (Apply uses `type`).
  - Owns:
    - Backend: `companion/suggest.py`, `apps/` (adapters for Gmail, Apple Mail, Google and Apple Calendar, Google Sheets, Excel and Numbers, Slack), the to-dos routes in `suggest_routes.py`, `tests/test_companion_suggest.py`
    - Swift: `Proactive/ProactiveMonitor.swift`, `Adapters/*.swift`, `PollyTests/ProactiveGateTests.swift`
    - Web: `web/src/overlay/suggest/` (toast, inline card, mute actions, tests)
    - Docs: `.kiro/steering/product.md`, `structure.md`, `design.md`, `tech.md` (what is built, the companion rules, new env names), and the `.kiro/specs/README.md` row ticks
  - Does: per-app switches and consent lines, the observers, facts, the gate, the text-only model call, the cards, Apply, Copy, Ignore, "Don't show these", rate limits, the to-do list in the notch panel.
  - Windows can test: the gate and every rate limit; adapters against canned fact sets; the model call with the fake; mute rules; the cards and their actions (web); the to-do store.
  - Needs a Mac: AX observers on real Gmail, Mail, Calendar, Sheets and Slack; the highlight of the source text; Apply into a real field with the focus check; no card while typing or while the screen is shared; quiet on a busy day.
  - Checks: `uv run pytest tests/test_companion_suggest.py`, `ruff`, `pnpm test`, `pnpm typecheck`.
  - _Requirements: 7.1 to 7.8, 8.1, 9.1_
- [ ] 7. Final checks (the owner or the last worker, on a Mac)
  - [ ] 7.1 `make build`, XCTest, `make run` with the stand-ins, then with a real key
  - [ ] 7.2 Walk the four features on real apps: guide in FL Studio, a task in Mail, an explainer over a video, a suggestion in Gmail
  - [ ] 7.3 Off switch: nothing captured, no tap, 403 from the backend
  - [ ] 7.4 Screenshots of the notch states, a guide, an explainer card, a suggestion toast
  - _Requirements: 8.5, 9.2, 10.4_

## Not in this plan

- Hand-off to office agents (Requirement 11; see the end of `design.md`).
- Hands-free mode (three taps of Control): a second mode of `HotkeyState`, added by M1 if time allows, else later.
- Windows or Linux, hosted voice, usage plans, sending to-dos to a calendar, "keep as a space".
