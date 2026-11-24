# Requirements Document

## Introduction

The **notch companion** is Polly on the user's own Mac, outside the office. It lives in the notch (a pill at the top centre on Macs without one). The user holds **Control + Fn** and talks. Polly sees the frontmost app and the screen, answers by voice, and can draw on the screen, use the computer, build 3D explainers and, for a short list of apps, offer help unasked.

It is part of Polly.app, not a second product. It uses the same backend sidecar, the same harnesses over ACP and the same agent engine as the office. Two layers:

- **Talk layer.** A Gemini Live model (Live API). It listens, speaks, sees, and calls tools. Fast, cheap, open while a conversation lasts.
- **Brain.** For anything big (research, writing, building, using the computer for many steps) the talk layer hands the job to an agent on the user's chosen harness (Claude Code, Codex, Kiro, OpenCode and the rest of `harnesses.py`). The talk layer narrates what the brain does.

The assistant is called **Polly**. Research is in `.kiro/specs/notch-companion/research/videos.md` and `.kiro/specs/notch-companion/research/references.md`. The design is in `design.md`, the milestones in `tasks.md`. The reviewer's findings and how each was answered are in `review.md` and `review-answers.md`.

Terms:

- **Companion**: the whole feature.
- **Notch surface**: the shape at the top, in `overlay.html`.
- **Guide**: Polly's drawing on the screen: pointer, arrows, boxes, labels.
- **Explainer**: a card with a diagram or a 3D model, built step by step.
- **Suggestion**: something Polly offers without being asked.
- **Context**: the frontmost app, its window title, the Accessibility (AX) tree of its focused window, the selected text, and, only when needed, one screenshot.
- **Grant**: a one-time permission for one action, minted by the Mac app when the user presses Allow in Polly's own window. The backend token cannot mint one.

## Requirements

### Requirement 1: Notch shell and hold-to-talk

**User Story:** As a user, I want Polly in my notch, woken by holding Control + Fn, so that I can ask without opening anything.

#### Acceptance Criteria

