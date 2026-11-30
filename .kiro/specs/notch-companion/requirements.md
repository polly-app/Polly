# Requirements Document

## Introduction

The **notch companion** is Polly on the user's own Mac, outside the office. It lives in the notch (a pill at the top centre on Macs without one). The user holds **Control + Fn** and talks. Polly sees the frontmost app and the screen, answers by voice, and can draw on the screen, use the computer, teach with lessons (3D and 2D drawings) and, for a short list of apps, offer help unasked.

It is part of Polly.app, not a second product. It uses the same backend sidecar, the same harnesses over ACP and the same agent engine as the office. Two layers:

- **Talk layer.** A Gemini Live model (Live API). It is only Polly's voice: it listens and speaks. Screen text and pictures never go into it. Open while a conversation lasts.
- **Brain.** Everything with content (a question, an explanation, anything about the screen, a task on the Mac, work for the office) goes through `ask_brain` to an agent on the user's chosen harness (Claude Code, Codex, Kiro, OpenCode and the rest of `harnesses.py`). The brain looks, draws, acts and teaches; the talk layer reads out its answer.

The assistant is called **Polly**. Research is in `.kiro/specs/notch-companion/research/videos.md` and `.kiro/specs/notch-companion/research/references.md`. The design is in `design.md`, the milestones in `tasks.md`. The reviewer's findings and how each was answered are in `review.md` and `review-answers.md`.

Terms:

