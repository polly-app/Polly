# Design: Notch companion

## Overview

The companion extends what exists: `apps/macos/Polly/Features/Companion/` (controller, overlay panel, permissions), the `overlay.html` web surface, the Chief's Gemini Live plumbing (`chief/voice.py`, `fake_live.py`), and the agent engine. New: a backend area `companion/`, Swift pieces for the hotkey, the notch, reading the screen and acting on it, and web pieces in `web/src/overlay/`.

```
Mac app (Swift)                              Backend sidecar (Python)                      Outside
 HotkeyMonitor  --ptt down/up-->  overlay.html (web, in NotchPanel)
 ContextReader  --AX + app----+        | mic PCM  /companion/live (WS)
 ScreenGrab     --image-------+--> NativeBridge (WS /companion/native) <--> CompanionService
 Guide anchors <--ops (snapshot, click, type...)--+                           |  LiveSession ---> Gemini Live
 AX actions    <--------------------------------+                           |  tools: look guide explain act ask_brain
                                                                              |  Brain (ACP agent, user's harness) ---> its provider
 overlay.html <-- guide / explain / suggest / state events over /companion/live
```

## Decisions

Each has a reason. None is open.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Part of Polly.app. Extend `Features/Companion/` and `overlay.html`. New backend area `companion/`. | One install, one permission set, one set of keys. The sidecar already runs harnesses, approvals and Gemini Live. |
| D2 | **One** full-screen transparent panel on the focused display, hosting `overlay.html`. It holds the notch shape, guides, cards and toasts. The panel passes clicks through except inside rectangles the page reports (`overlay.hitRects`); its `hitTest` returns nil elsewhere. | Guides must sit anywhere on screen and explainers must be clickable. Two windows would fight over the z-order and the notch. This is what `OverlayPanel` already is (`.statusBar` level, all Spaces, non-activating); it gains hit rects. |
| D3 | Own notch panel code, no DynamicNotchKit. | The shape is a drawn region of one web page (D2). The notch's width and height come from `NSScreen.safeAreaInsets` and `auxiliaryTopLeftArea` / `auxiliaryTopRightArea`. About 60 lines; no dependency. |
| D4 | Control + Fn via an `NSEvent` global `flagsChanged` monitor (plus a local one), with a `CGEventTap` (listen only) as the fallback if the monitor misses events. Needs Input Monitoring and Accessibility. | Fn is the `.function` flag. Both are Apple frameworks. A listen-only tap changes nothing the user types. |
| D5 | The microphone is captured by the web page (`getUserMedia`, as the office voice does), PCM 16 kHz to the backend. Swift only sends `ptt` down and up. | Reuses `hub/voice/pcm.ts` and `voiceClient.ts`, and the WKWebView mic grant that `WebSurface.swift` already gives to `polly://`. |
| D6 | The screen is read **AX first**. ScreenCaptureKit gives one still only on `look` or a thin tree. | D-Shift's finding: AX frames put an arrow on the right button; a vision guess is rough. It also sends less to the cloud. |
| D7 | Guides are a **shape list** (data), drawn by the page. No generated HTML. | Safe on the user's screen, easy to animate, easy to test. |
| D8 | Explainers are **JSON lines** of parts and steps, streamed into a Three.js scene in the overlay (`@react-three/fiber`). No SceneKit. | Three.js is already in the app and `web/` has the toolchain and tests. Data, not code, as D-Shift does. Controls are bindings, not scripts. |
| D9 | The talk layer calls tools; the **brain** is an ordinary ACP agent on the user's harness. | The owner's split. The engine already has sessions, approvals, transcripts and cancel. |
| D10 | Computer use is carried out by the **Mac app**, asked by the backend over `/companion/native`, using AX actions first and `CGEvent` second. | Only the app can touch the Mac. The backend stays the one place for policy, keys and the harness. |
| D11 | One risk function, `risk(action, context)`, as a table, written in Python (the authority) and mirrored in Swift (a guard that refuses anything the table forbids). A shared JSON fixture tests both. | The check must hold even if one side is wrong. A fixture keeps them equal. |
| D12 | Proactive help is per-app **adapters** (config in `companion/apps/`), a cheap local gate, then a text-only model call. | Matches Logical's shape (apps, triggers, chips) and keeps cost and data low. |
| D13 | Stand-ins: `POLLY_COMPANION_FAKE=1` and `POLLY_VOICE_FAKE=1`. | Repo rule: tests never need a key. |
| D14 | The companion's own surfaces follow the owner's look (dark notch, dithered parrot, sticker portraits, yellow guides). They are built from the existing tokens. See "Look". | The owner asked for it on 2026-11-24 for this feature. |

