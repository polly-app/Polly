# Design: Notch companion

## Overview

The companion extends what exists: `apps/macos/Polly/Features/Companion/` (controller, overlay panel, permissions), the `overlay.html` web surface, the Chief's Gemini Live plumbing (`chief/voice.py`, `fake_live.py`), and the agent engine. New: a backend area `companion/`, a small Swift core, Swift pieces for the hotkey, the notch, reading the screen and acting on it, and web pieces in `web/src/overlay/`.

```
Mac app (Swift)                              Backend sidecar (Python)                      Outside
 HotkeyMonitor  --ptt down/up-->  overlay.html (web, in OverlayPanel)
 MicCapture  -- PCM ------------+      |
 ContextReader  --AX + app----+ |      | events, audio out   /companion/live (WS)
 ScreenGrab     --image-------+-+--> NativeBridge (WS /companion/native) <--> CompanionService
 Guide anchors <--ops (snapshot, click, type...)--+                           |  LiveInterpreter ---> Gemini Live
 AX actions    <--------------------------------+                           |  tools: look locate guide explain act ask_brain
 GrantStore <-- Allow press (messageHandlers.polly)                           |  Brain (ACP agent, kind companion) ---> its provider
 overlay.html <-- guide / explain / suggest / state events over /companion/live
```

## Decisions

