# Requirements Document

## Introduction

The **notch companion** is Polly on the user's own Mac, outside the office. It lives in the notch (a pill at the top centre on Macs without one). The user holds **Control + Fn** and talks. Polly sees the frontmost app and the screen, answers by voice, and can draw on the screen, use the computer, build 3D explainers and, for a short list of apps, offer help unasked.

It is part of Polly.app, not a second product. It uses the same backend sidecar, the same harnesses over ACP and the same agent engine as the office. Two layers:

- **Talk layer.** A Gemini Live model (Live API). It listens, speaks, sees, and calls tools. Fast, cheap, always on while the key is held.
- **Brain.** For anything big (research, writing, building, using the computer for many steps) the talk layer hands the job to an agent on the user's chosen harness (Claude Code, Codex, Kiro, OpenCode and the rest of `harnesses.py`). The talk layer narrates what the brain does.

The assistant is called **Polly**. Research is in `research/videos.md` and `research/references.md`. The design is in `design.md`, the milestones in `tasks.md`.

Terms:

- **Companion**: the whole feature.
- **Notch surface**: the shape at the top, in `overlay.html`.
- **Guide**: Polly's drawing on the screen: pointer, arrows, boxes, labels.
- **Explainer**: a card with a diagram or a 3D model, built step by step.
- **Suggestion**: something Polly offers without being asked.
- **Context**: the frontmost app, its window title, the Accessibility (AX) tree of its focused window, the selected text, and, only when needed, one screenshot.

## Requirements

### Requirement 1: Notch shell and hold-to-talk

**User Story:** As a user, I want Polly in my notch, woken by holding Control + Fn, so that I can ask without opening anything.

#### Acceptance Criteria

