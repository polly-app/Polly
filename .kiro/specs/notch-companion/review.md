# Review: notch-companion spec

Reviewer's notes on `requirements.md`, `design.md` and `tasks.md` (commit e0256c3), checked against the steering docs and the code in `apps/macos/Polly/`, `web/src/overlay/`, `backend/src/polly_backend/` (`chief/`, `agents/`, `apps/`, `main.py`, `harnesses.py`), `Info.plist`, `Polly.entitlements` and `project.yml`.

Scope: report only. Nothing was changed. Statements about Apple and Gemini behaviour that I could not check on this Windows host are marked **(verify)**: they come from my knowledge of the platform APIs and need a spike on a Mac or a read of the current docs before the spec leans on them.

Totals: 7 blockers, 20 majors, 12 minors (39 findings).

## Blockers

### 1. Click-through with "hit rects" does not work the way D2 says
- Severity: blocker
- Where: `design.md` D2 and "Mac app" (`NotchPanel.swift`); `requirements.md` 4.4; `tasks.md` M1.
- What: D2 says the one full-screen panel "passes clicks through except inside rectangles the page reports; its `hitTest` returns nil elsewhere".
- Why: `NSView.hitTest` returning nil only decides who inside the app's own window gets the event. The window server has already delivered the click to Polly's window, so the app below never receives it. Today's `OverlayPanel.swift` is click-through only because it sets `ignoresMouseEvents = true` (line 14). Relying on transparent pixels of a WKWebView layer to pass clicks is not documented behaviour **(verify)**.
- Fix: Keep `ignoresMouseEvents = true` and flip it to false only while the pointer is inside a reported rect (a global/local `mouseMoved` monitor plus the rects from `overlay.hitRects`). Make this a one-day spike with an acceptance check on a Mac (click a button under the overlay, drag a card, scroll under a guide) before M1 builds on it. Also require `acceptsFirstMouse` true on the web view, or the first click on a card in the non-key panel is swallowed.

### 2. M1 deletes `OverlayPanel.swift`, which Snowfall and the current companion still use
- Severity: blocker
- Where: `tasks.md` M1 "Owns" (`OverlayPanel.swift` ... "the old file is deleted"); `design.md` Mac app table.
- What: Deleting the file breaks the build.
- Why: `Features/MiniApps/Snowfall/SnowfallMiniApp.swift:16,21` creates `OverlayPanel(screen:)`. `CompanionView.swift:62` calls `app.companion.showCard(...)`, and `CompanionController.showCard` sends `overlay.showCard`, which `web/src/overlay/main.tsx` handles. The spec names none of these.
- Fix: Add `NotchPanel` as a new class and leave `OverlayPanel` for mini apps. State what happens to `overlay.showCard` / `overlay.clear` and the "Hello from Polly" button (keep as a dev button, or remove with its caller in the same task).

### 3. The risk policy is enforced only in Python, and native ops carry no proof of approval
- Severity: blocker
- Where: `design.md` D10, D11, "Computer use"; `requirements.md` 5.4, 5.5.
- What: The Mac app obeys any op that arrives on `/companion/native`. The Swift `RiskGuard` only refuses `deny` cases, never `ask`. Anything holding the backend token can send `click` or `type` and skip every Allow card.
- Why: Requirement 5.5 says the limits "SHALL NOT be switchable by the brain or by a prompt". But `polly-companion` runs as a child of the harness and gets the token in its environment (the same pattern as every other tool server, `agents/manager.py:480`). A brain with a shell tool, steered by text on a web page (5.9), can read same-user process environments and call the routes itself. The Allow button is also a plain HTTP approval with the same token.
- Fix: Give each `ask` action a one-time approval id that the Mac app sees come from its own UI (the Allow button posts through `messageHandlers.polly` to Swift, not through HTTP). Swift refuses an `ask`-class op without a matching id. Document that the token alone cannot approve computer use. Add a test: a native op marked `ask` with no id is refused by the fake bridge.