1. Polly SHALL draw a flat black shape that joins the notch (on a Mac with no notch, a pill of the same size at the top centre). Idle, it SHALL look like nothing but the notch. The panel SHALL be only as big as the shape while idle and SHALL grow to the full display only while a guide, card or toast is open.
2. Holding Control + Fn (and no other modifier) for 250 ms SHALL start a turn. Releasing SHALL end the user's speech. Control + Fn held under 250 ms SHALL do nothing, and the microphone buffer taken in that time SHALL be dropped. A second hotkey, Control + Option + Space (changeable), SHALL work the same way, for keyboards with no Fn key.
3. The shape SHALL grow out of the notch and show one word at a time: "Listening", "Thinking", "Speaking". No status dots.
4. Esc SHALL stop speech, drawing and any running action, and fold the shape.
5. The notch panel SHALL NOT take focus. The app the user asked about SHALL stay frontmost and keep its keyboard focus. The shape SHALL show over full-screen apps and on every Space. Clicks SHALL reach the app below everywhere except inside the rectangles of a visible card, toast or control (see design D2).
6. On a Mac with several displays the shape SHALL be on the display with the focused window.
7. A first-run screen SHALL list what Polly needs (Microphone, Accessibility, Input Monitoring, Screen Recording), what each is for, and a button for each. Polly SHALL work with what is granted: without Screen Recording it reads the AX tree only; without Accessibility it cannot guide or act, and says so. The Screen Recording row SHALL be checked on every use and shown again when macOS has withdrawn it.
8. Settings (the tablet's Settings, and a menu in the Mac menu bar) SHALL have: Companion on or off, the hotkey's state (and a note about the Globe key), the second hotkey, hands-free (off by default), the harness for the brain, "Keep the brain ready" (off by default), "Read browser windows", the deny list (add and remove apps), and "Delete my companion data".
9. While macOS Secure Input is on (a password field, or a terminal with Secure Keyboard Entry), the hold cannot be seen. Polly SHALL say so in one line in the notch the first time a hold is lost to it.
10. The existing `OverlayPanel` and the Snowfall mini app that uses it SHALL keep working unchanged. The dev "Send a test card" button and `overlay.showCard` SHALL stay, in Debug builds only.

### Requirement 2: Talk layer and brain

**User Story:** As a user, I want to speak naturally and have the hard parts done by my own agent, so that the conversation stays fast.

#### Acceptance Criteria

1. The backend SHALL hold one Gemini Live session per conversation. It SHALL open on the first key-down, stay open while the user keeps talking or a brain run is going, and close 20 seconds after the last reply with no brain run (`POLLY_COMPANION_IDLE_SECONDS`). Releasing the key SHALL end the user's turn, not the session. The Gemini key SHALL stay in the backend (Settings, as today).
2. The Mac app SHALL capture the microphone (`AVAudioEngine`), starting at the first Control + Fn flag change, and send PCM 16 kHz to the backend. The page SHALL play the reply. No key SHALL reach the web, the Swift app or any agent.
3. The talk layer SHALL have tools: `look`, `locate`, `guide`, `explain`, `act`, `ask_brain`. Anything the talk layer cannot do in one or two calls SHALL go to `ask_brain`. `ask_brain` and `act` SHALL be non-blocking: the model keeps talking while the brain works.
4. `ask_brain` SHALL start or continue one agent session on the harness the user chose for the companion (default: `POLLY_COMPANION_HARNESS`, else `POLLY_DEFAULT_HARNESS`). The brain SHALL be a normal agent in the engine (transcripts, approvals and cancel work as for staff) carrying `kind: "companion"`. It SHALL NOT appear in the staff list, the snapshot, the events the office reads, the map or Home. Its record and session id SHALL be saved and SHALL be movable to a staff agent later.
5. While the brain works, Polly SHALL say short progress lines in the notch panel and by voice (for example "Reading the sheet", "Writing the reply"). The first line SHALL show within 3 seconds of `ask_brain` on a warm session. Steps SHALL show as dense one-line rows, as in the agent chat.
6. The brain SHALL be given the context text of the turn (not the screenshot unless it asks through `look`), wrapped as untrusted data, and the tools of `polly-companion`. It SHALL NOT be given Daytona, Composio or Gemini keys. It SHALL run in one fixed, empty working folder (`companion/work/`), in the strictest permission mode its harness offers, with only read-only built-in tools allowed. A shell, file write or network built-in SHALL be refused or ask like any `risk()` case.
7. When the talk layer or the brain fails (no key, no network, harness missing), the notch SHALL say so in one plain line and fold. It SHALL NOT retry in silence for more than 10 seconds.
8. The turn and its replies SHALL be saved as text in the companion's own transcript (`companion/transcripts/`), never audio, never images, and never the AX dump (only the user's words, Polly's words and the step rows).

### Requirement 3: Seeing the screen

**User Story:** As a user, I want Polly to know what I am looking at, so that I do not explain it.

#### Acceptance Criteria

1. On a turn, the app SHALL read the frontmost app (name, bundle id), its focused window's title, the selected text, and the AX tree of the focused window with each element's role, label, value (capped) and frame. Chromium and Electron apps SHALL be asked to expose their tree (`AXManualAccessibility`) on key-down and SHALL have it reset when the conversation is idle for 10 seconds.
2. The AX tree SHALL be capped at 300 elements, depth 12, 200 characters a value, 20 KB of text in all, and 400 ms to build. It SHALL leave out the value of secure text fields and of any window of an app on the deny list.
3. A screenshot SHALL be taken only when the talk layer calls `look` or `locate`, or when the tree is too thin to use (fewer than 8 labelled elements: a canvas, a game, a video). It SHALL be one image of the focused window or display, without Polly's own windows (excluded by window id), scaled to at most 1568 px on the long side. The result SHALL carry the image's frame in global points.
4. Screenshots SHALL NOT be written to disk and SHALL NOT be kept after the turn.
5. Nothing SHALL be read while the companion is off, or while the hotkey is not held and no conversation is open (except for the proactive adapters in Requirement 7, which have their own switch).
6. The default deny list SHALL cover password managers and Keychain Access. Private browser windows SHALL be skipped on a best-effort basis: a browser on the known list (Safari, Chrome, Edge, Brave) is read only when its title shows no private marker; any other browser is read only when the user turns on "Read browser windows", and then without a private check. The user SHALL be able to add apps.

### Requirement 4: Feature 1, guide on screen

**User Story:** As a user stuck in an app (FL Studio, Blender, a spreadsheet), I want Polly to point at things and draw, so that I can follow along.

#### Acceptance Criteria

1. A guide SHALL be a list of steps. A step has a spoken line and shapes: `pointer` (a cursor-like arrow that flies to a spot), `arrow`, `box`, `circle`, `ring` (a dashed ring drawn on once, for "click here"), `underline`, `label` (a small chip), and `badge` (a number).
2. A shape SHALL point at an element by its AX id (from the context) or, when there is none, at a position `{x, y}` (0 to 1000, x first) on the image of the last `look` or `locate`. The page SHALL turn both into screen points using the image's frame. An arrow SHALL land on the right button when the AX tree has it.
3. For an app with no usable AX tree (FL Studio, Blender, games, video), the talk layer SHALL call `locate(description)`. `locate` SHALL run a separate vision call on the screenshot and return a box. The conversion from the model's box order (y first) to `{x, y}` SHALL be in one tested function. Acceptance bar: on the fixture set of 10 screenshots, 8 targets land inside the named element.
4. Shapes SHALL appear in order, one per spoken phrase, while the voice says it. A multi-step guide SHALL show a thin progress bar at the screen's edge.
5. The overlay SHALL be click-through: the user's clicks, scrolls and keys SHALL reach the app below. The user's own cursor SHALL stay free.
6. A new guide SHALL replace the last. Esc, a switch to another app, and the guide's own end SHALL clear it. A guide SHALL clear itself after 60 seconds idle.
7. If the target moves (the window moves or scrolls), the shapes tied to AX ids SHALL follow it, or fade and say so when it is gone.
8. The shape list SHALL be data. Polly SHALL NOT run model-written HTML or script on the screen.
9. In "walk me through it" mode Polly SHALL wait for the user's click on the target before the next step (the AX element's focus or press, or a "next" in voice). Where the target came from `locate`, only "next" in voice or a click inside its box SHALL advance.
10. Strokes SHALL stay readable on light and dark apps.