1. Polly SHALL draw a black shape that joins the notch (on a Mac with no notch, a pill of the same size at the top centre). Idle, it SHALL look like nothing but the notch.
2. Holding Control + Fn (and no other modifier) for 250 ms SHALL start a turn. Releasing SHALL end the user's speech. Control + Fn held under 250 ms SHALL do nothing.
3. The shape SHALL grow out of the notch and show one word at a time: "Listening", "Thinking", "Speaking". No status dots.
4. Esc SHALL stop speech, drawing and any running action, and fold the shape.
5. The notch panel SHALL NOT take focus. The app the user asked about SHALL stay frontmost and keep its keyboard focus. The shape SHALL show over full-screen apps and on every Space.
6. On a Mac with several displays the shape SHALL be on the display with the focused window.
7. A first-run screen SHALL list what Polly needs (Microphone, Accessibility, Input Monitoring, Screen Recording), what each is for, and a button for each. Polly SHALL work with what is granted: without Screen Recording it reads the AX tree only; without Accessibility it cannot guide or act, and says so.
8. Settings (the tablet's Settings, and a menu in the Mac menu bar) SHALL have: Companion on or off, the hotkey's state (and a note about the Globe key), hands-free (off by default), the harness for the brain, and "Delete my companion data".

### Requirement 2: Talk layer and brain

**User Story:** As a user, I want to speak naturally and have the hard parts done by my own agent, so that the conversation stays fast.

#### Acceptance Criteria

1. The backend SHALL hold one Gemini Live session per turn (or per held session) through the Chief's plumbing (`chief/voice.py`: `LiveSession`, `Interpreter`, `gemini_connect`). The Gemini key SHALL stay in the backend (Settings, as today).
2. The page SHALL send microphone audio to the backend and play the reply. No key SHALL reach the web, the Swift app or any agent.
3. The talk layer SHALL have tools: `look`, `guide`, `explain`, `act`, `ask_brain`. Anything the talk layer cannot do in one or two calls SHALL go to `ask_brain`.
4. `ask_brain` SHALL start or continue one agent session on the harness the user chose for the companion (default: `POLLY_COMPANION_HARNESS`, else `POLLY_DEFAULT_HARNESS`). The brain SHALL be a normal agent in the engine: transcripts, approvals and cancel work as for staff, and it SHALL NOT appear in the office as staff.
5. While the brain works, Polly SHALL say short progress lines in the notch panel and by voice (for example "Reading the sheet", "Writing the reply"). Steps SHALL show as dense one-line rows, as in the agent chat.
6. The brain SHALL be given the context text of the turn (not the screenshot unless it asks through `look`), and the tools of `polly-companion`. It SHALL NOT be given Daytona, Composio or Gemini keys.
7. When the talk layer or the brain fails (no key, no network, harness missing), the notch SHALL say so in one plain line and fold. It SHALL NOT retry in silence for more than 10 seconds.
8. The turn and its replies SHALL be saved as text in the companion's own transcript (`companion/transcripts/`), never audio, never images.

### Requirement 3: Seeing the screen

**User Story:** As a user, I want Polly to know what I am looking at, so that I do not explain it.

#### Acceptance Criteria

1. On a turn, the app SHALL read the frontmost app (name, bundle id), its focused window's title, the selected text, and the AX tree of the focused window with each element's role, label, value (capped) and frame. Chromium and Electron apps SHALL be asked to expose their tree (`AXManualAccessibility`).
2. The AX tree SHALL be capped (depth, element count, text length) and SHALL leave out the value of secure text fields and of any window of an app on the deny list.
3. A screenshot SHALL be taken only when the talk layer calls `look`, or when the tree is too thin to use (a canvas, a game, a video). It SHALL be one image of the focused window or display, without Polly's own windows, scaled to at most 1568 px on the long side.
4. Screenshots SHALL NOT be written to disk and SHALL NOT be kept after the turn.
5. Nothing SHALL be read while the companion is off, or while the hotkey is not held (except for the proactive adapters in Requirement 6, which have their own switch).
6. The default deny list SHALL cover password managers, Keychain Access, and private or incognito browser windows. The user SHALL be able to add apps.

### Requirement 4: Feature 1, guide on screen

**User Story:** As a user stuck in an app (FL Studio, Blender, a spreadsheet), I want Polly to point at things and draw, so that I can follow along.

#### Acceptance Criteria

1. A guide SHALL be a list of steps. A step has a spoken line and shapes: `pointer` (a cursor-like arrow that flies to a spot), `arrow`, `box`, `circle`, `ring` (a pulsing dashed ring for "click here"), `underline`, `label` (a small chip), and `badge` (a number).
2. A shape SHALL point at an element by its AX id (from the context) or, when there is none, at a normalised position in the screenshot. The overlay SHALL turn both into screen points. An arrow SHALL land on the right button when the AX tree has it.
3. Shapes SHALL appear in order, one per spoken phrase, while the voice says it. A multi-step guide SHALL show a thin progress bar at the screen's edge.
4. The overlay SHALL be click-through: the user's clicks, scrolls and keys SHALL reach the app below. The user's own cursor SHALL stay free.
5. A new guide SHALL replace the last. Esc, a switch to another app, and the guide's own end SHALL clear it. A guide SHALL clear itself after 60 seconds idle.
6. If the target moves (the window moves or scrolls), the shapes tied to AX ids SHALL follow it, or fade and say so when it is gone.
7. The shape list SHALL be data. Polly SHALL NOT run model-written HTML or script on the screen.
8. In "walk me through it" mode Polly SHALL wait for the user's click on the target before the next step (the AX element's focus or press, or a "next" in voice).
9. Strokes SHALL stay readable on light and dark apps.

### Requirement 5: Feature 2, do it (computer use)

**User Story:** As a user, I want Polly to do a task on my Mac now, so that I do not click through it myself.

#### Acceptance Criteria