### 4. The headline examples (FL Studio, Blender) have no usable Accessibility tree
- Severity: blocker
- Where: `design.md` D6, "Guide"; `requirements.md` 4.2; `tasks.md` M3 "Needs a Mac" (FL Studio, Blender).
- What: The plan is AX first, vision as a fallback. Custom-drawn and OpenGL/Metal apps (FL Studio, Blender, games, video) expose a window and little else, so for the owner's own examples the "fallback" is the main path. The fallback is one line: "a normalised position in the screenshot".
- Why: Nothing says who produces those coordinates. The Live model is an audio model that sees a still only if one is pushed in. Its pointing accuracy is unproven. Gemini's own box format is `[y, x]` in 0..1000, while the spec's `Target` is `{x, y}` **(verify)**; mixing the order puts arrows in the wrong place. The "share of the screenshot" base is also unclear: window or display, and the window's offset is not carried.
- Fix: Add a `locate(description)` step: a separate vision call (`generateContent` on a Gemini vision model, with the screenshot and the requested target) that returns boxes. State the basis (the grabbed image plus its display-space frame) and the axis order. Add a measured acceptance bar (for example, 8 of 10 targets inside the element in a fixture set of screenshots) and a stored screenshot fixture set for it, so the Windows host can test it with canned model output.

### 5. Six milestones of Swift are never compiled until M7
- Severity: blocker
- Where: `tasks.md` Overview and M1 to M6 "Windows can test"; M7.
- What: Every worker writes Swift 6 (strict concurrency, AX and CoreGraphics C APIs, XCTest) on Windows with no compiler. "Restated as a spec in the Swift tests (not run here)" is not a test. Compile errors and concurrency errors pile up and surface together at M7.
- Why: `project.yml` sets `SWIFT_VERSION: "6.0"` and the app uses `@MainActor` state, so AX callbacks, `CGEventTap` run-loop callbacks and `@Sendable` closures will all trip the checker. A milestone cannot be accepted when its main artifact was never built.
- Fix: Either (a) add a macOS CI job (GitHub Actions `macos-26` or similar) running `make build` and the XCTests on each milestone branch, or (b) keep logic in a SwiftPM package with no AppKit that the Windows Swift toolchain can build and test, and keep only thin glue in the app. State one of these in tasks.md and make "CI green" part of each Swift-bearing milestone's check.

### 6. The brain "hidden from staff" has no owner, and `agents/` is not in any milestone
- Severity: blocker
- Where: `requirements.md` 2.4; `design.md` `brain.py`; `tasks.md` M2.
- What: M2 says the brain starts "through the engine ... hidden from staff". The engine has no hidden agents. `AgentManager` (`agents/manager.py`) keeps every agent in `StaffStore`, and `snapshot()` and `/ws` publish every one, so the tablet and the 3D office would show a new staff member for each companion session.
- Why: No milestone lists `agents/manager.py`, `store.py`, `contract.py` or the web staff list among its files. Persisting `agents.json` with a companion agent also mixes it into the user's real staff.
- Fix: Add an explicit task in M2: a `hidden`/`kind: "companion"` field on the agent record, filtered out of the snapshot, events used by the office and Home, with a test; or run the brain outside `StaffStore` through a thin session wrapper. Name the files and keep the Chief's tests green.