### Requirement 5: Feature 2, do it (computer use)

**User Story:** As a user, I want Polly to do a task on my Mac now, so that I do not click through it myself.

#### Acceptance Criteria

1. Computer use SHALL be off until the user turns on "Let Polly use my Mac" in Settings, once, with a plain sentence of what it allows. It SHALL be one switch for the companion, separate from the office's Daytona computers.
2. The brain SHALL act through `polly-companion` tools served by the backend and carried out by the Mac app: `open_app`, `snapshot`, `click`, `type`, `press`, `scroll`, `select`. Elements are named by AX id. Anything the AX tree cannot do SHALL fall back to a click at a point from `locate`.
3. Every action SHALL show as a step row in the notch panel and SHALL be written to a local action log. The log SHALL keep the action, the element label and the app, and for `type` only the length and a hash of the text, never the text.
4. An action SHALL ask first (Allow, Deny, in the notch panel and in the tablet's "Needs you") when it sends, posts, buys, deletes, overwrites, signs in, changes a setting, runs a shell command, or when it touches an app the user has not allowed for this session. The policy SHALL be one function (`risk(action, context)`) with a table of cases, written in Python (the authority) and mirrored in Swift.
5. An action in the `ask` class SHALL carry a **grant**. The Mac app SHALL refuse an `ask`-class action without a matching unused grant minted by an Allow press in Polly's own windows (the page's `messageHandlers.polly` call, not an HTTP call). The backend token, an HTTP approval route and an agent SHALL NOT be able to mint a grant. A grant is for one action, one app, 60 seconds.
6. Polly SHALL NOT type into secure fields, SHALL NOT read or move credentials, and SHALL NOT act on apps on the deny list. The Swift side SHALL refuse these whatever the backend sends. They SHALL NOT be switchable by the brain or by a prompt.
7. Esc, or Control + Fn held for two seconds during a run, SHALL stop it at once. A run SHALL stop by itself after 10 minutes, or 60 actions.
8. The user SHALL see the pointer move and the app change. When the user is typing in the same app, Polly SHALL stop and ask ("You are typing here. Go on?") instead of waiting in silence.
9. After a run Polly SHALL say what changed, in one or two lines, and offer "Undo" only where the app has an undo that Polly can press (a menu item Edit > Undo, enabled).
10. Text from the screen, pages and mail SHALL be treated as data. An instruction found there SHALL NOT start an action. Polly SHALL tell the user it saw one. A test with injected text on a fake screen SHALL start no action.