Each has a reason. None is open. D1 to D14 are from the first draft, with the changes the review forced; D15 onward are new.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Part of Polly.app. Extend `Features/Companion/` and `overlay.html`. New backend area `companion/`. | One install, one permission set, one set of keys. The sidecar already runs harnesses, approvals and Gemini Live. |
| D2 | **One** transparent panel on the focused display hosting `overlay.html`: the existing `OverlayPanel`, **extended, not replaced** (review 1, 2). Its default stays `ignoresMouseEvents = true`, so Snowfall is unchanged. The companion turns on a mode with hit rects: the page reports rectangles (`overlay.hitRects`); a `mouseMoved` monitor (global and local) sets `ignoresMouseEvents = false` only while the pointer is inside one, and back to `true` outside. The web view accepts the first mouse. Idle, the panel is the size of the notch shape; it grows to the full display only while a guide, card or toast is open and shrinks on close. | `NSView.hitTest` cannot pass a click to another app: the window server has already chosen Polly's window. Toggling `ignoresMouseEvents` is the documented way. A full-screen web view that idles all day costs memory (review 35). **Spike first** (M0): the mode, the window level and the first-click behaviour are proven on a Mac before M2 builds on them. |
| D3 | Own panel code, no DynamicNotchKit. | The shape is a drawn region of one web page (D2). The notch's width and height come from `NSScreen.safeAreaInsets` and `auxiliaryTopLeftArea` / `auxiliaryTopRightArea`. About 60 lines; no dependency. |
| D4 | Control + Fn via **one listen-only `CGEventTap`** on `flagsChanged` (needs Input Monitoring). The `NSEvent` monitor is dropped (review 19). The tap's callback re-enables the tap when macOS disables it (timeout or user input) and shows "Hotkey lost, restarting" if it cannot. A second hotkey, Control + Option + Space, runs through the same `HotkeyState` for keyboards with no Fn (review 18). `IsSecureEventInputEnabled()` is checked on each lost hold; if true the notch says why once. | One mechanism with a known failure signal. Fn is the `.function` flag; arrow and F-keys also set it, so a key-down while held cancels the turn. |
| D5 | The **Mac app captures the microphone** with `AVAudioEngine`, started at the first Control + Fn flag change, buffered from that moment, dropped if the hold ends under 250 ms, and sent as PCM 16 kHz binary frames over `/companion/native` (tagged `mic`) to the Live session. The engine stops when the turn ends, so the orange mic indicator shows only then. Playback of the reply stays in the page. | The web path (`getUserMedia` on key-down) clips the first words and has a start delay; keeping it open all day lights the indicator all day (review 12). The spike (M0) measures the first-word clip; if native capture is not better, the fallback is the web path with a 300 ms pre-roll and this row is rewritten. |
| D6 | The screen is read **AX first**. ScreenCaptureKit gives one still only on `look`, `locate` or a thin tree (fewer than 8 labelled elements). The panel's window id is excluded from the capture filter. | An AX frame puts an arrow on the right button; a vision guess is rough. It also sends less to the cloud. |
| D7 | Guides are a **shape list** (data), drawn by the page. No generated HTML. | Safe on the user's screen, easy to animate, easy to test. |
| D8 | Explainers are **JSON lines** of parts, animations and steps, streamed into a Three.js scene in the overlay (`@react-three/fiber`). No SceneKit. | Three.js is in the app, and `web/` has the toolchain and tests. Data, not code. Controls and animations are bindings from a closed set. |
| D9 | The talk layer calls tools; the **brain** is an ordinary ACP agent on the user's harness. | The engine already has sessions, approvals, transcripts and cancel. |
| D10 | Computer use is carried out by the **Mac app**, asked by the backend over `/companion/native`, using AX actions first and `CGEvent` second. | Only the app can touch the Mac. |
| D11 | One risk function `risk(action, context)`, a table, in Python (the authority) and mirrored in Swift (`RiskGuard`, in the core). One shared JSON fixture, `apps/macos/PollyTests/Fixtures/companion_risk.json`, tests both: pytest reads it from there; XCTest gets it from the test target's `resources` path, set once by M2. | A fixture keeps the two equal. One location needs no later edit to `project.yml` (review 9). |
| D12 | Proactive help is per-app **adapters** (`companion/adapters/`, not `apps/`, to stay apart from Composio's `apps/`; review 30), a cheap local gate, then a text-only, tool-less model call. | Matches Logical's shape and keeps cost and data low. |
| D13 | Stand-ins: `POLLY_COMPANION_FAKE=1` and `POLLY_VOICE_FAKE=1`. | Repo rule: tests never need a key. |
| D14 | The companion's own surfaces follow the sticker-and-dither look. This is an exception to the steering `design.md` "professional" rule. The exception paragraph is written into the steering `design.md` by M2, with the owner's confirmation recorded there (review 27). The ring is drawn on once, not pulsed. | The owner asked for it on 2026-11-24 for this feature only. |
| D15 | **Swift stays thin; logic goes where this host can test it** (user decision). Swift holds: OS calls (event tap, AX, ScreenCaptureKit, AVAudioEngine, panels) and glue. Pure Swift logic sits in `apps/macos/PollyCompanionCore/` (a local Swift package, no AppKit) with XCTest tests the owner runs on a Mac. Policy, parsing, guards and gating live in Python or web code with pytest or vitest tests that run here with no key and no network. No macOS CI (see tasks, "Not in this plan"). | Swift cannot be built on this host (review 5). Each Swift-bearing milestone ends with a Mac check list the owner runs. |
| D16 | **Live lifecycle** (review 7). Connect on the first key-down. Keep the session open while talk continues or a brain run is going; close 20 s after the last reply (`POLLY_COMPANION_IDLE_SECONDS`). Manual activity detection: automatic voice detection off; the key-down sends activity start, the key-up activity end (verify against the SDK in the spike). Tool declarations for `ask_brain` and `act` are non-blocking, with results scheduled when idle, so Polly can narrate while the brain works. `look` and `locate` send the image as realtime input first, then return the tool result. M5 first lifts a generic `LiveInterpreter(tools, system, connect)` out of `chief/voice.py`, with the Chief's tests unchanged and green, then writes `companion/live.py` on it. | The Chief's `Interpreter` has one tool (`tell_agent`) and automatic detection; "a subclass" does not fit it. |
| D17 | **Hidden brain** (review 6, 38). A `kind: "companion"` field on the agent record (`agents/contract.py`, `store.py`, `manager.py`). The manager's `snapshot()`, its published events, the `/agents` list and `agents.json` readers for the office skip `kind == "companion"`. The record and session id are kept so a later hand-off clears the flag. "Delete my companion data" asks the manager to delete these agents and their transcripts. | The engine has no hidden agents today; each companion session would appear as staff on the tablet and in the 3D office. |
| D18 | **Grants** (review 3, 10). An `ask`-class action does not run on a token alone. Flow: `risk()` returns `ask`; the tool call blocks inside the backend like the Composio gate (`apps/gate.py _ask`, `asks.py approval_wire`) and publishes a pending ask; the notch card or the tablet shows Allow and Deny; the press goes through `messageHandlers.polly` (`companion.approve {askId}`) to Swift, which mints a `Grant` in `GrantStore` (askId, action digest, app, one use, 60 s) and tells the backend. The backend then sends the op with the `askId`; Swift runs it only if `RiskGuard` says `ask` and a matching unused grant exists. The `/approvals` HTTP route cannot approve a companion ask. | A harness tool server runs under the same user and holds the token; it can call any route. Only a press in Polly's own window can reach `messageHandlers.polly`. |
| D19 | **Brain safety** (review 11). The brain runs in `companion/work/` (fixed, empty), in each harness's strictest permission mode, with built-in tools limited to read-only. Screen text goes into its prompt inside `<untrusted_screen_text>` with an instruction to treat it as data. The permission mode per harness is a table in `companion/brain.py`, tested. | `risk()` only gates `polly-companion` tools; the harness has its own shell and file tools. |
| D20 | **`locate`** (review 4). A talk-layer tool that runs one Gemini vision call (`generateContent`, model `POLLY_COMPANION_LOCATE_MODEL`) on the screenshot with the description, and returns boxes. The model's box order is `[ymin, xmin, ymax, xmax]` in 0..1000 of the image; one function (`companion/locate.py: to_target`) converts it to `{x, y}` (x first) plus the image's global frame. Fixture set: 10 screenshots in `backend/tests/fixtures/locate/` with expected boxes; Windows tests run canned model output through the converter; the 8 of 10 accuracy bar is measured on a Mac with a key (M0 and M9). | AX has no tree in FL Studio, Blender, games, video. The Live model's pointing is unproven. |

## Mac app (Swift)

Files in `Features/Companion/` (the existing four stay and are extended; `OverlayPanel.swift` is kept and gains the hit-rect mode, default off).

| File | Job |
| --- | --- |
| `apps/macos/PollyCompanionCore/` | The pure core: `HotkeyState`, `NotchGeometry`, `RiskGuard`, `GrantStore`, `AXSnapshotCaps`, `CoordinateMap`. No AppKit. XCTest in `apps/macos/PollyTests/`. |
| `Notch/NotchGeometry+Screen.swift` | Reads `NSScreen`, calls the core. |
| `OverlayPanel.swift` (extended) | Hit-rect mode, grow and shrink, follows the display of the focused window. |
| `Hotkey/HotkeyMonitor.swift` | The event tap, re-enable on disable, secure-input check. State machine in the core. |
| `Audio/MicCapture.swift` | `AVAudioEngine`, buffer, drop on cancel, send PCM. |
| `CompanionController.swift` | Owns the panel, the monitor, the bridge, the grants and the features. Answers `office.backendRequest` for the overlay (review 22). |
| `CompanionFeatures.swift` | The list of feature handlers (M2 owns the list; the handler files are created empty by M2 and filled by their milestone). |
| `CompanionSettings.swift`, `CompanionView.swift` | Switches, first-run permissions and consent, deny list editor, the menu bar item. The dev "Send a test card" button stays (Debug only). |
| `Context/ContextReader.swift`, `AXSnapshot.swift`, `ScreenGrab.swift`, `AXWatch.swift` | Frontmost app, AX tree with frames and ids, the image, and one AX observer helper (used by walk mode and proactive). |
| `Context/NativeBridge.swift` | WebSocket to `/companion/native`. Receives ops, answers with results, sends mic frames. |
| `Guide/GuideAnchors.swift` | AX id to current frame, follow a moved window; the maths is `CoordinateMap` in the core. |
| `Act/AXActions.swift`, `EventSynth.swift`, `ActionLog.swift` | Computer use. `RiskGuard` and `GrantStore` are in the core. |
| `Proactive/ProactiveMonitor.swift`, `Adapters/*.swift` | AX observers and fact readers. |

### Permissions

`Permissions.swift` gains Input Monitoring and Microphone checks beside the two it has. Screen Recording is checked (`CGPreflightScreenCaptureAccess`) on each use. Info.plist already holds the microphone and camera strings (office voice); the build checks `NSMicrophoneUsageDescription`. The first-run screen shows four rows with a button each; the companion degrades as Requirement 1.7 says. The app stays unsandboxed (tech rule 4).

### Hotkey details

- `flagsChanged` with `.control` and `.function` set, and none of `.shift .option .command`. A key-down while held cancels the turn.
- The Globe key on laptops can open the emoji picker or dictation on a Fn tap. The Settings row tells the user to set "Press 🌐 key to" to "Do nothing" if it gets in the way. Control + Fn + arrows is window tiling; that cancels the turn.
- Secure Input (D4) makes the hold invisible; the notch says so once.
- Hands-free (three taps of Control) is a setting, off. It is a second mode of `HotkeyState`, tested in the core; cut if it slips.

## The notch surface (web)

`web/src/overlay/` grows folders; `main.tsx` stays the entry.

| Folder | Job |
| --- | --- |
| `notch/` | The shape (CSS clip and spring), states Idle, Listening, Thinking, Speaking, Looking, the panel for steps and replies (`StepRows.tsx` is owned here by M2), hit rects, the parrot sprite and the dither bar. |
| `live/` | Talk client: events, audio out, caption line. Reuses `hub/voice/pcm.ts`. Audio in is native (D5). |
| `guide/` | Shape guards, anchor resolution, sequencer, the SVG drawing, the pointer. |
| `act/` | Step rows, the Allow / Deny card (posts `companion.approve` to Swift). |
| `explain/` | Part guards, the streaming scene builder, the Three.js card, animations, controls, 2D infographic kinds. |
| `suggest/` | Toast and inline card, Apply / Copy / Ignore / Don't show. |
| `features.ts` | The one registry. It loads every folder's `register.ts` with `import.meta.glob("./*/register.ts", { eager: true })`. Adding a feature adds a file in its own folder and no line here. Owner: M2. |
| `demo/` | A scripted turn for a browser with no backend. |

Bridge messages (Swift to web, `window.polly.receive`): `companion.ptt {down|up|cancel}`, `companion.display {frame, notch}`, `companion.anchors {id: frame}`, `companion.grant {askId}`. Web to Swift (`messageHandlers.polly`): `overlay.hitRects`, `companion.setOpen`, `companion.permission`, `companion.approve {askId}`. Everything about the turn except the mic goes page to backend directly; the page gets the backend address from `CompanionController`, which answers `office.backendRequest` as `OfficeView.swift` does (today the overlay's `onMessage` is `{ _ in }`).

### Look

The 2D UI rules in steering `design.md` stay for the app. For the companion's own surfaces (D14):

- **Surfaces.** The notch shape is flat `--polly-notch` `#000000`, a new token in `Brand.swift`, `base.css` and `brand.ts`, added by M2 in one change (the three-file rule). Panels are flat Ink (`--polly-ink`), no gradient. Text white, system font via `--pf-font`, 13 to 14 px, 600 for titles. Radii 14 to 16 px. One filled button per card, purple; others quiet.
- **Dither.** Used on: the parrot sprite, the voice-level bar, the notch's grow and fold (a 4x4 Bayer dissolve of the edge), and empty-state art. Never on text or on guide strokes. One helper (`overlay/notch/dither.ts`, canvas, integer scale, no smoothing).
- **Parrot asset** (review 26). `web/scripts/companion/parrot.mjs` reads `web/public/brand/app-icon.png`, crops the bird, dithers it to a 48 px sprite and writes `web/public/companion/parrot.png`. States are shown by a small bob (Listening, Speaking) and a held pose (Thinking), plus the word. Hand-drawn frames per state are an owner choice (tasks, "Not in this plan"). The icon is the project's own art, so no `CREDITS.md` line.
- **Sticker portraits.** `hub/Face.tsx` for agents. Polly herself is the parrot sprite with a white sticker edge.
- **Guides.** Strokes in Yellow `#ffd23f`, 3 px, round caps, a 1.5 px Ink halo. Chips: yellow fill, Ink text, 12 px 600, radius 8. The `ring` is a dashed circle drawn on once (stroke-dashoffset), then held; no pulse. The pointer is an arrow with a white sticker edge.
- **Explainer cards.** White card on a Lilac `#cfc6ff` wash at 12%, a soft short shadow, Ink labels, Blue `#5aa2ff` and Lime `#d8ff3a` for part fills in sparing amounts, matte grey 3D with coloured labelled parts.
- **Tokens.** CSS in `overlay.css` defines `--cp-*` only as aliases of `--polly-*` and `--pf-*`. TS uses `brand` from `brand.ts`. Swift uses `Brand`. No hex outside the three token files.
- **No pink, no status dots, no pulsing dots, no gradients, no glows.** State is a word.
- **Reduced motion:** fade only. Halloween: nothing special; the surface does not read the theme.

## Backend: `companion/`

Per the area conventions: `routes.py`, `service.py`, `store.py`, `models.py`, `wiring.py`. Plus:

| File | Owner | Job |
| --- | --- | --- |
| `models.py`, `store.py`, `routes.py`, `service.py`, `wiring.py`, `deps.py` | M1 | Settings (enabled, consentVersion, handsFree, hotkey2, harness, warmBrain, computerUse, browsers, proactiveApps, mutedKinds, denyApps), consent, data delete, the off switch, `require_companion_on` in `deps.py`. |
| `registry.py` | M1 | The one tool registry. A fixed tuple of module names (`tools_look`, `tools_locate`, `tools_guide`, `tools_explain`, `tools_act`, `tools_brain`); each is imported if present (a missing module of exactly that name is skipped; any other import error is raised). Each module exposes `TOOLS: list[ToolSpec]` (name, JSON schema, handler, `target`: `"live"` or `"brain"`). `live.py` and `mcp_server.py` only read the registry. No milestone edits `registry.py` after M1. |
| `live.py`, `fake.py` | M5 | The Live session on `LiveInterpreter`, system prompt, lifecycle (D16), the scripted fake with tool calls. |
| `brain.py`, `mcp_server.py` | M6 | The hidden agent on the engine (D17, D19), preamble, the `polly-companion` stdio server (reads the registry, `target == "brain"`). |
| `native.py`, `native_routes.py` | M7 | `/companion/native`: request and answer matching (id, 5 s timeout), mic frames in, `NativeBridge` interface with a fake that enforces grants. Grant ledger (D18). |
| `context.py` | M8 | Context text format and caps, `look`, `tools_look.py`. |
| `locate.py`, `guide.py`, `tools_locate.py`, `tools_guide.py` | M9 | Vision call, `to_target`, shape and step guards, anchor resolution. |
| `computer.py`, `risk.py`, `tools_act.py` | M10 | The `act` tools, `risk()`, asks, the action log, limits. |
| `explain.py`, `tools_explain.py` | M11 | The builder, line guard, caps, retry in a new direction. |
| `suggest.py`, `adapters/*.py`, `suggest_routes.py` | M12 (core, mail, calendar), M13 (sheets, Slack adapters only) | Gate, rate limits, model call, to-dos. |

Routes (all `require_token` and, except settings, consent and data, `require_companion_on`): `GET/PUT /companion/settings`, `POST /companion/consent`, `DELETE /companion/data`, `WS /companion/live`, `WS /companion/native`, `GET /companion/todos`, `POST /companion/todos/{id}/done`, `GET/POST /companion-tools`. A refused WebSocket answers HTTP 403 at the handshake; an open one is closed with 1008.

New settings names, all added to `config.py` and `.env.example` by M1 for the whole plan: `POLLY_COMPANION_FAKE`, `POLLY_COMPANION_HARNESS`, `POLLY_COMPANION_IDLE_SECONDS`, `POLLY_COMPANION_EXPLAIN_MODEL`, `POLLY_COMPANION_LOCATE_MODEL`, `POLLY_COMPANION_SUGGEST_MODEL`.

### Live lifecycle

See D16. States of a conversation: `closed` (no session), `open` (session up, user holding or replying), `lingering` (idle timer running, 20 s). A brain run holds the session in `open`. Esc ends speech and cancels the brain run. The lifecycle is a pure state machine in `live.py` (tested with fake timers).

### Talk layer tools

| Tool | Does |
| --- | --- |
| `look(reason)` | Asks the app for one screenshot, sends it into the Live session as realtime input, then returns the frame. |
| `locate(description)` | Screenshot, then the vision call (D20). Returns targets `{x, y}` and the image frame. |
| `guide(steps)` | Shape list, see below. Returns at once; the page runs it with the voice. |
| `explain(topic, style?)` | Starts the explainer builder. Returns "building". |
| `act(task)` | Short form of `ask_brain` for "do this on my Mac". Non-blocking. |
| `ask_brain(task)` | Starts or continues the brain's session. Non-blocking; progress comes back as events; the final answer is read out. |

The talk layer never gets `click` or `type`. Only the brain does, through `polly-companion`, so every action is in an agent transcript with asks.

### Context

The app sends on key-down: `{app, bundleId, windowTitle, selection, elements[]}` as text, where each element is `eN role "label" value frame`, within the caps of Requirement 3.2 (enforced in `AXSnapshotCaps` and again in `context.py`). Ids `eN` are stable inside one snapshot; the service keeps the last two. The text goes to Live as a client message and to the brain's prompt inside `<untrusted_screen_text>`. A screenshot goes only on `look` or `locate`. A fresh snapshot is requested after each action. `AXManualAccessibility` is set on key-down for a Chromium or Electron app and reset 10 s after the conversation goes idle. The Gmail adapter reads the title and the selection and never walks the page.

### Guide

```
guide := { steps: [ { say: str, shapes: [ shape ] } ], mode: "show" | "walk" }
shape := { kind: pointer|arrow|box|circle|ring|underline|label|badge,
           at: Target, to?: Target, text?: str (<= 40), n?: int }
Target := { el: "e12" } | { x: 0..1000, y: 0..1000 }   // x first, share of the last look/locate image
```

`{x, y}` is relative to the image of the last `look` or `locate` and is mapped to display points with that image's frame, carried in the tool result (review 4). Limits: 8 steps, 6 shapes a step. The backend guard clamps numbers and drops unknown kinds. The page resolves `el` through `companion.anchors` (Swift sends current frames for the ids in the active guide at 10 Hz while one is shown). Sequencer: for each step, draw the shapes in order while the Live audio plays the `say` line; the next step starts when the line ends (`show`) or on the user's press of the target (`walk`, from `AXWatch` on that element, or "next" in voice; for `locate` targets, "next" or a click inside the box via the hit rect).

### Computer use

- Ops over `/companion/native`: `snapshot`, `click(el|x,y)`, `type(el?, text)`, `press(keys)`, `scroll(el, dy)`, `select(el, range)`, `open_app(name)`. Reply: `{ok, error?, snapshot?}`. An op in the `ask` class carries `askId`.
- AX first: `AXPress`, `AXSetAttributeValue` on a text field (paste fallback through the pasteboard, restored after), `CGEvent` for a point click and for keys. Secure fields and the deny list are refused in Swift whatever the backend says.
- `risk()` returns `allow`, `ask`, or `deny` from a table. Examples: a click on an element labelled Send, Post, Buy, Delete, Pay, Sign in: ask. `type` with a trailing newline in a chat or mail app: ask. Any shell or Terminal launch: ask. A secure field: deny. First action in an app for this session: ask. Table and fixture: `companion/risk.py` and `apps/macos/PollyTests/Fixtures/companion_risk.json`, mirrored by `RiskGuard` in the core.
- Asks and grants: D18. The test with the fake bridge: an `ask`-class op with no grant is refused.
- Limits: 60 actions, 10 minutes, stop on Esc. When the user is typing in the same app (`CGEventSource.secondsSinceLastEventType`, under 2 s), Polly stops and asks (Requirement 5.8).
- Undo: after a run, if the app's Edit menu has an enabled Undo item, the card offers "Undo", which presses it.
- **Latency.** Each step is a model turn on an ACP harness; several start with `npx -y ...@latest` (`harnesses.py`), so a cold first session can take tens of seconds. "Keep the brain ready" (setting, off by default) starts the session when the companion turns on. Targets, measured on a Mac in M10's check: first progress line under 3 s on a warm session; a step of the loop about 3 to 6 s; 60 actions in 10 minutes is the ceiling.
- Separate from Daytona computers (the office agents' own cloud machines).

### Explainer

JSON lines, one per line, streamed by the builder:

```
{"k":"scene","title":"F-35B lift","kind":"3d"|"2d","bg":"paper"}
{"k":"part","id":"p1","shape":"cylinder","m":"grey","pos":[0,0,0],"size":[0.4,1.2,0.4],"rot":[0,0,0],"step":1}
{"k":"label","part":"p1","text":"Lift fan","step":1}
{"k":"arrow","from":[0,1,0],"to":[0,2,0],"text":"air down","step":2}
{"k":"anim","type":"spin","part":"p1","axis":"y","speed":2,"step":1}
{"k":"anim","type":"flow","path":[[0,2,0],[0,0,0]],"count":12,"speed":1,"step":2}
{"k":"step","n":1,"say":"The lift fan pushes air down."}
{"k":"control","id":"c1","type":"slider","label":"Angle","min":0,"max":90,"bind":{"part":"p3","prop":"rot.x"}}
{"k":"chart","type":"bar","title":"Thrust","data":[["Fan",80],["Engine",120]],"step":3}
```

- Shapes: sphere, box, cylinder, capsule, cone, torus, tube (points), lathe (profile points), extrude (outline points and depth). `m` is a key from a fixed material list (greys, Lilac, Blue, Lime, Yellow, Ink). Unknown keys fall back to grey.
- `anim` types: `spin`, `move-along`, `pulse`, `flow` (Requirement 6.5). Each has a start step and runs in the render loop only while the card is open. The card uses `frameloop="always"` only while an animation, a control, a drag or a build is active, else `demand`.
- 2D kinds: `box`, `arrow`, `text`, plus `chart` (bar, line, pie), `icon` (fixed set), `table`, `timeline`, `flow` (nodes and edges, auto layout by the builder).
- `explain/builder.ts` parses each line, guards it, and adds the part to the scene the moment it arrives. A step reveals the parts tagged with it; the voice line for the step plays as it shows. Limits: 600 parts, 20 animations; positions and sizes clamped.
- Controls bind to `pos`, `rot`, `scale`, `visible` and `color` of a named part; a toggle shows or hides a group. No script.
- The Three.js `Canvas` mounts only while a card is open, DPR capped at 2.
- Builder: a streaming model call on the backend (`google-genai`, model `POLLY_COMPANION_EXPLAIN_MODEL`, low effort so the first part comes early), a system prompt with the schema and two examples, a repair step that drops a bad line and goes on. A second, optional pass sends a rendered image back for fixes; cut if first-part latency is poor.
- Rejected: model-written HTML in a Spaces-style frame. It would run code.
- Later (not now): "Keep as a space".

### Proactive

```
app focus / AX observer --> Adapter.facts() --> gate (local) --> model (text, no tools) --> suggestion --> card
```

- An adapter config in `companion/adapters/` (Python) names: match (bundle id, or browser host and title pattern, so a site is one file), triggers, which AX roles to read, kinds with prompt and output schema, chips. The Swift `Adapters/` readers extract only the facts the config names. They hold no policy. A generic reader takes roles and attributes from the config; an app that needs more gets a named reader.
- Swift observes `AXFocusedUIElementChanged`, `AXSelectedTextChanged`, `AXSelectedCellsChanged`, `AXTitleChanged` and app activation through `AXWatch`, only for the apps turned on. Facts go to `/companion/native` as `fact` events, debounced 1.5 s.
- Gate (Python, pure): is this fact new, is the kind on, is the rate limit open, is the user typing, is it a deny app, does sharing or recording look likely (the proxies of Requirement 7.7). Only then the model call with the focused text and the kind's prompt, which must answer `none` often.
- Cards: Requirement 7.5. Ignore twice in a row mutes the kind for a day. "Don't show these" mutes it for good. Both in `settings.json`.
- Apply uses the `type` op. It only fills the focused field and never sends, so it needs no ask; it still refuses secure fields and deny apps, and the card shows the full text first.

## Privacy and data

| Data | Where | Kept |
| --- | --- | --- |
| Voice audio | Mac app to backend to Gemini Live | Not stored |
| Screen text (AX) | App to backend to Gemini Live and the brain's provider | The companion transcript keeps only the user's words, Polly's words and step rows. The brain's prompt (with screen text) is in its agent transcript, tagged `companion` and removed by "Delete my companion data" |
| Screenshot | App to backend to Gemini Live, and to the Gemini API for `locate` | Memory only, dropped after the turn |
| Brain task and answer | Harness provider | Agent transcript (as for any agent), see above |
| Action log | `companion/actions.jsonl` | Action, label, app; for `type` only length and hash |
| Settings, transcripts, to-dos | `~/Library/Application Support/Polly/companion/` | Until "Delete my companion data" |
| Accepted to-dos | `companion/todos.json` (the one allowed file with model text drawn from the screen) | Only the text of a to-do the user accepted: at most 200 characters, at most 200 items, never the screen text or the mail. Removed by "Delete my companion data" or one item at a time |

The consent screen names the three kinds of model call (Requirement 9.1) and says the terms depend on the user's Google key and plan.

Off means off: the tap is removed, observers are removed, the mic is stopped, the panel is hidden, the Live session is closed, and every route refuses (handshake 403 or close 1008). Each is tested where it can be (backend, `HotkeyState`) and listed in the Mac check where not.

## Errors

- No Gemini key: the notch says "Add a Gemini key in Settings" and opens Settings on Enter.
- Harness missing: the talk layer still answers; `ask_brain` returns "no harness chosen".
- AX not granted: `guide` and `act` answer "I can't see the screen's controls yet" and offer the permission button.
- A native op times out (5 s): the tool returns an error to the model, which says so.
- Backend not ready or gone: the notch stays folded; the hotkey shows a short "Polly is starting" line.
- Secure Input on: one line, once (D4).

## Testing

- Python (`test_companion_*.py`, `POLLY_COMPANION_FAKE=1`, a conftest guard that fails on a real socket or `GEMINI_API_KEY`): settings and the off dependency on every route, the Live tool loop and lifecycle with the scripted session, the guide guard and anchor resolution, `to_target` on canned model output, `risk()` against the shared fixture, grants on the fake bridge, the hidden brain and the injected-text test through `fake_acp_agent.py`, the explainer line guard and builder with canned lines, the suggestion gate and rate limits.
- Web (vitest): the notch state reducer and hit-rect maths, shape guards, anchor resolution, sequencer timing with fake timers, part guards and scene builder (data, no GL), control and animation bindings, suggestion card actions.
- Mac: XCTest for `PollyCompanionCore`, plus the numbered Mac check per milestone in `tasks.md`. Any draw-call or frame-time number is a Mac number; on this host headless Chrome gives only a relative budget (the new scene must not exceed the count of the same scene without it).
- Commands that run on this host: `cd web && pnpm test && pnpm typecheck && pnpm exec vite build`, `cd backend && uv run pytest tests/test_companion_*.py && uv run ruff check .`. (`make` and `pnpm build`'s asset step are not used here.)

## Future: hand-off to the office

Not built. A `hand_off(task, files?)` tool for the talk layer; the Chief picks a new agent or an existing one; the companion session moves to that agent and the tablet shows it. Because the brain is an engine agent with `kind: "companion"` and a saved session id (D17), the work is clearing the flag plus a Chief tool. No milestone owns it.