### 7. The "Live session" model has no lifecycle, and the Chief's code is not the seam the spec says
- Severity: blocker
- Where: `requirements.md` 2.1; `design.md` `live.py`, "Talk layer tools"; `tasks.md` M2 ("a small seam").
- What: Four things are open or wrong.
  1. "One Gemini Live session per turn (or per held session)" leaves open what happens when the user releases the key. The reply, and a still-running `ask_brain`, must outlive the key. A fresh connection on every hold also costs a connect delay and loses the thread of the talk.
  2. The Chief's `Interpreter` is built around one `tell_agent` tool: `_handle_tool` rejects any other name (`chief/voice.py`), `gemini_connect(agent)` takes an `Agent` and hardcodes the system prompt and tool list, and automatic voice-activity detection is on. Hold-to-talk wants manual activity start/end **(verify)**. "Subclass or config" does not fit this code. M2 will rewrite `chief/voice.py`, which the spec says the Chief must not be touched by.
  3. Tool calls block the model's reply by default. The spec wants Polly to narrate while the brain works (2.5). That needs non-blocking function declarations and scheduled results **(verify)**; `tell_agent` today waits up to 90 s with the model silent.
  4. `FakeLive` only "hears" one fixed sentence after 2 s of audio and cannot emit tool calls. A "scripted Live session built on `fake_live.py`" is new code, not a reuse.
- Fix: Write down the lifecycle: connect on key-down, keep the session open until idle N seconds after the last reply and any brain run, one session per "conversation". Add a task that extracts a generic `LiveInterpreter(tools, system, connect)` from `chief/voice.py` first, with the Chief's tests green, before `live.py`. Decide manual vs automatic activity detection and non-blocking tools in the design. Own `fake.py` as a real scripted session with tool calls.

## Major

### 8. M2 and M3 to M6 share files with no named owner
- Severity: major
- Where: `tasks.md` "Shared files" table and M2 to M6 "Owns".
- What: The table lists `companion/tools.py` (M2) as "modules register themselves", but the talk layer's tool declarations (`guide`, `explain`, `act`, `look`) live in M2's `live.py`, and the brain's action tools live in M2's `mcp_server.py`, while M4 owns the behaviour. M3, M4 and M5 run in parallel and each must edit M2's files. `CompanionFeatures.swift` and `web/src/overlay/features.ts` are shared too. `notch/StepRows.tsx` is in M1's `notch/` folder but added by M2. `overlay/main.tsx` (M1) is where each feature must mount.
- Why: The table says "nothing else is shared", which is untrue.
- Fix: Add a registry file in M1 (or M2) with one declaration per tool in a separate file per milestone (`tools_guide.py`, `tools_act.py`, `tools_explain.py`), loaded by a glob or an explicit list that M1 owns and each milestone appends one line to. Then say that parallel milestones merge through that list only.

### 9. `project.yml` is said to need no later edits, but M4 needs a test resource and later milestones need test files
- Severity: major
- Where: `tasks.md` "Shared files" (`project.yml`: "nothing"); M4 ("the same fixture, copied into the test bundle by the generator").
- What: M4 needs `backend/tests/fixtures/companion_risk.json` copied into the `PollyTests` bundle, which means a `resources:` entry in `project.yml`, a file M1 owns and M4 may not edit.
- Fix: Have M1 add the `PollyTests` target with a `resources` path that already points at the fixtures directory, or move the shared fixture to `apps/macos/PollyTests/Fixtures/` and have pytest read it from there.