### Requirement 6: Feature 3, explainers (2D and 3D)

**User Story:** As a user watching or learning something, I want Polly to draw the idea in front of me, step by step, and let me play with it.

#### Acceptance Criteria

1. "Explain X", "is this real?", "draw it in 3D", "show me how" SHALL build an explainer card over the screen, on the side with the most free space.
2. An explainer SHALL be built from data: a list of steps; each step adds or changes parts (2D boxes, arrows, text, 3D primitives) and a spoken line. The card SHALL build while it streams, one part at a time.
3. 3D parts SHALL be sphere, box, cylinder, capsule, cone, torus, tube (a curve), lathe (a profile turned round) and extrude (an outline pushed out), each with a material key, a position, a size and a rotation. Labels SHALL be pinned to parts and numbered arrows SHALL point at parts. The user SHALL be able to rotate, zoom and click a part.
4. An explainer MAY have controls (a slider, a toggle, a choice) that change a named property of named parts, or step through (Back, Next). Controls SHALL be data bound to part properties. No model-written code SHALL run.
5. An explainer MAY have animations from a closed set: `spin` (part, axis, speed), `move-along` (part, path, duration, loop), `pulse` (part, scale range, period) and `flow` (a stream of marks along a path, for air, water, current). Each starts at a step, is data, and runs in the render loop only while the card is open.
6. The 2D kind SHALL also take `chart` (bar, line or pie from numbers), `icon` (from a fixed set), `table`, `timeline` and `flow` (nodes and edges, laid out by the builder), so a card can be an infographic.
7. A request for "a different view" SHALL build again in a new direction (cutaway, exploded, x-ray), and the last card SHALL stay until the new one is ready.
8. Limits: 600 parts, 20 animations, 3 builds a question, 90 seconds a build. A card SHALL show a calm "Building" line, then the build, and SHALL say so when it is cut at a limit.
9. The card SHALL be draggable, SHALL close with Esc or its button, and SHALL NOT take focus from the app below. Nothing SHALL render when no card is open.
10. The card SHALL use the companion's look (Requirement 8), a white card on the page, labels in Ink and yellow chips.

### Requirement 7: Feature 4, proactive suggestions

**User Story:** As a user in mail, a calendar or a sheet, I want Polly to notice what I may need and offer it quietly.

#### Acceptance Criteria