## Mac app (Swift)

New files in `Features/Companion/` (the existing four stay and are extended).

| File | Job |
| --- | --- |
| `Notch/NotchGeometry.swift` | Pure: from the screen's insets and aux areas, the notch rect, or the pill rect on a Mac without one. |
| `Notch/NotchPanel.swift` (replaces `OverlayPanel.swift`'s role) | The D2 panel. `hitTest` against reported rects. Follows the display of the focused window. |
| `Hotkey/HotkeyMonitor.swift`, `Hotkey/HotkeyState.swift` | Monitor plus a pure state machine: modifier flags in, `down`, `up`, `cancel` out (250 ms hold, Control + Fn only, exactly those two). |
| `CompanionController.swift` | Owns the panel, the monitor, the bridge and the features. |
| `CompanionFeatures.swift` | The list of feature handlers. One line each. |
| `CompanionSettings.swift`, `CompanionView.swift` | Switches, first-run permissions and consent, the menu bar item. |
| `Context/ContextReader.swift`, `AXSnapshot.swift`, `ScreenGrab.swift` | Frontmost app, AX tree with frames and ids, `look` image. |
| `Context/NativeBridge.swift` | WebSocket to `/companion/native`. Receives ops, answers with results. |
| `Guide/GuideAnchors.swift` | AX id to current frame, global to display points, follow a moved window. |
| `Act/AXActions.swift`, `EventSynth.swift`, `RiskGuard.swift`, `ActionLog.swift` | Computer use. |
| `Proactive/ProactiveMonitor.swift`, `Adapters/*.swift` | AX observers and per-app fact readers. |

### Permissions

`Permissions.swift` gains Input Monitoring and Microphone checks beside the two it has. Info.plist already holds the microphone and camera strings (office voice); the build checks `NSMicrophoneUsageDescription` and adds nothing else. The first-run screen shows four rows with a button each; the companion degrades as Requirement 1.7 says. The app stays unsandboxed (tech rule 4).

### Hotkey details

- `flagsChanged` with `.control` and `.function` set, and none of `.shift .option .command`. Arrow and F-keys also set `.function`; a key-down while held cancels the turn (the user is typing, not talking).
- The Globe key on laptops can open the emoji picker or dictation on a Fn tap. The Settings row tells the user to set "Press 🌐 key to" to "Do nothing" if it gets in the way. It is a note, not a hack.
- Hands-free (three taps of Control) is a setting, off. It ships with the same state machine in a second mode. It is cut if it slips (see tasks).

## The notch surface (web)

`web/src/overlay/` grows folders; `main.tsx` stays the entry.

| Folder | Job |
| --- | --- |
| `notch/` | The shape (CSS clip and spring), states Idle, Listening, Thinking, Speaking, Looking, the panel for steps and replies, hit rects, the parrot sprite and the dither bar. |
| `live/` | Talk client: audio in and out over `/companion/live`, events, caption line. Reuses `hub/voice/pcm.ts`. |
| `guide/` | Shape guards, anchor resolution, sequencer, the SVG drawing, the pointer. |
| `act/` | Step rows, the Allow / Deny card. |
| `explain/` | Part guards, the streaming scene builder, the Three.js card, controls. |
| `suggest/` | Toast and inline card, Apply / Copy / Ignore / Don't show. |
| `features.ts` | Registry: each folder registers its message types and its component. |
| `demo/` | A scripted turn for a browser with no backend. |

The bridge messages (Swift to web, `window.polly.receive`): `companion.ptt {down|up|cancel}`, `companion.display {frame, notch}`, `companion.anchors {id: frame}`. Web to Swift (`messageHandlers.polly`): `overlay.hitRects`, `companion.setOpen`, `companion.permission`. Everything about the turn (audio, events) goes page to backend directly, as the office does (the page learns the address with `office.backendRequest`).

### Look

The 2D UI rules in `design.md` (steering) stay for the app. For the companion's own surfaces the owner asked for the sticker-portrait and dithered-pixel feel, so these rules apply to this feature only:

- **Surfaces.** Notch and panels are `#000` at the top edge so the shape melts into the notch, shading to Ink `#1a1446` at 94% for panels. Text white, system font via `--pf-font`, 13 to 14 px, 600 for titles. Radii 14 to 16 px (floating panels). One filled button per card, purple `#5b4bff`; others quiet.
- **Dither.** Used on: the parrot sprite, the voice-level bar, the notch's grow and fold (a 4x4 Bayer dissolve of the edge), and empty-state art. Never on text or on guide strokes. One shared helper (`overlay/notch/dither.ts`, canvas, integer scale, no smoothing).
- **Sticker portraits.** `hub/Face.tsx` for agents (a brain run shows its agent's face). Polly herself is the parrot sprite, white sticker edge, as the design doc already says: "Polly the companion stays a parrot".
- **Guides.** Strokes in Yellow `#ffd23f`, 3 px, round caps, a 1.5 px Ink halo so they read on light and dark. Chips: yellow fill, Ink text, 12 px 600, radius 8. The `ring` pulses by opacity and scale of a dashed circle (no dot). The pointer is an arrow with a white sticker edge.
- **Explainer cards.** White card on a Lilac `#cfc6ff` wash at 12% (this reads as the cream paper of the references without a new brand hex), a soft short shadow, Ink labels, Blue `#5aa2ff` and Lime `#d8ff3a` for part fills in sparing amounts, matte grey 3D with coloured labelled parts.
- **Tokens.** CSS in `overlay.css` defines `--cp-*` only as aliases of `--polly-*` and `--pf-*` (for example `--cp-guide: var(--polly-yellow)`). TS uses `brand` from `brand.ts`. Swift uses `Brand`. No hex outside the three token files.
- **No pink, no status dots, no pulsing dots, no gradients on text, no glows.** State is a word. The one place the 2D rule is bent is the dithered portrait and bar; they are art, not status.
- **Reduced motion:** fade only. Halloween: nothing special; the surface does not read the theme.

## Backend: `companion/`

Per the area conventions: `routes.py`, `service.py`, `store.py`, `models.py`, `wiring.py`, `tools.py`, `mcp_server.py`. Plus:

| File | Job |
| --- | --- |
| `models.py` | `CompanionSettings` (enabled, consentVersion, handsFree, harness, computerUse, proactiveApps, mutedKinds, denyApps), `Turn`, `Context`, `ElementRef`, events. |
| `store.py` | `companion/settings.json`, `transcripts/`, `actions.jsonl`, `todos.json`, `deny.json` under the data dir. Atomic writes. "Delete data" removes the folder. |
| `service.py` | Turn state, off switch, context cache (last snapshot, ids), event publishing. |
| `live.py` | Companion's Live session: `system_instruction`, tool declarations, an `Interpreter` subclass or config over `chief/voice.py`'s one. The Chief code gets no edits: it is imported. If something must be shared, it is lifted by M2 into `chief/` with the Chief's tests still passing (see tasks). |
| `brain.py` | Starts and continues the companion's agent on the chosen harness through the engine (`agents/`), hidden from staff, with the `polly-companion` tool server and a preamble. |
| `native.py` | `/companion/native`: request and answer matching (id, timeout), `NativeBridge` interface with a fake. |
| `guide.py` | Shape and step guards (clamp or reject), anchor resolution against the last snapshot, the `guide` tool. |
| `computer.py` | The `act` tools, `risk()`, approvals, the action log, limits. |
| `explain.py` | The builder: a streaming model call that writes JSON lines, the line guard, caps, retry in a new direction. |
| `suggest.py`, `apps/*.py` | Adapters, gate, rate limits, the text-only model call. |
| `fake.py` | Stand-ins for D13. |
| `mcp_server.py` | `polly-companion`: stdio tools for the brain that call back over HTTP. The session's id comes from the environment. |

Routes (all `require_token`): `GET/PUT /companion/settings`, `POST /companion/consent`, `DELETE /companion/data`, `WS /companion/live`, `WS /companion/native`, `GET /companion/todos`, `POST /companion/todos/{id}/done`, `GET/POST /companion-tools` (the brain's tool server). When the companion is off, all but settings answer `403 companion-off`.

### Talk layer tools

| Tool | Does |
| --- | --- |
| `look(reason)` | Asks the app for one screenshot and sends it into the Live session. |
| `guide(steps)` | Shape list, see below. Returns at once; the page runs it with the voice. |
| `explain(topic, style?)` | Starts the explainer builder. Returns "building". |
| `act(task)` | Short form of `ask_brain` for "do this on my Mac". |
| `ask_brain(task)` | Starts or continues the brain's session. Progress comes back as events; the final answer is read out. |

The talk layer never gets `click` or `type` itself. Only the brain does, through `polly-companion`, so every action is in an agent transcript with approvals.

### Context

The app sends on `ptt down`: `{app, bundleId, windowTitle, selection, elements[]}` as text, where each element is `eN role "label" value frame`. Ids `eN` are stable inside one snapshot; the service keeps the last two. The text goes to Live as a client message and to the brain's preamble. A screenshot goes only on `look`. A fresh snapshot is requested after each action (`snapshot` op).

### Guide

```
guide := { steps: [ { say: str, shapes: [ shape ] } ], mode: "show" | "walk" }
shape := { kind: pointer|arrow|box|circle|ring|underline|label|badge,
           at: Target, to?: Target, text?: str (<= 40), n?: int }
Target := { el: "e12" } | { x: 0..1000, y: 0..1000 }   // x and y: share of the screenshot
```

Limits: 8 steps, 6 shapes a step. The backend guard clamps numbers and drops unknown kinds. The page resolves `el` through `companion.anchors` (Swift sends current frames for the ids in the active guide at 10 Hz while one is shown, and only then). Global top-left coordinates become display points in `GuideAnchors`. Sequencer: for each step, draw the shapes in order while the Live audio plays the `say` line; the next step starts when the line ends (mode `show`) or on the user's press of the target (mode `walk`, from an AX focus or press observer on that element).

### Computer use

- Ops over `/companion/native`: `snapshot`, `click(el|x,y)`, `type(el?, text)`, `press(keys)`, `scroll(el, dy)`, `select(el, range)`, `open_app(name)`. Reply: `{ok, error?, snapshot?}`.
- AX first: `AXPress`, `AXSetAttributeValue` on a text field (paste fallback through the pasteboard, restored after), `CGEvent` for a point click and for keys. Secure fields and the deny list are refused in Swift whatever the backend says.
- `risk()` returns `allow`, `ask`, or `deny` from a table. Examples: a click on an element labelled Send, Post, Buy, Delete, Pay, Sign in: ask. `type` with a trailing newline in a chat or mail app: ask. Any shell or app launch of a Terminal: ask. A secure field: deny. First action in an app for this session: ask. Table and fixtures: `companion/risk.py`, `backend/tests/fixtures/companion_risk.json`, mirrored by `RiskGuard.swift` and run against the same fixture in XCTest.
- An ask becomes an ACP permission request in the engine, so it appears in the notch card and in the tablet's Needs you through the existing approvals route.
- Limits: 60 actions, 10 minutes, stop on Esc. The user-typing check uses the time of the last key or mouse event (`CGEventSource.secondsSinceLastEventType`).
- This is separate from Daytona computers (the office agents' own cloud machines).

### Explainer

JSON lines, one per line, streamed by the builder:

```
{"k":"scene","title":"F-35B lift","kind":"3d"|"2d","bg":"paper"}
{"k":"part","id":"p1","shape":"cylinder","m":"grey","pos":[0,0,0],"size":[0.4,1.2,0.4],"rot":[0,0,0],"step":1}
{"k":"label","part":"p1","text":"Lift fan","step":1}
{"k":"arrow","from":[0,1,0],"to":[0,2,0],"text":"air down","step":2}
{"k":"step","n":1,"say":"The lift fan pushes air down."}
{"k":"control","id":"c1","type":"slider","label":"Angle","min":0,"max":90,"bind":{"part":"p3","prop":"rot.x"}}
```

- Shapes: sphere, box, cylinder, capsule, cone, torus, tube (points), lathe (profile points), extrude (outline points + depth). `m` is a key from a fixed material list (greys, Lilac, Blue, Lime, Yellow, Ink). Unknown keys fall back to grey.
- `explain/builder.ts` parses each line, guards it, and adds the part to a Three.js scene the moment it arrives. A step reveals the parts tagged with it; the voice line for the step plays as it shows. Part limit 600; positions and sizes clamped.
- Controls bind to `pos`, `rot`, `scale`, `visible` and `color` of a named part; a toggle shows or hides a group. That is all the interactivity; no script.
- The 2D kind uses the same lines with `box`, `arrow`, `text` parts on a plane and an orthographic camera.
- The Three.js `Canvas` mounts only while a card is open, DPR capped at 2, `frameloop="demand"` unless a control, a drag or a build is active (perf rule 13).
- Builder: a streaming model call on the backend (`google-genai`, model from `POLLY_COMPANION_EXPLAIN_MODEL`, low effort so the first part comes early), a system prompt with the schema and two examples, a repair step that drops a bad line and goes on. A second, optional pass sends a rendered image back for fixes; it is cut if first-part latency is poor.
- Rejected: model-written HTML in a Spaces-style frame. It would run code; the data route can do all of the above.
- Later (not now): "Keep as a space", which would write the card into the office's spaces.

### Proactive

```
app focus / AX observer --> Adapter.facts() --> gate (local) --> model (text) --> suggestion --> card
```

- An adapter file in `companion/apps/` (Python, config) names: match (bundle id, or browser host and a title pattern), triggers, which AX roles to read, kinds with prompt and output schema, chips. The Swift `Adapters/` readers only extract facts the config names; they hold no policy.
- Swift observes `AXFocusedUIElementChanged`, `AXSelectedTextChanged`, `AXSelectedCellsChanged`, `AXTitleChanged` and app activation, only for the apps turned on. Facts go to `/companion/native` as `fact` events, debounced 1.5 s.
- Gate (Python, pure): is this fact new, is the kind on, is the rate limit open, is the user typing, is it a deny app. Only then the model call with the focused text and the kind's prompt, which must answer `none` often.
- Suggestion cards: Requirement 7.5. Ignore twice in a row mutes the kind for a day. "Don't show these" mutes it for good. Both in `settings.json`.
- Apply uses the `type` op from computer use. It only fills the focused field and never sends, so it needs no ask; it still refuses secure fields and deny apps.

## Privacy and data

| Data | Where | Kept |
| --- | --- | --- |
| Voice audio | Page to backend to Gemini Live | Not stored |
| Screen text (AX) | App to backend to Gemini Live and the brain's provider | Turn text only, in the transcript |
| Screenshot | App to backend to Gemini Live | Memory only, dropped after the turn |
| Brain task and answer | Harness provider | Agent transcript (as for any agent) |
| Settings, transcripts, action log, to-dos | `~/Library/Application Support/Polly/companion/` | Until "Delete my companion data" |

Off means off: the monitor is removed, observers are removed, the panel is hidden, the Live session is closed, and the routes answer 403. Each of these is tested where it can be (backend 403, state machine) and listed for a Mac check where not.

## Errors

- No Gemini key: the notch says "Add a Gemini key in Settings" and opens Settings on Enter.
- Harness missing: the talk layer still answers; `ask_brain` returns "no harness chosen".
- AX not granted: `guide` and `act` answer "I can't see the screen's controls yet" and offer the permission button.
- A native op times out (5 s): the tool returns an error to the model, which says so.
- Backend not ready or gone: the notch stays folded; the hotkey does nothing visible but a short "Polly is starting" line.

## Testing

- Python: `test_companion_*.py` with `POLLY_COMPANION_FAKE=1`: settings and 403 when off, the Live tool loop with a scripted session, the guide guard and anchor resolution, `risk()` against the shared fixture, the brain through `fake_acp_agent.py`, the explainer line guard and builder with canned lines, the suggestion gate and rate limits.
- Web (vitest): hotkey-independent notch state reducer, shape guards, anchor resolution, sequencer timing with fake timers, part guards and scene builder (headless, no GL), control bindings, suggestion gate display.
- Mac (listed per milestone): Swift build, XCTest for the pure types (`HotkeyState`, `NotchGeometry`, `RiskGuard`) once M1 adds a test target to `project.yml`, and by-hand checks of permissions, notch fit and real apps.

## Future: hand-off to the office

Not built. A `hand_off(task, files?)` tool for the talk layer; the Chief picks a new agent or an existing one; the companion session moves to that agent and the tablet shows it. Because the brain is already an engine agent, the work is a re-parent plus a Chief tool. No milestone owns it.