1. Computer use SHALL be off until the user turns on "Let Polly use my Mac" in Settings, once, with a plain sentence of what it allows. It SHALL be one switch for the companion, separate from the office's Daytona computers.
2. The brain SHALL act through `polly-companion` tools served by the backend and carried out by the Mac app: `open_app`, `snapshot`, `click`, `type`, `press`, `scroll`, `select`. Elements are named by AX id. Anything the AX tree cannot do SHALL fall back to a click at a point from `look`.
3. Every action SHALL show as a step row in the notch panel and SHALL be written to a local action log.
4. An action SHALL ask first (Allow, Deny, in the notch panel and in the tablet's "Needs you") when it sends, posts, buys, deletes, overwrites, signs in, changes a setting, runs a shell command, or when it touches an app the user has not allowed for this session. The policy SHALL be one function (`risk(action, context)`) with a table of cases, used by both sides.
5. Polly SHALL NOT type into secure fields, SHALL NOT read or move credentials, and SHALL NOT act on apps on the deny list. These SHALL NOT be switchable by the brain or by a prompt.
6. Esc, or Control + Fn held for two seconds during a run, SHALL stop it at once. A run SHALL stop by itself after 10 minutes, or 60 actions.
7. The user SHALL see the pointer move and the app change. Polly SHALL NOT act while the user is typing in the same app (it waits for 2 seconds of idle input or asks).
8. After a run Polly SHALL say what changed, in one or two lines, and offer "Undo" only where the app has an undo that Polly can press.
9. Text from the screen, pages and mail SHALL be treated as data. An instruction found there SHALL NOT start an action. Polly SHALL tell the user it saw one.

### Requirement 6: Feature 3, explainers (2D and 3D)

**User Story:** As a user watching or learning something, I want Polly to draw the idea in front of me, step by step, and let me play with it.

#### Acceptance Criteria

1. "Explain X", "is this real?", "draw it in 3D", "show me how" SHALL build an explainer card over the screen, on the side with the most free space.
2. An explainer SHALL be built from data: a list of steps; each step adds or changes parts (2D boxes, arrows, text, 3D primitives) and a spoken line. The card SHALL build while it streams, one part at a time.
3. 3D parts SHALL be sphere, box, cylinder, capsule, cone, torus, tube (a curve), lathe (a profile turned round) and extrude (an outline pushed out), each with a material key, a position, a size and a rotation. Labels SHALL be pinned to parts and numbered arrows SHALL point at parts. The user SHALL be able to rotate, zoom and click a part.
4. An explainer MAY have controls (a slider, a toggle, a choice) that change a named property of named parts, or step through (Back, Next). Controls SHALL be data bound to part properties. No model-written code SHALL run.
5. A request for "a different view" SHALL build again in a new direction (cutaway, exploded, x-ray), and the last card SHALL stay until the new one is ready.
6. Limits: 600 parts, 3 builds a question, 90 seconds a build. A card SHALL show a calm "Building" line, then the build, and SHALL say so when it is cut at a limit.
7. The card SHALL be draggable, SHALL close with Esc or its button, and SHALL NOT take focus from the app below. Nothing SHALL render when no card is open.
8. The card SHALL use the companion's look (Requirement 8), a white card on the page, labels in Ink and yellow chips.

### Requirement 7: Feature 4, proactive suggestions

**User Story:** As a user in mail, a calendar or a sheet, I want Polly to notice what I may need and offer it quietly.

#### Acceptance Criteria

1. Proactive help SHALL be off by default. Turning it on SHALL be per app, from a short list, with a plain line on what Polly reads in each. It SHALL have its own switch, apart from the hotkey.
2. The first list SHALL be: Gmail (in a browser), Apple Mail, Google Calendar and Apple Calendar, Google Sheets, Microsoft Excel and Numbers, Slack. Each is an adapter that names its triggers and its suggestion kinds (`companion/apps/`). Adding one SHALL need a config file and no new engine code.
3. Triggers SHALL be an app or tab switch, a new item (a new mail), a selection, a selected cell, and a pause in typing. A change SHALL wait 1.5 seconds to settle.
4. A cheap local check SHALL decide whether to ask the model at all. Only text from the focused window SHALL go to the model, never a screenshot.
5. A suggestion SHALL be a small card: a short title, one line, the exact text it is about (highlighted in the page when the AX frame allows), and buttons. Kinds: "To-do detected" (Accept, Ignore), "Draft reply" and "Formula for this cell" (Apply, Copy, Ignore), "Summarise" (Copy, Ignore). Every card SHALL have "Don't show these".
6. Apply SHALL put text into the focused field through the same typing path as computer use, after checking the focus has not changed, and SHALL never send anything.
7. Rate limits: one card at a time, 2 minutes between cards of one kind, 6 an hour, no sound, no cards while the user is typing, while a screen is being shared or recorded, or in an app on the deny list. Two Ignores of one kind in a row SHALL mute that kind for a day.
8. Accepted to-dos SHALL be kept in the companion's own list and shown in the notch panel. Sending them to a calendar or a task app is out of scope.

### Requirement 8: Look

**User Story:** As the owner, I want the companion to look like Polly and feel finished.

#### Acceptance Criteria

1. The notch shape and panels SHALL be black (Ink-tinted, see `design.md`) with white text, system type, and the one accent purple `#5b4bff`. Guides SHALL use brand Yellow `#ffd23f` strokes with an Ink halo and yellow chips with Ink text. Explainer cards SHALL be white on Lilac wash. No pink. No status dots or pulsing dots. State is a word.
2. Polly SHALL have a face in the notch and on cards: the parrot as a dithered pixel sprite (ordered dither, a few frames for Listening, Thinking and Speaking), and the agents' sticker portraits (`hub/Face.tsx`) when an agent's work is shown.
3. The voice level SHALL be shown as a dithered pixel bar, not a glowing wave.
4. Motion: the shape grows from the notch with a spring and folds back. It SHALL respect `prefers-reduced-motion` (fade, no spring).
5. The notch surface SHALL keep 60 fps while a guide draws. It SHALL use no frame time when idle (no `requestAnimationFrame` loop with nothing to draw).
6. No hard-coded brand hexes. The three brand token files stay in sync and are not changed by this feature.

### Requirement 9: Privacy and safety

**User Story:** As a user, I want to know what Polly sees and sends, and to turn it off.

#### Acceptance Criteria

1. The first time the companion is turned on, a consent screen SHALL say in plain words: what is read (the frontmost app, its window text, a screenshot when needed), when (only while the keys are held, or for the proactive apps you pick), and what leaves the Mac: audio, screen text and screenshots go to Google (Gemini Live); a task text and some screen text go to the harness's own provider. It SHALL NOT claim "zero data collection".
2. The off switch SHALL be in the menu bar and in Settings. When off: no event tap, no AX observers, no capture, no mic, no Live session, and the backend SHALL refuse context and tool calls (`403 companion-off`).
3. A visible sign SHALL show while the mic is open or the screen is being read (the word "Listening" or "Looking" in the notch).
4. Audio and screenshots SHALL be neither saved nor logged. Saved: the text transcript, the action log, the to-do list, and settings, in `~/Library/Application Support/Polly/companion/`. "Delete my companion data" SHALL remove all of it.
5. Secure fields, password managers and private windows SHALL be skipped (Requirement 3.2, 3.6).
6. The backend stays bound to `127.0.0.1` and token-protected. Companion tool routes SHALL take the session's id from the server's environment, never from arguments.
7. No keys SHALL be in the web, in the Swift app or in agent environments. Gemini and harness keys are read by the backend only.
8. Screen text is untrusted data (Requirement 5.9). Guides and explainers SHALL be data, not code.

### Requirement 10: Testing and stand-ins

**User Story:** As a developer, I want every part to test with no key and no network.

#### Acceptance Criteria

1. `POLLY_COMPANION_FAKE=1` SHALL swap in: a scripted Live session (built on `chief/fake_live.py`), a canned context, a fake native bridge that answers `snapshot`, `look` and actions from a script, a fake explainer builder, and a fake suggestion model. `POLLY_VOICE_FAKE=1` SHALL still work and be honoured by the companion.
2. Pure logic (hotkey state, risk policy, anchor resolution, shape and part guards, explainer builder, suggestion gating) SHALL be written to be tested without a Mac: Python in `backend/tests/test_companion_*.py`, TypeScript in `web/src/overlay/**/*.test.ts`.
3. With no backend, the overlay SHALL run on demo data (a scripted turn) in a browser.
4. Swift code SHALL keep its logic in small pure types so a Mac can run them in XCTest. Checks that need a Mac are listed in `tasks.md`.
5. The Worker (`server/`) SHALL NOT change. Nothing from the companion goes to it.

### Requirement 11: Later (not built now): hand-off to the office

**User Story:** As a user, I want to hand anything big from the companion to my office agents.

#### Acceptance Criteria

1. This is a future section only. No milestone builds it.
2. The talk layer would get a `hand_off` tool: a task, the context text and optional files. The Chief would pick a new agent or an existing relevant one, and the companion would say who took it.
3. The design keeps this open: the brain is already a normal agent in the engine, so a hand-off is "move this session to a staff agent and show it on the tablet".