1. Proactive help SHALL be off by default. Turning it on SHALL be per app, from a short list, with a plain line on what Polly reads in each. It SHALL have its own switch, apart from the hotkey.
2. The first list SHALL be: Gmail (in a browser), Apple Mail, Google Calendar and Apple Calendar, Google Sheets, Microsoft Excel and Numbers, Slack. Each is an adapter: a Python config (`companion/adapters/`) that names its triggers and kinds, and a Swift reader that only extracts the facts the config names. The config format SHALL also take a website (host pattern, title pattern, kinds), so a site such as GitHub or Notion is one config file and no engine code. Gmail SHALL read the window title and the selection, not a walk of the page.
3. Triggers SHALL be an app or tab switch, a new item (a new mail), a selection, a selected cell, and a pause in typing. A change SHALL wait 1.5 seconds to settle.
4. A cheap local check SHALL decide whether to ask the model at all. Only text from the focused window SHALL go to the model, never a screenshot. The model call SHALL have no tools.
5. A suggestion SHALL be a small card: a short title, one line, the exact text it is about (highlighted in the page when the AX frame allows), and buttons. Kinds: "To-do detected" (Accept, Ignore), "Draft reply" and "Formula for this cell" (Apply, Copy, Ignore), "Summarise" (Copy, Ignore). A draft or formula SHALL show its full text on the card before Apply. Every card SHALL have "Don't show these".
6. Apply SHALL put text into the focused field through the same typing path as computer use, after checking the focus has not changed, and SHALL never send anything.
7. Rate limits: one card at a time, 2 minutes between cards of one kind, 6 an hour, no sound, no cards while the user is typing, in an app on the deny list, or when sharing or recording looks likely. "Looks likely" is best effort: the frontmost app is a conferencing or recording app (Zoom, Teams, FaceTime, QuickTime, OBS, a Meet tab title), or the default input device is running in another process. Two Ignores of one kind in a row SHALL mute that kind for a day.
8. Accepted to-dos SHALL be kept in the companion's own list and shown in the notch panel. Sending them to a calendar or a task app is out of scope.

### Requirement 8: Look

**User Story:** As the owner, I want the companion to look like Polly and feel finished.

#### Acceptance Criteria

1. The notch shape SHALL be flat `--polly-notch` (`#000000`, a new token added to the three brand files in one change) so it meets the hardware notch. Panels SHALL be flat Ink. Text SHALL be white, in the system type, with the one accent purple `#5b4bff`. Guides SHALL use brand Yellow `#ffd23f` strokes with an Ink halo and yellow chips with Ink text. Explainer cards SHALL be white on Lilac wash. No pink, no gradients, no glows. No status dots or pulsing dots. State is a word.
2. Polly SHALL have a face in the notch and on cards: the parrot as a dithered pixel sprite made at build time from `web/public/brand/app-icon.png` by an ordered dither (one still, with a small bob for Listening and Speaking and a held pose for Thinking; hand-drawn frames are an owner choice, see tasks), and the agents' sticker portraits (`hub/Face.tsx`) when an agent's work is shown.
3. The voice level SHALL be shown as a dithered pixel bar, not a glowing wave.
4. Motion: the shape grows from the notch with a spring and folds back. It SHALL respect `prefers-reduced-motion` (fade, no spring).
5. The notch surface SHALL keep 60 fps while a guide draws. It SHALL use no frame time when idle (no `requestAnimationFrame` loop with nothing to draw).
6. No hard-coded brand hexes. The one change to the brand token files is the `notch` token of 8.1, in `Brand.swift`, `base.css` and `brand.ts` together.
7. The owner's sticker-and-dither direction for these surfaces SHALL be written into the steering `design.md` as a "Companion" paragraph (an exception to the professional look) in M2, with the owner's confirmation of decision D14 recorded there.

### Requirement 9: Privacy and safety

**User Story:** As a user, I want to know what Polly sees and sends, and to turn it off.

#### Acceptance Criteria

