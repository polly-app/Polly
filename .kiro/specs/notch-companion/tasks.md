# Implementation Plan: notch-companion

## Overview

Fifteen small milestones (M0 to M14). Each is built, tested and committed by one worker and can be accepted alone. This host is Windows: Swift cannot be compiled here and the repo has no CI (design D15). So each milestone says:

- **Windows, no key, no network**: what runs here (`cd web && pnpm test && pnpm typecheck && pnpm exec vite build`, `cd backend && uv run pytest tests/test_companion_*.py && uv run ruff check .`).
- **Mac check**: numbered steps the owner runs on a Mac, with what passing looks like. A worker's commit message for a Swift-bearing milestone says "Swift not compiled on the host; Mac check Mx open".

Swift stays thin. Pure Swift logic is in `apps/macos/PollyCompanionCore/` (no AppKit) with XCTest in `apps/macos/PollyTests/`, run by the owner with `xcodebuild test` (or `swift test` in the package folder).

```
M0 Mac spike
M1 backend core --> M5 Live --> M9 guide <-- M8 context <-- M7 native bridge <-- M2 notch shell --> M3 hotkey --> M4 settings
        |--> M6 hidden brain --> M10 computer use (needs M7, M8)
M5 --> M11 explainers
M8 + M10 --> M12 proactive core + mail/calendar --> M13 sheets + Slack --> M14 docs, final check
```

Order rule: a milestone starts when the ones in its "Needs" are committed. Independent ones may run in parallel because no file has two owners.

## Shared files: one owner each

| File | Owner | How others extend it |
| --- | --- | --- |
| `backend/src/polly_backend/companion/registry.py` (the tool registry) | M1 | No edits. It imports a fixed list of `tools_*.py` modules if present. Each milestone adds its own `tools_*.py`. |
| `web/src/overlay/features.ts` | M2 | No edits. It globs `./*/register.ts`. Each feature adds its own `register.ts`. |
| `apps/macos/Polly/Features/Companion/CompanionFeatures.swift` | M2 | No edits. M2 also creates empty `GuideFeature.swift`, `ActFeature.swift`, `ProactiveFeature.swift`; the owning milestone (M9, M10, M12) fills its file. |
| `apps/macos/project.yml` | M2 | No edits. M2 adds the `PollyCompanionCore` package and the `PollyTests` target with `resources: PollyTests/Fixtures`; new Swift and fixture files are picked up. |
| `apps/macos/PollyTests/Fixtures/` | M2 creates the folder; M10 owns `companion_risk.json` | pytest reads the fixture from here. |
| `backend/src/polly_backend/main.py`, `config.py`, `backend/.env.example` | M1 | M1 adds the `install` call and every `POLLY_COMPANION_*` name for the whole plan. No later edits. |
| `backend/src/polly_backend/companion/routes.py`, `models.py`, `store.py`, `service.py`, `deps.py` | M1 | Later milestones add their own `*_routes.py` and call `require_companion_on` from `deps.py`. |
| `backend/tests/conftest.py` companion guard | M1 | None. |
| `web/src/overlay/main.tsx`, `overlay.css`, `notch/` | M2 | Features mount through `features.ts`. |
| `web/src/shared/brand.ts`, `web/src/shared/base.css`, `apps/macos/Polly/App/Brand.swift` | M2 (one `notch` token, all three together) | None. |
| `.kiro/steering/design.md` ("Companion" paragraph) | M2 | None. |
| `.kiro/steering/product.md`, `structure.md`, `tech.md`; `.kiro/specs/README.md` ticks | M14 | None. |
| `backend/src/polly_backend/chief/voice.py` | M5 (lifts `LiveInterpreter`; Chief tests unchanged) | None. |
| `backend/src/polly_backend/agents/contract.py`, `store.py`, `manager.py` | M6 (the `kind` field and the filter) | None. |

## Milestones