### 10. "Becomes an ACP permission request in the engine" is not how a tool server can ask
- Severity: major
- Where: `design.md` "Computer use" (the ask bullet); `requirements.md` 5.4; `tasks.md` M4 ("approvals through the engine and the tablet").
- What: ACP's `session/request_permission` is raised by the agent. A stdio MCP tool server cannot raise one. The harness decides whether its own tool calls need permission.
- Why: The existing app-ask path works differently: `apps/gate.py:292 _ask` and `asks.py approval_wire` produce a Polly-owned approval for `/approvals`. That is the pattern to copy.
- Fix: Say which: reuse the Composio gate pattern (the tool call blocks inside the backend until the user answers) and name the files to extend (`agents/` approvals, the notch card, the tablet's Needs you). Test with `fake_acp_agent.py` calling a `click` tool that ends up pending.

### 11. The brain is a full coding agent, so `risk()` covers only part of what it can do
- Severity: major
- Where: `requirements.md` 2.4, 2.6, 5.9; `design.md` D9.
- What: `risk()` gates the `polly-companion` tools. The brain also has the harness's own tools (shell, file edit, web fetch). Screen text is injected into its prompt. A prompt-injected page can ask it to run a shell command or read files.
- Why: `agents/manager.py` runs agents in a working folder with the harness's own permission setup. 5.9 only says the model "SHALL NOT start an action" from screen text. No technical rule backs this.
- Fix: Give the companion brain a fixed, empty working folder, the strictest permission mode each harness offers, and an instruction block that wraps screen text as untrusted data. Add a test with injected text in a fake screen. List which built-in tools are allowed (read-only) in the design.

### 12. The microphone path adds a delay and a mic-indicator conflict
- Severity: major
- Where: `design.md` D5; `requirements.md` 1.2, 9.3.
- What: Mic capture is in the page (`getUserMedia`). Starting it on key-down costs a few hundred ms and clips the first words, on top of the 250 ms hold. Keeping it open avoids the delay but keeps the orange mic indicator on all day, which contradicts the "only while the keys are held" promise.
- Why: `WebSurface.swift:97-101` grants capture to `polly://` and localhost, so it works, but the overlay's web view only exists after `showOverlay()`.
- Fix: Capture natively with `AVAudioEngine` started at the first Control+Fn flag change, buffer from that moment, drop the buffer if the key is released under 250 ms, and send PCM over the WebSocket. Or measure the web path on a Mac first and accept it. Choose in the design.

### 13. Hands-off privacy: what leaves the Mac is understated and the saved transcript contradicts the delete button
- Severity: major
- Where: `requirements.md` 2.8, 9.1, 9.4; `design.md` "Privacy and data".
- What:
  1. The design says screen text is kept as "turn text only, in the transcript" in `companion/transcripts/`. The brain is a normal engine agent, so its prompt (which contains the AX tree) is also saved in the agent transcript under `transcripts/` and in `agents.json`, outside `companion/`. "Delete my companion data" removes only the `companion/` folder.
  2. Consent names Gemini Live and the harness provider. The explainer builder and the suggestion model use the Gemini API (not Live), with screen text, under whatever terms the key's plan has. Free-tier Gemini API terms allow use of content for product improvement **(verify)**.
  3. The action log keeps typed text and element labels.
- Fix: Keep the companion's brain transcripts under the companion folder or tag and delete them with it; cap what screen text is saved (a hash or the first 200 chars). Name the three model calls in the consent text and show the user which Google terms apply to their key. Redact the action log of typed text by default.

### 14. "No screen sharing or recording" cannot be detected the way 7.7 assumes
- Severity: major
- Where: `requirements.md` 7.7; `design.md` Proactive gate.
- What: macOS has no public API that says "this screen is being shared or recorded" by another app **(verify)**. The gate cannot be built as written, and M6's "Windows can test: the gate" would test a stub.
- Fix: Replace with checkable proxies: frontmost app in a list of conferencing and recording apps (Zoom, Teams, Meet in a browser tab title, QuickTime, OBS), and the default input device running in another process (`kAudioDevicePropertyDeviceIsRunningSomewhere`). State that this is best effort.

### 15. Private and incognito windows cannot be recognised reliably through AX
- Severity: major
- Where: `requirements.md` 3.6, 9.5; `design.md` deny list.
- What: The default deny list includes "private or incognito browser windows". There is no AX attribute for it. It must be guessed from the title suffix or a description, which differs by browser and locale, and fails in Firefox and Arc.
- Fix: Treat it as best effort in the text. Better: refuse AX capture for any browser window whose title/role cannot be proven non-private, unless the user turns on "Browsers" in Settings.

### 16. Browser and Electron AX: enabling the tree affects the other app, and the proactive Gmail case depends on it
- Severity: major
- Where: `requirements.md` 3.1; `design.md` Context; `tasks.md` M2 ("Chromium `AXManualAccessibility`"), M6.
- What: Setting `AXManualAccessibility` on another app's element is a change to that app (slower page rendering, higher memory). It stays on until the app restarts unless reset. For Gmail in Chrome the web-content tree is large and noisy.
- Fix: Set it only on key-down and reset it afterwards, or only for a listed app. Measure tree-build time and cap it in ms as well as depth. Gmail's adapter should read the window title and selected text, not rely on walking the DOM through AX.

### 17. Computer-use loop latency and the typing-idle rule are not designed for
- Severity: major
- Where: `requirements.md` 5.6, 5.7; `design.md` "Computer use"; `harnesses.py`.
- What: Each step is a model turn on an ACP harness. Several are started with `npx -y ...@latest` (`harnesses.py:129,156`), so the first session can need a network download and tens of seconds. Each action then costs one tool call, one snapshot and one model turn (seconds). 60 actions in 10 minutes is the practical ceiling; a live "talk while it works" loop will feel slow.
- Fix: Say so in the design. Pre-start the brain's session when the companion turns on, if the user chose a harness (the cost is one idle process; add a setting). Put target latencies in the acceptance (first progress line under 3 s; first brain output under N s on a warm session) and measure on a Mac in M7. Pick "ask the user" over "wait 2 s idle" when the user is typing in the same app; waiting silently looks like a hang.

### 18. The hotkey has no fallback for keyboards without Fn, and several system behaviours collide
- Severity: major
- Where: `requirements.md` 1.2, 1.8; `design.md` D4, "Hotkey details".
- What: External keyboards and many Windows-layout boards have no Fn key that reaches the Mac. Control+Fn+arrows is also macOS window tiling, and a secure-input state (a password field, or a terminal with Secure Keyboard Entry) stops global monitors from seeing key events **(verify)**.
- Fix: Add a user-pickable second hotkey (for example Control+Option+Space) in M1 settings, and say that the hold is dead while secure input is on. Detect it (`IsSecureEventInputEnabled()`) and show the one-line reason.

### 19. The `NSEvent` global monitor and the `CGEventTap` fallback: no rule for when to switch
- Severity: major
- Where: `design.md` D4.
- What: "A `CGEventTap` as the fallback if the monitor misses events" has no detection rule. A listen-only tap needs Input Monitoring; a global `NSEvent` monitor of key events needs it too on current macOS **(verify)**. If Input Monitoring is denied, both fail.
- Fix: Pick one (a listen-only `CGEventTap` on `flagsChanged`, which also lets you detect a disabled tap and re-enable it), drop the other, and say what the user sees when the tap is disabled by the system (timeout).

### 20. "Interactive explainer animations" are not covered: controls only set properties
- Severity: major
- Where: `requirements.md` 6.2 to 6.4; `design.md` "Explainer"; owner ask ("interactive explainer animations").
- What: The line schema has parts, labels, arrows, steps and controls that bind to `pos/rot/scale/visible/color`. There is no animation: no keyframes, no loop (a rotating lift fan), no flow along a path, no particles. A user can drag a slider, but nothing moves by itself, so the F-35 "lift fan pushes air down" example has no way to show the air.
- Fix: Add one more line kind, `anim`, with a small closed set (`spin`, `move-along`, `pulse`, `flow`: part id, axis or path, speed, step it starts at). The page runs them in the render loop. Keep it data, not code, and add it to the guard and the canned scenes.

### 21. Infographics beside the 3D are thin
- Severity: major
- Where: `requirements.md` 6.1, 6.3; `design.md` "Explainer" 2D kind.
- What: The owner asked for "voice and infographics". The 2D kind is boxes, arrows and text on a plane. There are no charts, icons, images, callout numbers, timelines or flow diagrams, which is most of what an infographic is.
- Fix: Add `chart` (bar/line/pie from numbers), `icon` (from a fixed set), `table` and `flow` (nodes and edges with auto layout) kinds to the 2D schema, or say they are out of scope.

### 22. `NativeBridge`, AX walk-mode and backend address handling have no owner or are missing from the code reading
- Severity: major
- Where: `requirements.md` 4.8; `tasks.md` M3; `design.md` bridge messages.
- What: 
  1. Walk mode needs an AX "focus or press" observer on the target. M3's Swift files are only `GuideAnchors.swift`. The observers are in M6's `ProactiveMonitor`.
  2. The overlay page learns the backend address through `office.backendRequest` (design: "the page learns the address ... as the office does"). Only `OfficeView.swift:139` answers that message. `CompanionController.showOverlay` passes `{ _ in }` as `onMessage`, so the overlay gets no URL or token.
- Fix: Give M3 an AX observer file (or lift the observer helper into M1 as a shared type). Add to M1: handle `office.backendRequest` in `CompanionController` and reuse the `BackendClient` values.

### 23. WebSocket "403 companion-off" is not possible after the handshake and `/ws` auth style
- Severity: major
- Where: `design.md` Routes; `requirements.md` 9.2; `tasks.md` M1 ("the 403 rule").
- What: A WebSocket upgrade can be refused before `accept()` (HTTP 403) or closed after it with a close code. The existing routes close with `WS_1008_POLICY_VIOLATION` (`main.py:107`). M1 can only test the 403 on `/companion/settings`; the real routes (`live`, `native`, `/companion-tools`) are created in M2 and later, so M1 cannot prove R9.2.
- Fix: State both forms. Put the off check in one shared dependency created in M1 and used by every companion route, with a test in each later milestone that the route returns 403 / closes when off.

### 24. M1, M2 and M6 are each too large for one worker
- Severity: major
- Where: `tasks.md` M1, M2, M6.
- What:
  - M1: notch shape and geometry, hotkey state machine and monitor, permissions UI, consent, settings, menu bar item, the backend settings area, web states, dither helper, parrot sprite, demo, and the XCTest target.
  - M2: Live session rewrite, brain on the engine, native bridge (both sides), AX snapshot and caps, ScreenCaptureKit, context format, transcript, web client with audio, step rows, fake path.
  - M6: seven app adapters (Swift and Python), the gate, the model call, the cards, to-dos and all the docs.
- Why: Each has several independent parts and a long list of Mac-only checks. A reviewer cannot accept them in one piece.
- Fix: Split M1 into (a) notch and hotkey and (b) settings, consent and permissions. Split M2 into (a) Live and the lifecycle, (b) brain and native bridge, (c) context reading. Split M6 per app group (mail and calendar; sheets; Slack) with the gate first, and move the docs into M7.

### 25. Brand and look rules: new hex values and a gradient
- Severity: major
- Where: `design.md` "Look" (Surfaces; Tokens).
- What: The spec says "`#000` at the top edge ... shading to Ink `#1a1446` at 94%". `#000` is not a brand token, and "shading" is a gradient. The Tokens bullet then says "No hex outside the three token files". Tech hard rule 2 says never hard-code a brand hex elsewhere.
- Fix: Use `--polly-ink` (and `brand.ink`, `Brand.ink`) only, or add one named `notch-black` to all three token files in the same change. Drop the gradient, since the shape must be one flat colour where it meets the hardware notch.

### 26. The dithered portrait and parrot sprite have no asset task
- Severity: major
- Where: `requirements.md` 8.2, 8.3; `design.md` "Look"; `tasks.md` M1.
- What: The spec asks for "the parrot as a dithered pixel sprite (a few frames for Listening, Thinking and Speaking)". M1 lists "parrot sprite" under web files, but no one draws it, no source is named, no license line (`CREDITS.md`), and no frame size or format is chosen.
- Fix: Decide: generate the frames from the existing parrot art with `dither.ts` at build time (script in `web/scripts/`), or have the owner supply them. Say which, and list the output path.

### 27. Steering conflict: the owner's look vs `design.md` rules
- Severity: major
- Where: `design.md` D14 and "Look"; steering `design.md` ("professional", "No status dots or pulsing dots").
- What: D14 says the owner asked for sticker and dither on 2026-11-24. The steering doc records the owner replacing Sticker + Puffy with the professional look on 2026-11-19. The "ring pulses by opacity and scale of a dashed circle" comes very close to the pulsing-dot ban. M6 is told to edit steering `design.md`.
- Fix: Have the owner confirm D14 in the spec itself. Write the exception into steering `design.md` (a "Companion" paragraph) in M1, not M6. Replace the pulse with a one-shot draw-on.

## Minor

### 28. Research path in the spec is wrong
- Severity: minor
- Where: `requirements.md` Introduction.
- What: It names `research/videos.md` and `research/references.md`. The files are at `.kiro/specs/notch-companion/research/`.
- Fix: Use the real path.

### 29. `make web-build` is in M1's checks, but `make` is not on this host and `pnpm build` runs `pnpm assets` (needs `toktx`)
- Severity: minor
- Where: `tasks.md` M1, M5 "Checks".
- Fix: Replace with `cd web && pnpm typecheck && pnpm exec vite build`, which runs on Windows.

### 30. M6 lists `apps/` under `companion/`, which collides with the existing `polly_backend/apps/` (Composio)
- Severity: minor
- Where: `tasks.md` M6 ("`apps/` (adapters ...)"); `design.md` `companion/apps/`.
- Fix: Name it `companion/adapters/`. It also removes the confusion with connected apps.

### 31. "Config only, no new engine code" does not match Swift adapters per app
- Severity: minor
- Where: `requirements.md` 7.2; `design.md` Proactive; `tasks.md` M6 (`Adapters/*.swift`).
- Fix: Either make the AX readers generic (the config names roles and attributes) or drop the "no code" claim.

### 32. Undo (5.8), the editable deny list (3.6) and the `look` image path have no task
- Severity: minor
- Where: `tasks.md` M1, M4.
- What: M4 does not mention Undo. The UI to add apps to the deny list has no owner (M1 has the store only). A `look` image cannot ride in a Live tool response; it has to be sent as realtime input **(verify)**, and the model may answer before it arrives.
- Fix: Add each to the owning milestone. State the order: send the image, then return the tool result.

### 33. `look` and screen text: size and cost limits are missing
- Severity: minor
- Where: `requirements.md` 3.2, 3.3.
- What: Caps are described but not numbered ("depth, element count, text length"). A 1568 px image, an AX dump of a large window, and the brain preamble all go into context every turn.
- Fix: Put numbers in the requirement (for example 300 elements, depth 12, 200 chars a value, 20 KB of text) and test them.

### 34. Screen Recording consent re-prompts and the panel must be excluded from capture
- Severity: minor
- Where: `design.md` D6; `tasks.md` M2.
- What: Newer macOS versions ask again about screen recording from time to time **(verify)**, so the first-run screen is not enough. The overlay is full screen and would appear in the shot unless it is excluded by window id in the `SCContentFilter`.
- Fix: Check `CGPreflightScreenCaptureAccess` on each use and show the permission row again. Exclude `NotchPanel`'s window id and say so in an XCTest-free check on the Mac list.

### 35. A full-screen transparent web view always present
- Severity: minor
- Where: `design.md` D2; `requirements.md` 8.5.
- What: One full-screen transparent `WKWebView` on every Space costs compositing and memory even when idle. "No frame time when idle" holds for JS only. A non-notch pill at the top centre also covers menu bar items there.
- Fix: Size the panel to the notch region when idle and grow it to full screen only while a guide, card or toast is open. Measure on a Mac.

### 36. Proactive "Apply" can type text derived from untrusted mail
- Severity: minor
- Where: `design.md` Proactive; `requirements.md` 7.6.
- What: A drafted reply or a formula is made from the text of an email or sheet, which may carry instructions. The gate calls the model text-only without tools, which is good. Apply still puts the output into a field.
- Fix: Keep the model call tool-less (say so as a rule). Show the full text in the card before Apply. Keep "never sends".

### 37. Proactive scope against "popular apps and websites"
- Severity: minor
- Where: `requirements.md` 7.2; owner ask.
- What: The list is seven apps. The owner said "popular apps and websites". There is no generic way to add a site (YouTube, GitHub, Notion, Docs).
- Fix: Keep the seven for the first build, and add a generic "site adapter" shape (host pattern, title pattern, kinds) in the config format, so a site is one file.

### 38. Hand-off to office agents is kept for later, but two small seams are missing
- Severity: minor
- Where: `requirements.md` 11; `design.md` "Future".
- What: The design says a hand-off is "a re-parent plus a Chief tool". That depends on #6 (a hidden-agent flag) and on a stable brain session id kept in `store.py`.
- Fix: Add "the brain's session id and agent record are persisted and re-parentable" to M2's acceptance, so the later work is small.

### 39. Tests: what is claimed to run on Windows
- Severity: minor
- Where: `tasks.md` "Windows can test" lines.
- What: Python, vitest and `fake_acp_agent.py` tests run on Windows with no key or network. The "draw-call check in headless Chrome" needs a Chrome and probably software GL, so the numbers will not match a Mac. The scene builder "headless, no GL" tests part data, not rendering. `HotkeyState` and `NotchGeometry` tests are Swift and do not run here (see #5).
- Fix: Mark the draw-call check as a Mac check or a relative budget, add a pytest that fails if any `companion` test needs `GEMINI_API_KEY` or a socket (the repo's `conftest.py` can set the env and block sockets), and state the Swift tests as unrun in every commit message, as the plan already says.

## Coverage against the owner's ask

| Ask | Covered by | Gap |
| --- | --- | --- |
| Hold Control+Fn, talk, Gemini Live talk layer | R1, R2, M1, M2 | Lifecycle (#7), mic path (#12), no-Fn keyboards (#18) |
| Brain on the user's harness | R2.4, `brain.py` | Hidden agent (#6), latency (#17), safety (#11) |
| Guide drawing with voice | R4, M3 | Non-AX apps (#4), walk mode observer (#22) |
| Infographics | R6 2D | Thin (#21) |
| Computer use | R5, M4 | Approval proof (#3, #10), brain tools (#11) |
| Realtime 3D with arrows and text step by step | R6.2, 6.3 | Covered. Streaming latency is a Mac check |
| Interactive, tweakable, animated explainers | R6.4 | No animation (#20) |
| Proactive suggestions for popular apps | R7, M6 | Detection of screen share (#14), sites (#37) |
| Sticker + dither look | R8, "Look" | Assets (#26), tokens (#25), steering (#27) |
| Hand-off to office agents later | R11 | Seams (#38) |

## Top 5 to fix before building

1. **Prove the overlay click-through and window level on a Mac (#1), and stop M1 from deleting `OverlayPanel` (#2).** Everything visual stands on one panel.
2. **Give computer use a proof of approval that only the Mac app can mint (#3), and say how a tool server asks (#10) and what the brain's own tools may do (#11).**
3. **Decide how guides land on apps with no AX tree (#4):** a `locate` vision call, an axis order, and a measured bar.
4. **Write the Live lifecycle and the real seam in `chief/voice.py` (#7), and add the hidden-brain change in `agents/` (#6).** Both are unowned and both can break the Chief.
5. **Make Swift verifiable (#5) and re-cut the milestones (#8, #9, #24):** macOS CI or a testable core package, one registry file for tools and features, and smaller M1, M2 and M6.