- **Companion**: the whole feature.
- **Notch surface**: the shape at the top, in `overlay.html`.
- **Guide**: Polly's drawing on the screen: pointer, arrows, boxes, labels.
- **Explainer** (built as a **lesson**): a window with a 3D model, a 2D plot or both, drawn by the brain in code, with steps Polly narrates.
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
4. While anything of Polly shows, the first Esc SHALL show "Press esc again to stop". A second Esc within 1.6 seconds SHALL stop speech, drawing and any running action, and fold the shape.
5. The notch panel SHALL NOT take focus. The app the user asked about SHALL stay frontmost and keep its keyboard focus. The shape SHALL show over full-screen apps and on every Space. Clicks SHALL reach the app below everywhere except inside the rectangles of a visible card, toast or control (see design D2).
6. On a Mac with several displays the shape SHALL be on the display with the focused window.
7. A first-run screen SHALL list what Polly needs (Microphone, Accessibility, Input Monitoring, Screen Recording), what each is for, and a button for each. Polly SHALL work with what is granted: without Screen Recording it reads the AX tree only; without Accessibility it cannot guide or act, and says so. The Screen Recording row SHALL be checked on every use and shown again when macOS has withdrawn it.
8. Settings (the tablet's Settings, and a menu in the Mac menu bar) SHALL have: Companion on or off, the hotkey's state (and a note about the Globe key), the second hotkey, hands-free (off by default), the harness for the brain, the brain's model and effort on that harness, "Keep the brain ready" (off by default), "Read browser windows", the deny list (add and remove apps), and "Delete my companion data".
9. While macOS Secure Input is on (a password field, or a terminal with Secure Keyboard Entry), the hold cannot be seen. Polly SHALL say so in one line in the notch the first time a hold is lost to it.
10. The existing `OverlayPanel` and the Snowfall mini app that uses it SHALL keep working unchanged. The dev "Send a test card" button and `overlay.showCard` SHALL stay, in Debug builds only.

### Requirement 2: Talk layer and brain

**User Story:** As a user, I want to speak naturally and have the hard parts done by my own agent, so that the conversation stays fast.

#### Acceptance Criteria

1. The backend SHALL hold one Gemini Live session per conversation. It SHALL open on the first key-down, stay open while the user keeps talking or a brain run is going, and close 20 seconds after the last reply with no brain run (`POLLY_COMPANION_IDLE_SECONDS`). Releasing the key SHALL end the user's turn, not the session. The Gemini key SHALL stay in the backend (Settings, as today).
2. The Mac app SHALL capture the microphone (`AVAudioEngine`), starting at the first Control + Fn flag change, and send PCM 16 kHz to the backend. The page SHALL play the reply. No key SHALL reach the web, the Swift app or any agent.
3. The talk layer SHALL have tools: `ask_brain`, `guide_next` (pass on what the user says during a guide), `guide_clear` and `explain_close`. Everything with content SHALL go to `ask_brain`; the talk layer answers only greetings, thanks and small talk itself. `ask_brain` SHALL be non-blocking: the model keeps talking while the brain works. `look`, `guide`, `guide_step`, the lesson tools, the computer-use tools and the hand-off tools belong to the brain.
4. `ask_brain` SHALL start or continue one agent session on the harness the user chose for the companion (default: `POLLY_COMPANION_HARNESS`, else the office's harness). The brain SHALL be a normal agent in the engine (transcripts, approvals and cancel work as for staff) carrying `kind: "companion"`. It SHALL NOT appear in the staff list, the snapshot, the events the office reads, the map or Home. Its record and session id SHALL be saved and SHALL be movable to a staff agent later.
5. While the brain works, Polly SHALL say short progress lines in the notch panel and by voice (for example "Reading the sheet", "Writing the reply"). The first line SHALL show within 3 seconds of `ask_brain` on a warm session. Steps SHALL show as dense one-line rows, as in the agent chat.
6. The brain SHALL be given the context text of the turn (not the screenshot unless it asks through `look`), wrapped as untrusted data, and the tools of `polly-companion`. It SHALL NOT be given Daytona, Composio or Gemini keys. It SHALL run in one fixed working folder (`companion/work/`), emptied before and after every run, in its harness's ask-first mode (never a planning mode). Every permission request that is not for a `polly-companion` tool SHALL be refused, and a shell, write, delete, move, fetch or mode-switch call never passes.
7. When the talk layer or the brain fails (no key, no network, harness missing), the notch SHALL say so in one plain line and fold. It SHALL NOT retry in silence for more than 10 seconds.
8. The turn and its replies SHALL be saved as text in the companion's own transcript (`companion/transcripts/`), never audio, never images, and never the AX dump (only the user's words, Polly's words and the step rows).

### Requirement 3: Seeing the screen

**User Story:** As a user, I want Polly to know what I am looking at, so that I do not explain it.

#### Acceptance Criteria

1. On a turn, the app SHALL read the frontmost app (name, bundle id), its focused window's title, the selected text, and the AX tree of the focused window with each element's role, label, value (capped) and frame. Chromium and Electron apps SHALL be asked to expose their tree (`AXManualAccessibility`) when a read happens and SHALL have it reset after 10 seconds without a read.
2. The AX tree SHALL be capped at 300 elements, depth 12, 200 characters a value, 20 KB of text in all, and 400 ms to build. It SHALL leave out the value of secure text fields and of any window of an app on the deny list.
3. A screenshot SHALL be taken only when the brain calls `look` (or a hand-off takes a picture), or when the tree is too thin to use (fewer than 8 labelled elements: a canvas, a game, a video). It SHALL be one image of the focused window or display, without Polly's own windows (excluded by window id), scaled to at most 1568 px on the long side. The result SHALL carry the image's frame in global points.
4. Screenshots SHALL NOT be written to disk and SHALL NOT be kept after the turn.
5. Nothing SHALL be read while the companion is off, or while the hotkey is not held and no conversation is open (except for the proactive adapters in Requirement 7, which have their own switch).
6. The default deny list SHALL cover password managers and Keychain Access. Private browser windows SHALL be skipped on a best-effort basis: a browser on the known list (Safari, Chrome, Edge, Brave) is read only when its title shows no private marker; any other browser is read only when the user turns on "Read browser windows", and then without a private check. The user SHALL be able to add apps.

### Requirement 4: Feature 1, guide on screen

**User Story:** As a user stuck in an app (FL Studio, Blender, a spreadsheet), I want Polly to point at things and draw, so that I can follow along.

#### Acceptance Criteria

1. A guide SHALL be a list of steps. A step has a spoken line and shapes: `pointer` (a cursor-like arrow that flies to a spot), `arrow`, `box`, `circle`, `ring` (a dashed ring drawn on once, for "click here"), `underline`, `label` (a small chip), and `badge` (a number).
2. A shape SHALL point at an element by its id from the last `look` (`eN` for the window, `mN` for the menu bar and open menus) or, when there is none, at a position `{x, y}` in pixels on the picture of the last `look`. The backend turns the position into a share of the picture (0 to 1000, x first); the page SHALL turn both into screen points using the picture's frame. An arrow SHALL land on the right button when the AX tree has it.
3. (Removed: `locate` and its separate vision call were removed in e1bf195. For an app with no usable AX tree the brain points with `{x, y}` on `look`'s picture, and can ask `look` for a close-up of a region.) For an app with no usable AX tree (FL Studio, Blender, games, video), the talk layer SHALL call `locate(description)`. `locate` SHALL run a separate vision call on the screenshot and return a box. The conversion from the model's box order (y first) to `{x, y}` SHALL be in one tested function. Acceptance bar: on the fixture set of 10 screenshots, 8 targets land inside the named element.
4. Shapes SHALL appear in order, one per spoken phrase, while the voice says it. A multi-step guide SHALL show a thin progress bar at the screen's edge.
5. The overlay SHALL be click-through: the user's clicks, scrolls and keys SHALL reach the app below. The user's own cursor SHALL stay free.
6. A new guide SHALL replace the last. Esc, a switch to another app, and the guide's own end SHALL clear it. A guide SHALL clear itself after 60 seconds idle.
7. If the target moves (the window moves or scrolls), the shapes tied to AX ids SHALL follow it, or fade and say so when it is gone.
8. The shape list SHALL be data. Polly SHALL NOT run model-written HTML or script on the screen.
9. In "walk me through it" mode Polly SHALL wait for the user before the next step: a click inside the target's area (an element's frame, or the area around a point on the picture), the element's focus, or words passed on through `guide_next`. A walkthrough runs one step at a time (`guide_step`): the brain looks again after each step and draws the next on the new screen.
10. Strokes SHALL stay readable on light and dark apps.

### Requirement 5: Feature 2, do it (computer use)

**User Story:** As a user, I want Polly to do a task on my Mac now, so that I do not click through it myself.

#### Acceptance Criteria

1. Computer use SHALL be off until the user turns on "Let Polly use my Mac" in Settings, once, with a plain sentence of what it allows. It SHALL be one switch for the companion, separate from the office's Daytona computers.
2. The brain SHALL act through `polly-companion` tools served by the backend and carried out by the Mac app: `open_app`, `snapshot`, `click`, `type`, `press`, `scroll`, `select`. Elements are named by AX id. Anything the AX tree cannot do SHALL fall back to a click at a point `{x, y}` on `look`'s picture.
3. Every action SHALL show as a step row in the notch panel and SHALL be written to a local action log. The log SHALL keep the action, the element label and the app, and for `type` only the length and a hash of the text, never the text.
4. An action SHALL ask first (Allow, Deny, in the notch panel and in the tablet's "Needs you") when it sends, posts, buys, deletes, overwrites, signs in, changes a setting, runs a shell command, or when it touches an app the user has not allowed for this session. The policy SHALL be one function (`risk(action, context)`) with a table of cases, written in Python (the authority) and mirrored in Swift.
5. An action in the `ask` class SHALL carry a **grant**. The Mac app SHALL refuse an `ask`-class action without a matching unused grant minted by an Allow press in Polly's own windows (the page's `messageHandlers.polly` call, not an HTTP call). The backend token, an HTTP approval route and an agent SHALL NOT be able to mint a grant. A grant is for one action, one app, 60 seconds.
6. Polly SHALL NOT type into secure fields, SHALL NOT read or move credentials, and SHALL NOT act on apps on the deny list. The Swift side SHALL refuse these whatever the backend sends. They SHALL NOT be switchable by the brain or by a prompt.
7. Esc, or Control + Fn held for two seconds during a run, SHALL stop it at once. A run SHALL stop by itself after 10 minutes, or 60 actions.
8. The user SHALL see the pointer move and the app change. When the user is typing in the same app, Polly SHALL stop and ask ("You are typing here. Go on?") instead of waiting in silence.
9. After a run Polly SHALL say what changed, in one or two lines, and offer "Undo" only where the app has an undo that Polly can press (a menu item Edit > Undo, enabled).
10. Text from the screen, pages and mail SHALL be treated as data. An instruction found there SHALL NOT start an action. Polly SHALL tell the user it saw one. A test with injected text on a fake screen SHALL start no action.

### Requirement 6: Feature 3, explainers (2D and 3D), built as lessons

**User Story:** As a user watching or learning something, I want Polly to draw the idea in front of me, step by step, and let me play with it.

#### Acceptance Criteria

1. "Explain X", "how does it work", "teach me" SHALL make the brain open a lesson window over the screen (`begin_lesson` with the title first, then `show_lesson`). The window SHALL open at about 44% of the screen.
2. A lesson SHALL be a title, a mode (`3d`, `2d` or `3d+2d`), the drawing as JavaScript written by the brain against the page's lesson kit, and 3 to 7 steps (at most 10 kept), each with a spoken line and, only when they help, math (LaTeX, shown with KaTeX) and a code example with its output.
3. The kit SHALL give the drawing three.js (`THREE`) plus helpers: materials with finishes (metal, plastic, glass, glow and others), rounded boxes, lathed and extruded parts, surfaces, copies around a circle or in a row, cutaways, labels with leader lines laid out so they never overlap, arrows, lines, tubes, flows, highlights and camera focus per step. The user SHALL be able to rotate and zoom (including pinch zoom).
4. A lesson MAY have controls (`kit.slider`, `kit.toggle`) whose handlers are the brain's code. The code SHALL run only in a sandboxed frame (`allow-scripts`, `connect-src 'none'`): no network and no way to Polly or the Mac. A loop that runs longer than 2.5 seconds in one go is stopped with an error.
5. A lesson MAY animate in code (`kit.onFrame`) and with `kit.flow` (dots streaming along a path, for air, water, current). Parts appear at their step as Polly speaks.
6. The 2D mode SHALL be a plot (`kit.plot`) with functions, curves, vectors, areas and dots, alone (`2d`) or beside the 3D model (`3d+2d`).
7. (Removed: there is no rebuild in a new direction; the explainer builder was replaced by lessons in e1bf195.) A request for "a different view" SHALL build again in a new direction (cutaway, exploded, x-ray), and the last card SHALL stay until the new one is ready.
8. Limits: 80,000 characters of drawing code, 10 steps. After drawing, the page SHALL report back within 20 seconds whether the code ran, its error, the kit's warnings (overlapping labels, parts off screen) and a picture of the last step; `show_lesson` returns that to the brain, which fixes the drawing (at most twice). When a drawing fails and is not fixed, the window SHALL say "Polly couldn't draw this one."
9. The window SHALL drag by its header, resize from its corner and go full screen, SHALL close with Esc, its button or "close it" (`explain_close`), and SHALL NOT take focus from the app below. Nothing SHALL be mounted when no lesson is open. Polly SHALL say each step's line word for word as it shows, with a mute button; the user's key-down pauses the narration.
10. The window SHALL use the companion's look (Requirement 8): a white Polly window on paper white.

### Requirement 7: Feature 4, proactive suggestions

**User Story:** As a user in mail, a calendar or a sheet, I want Polly to notice what I may need and offer it quietly.

#### Acceptance Criteria

1. Proactive help SHALL be off by default. Turning it on SHALL be per app, from a short list, with a plain line on what Polly reads in each. It SHALL have its own switch, apart from the hotkey.
2. The first list SHALL be: Gmail (in a browser), Apple Mail, Google Calendar and Apple Calendar, Google Sheets, Microsoft Excel and Numbers, Slack. Each is an adapter: a Python config (`companion/adapters/`) that names its triggers and kinds, and a Swift reader that only extracts the facts the config names. The config format SHALL also take a website (host pattern, title pattern, kinds), so a site such as GitHub or Notion is one config file and no engine code. Gmail SHALL read the window title and the selection, not a walk of the page.
3. Triggers SHALL be an app or tab switch, a new item (a new mail), a selection, a selected cell, and a pause in typing. A change SHALL wait 1.5 seconds to settle.
4. A cheap local check SHALL decide whether to ask the model at all. The model is Polly's scout: a second hidden agent on the brain's harness, with a fresh conversation for every ask and no tools at all, asked at most once every 3 minutes. Only text from the focused window SHALL go to it, never a screenshot.
5. A suggestion SHALL be a small card: a short title, one line, the exact text it is about (highlighted in the page when the AX frame allows), and buttons. Kinds: "To-do detected" (Accept, Ignore), "Draft reply" and "Formula for this cell" (Apply, Copy, Ignore), "Summarise" (Copy, Ignore). A draft or formula SHALL show its full text on the card before Apply. Every card SHALL have "Don't show these".
6. Apply SHALL put text into the focused field through the same typing path as computer use, after checking the focus has not changed, and SHALL never send anything.
7. Rate limits: one card at a time, 60 seconds between any two cards, 2 minutes between cards of one kind, 6 an hour, no sound, no cards while the user is typing, in an app on the deny list, or when sharing or recording looks likely. "Looks likely" is best effort: the frontmost app is a conferencing or recording app (Zoom, Teams, FaceTime, QuickTime, OBS, a Meet tab title), or the default input device is running in another process. Two Ignores of one kind in a row SHALL mute that kind for a day.
8. Accepted to-dos SHALL be kept in the companion's own list and shown in the notch panel. Sending them to a calendar or a task app is out of scope.

### Requirement 8: Look

**User Story:** As the owner, I want the companion to look like Polly and feel finished.

#### Acceptance Criteria

1. The notch shape SHALL be flat `--polly-notch` (`#000000`, a new token added to the three brand files in one change) so it meets the hardware notch. Panels SHALL be flat Ink. Text SHALL be white, in the system type, with the one accent purple `#5b4bff`. Guides SHALL use brand Yellow `#ffd23f` strokes with an Ink halo and yellow chips with Ink text. The lesson window SHALL be white (paper white). No pink, no gradients, no glows. No status dots or pulsing dots. State is a word.
2. Polly SHALL have a face in the notch and on cards: Polly's visor (the app icon's mark) as dithered pixel art drawn in code on a small grid (`notch/pixels.ts`), with two eyes that blink, look and squint. (Not built: the parrot sprite `web/public/companion/parrot.png` is made by `parrot.mjs` but not shown, and the agents' sticker portraits (`hub/Face.tsx`) are not used on the companion's cards.)
3. The voice level SHALL be shown as a dithered pixel bar, not a glowing wave.
4. Motion: the shape grows from the notch with a spring and folds back. It SHALL respect `prefers-reduced-motion` (fade, no spring).
5. The notch surface SHALL keep 60 fps while a guide draws. It SHALL use no frame time when idle (no `requestAnimationFrame` loop with nothing to draw).
6. No hard-coded brand hexes. The one change to the brand token files is the `notch` token of 8.1, in `Brand.swift`, `base.css` and `brand.ts` together.
7. The owner's sticker-and-dither direction for these surfaces SHALL be written into the steering `design.md` as a "Companion" paragraph (an exception to the professional look) in M2, with the owner's confirmation of decision D14 recorded there.

### Requirement 9: Privacy and safety

**User Story:** As a user, I want to know what Polly sees and sends, and to turn it off.

#### Acceptance Criteria

1. The first time the companion is turned on, a consent screen SHALL say in plain words: what is read (the frontmost app, its window text, a screenshot when needed), when (only while the keys are held or a conversation is open, or for the proactive apps you pick), and what leaves the Mac. It SHALL name the two kinds of model call: Gemini Live, Polly's voice (what the user says while holding the keys, and her spoken replies), and the harness's own provider for Polly's brain (the request, the text on the screen, screenshots with the user's marks, and suggestions from the apps turned on). It SHALL say the terms depend on the user's Google key and the harness's plan. It SHALL NOT claim "zero data collection".
2. The off switch SHALL be in the menu bar and in Settings. When off: no event tap, no AX observers, no capture, no mic, no Live session, and every companion route SHALL refuse. A WebSocket route SHALL be refused at the handshake with HTTP 403 `companion-off` before `accept()`; an HTTP route SHALL answer `403 companion-off`; an open socket SHALL be closed with code 1008. One shared dependency (`require_companion_on`) SHALL do it, and each milestone that adds a route SHALL test it.
3. A visible sign SHALL show while the mic is open or the screen is being read (the word "Listening" or "Looking" in the notch).
4. Audio and screenshots SHALL be neither saved nor logged. Saved: the text transcript, the action log, the to-do list, settings, and the brain's agent record and transcript. "Delete my companion data" SHALL remove the `companion/` folder and the `kind: "companion"` agents with their transcripts.
5. Secure fields, password managers and private windows SHALL be skipped (Requirement 3.2, 3.6).
6. The backend stays bound to `127.0.0.1` and token-protected. Companion tool routes SHALL take the session's id from the server's environment, never from arguments.
7. No keys SHALL be in the web, in the Swift app or in agent environments. Gemini and harness keys are read by the backend only.
8. Screen text is untrusted data (Requirement 5.10). Guides SHALL be data, not code. A lesson's drawing is the brain's code and SHALL run only in the sandboxed frame of Requirement 6.4.