- [ ] 0. M0 Mac spike (owner, a Mac, about half a day)
  - Needs: nothing. Writes no feature code; adds `spike/NOTES.md` here with the numbers.
  - Mac check (each step ends with a number or yes/no recorded in `spike/NOTES.md`):
    1. **Click-through.** A scratch `OverlayPanel` with `ignoresMouseEvents = true`, a `mouseMoved` monitor that flips it to false inside a 300 x 200 rect. Pass: a click on a Finder window button under the panel works outside the rect; a drag of a card inside the rect works; scrolling a web page under the panel works.
    2. **Window level.** Pass: the panel shows above the menu bar and notch area, over a full-screen Safari, on a second Space, and on a second display.
    3. **First click.** Pass: the first click on a card in the non-key panel acts at once (with `acceptsFirstMouse` true).
    4. **Fn tap.** A `CGEventTap` on `flagsChanged`: Pass: Control + Fn down and up are seen on the laptop keyboard, with Input Monitoring granted; the tap is re-enabled after a forced disable; with Secure Input on (a Terminal with Secure Keyboard Entry), record what is seen.
    5. **Mic start.** `AVAudioEngine` started at the first flag change versus `getUserMedia` in the page: record the first-word clip in ms for each. Pass for D5: native clips less than 100 ms.
    6. **Live activity.** With a key, a Live session with automatic detection off and manual activity start and end, and a non-blocking tool: Pass: Polly keeps talking while a 10 s tool runs. If not, record the SDK version and what works (D16 is rewritten from it).
    7. **AX in FL Studio and Blender.** Record how many labelled elements `AXUIElement` returns. Pass for D6: it matches the reviewer's reading (under 8); if it returns more, `locate` is still the fallback but the thin-tree rule changes.
    8. (Removed: `locate` was removed in e1bf195.) **Locate accuracy.** Run the 10 fixture screenshots (from M9's set, taken by hand) through a Gemini vision call: Pass: 8 of 10 boxes contain the named element.
  - Output: filled `NOTES.md`. Any Fail is fed back into the design before M2 (steps 1 to 3), M3 (4), M5 (6), M9 (7, 8).
  - _Requirements: 1.2, 1.5, 2.2, 4.3_
- [x] 1. M1 Backend core and the off switch
  - Needs: nothing.
  - Owns: `companion/__init__.py`, `models.py`, `store.py`, `routes.py`, `service.py`, `deps.py` (`require_companion_on`), `registry.py`, `wiring.py`; the `install(...)` call in `main.py`; every `POLLY_COMPANION_*` name in `config.py` and `.env.example`; the conftest guard (no real socket, no `GEMINI_API_KEY` in `test_companion_*`); `tests/test_companion_settings.py`, `test_companion_registry.py`.
  - Does: settings (including the second hotkey, warm brain, browsers, deny list), consent, delete-my-data (the `kind: "companion"` agents are deleted through a hook M6 fills; until then it removes the folder), the 403 rule on HTTP, handshake 403 on WS and 1008 on an open socket, the registry, `POLLY_COMPANION_FAKE` read.
  - Windows, no key, no network: all of it (pytest, ruff). Tests: settings round trip, `403 companion-off` on an HTTP route and a WS route added by the test, close 1008 of an open socket when switched off, registry skips a missing tool module and raises on a broken one, the guard trips on a socket.
  - Mac check: none.
  - _Requirements: 1.8, 9.1, 9.2, 9.4, 10.1, 10.6_
- [x] 2. M2 Notch shell (panel, hit rects, web states)
  - Needs: M1 for nothing technical; M0 steps 1 to 3 must have passed.
  - Owns: `OverlayPanel.swift` (extended: hit-rect mode default off, grow and shrink, follows the focused display), `Notch/NotchGeometry+Screen.swift`, `CompanionController.swift` (answers `office.backendRequest`; keeps `showCard`), `CompanionFeatures.swift` and the three empty handler stubs, the `PollyCompanionCore` package with `NotchGeometry` and `CoordinateMap`, `project.yml` (package, `PollyTests`, resources), `PollyTests/NotchGeometryTests.swift`, `CoordinateMapTests.swift`, the `notch` token in `Brand.swift`, `base.css`, `brand.ts`, the steering `design.md` "Companion" paragraph (with the owner's D14 confirmation), `web/src/overlay/` (`main.tsx`, `overlay.css`, `features.ts`, `notch/` with shape, states, reducer, hit rects, `StepRows.tsx`, `dither.ts`), `web/scripts/companion/parrot.mjs`, `web/public/companion/parrot.png`, `demo/`.
  - Does: the idle notch shape, the four state words, grow and fold, dither helper, parrot sprite, hit-rect reporting and the panel's pass-through, the dev "Send a test card" kept (Debug), Snowfall untouched, the demo turn in a browser.
  - Windows, no key, no network: notch reducer, hit-rect maths, dither helper (output pixels for a fixed input), `features.ts` glob loads a test `register.ts`, `pnpm typecheck`, `pnpm exec vite build`, a browser demo with screenshots.
  - Mac check:
    1. `xcodebuild test` runs `NotchGeometryTests` and `CoordinateMapTests`. Pass: green.
    2. `make run`, Debug. Pass: Snowfall still snows over every display; the notch shape sits flush with the hardware notch (no gap, no halo) on a notch Mac and as a centred pill on an external display.
    3. Click a button under the idle panel. Pass: the app below gets the click.
    4. Press "Send a test card". Pass: a card shows; dragging it works; a click beside it reaches the app below; the app below keeps keyboard focus (type a letter, it lands there).
    5. Full-screen Safari, a second Space, a second display. Pass: the shape shows on the display of the focused window.
    6. Activity Monitor, idle for a minute. Pass: Polly's overlay web process CPU near 0%.
  - _Requirements: 1.1, 1.3, 1.5, 1.6, 1.10, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 10.3, 10.4_
- [x] 3. M3 Hotkey and permissions
  - Needs: M2.
  - Owns: `PollyCompanionCore` `HotkeyState` (250 ms hold, exactly Control + Fn, cancel on key-down, second hotkey, hands-free mode), `Hotkey/HotkeyMonitor.swift` (event tap, re-enable, secure-input check), `Permissions.swift` (Input Monitoring, Microphone, Screen Recording per use), `PollyTests/HotkeyStateTests.swift`, `Audio/MicCapture.swift`.
  - Does: the hold, release and cancel events into the notch states, Esc, the second hotkey, the secure-input line, mic buffer that drops under 250 ms, sending `companion.ptt` to the page.
  - Windows, no key, no network: the same cases as a vitest table for the notch reducer receiving `companion.ptt` (the Swift state machine's table is written once as `HotkeyState` cases in `PollyTests/Fixtures/hotkey_cases.json`, read by the Swift XCTest and by a vitest reducer test, so both run the same cases).
  - Mac check:
    1. XCTest `HotkeyStateTests`. Pass: green.
    2. Hold Control + Fn 1 s on the laptop keyboard. Pass: "Listening" shows after 250 ms and folds on release. A 150 ms tap does nothing and the mic indicator never lights.
    3. Hold Control + Option + Space. Pass: same.
    4. Hold Control + Fn, press an arrow. Pass: the turn cancels.
    5. Open a Terminal with Secure Keyboard Entry, hold the keys. Pass: the notch says the hold was lost once and not again.
    6. Revoke Input Monitoring, hold. Pass: the first-run screen row for it is shown with its button.
    7. Mic indicator. Pass: orange dot only while the hold or the reply is on.
  - _Requirements: 1.2, 1.3, 1.4, 1.7, 1.9, 2.2_
- [x] 4. M4 Settings, consent, menu bar
  - Needs: M1, M3.
  - Owns: `CompanionSettings.swift`, `CompanionView.swift` (first-run, consent, deny list editor, menu bar item), the tablet's Settings "Companion" group (a new file in `web/src/office/settings/`; the worker reads how the Settings sections are registered and, if that needs an edit to a shared settings file, makes the smallest one-line edit and names it in the commit), vitest tests for it.
  - Does: the on and off switches, consent screen text naming the three model calls and the Google terms note, the hotkey rows, harness choice, Keep the brain ready, Read browser windows, the deny list add and remove, Delete my companion data.
  - Windows, no key, no network: settings panel logic and consent text (vitest, a snapshot of the exact consent copy), backend round trips (already M1).
  - Mac check:
    1. Turn on. Pass: consent shows first; nothing is read before Accept.
    2. Turn off from the menu bar. Pass: the hotkey does nothing; Activity Monitor shows no mic use; a `curl` of `/companion/live` with the token returns 403.
    3. Add Notes to the deny list. Pass: it shows in Settings and survives a restart.
    4. Delete my companion data. Pass: `~/Library/Application Support/Polly/companion/` is gone.
    5. Fix-2, deny list. Add "Notes" to the deny list, hold the keys in Notes, say "look". Pass: Polly says it does not look at this app, and no picture is taken.
  - _Requirements: 1.7, 1.8, 9.1, 9.2, 9.4_
- [x] 5. M5 Live lifecycle
  - Needs: M1.
  - Owns: in `chief/voice.py` the lifted `LiveInterpreter(tools, system, connect)` (the Chief becomes one user of it; **the Chief's tests stay unchanged and green**); `companion/live.py` (lifecycle machine, system prompt, tool wiring from the registry, non-blocking declarations, image-then-result order), `companion/fake.py` (a scripted session that emits tool calls and replies), the `/companion/live` route in `live_routes.py`, `web/src/overlay/live/` (client, audio out, captions), `tests/test_companion_live.py`.
  - Does: connect on first key-down, manual activity, linger 20 s, close, a non-blocking `ask_brain` declaration (no `act` tool on the voice, see design "Talk layer tools"), transcript save, error lines (no key, no network), the fake path.
  - Windows, no key, no network: `uv run pytest tests/test_chief*.py tests/test_companion_live.py`; lifecycle with fake timers (open, hold, release, linger, brain run extends, close); a scripted tool loop; the transcript holds no audio and no AX dump; the route refuses when off.
  - Mac check:
    1. With a key: hold, say "what time is it", release. Pass: a spoken reply, and the Live session is closed 20 s later (backend log line).
    2. Ask a second question 10 s later. Pass: no new connect delay (same session).
    3. Ask for something that calls a 10 s tool. Pass: Polly keeps talking while it runs.
  - _Requirements: 2.1, 2.3, 2.7, 2.8, 10.1_
- [x] 6. M6 Hidden brain
  - Needs: M1.
  - Owns: `agents/contract.py`, `store.py`, `manager.py` (a `kind` field, the filter in `snapshot()`, events, `/agents` and the staff list; a delete hook), `companion/brain.py` (start and continue on the chosen harness, the folder `companion/work/`, the permission-mode table per harness, the `<untrusted_screen_text>` wrapper, optional pre-start), `companion/mcp_server.py` (`polly-companion`, reads the registry, id from the environment), `tests/test_companion_brain.py`; the delete-data hook in M1's service is called here.
  - Does: `ask_brain` through the engine, progress events, cancel, a fixed empty working folder, hidden from every staff view, saved and re-parentable record, deletion with the data.
  - Windows, no key, no network: `fake_acp_agent.py` brain run; the snapshot, the events and `/agents` do not show the brain (test); the existing agents tests unchanged and green; an injected-text test: a fake screen text with "run rm -rf" starts no tool; the permission-mode table has a row for each harness in `HARNESSES`; the id comes from the environment, not arguments; delete removes the agent and transcript.
  - Mac check:
    1. With a real harness (Kiro or Claude Code): ask for "summarise my last note" by voice. Pass: a step row appears in under 3 s on a warm session; no new person appears on the tablet or in the office.
    2. `ls ~/Library/Application Support/Polly/companion/work`. Pass: empty after the run.
    3. Open question from review 1: `Brain.warm()` and `warm_brain` are not wired (M4's settings panel or M10 does it); record each harness's real ACP mode ids against `PERMISSION_MODES` (the table is a guess until then).
    3. Ask the brain to run `ls` by voice. Pass: it is refused or asks; it does not run silently.
  - _Requirements: 2.4, 2.5, 2.6, 9.4, 9.6, 9.7, 11.3_
- [x] 7. M7 Native bridge and grants
  - Needs: M1, M2.
  - Owns: `companion/native.py`, `native_routes.py` (`/companion/native`: id matching, 5 s timeout, mic frames in, the fake bridge that enforces grants, the ask ledger that publishes pending asks and blocks like the Composio gate); `Context/NativeBridge.swift`; `PollyCompanionCore` `GrantStore` (one use, 60 s, action digest, app) and `RiskGuard` skeleton (class lookup only; the table comes with M10); `PollyTests/GrantStoreTests.swift`; the page's `companion.approve` post in `web/src/overlay/act/register.ts` with the Allow and Deny card (owned by M10 for the table content; M7 ships the card for a canned ask); `tests/test_companion_native.py`.
  - Does: the bridge both ways, mic frames to the Live session, ops with `askId`, grants minted only from `messageHandlers.polly`, the HTTP approvals route refusing a companion ask.
  - Windows, no key, no network: request and answer matching and timeout; an `ask`-class op with no grant is refused by the fake bridge; the HTTP approvals route cannot approve a companion ask (test); `GrantStore` cases as a JSON fixture shared with XCTest; a web test that Allow posts `companion.approve` to a fake `messageHandlers`.
  - Mac check:
    1. XCTest `GrantStoreTests`. Pass: green (a grant is single use, expires at 60 s, wrong digest refused).
    2. Run a canned ask from the dev button, press Allow. Pass: Swift logs a grant minted; a second use of it is refused.
    3. `curl` the approvals route with the token for the same ask. Pass: refused; Swift mints nothing.
    4. Fix-2, grant tie. Ask Polly to click a button in Notes. Press Allow. Before the click lands, switch to Terminal. Pass: the click is refused (`wrong-app` or `wrong-digest`) and nothing happens in Terminal. XCTest `GrantStoreTests.testTargetsMatchTheBackend` is green.
    5. Fix-2, second socket. With the app running, run `websocat ws://127.0.0.1:<port>/companion/native?token=<token>` from a shell. Pass: it is refused (no `secret`, and a connection is already open), and Polly's next `look` still works.
    6. Fix-2, ask expiry. Let an Allow card sit for 130 s. Pass: the card is gone (`companion.askEnded`), and a press after that does nothing.
  - _Requirements: 5.5, 9.6_
- [x] 8. M8 Screen context
  - Needs: M7.
  - Owns: `Context/ContextReader.swift`, `AXSnapshot.swift`, `ScreenGrab.swift`, `AXWatch.swift`; `PollyCompanionCore` `AXSnapshotCaps` (300 elements, depth 12, 200 chars, 20 KB, 400 ms) ; `PollyTests/AXSnapshotCapsTests.swift`; `companion/context.py` (text format, caps again, deny and secure-field redaction), `tools_look.py`; `tests/test_companion_context.py`.
  - Does: frontmost app, window title, selection, tree with ids and frames, `AXManualAccessibility` on key-down and reset after 10 s idle, one screenshot on `look` or a thin tree (under 8 labelled elements), Polly's window excluded, browser private-window rule, deny list, no disk write.
  - Windows, no key, no network: caps on a stub tree (python and the same cases as a shared JSON fixture `PollyTests/Fixtures/ax_caps_cases.json`); secure-field value never in the text; deny-list app gives an empty context; `look` image goes before the tool result in the fake session; the text format snapshot.
  - Mac check:
    1. XCTest `AXSnapshotCapsTests`. Pass: green.
    2. Hold the keys in Safari, Chrome, Slack, Notes. Pass: the app name, the window title and a sensible element list in the backend debug log; build time under 400 ms.
    3. A password field. Pass: its value is absent.
    4. A Safari private window. Pass: nothing read. Firefox with "Read browser windows" off: nothing read.
    5. FL Studio: Pass: fewer than 8 elements and a screenshot is taken, and Polly's own overlay is not in it.
    6. Chrome after 15 s idle. Pass: its accessibility mode is off again (page memory back).
    7. System Settings > Screen Recording: withdraw and ask for `look`. Pass: the row shows again.
    8. Check `~/Library/Application Support/Polly` and `/tmp`. Pass: no image file.
    9. Fix-2, screen scope. Open 1Password (deny-listed) and a Safari private window next to a Notes window. Ask "what is on my whole screen" (scope screen). Pass: neither window is in the picture Polly describes.
    10. Fix-2, private titles. Check what title Safari, Chrome, Edge and Brave give to a private window in the AX tree, and that each is refused. Pass: the four give nothing.
    11. Fix-2, Chromium first read. Hold the keys in Chrome, cold, and ask about the page (accessibility is switched on at key-down now). Pass: Polly reads the page on the first try, not only on the second.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 9.5_
- [x] 9. M9 Guide and locate (locate removed in e1bf195: the brain points on `look`'s picture)
  - Needs: M5, M8.
  - Owns: `companion/guide.py`, `locate.py`, `tools_guide.py`, `tools_locate.py`; fixtures `backend/tests/fixtures/locate/` (10 screenshots and expected boxes) (Removed: `locate.py`, `tools_locate.py`, `test_companion_locate.py` and the fixtures); `GuideFeature.swift`, `Guide/GuideAnchors.swift` (uses `AXWatch` and `CoordinateMap`); `web/src/overlay/guide/` (guards, anchors, sequencer, layer, pointer, shapes, progress bar, `register.ts`, tests); `tests/test_companion_guide.py`, `test_companion_locate.py`.
  - Does: the `guide` and `locate` tools, shapes, AX targets, image targets with the frame, the sequencer with the voice, walk mode, Esc, app-switch and idle clear, following a moved window, the ring drawn on once.
  - Windows, no key, no network: guards and clamps; `to_target` (y-first box to `{x, y}`) on canned model output for all 10 fixtures; anchor maths; sequencer with fake timers; walk advance; chip placement off-screen; a browser demo with screenshots.
  - Mac check:
    1. (Removed: no `locate`.) Fixture accuracy with a key (the M0 step 8 run, now on the real tool). Pass: 8 of 10.
    2. Ask Polly "where is the Save button" in Notes. Pass: the arrow lands on the button.
    3. In FL Studio "where is the mixer". Pass: the arrow lands inside the mixer button (via a point on `look`'s picture).
    4. A 3-step guide. Pass: shapes appear with the voice; a thin progress bar shows; clicks go through everywhere outside chips.
    5. Move the window mid-guide. Pass: AX-tied shapes follow; locate-tied shapes fade with a note.
    6. Esc. Pass: clears at once. Wait 60 s idle. Pass: clears.
    7. Retina plus an external display, light and dark apps. Pass: the arrows land and read on both.
    8. Walk mode on a Notes button: Pass: the next step shows only after the click.
  - _Requirements: 4.1 to 4.10, 8.1, 9.8_
- [x] 10. M10 Computer use
  - Needs: M6, M7, M8.
  - Owns: `companion/risk.py`, `computer.py`, `tools_act.py`; `PollyTests/Fixtures/companion_risk.json`; `PollyCompanionCore` `RiskGuard` table; `Act/AXActions.swift`, `EventSynth.swift`, `ActionLog.swift`, `ActFeature.swift`; `web/src/overlay/act/` (the Allow card content, stop control, undo offer); `PollyTests/RiskGuardTests.swift`; `tests/test_companion_risk.py`, `test_companion_computer.py`.
  - Does: the seven tools, `risk()`, asks that block in the backend, grants (M7), limits, stop, the stop-and-ask when the user types, injection rule, action log with hashes, "Let Polly use my Mac", Undo offer.
  - Windows, no key, no network: `risk()` against the fixture; limits (60 actions, 10 minutes with fake time); a scripted multi-step task on the fake bridge; `ask` without grant refused; injected screen text starts no action; the log never holds typed text; the web card.
  - Mac check:
    1. XCTest `RiskGuardTests` on the same fixture. Pass: green.
    2. "Let Polly use my Mac" off: ask for an action. Pass: refused with a line.
    3. On: "open Notes and write hello". Pass: Notes opens and the text appears; the first action in an app asks first.
    4. "Send this email" in Mail. Pass: an Allow card; Deny sends nothing; Allow sends once.
    5. A password field. Pass: refused.
    6. Hold Control + Fn 2 s mid-run and Esc mid-run. Pass: stops at once.
    7. Type in Notes while Polly acts there. Pass: it stops and asks.
    8. Offer Undo after typing in Notes. Pass: Undo removes the text.
    9. Latency on a warm session. Pass: first progress line under 3 s; record the per-step time.
    10. `curl` the native route with the token and a `click` with `askId` made up. Pass: Swift refuses it.
    11. Fix-2, typing. Ask Polly to type into a Notes document. Press Allow, then type with your hands during the 2 s before it types. Pass: Polly asks "You are typing here. Go on?", and after Allow the text goes in once (the first Allow is not reused).
    12. Fix-2, stop. Start a three-click task. Press Esc after the first click. Then say "do it again". Pass: Polly runs a new task only because you spoke, and the first task did not resume after Esc. Also press Esc while the first Allow card waits: the card goes and the brain stops.
    13. Fix-2, brain saved files. After a run that used `snapshot` on a window with known text, search `~/Library/Application Support/Polly` for that text (`grep -r`). Pass: it is not found in `transcripts/` or `companion/`.
    14. Fix-2, hold. Talk to Polly for 4 s during a run. Pass: you can finish the sentence. Then hold Control + Fn for 2 s with no speech during a run. Pass: the run stops.
  - _Requirements: 5.1 to 5.10, 9.5, 9.7_
- [x] 11. M11 Explainers, 3D and interactive (Removed: replaced by lessons in e1bf195; `explain.py`, `builder.ts` and `test_companion_explain.py` are gone. Lessons: `companion/lesson.py`, `tools_explain.py`, `web/src/overlay/explain/`, `tests/test_companion_lesson.py`)
  - Needs: M5.
  - Owns: `companion/explain.py`, `tools_explain.py`, `tests/test_companion_explain.py`; `web/src/overlay/explain/` (line guards, `builder.ts`, scene, materials, controls, animations, 2D infographic kinds, card, drag, `register.ts`, canned scenes F-35 and Pi, tests).
  - Does: the `explain` tool, JSON lines with `anim` and the 2D kinds, the streaming builder, labels and arrows, steps with voice, controls, a new direction on retry, limits, mount-only-when-open, `frameloop` demand unless active.
  - Windows, no key, no network: line guards (all kinds, clamps, 600 parts, 20 animations); builder with canned lines; step reveal order; control and animation bindings (`spin`, `move-along`, `pulse`, `flow`); chart and table data guards; limits; a browser demo with screenshots; a relative draw-call check in headless Chrome (the F-35 scene with animations must not exceed the same scene's count by more than the animation meshes).
  - Mac check:
    1. Ask "explain how the F-35B lifts" with a key. Pass: the first part shows within 4 s; parts arrive one by one with the voice; a flow of air animates.
    2. Drag the card, rotate, click a part, use a slider. Pass: the app below keeps keyboard focus.
    3. Over a full-screen video and a browser. Pass: the card shows; the video keeps playing.
    4. "Show it exploded". Pass: the old card stays until the new one is ready.
    5. Close it with Esc. Pass: web process CPU near 0% and GPU use falls.
    6. A chart request ("show thrust as a bar chart"). Pass: a chart card.
    7. Record the draw calls in the real WKWebView. Pass: under the `#3d-performance` indoor budget (200).
    8. Fix-2, Esc. Open an F-35B explainer, press Esc with another app in front. Pass: the card closes (`companion.explain.watch` then `esc`) and no GL context is left (Activity Monitor GPU near 0).
  - _Requirements: 6.1 to 6.10, 8.1, 9.8_
- [x] 12. M12 Proactive core, Gmail, Apple Mail, calendars
  - Needs: M8, M10 (Apply uses `type`).
  - Owns: `companion/suggest.py` (gate, rate limits, proxies for sharing, model call with no tools, to-dos), `suggest_routes.py`, `companion/adapters/` config format plus `gmail.py`, `apple_mail.py`, `google_calendar.py`, `apple_calendar.py`; `Proactive/ProactiveMonitor.swift`, `Adapters/GenericReader.swift`, `ProactiveFeature.swift`; `web/src/overlay/suggest/` (toast, inline card, mute actions, `register.ts`); `tests/test_companion_suggest.py`.
  - Does: per-app switches and plain lines, observers through `AXWatch`, facts, gate, cards (To-do, Draft reply, Summarise), Apply with the focus check and full text first, Copy, Ignore, "Don't show these", rate limits, the to-do list in the notch panel, a site config example.
  - Windows, no key, no network: the gate and every rate limit; adapters against canned facts; the model call with the fake; mute rules; the proxies (a conferencing app frontmost blocks); the cards and actions (web); the to-do store; no tool is passed to the suggestion model call.
  - Mac check:
    1. Gmail in Chrome with the adapter on. Pass: a new mail with a task gives one To-do card; no card in the same minute again.
    2. Apple Mail "Draft reply". Pass: the card shows the full text; Apply fills the field and sends nothing; if you change the field first, Apply refuses.
    3. Type fast in Mail. Pass: no card while typing.
    4. Start a Zoom call. Pass: no cards.
    5. Ignore twice. Pass: the kind is muted for a day.
    6. Apple Calendar and Google Calendar event pages. Pass: a card only when the gate says so; a quiet busy day.
  - _Requirements: 7.1 to 7.8, 8.1, 9.1_
- [x] 13. M13 Proactive: Sheets, Excel, Numbers, Slack
  - Needs: M12.
  - Owns: `companion/adapters/google_sheets.py`, `excel.py`, `numbers.py`, `slack.py`; `Adapters/SheetsReader.swift` or config only if the generic reader suffices; `tests/test_companion_adapters_sheets_slack.py`.
  - Does: "Formula for this cell" and "Summarise" kinds, selected cell trigger, Slack channel text and to-do detection.
  - Windows, no key, no network: adapter configs against canned facts; the formula card shows full text; the gate unchanged.
  - Mac check:
    1. Google Sheets: select a cell next to numbers. Pass: a "Formula for this cell" card; Apply puts it in the cell and does not press Enter.
    2. Excel and Numbers: the same.
    3. Slack: a message with an ask. Pass: a To-do card.
  - _Requirements: 7.2, 7.5, 7.6_
- [x] 14. M14 Docs and the final Mac check (docs done; the owner's Mac check is open, see `reports/M14.md`)
  - Needs: all.
  - Owns: `.kiro/steering/product.md`, `structure.md`, `tech.md` (what is built, the companion rules, new env names), `.kiro/specs/README.md` ticks.
  - Mac check (the owner):
    1. `make build`, XCTest for the whole core, `make run` with the stand-ins, then with a real key.
    2. Walk the four features on real apps: a guide in FL Studio, a task in Mail, an explainer over a video, a suggestion in Gmail.
    3. Off switch: no mic, no tap (`Activity Monitor` and `log stream`), `403` from the backend.
    4. Screenshots of the notch states, a guide, an explainer card, a suggestion toast.
    5. Review-3 and fix-3 (M14 checks 95 to 105): "Let Polly use my Mac" only from the app's alert (HTTP gets 403), the native secret, suggestion limits, the to-do file, the key-down read, the settle time, and HTTP refusing to shrink the deny list or mutes.
  - _Requirements: 8.5, 9.2, 10.4_

## Not in this plan

- **A macOS CI workflow.** It would cost runner minutes and needs a push. It is an owner choice, parked. The substitute is the Mac check list per milestone and the thin-Swift rule (D15).
- Hand-off to office agents (Requirement 11; see the end of `design.md`). (Built later, outside these milestones, in c85d54e: `companion/office.py`, `tools_office.py`.)
- Hand-drawn parrot frames per state (an owner choice; M2 ships the sprite made from the app icon).
- Windows or Linux, hosted voice, usage plans, sending to-dos to a calendar, "keep as a space".
- Site adapters beyond the config format (YouTube, GitHub, Notion, Docs): one file each, later.