1. The first time the companion is turned on, a consent screen SHALL say in plain words: what is read (the frontmost app, its window text, a screenshot when needed), when (only while the keys are held or a conversation is open, or for the proactive apps you pick), and what leaves the Mac. It SHALL name the model calls: Gemini Live (audio, screen text, screenshots), the Gemini API for explainers, locating and suggestions (screen text, and a screenshot for locating), and the harness's own provider (task text and some screen text). It SHALL say the terms depend on the user's Google key and plan. It SHALL NOT claim "zero data collection".
2. The off switch SHALL be in the menu bar and in Settings. When off: no event tap, no AX observers, no capture, no mic, no Live session, and every companion route SHALL refuse. A WebSocket route SHALL be refused at the handshake with HTTP 403 `companion-off` before `accept()`; an HTTP route SHALL answer `403 companion-off`; an open socket SHALL be closed with code 1008. One shared dependency (`require_companion_on`) SHALL do it, and each milestone that adds a route SHALL test it.
3. A visible sign SHALL show while the mic is open or the screen is being read (the word "Listening" or "Looking" in the notch).
4. Audio and screenshots SHALL be neither saved nor logged. Saved: the text transcript, the action log, the to-do list, settings, and the brain's agent record and transcript. "Delete my companion data" SHALL remove the `companion/` folder and the `kind: "companion"` agents with their transcripts.
5. Secure fields, password managers and private windows SHALL be skipped (Requirement 3.2, 3.6).
6. The backend stays bound to `127.0.0.1` and token-protected. Companion tool routes SHALL take the session's id from the server's environment, never from arguments.
7. No keys SHALL be in the web, in the Swift app or in agent environments. Gemini and harness keys are read by the backend only.
8. Screen text is untrusted data (Requirement 5.10). Guides and explainers SHALL be data, not code.

### Requirement 10: Testing and stand-ins

**User Story:** As a developer, I want every part to test with no key and no network.

#### Acceptance Criteria

1. `POLLY_COMPANION_FAKE=1` SHALL swap in: a scripted Live session that emits tool calls (new code, `companion/fake.py`; `chief/fake_live.py` is left as it is), a canned context, a fake native bridge that answers `snapshot`, `look` and actions from a script and refuses `ask`-class actions without a grant, a fake explainer builder, a fake locate model, and a fake suggestion model. `POLLY_VOICE_FAKE=1` SHALL still work and be honoured by the companion.
2. Pure logic (hotkey state, risk policy, anchor resolution, shape and part guards, explainer builder, suggestion gating, locate box conversion) SHALL be written to be tested without a Mac: Python in `backend/tests/test_companion_*.py`, TypeScript in `web/src/overlay/**/*.test.ts`.
3. With no backend, the overlay SHALL run on demo data (a scripted turn) in a browser.
4. Swift code SHALL stay thin. Its pure logic (`HotkeyState`, `NotchGeometry`, `RiskGuard`, `GrantStore`, `AXSnapshotCaps`, coordinate conversion) SHALL sit in one small unit (`apps/macos/PollyCompanionCore/`, no AppKit) with XCTest tests that the owner runs on a Mac. Anything only a Mac can prove SHALL be a numbered step in the milestone's Mac check in `tasks.md`, with what passing looks like.
5. The Worker (`server/`) SHALL NOT change. Nothing from the companion goes to it.
6. A pytest guard (`backend/tests/conftest.py` fixture for `test_companion_*`) SHALL fail any companion test that opens a real socket or reads `GEMINI_API_KEY`.
7. Every commit of a Swift-bearing milestone SHALL say in its message that the Swift was not compiled on the host and which Mac check is open.
8. A macOS CI workflow is NOT part of this plan. It is listed in tasks.md under "Not in this plan" as an owner choice.

### Requirement 11: Later (not built now): hand-off to the office

**User Story:** As a user, I want to hand anything big from the companion to my office agents.

#### Acceptance Criteria

1. This is a future section only. No milestone builds it.
2. The talk layer would get a `hand_off` tool: a task, the context text and optional files. The Chief would pick a new agent or an existing relevant one, and the companion would say who took it.
3. The design keeps this open: the brain is already a normal agent in the engine with `kind: "companion"` and a saved session id (Requirement 2.4), so a hand-off is "clear the flag, move this session to a staff agent and show it on the tablet".