### Requirement 10: Testing and stand-ins

**User Story:** As a developer, I want every part to test with no key and no network.

#### Acceptance Criteria

1. `POLLY_COMPANION_FAKE=1` SHALL swap in: a scripted Live session that emits tool calls (new code, `companion/fake.py`; `chief/fake_live.py` is left as it is), a canned context, and a fake native bridge that answers `snapshot`, `look` and actions from a script and refuses `ask`-class actions without a grant. (Removed: the fake explainer builder, locate model and suggestion model; those model calls were removed in e1bf195 and the brain and scout run on the harness, with `fake_acp_agent.py` in tests.) `POLLY_VOICE_FAKE=1` SHALL still work and be honoured by the companion.
2. Pure logic (hotkey state, risk policy, anchor resolution, shape guards, the lesson guard, suggestion gating) SHALL be written to be tested without a Mac: Python in `backend/tests/test_companion_*.py`, TypeScript in `web/src/overlay/**/*.test.ts`.
3. With no backend, the overlay SHALL run on demo data (a scripted turn) in a browser.
4. Swift code SHALL stay thin. Its pure logic (`HotkeyState`, `NotchGeometry`, `RiskGuard`, `GrantStore`, `AXSnapshotCaps`, coordinate conversion, `TargetMatch`, `SheetCell`, `JSONSafe`) SHALL sit in one small unit (`apps/macos/PollyCompanionCore/`, no AppKit) with XCTest tests that the owner runs on a Mac. Anything only a Mac can prove SHALL be a numbered step in the milestone's Mac check in `tasks.md`, with what passing looks like.
5. The Worker (`server/`) SHALL NOT change. Nothing from the companion goes to it.
6. A pytest guard (`backend/tests/conftest.py` fixture for `test_companion_*`) SHALL fail any companion test that opens a real socket or reads `GEMINI_API_KEY`.
7. Every commit of a Swift-bearing milestone SHALL say in its message that the Swift was not compiled on the host and which Mac check is open.
8. A macOS CI workflow is NOT part of this plan. It is listed in tasks.md under "Not in this plan" as an owner choice.

### Requirement 11: Hand-off to the office (built in c85d54e)

**User Story:** As a user, I want to hand anything big from the companion to my office agents.

#### Acceptance Criteria

1. No milestone of this plan built it; it came in c85d54e.
2. The brain SHALL have a `hand_off` tool (kind, title, brief, `to`, `attach`), used only when the user asks for it. The work SHALL go into a staff chat as a message from Polly (`via: "companion"`): to the Chief of Staff, who routes it, or to the agent or team the user named. Screenshots of the screen now (or the ones kept with `clip_screen`) SHALL be attached as files. A card under the notch SHALL follow the work through whoever picks it up. `office_staff` and `office_updates` let the brain say who is in the office and what happened.
3. (Removed: the brain's session is not moved to a staff agent; the brain stays hidden and the work is a new message in the receiver's chat.) The design keeps this open: the brain is already a normal agent in the engine with `kind: "companion"` and a saved session id (Requirement 2.4), so a hand-off is "clear the flag, move this session to a staff agent and show it on the tablet".
