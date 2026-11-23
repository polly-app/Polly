# Notch companion: three references (HeyClicky, Logical, D-Shift)

Read after `videos.md`, which already covers the owner's four videos. This file adds what the sites and the repo show. Nothing here repeats the video notes except where a site confirms them.

Scratch media sits outside the repo (`%TEMP%\ref`, not committed). Frames were made with the ffmpeg from `imageio-ffmpeg`.

Tags: **[G]** guess. **[S]** seen on the site, in a frame or in code.

---

## 1. HeyClicky (https://www.heyclicky.com/)

### Summary

"An AI buddy that lives on your computer." Mac (Sonoma 14.2+) and Windows 10/11. You press a hotkey, it sees your screen, you talk, it answers by voice and draws on your screen. A second mode, "heyclicky agent", does tasks for you. Made by Farza (buildspace) under Humansongs, Inc. The page claims 80,000+ users. [S]

### Features, one by one

- **Point at the click.** "Points to exactly where to click." Free tier. [S]
- **Voice answers about your screen.** Free tier. [S]
- **Drawings.** "Draws right on your screen to point the way." Arrows, boxes, labels, shapes. Free gets "a few drawings and agents a day". [S]
- **Walkthroughs "all the way to done".** Pro tier: multi-step guidance until the task is finished. [S]
- **Agents.** "Agents that research, write and build." Pro. Max adds "lots of agent jobs at once", "routines" and "drives your computer all day" (computer use). [S]
- **Apps.** Free connects up to 2 apps. Pro "100+ apps and unlimited dictation". Dictation is a feature. [S]
- **Works with anything on screen.** FAQ: "no plugins or integrations needed". It reads pixels, not app APIs. [S]
- **Talk vs agents.** Talk is conversation. Agents do tasks. Both draw from one usage pool. Agents use more. [S]
- **Usage warning.** It warns before you run out. Free resets at midnight. Pro can pay $10 to reset or move to Max. [S]
- **Hotkey only.** FAQ: it sees the screen only when you press the hotkey. Screenshots are never stored. It keeps "basic text summaries" for context. Delete-account removes all data. [S]
- **Always-on mode** (from `videos.md`): Control pressed three times.

### Pricing and what it hints

| Plan | Price | Limits |
| --- | --- | --- |
| Free | $0 | Limited daily usage, a few drawings and agents a day, 2 apps |
| Pro | $20/mo ($16 billed yearly) | 50x free, drawings on demand, walkthroughs, agents |
| Max | $100/mo ($80 yearly) | 250x free, lots of parallel agents, routines, computer use |

Student offer: 50% off the first month of Pro.

Hints: usage is metered in one pool, so the model calls are costly (a vision model per question, plus drawing). Drawings are rationed on free, so a drawing is a separate and heavier call. "Lots of agent jobs at once" means agents run on their servers or as parallel local processes. [G]

### UI and visual style [S]

- The notch is a live status bar. In the `heyclicky-draw.mp4` frames the top bar changes text: **"Listening"**, then **"Thinking deeper"**, then **"Speaking"**. Black pill, tiny white text, at the top right of the menu bar area, next to the notch. [S]
- A tiny arrow cursor (the companion) sits on the user's screen and flies to targets. In frames it is small, with a blue tint on the cursor trail. [S]
- Drawings in the founder's whiteboard film are white hand-drawn chalk lines on a dark board. That is marketing art. In the product demos (from `videos.md`) strokes are amber with yellow chips. The landing page itself uses a loose, hand-made, "scrapbook" look: a fake Mac menu bar, a Control Center, GIFs, tweets, a footer wordmark. [S]
- Captions on the demo films are white bold sans, bottom centre. [S]
- Tone: lowercase copy, jokes, big social proof (tweets from Greg Brockman, Lenny Rachitsky). One of the quotes mentions "GPT Realtime 2", which hints the voice layer may use OpenAI Realtime. [S, a guess about their stack]

### Technical approach (visible or inferred)

- The on-screen drawing film says the system can "return coordinates of drawings" (spoken in `heyclicky-draw.mp4`, caption: "to return coordinates of drawings"). So the model outputs shapes with screen coordinates, and a transparent overlay draws them. Polygons, arrows and curved lines are named. [S]
- The model gets a screenshot only when the hotkey is pressed. [S, from FAQ]
- Streaming: the user hears "This little square is the right angle" as the box is drawn, one stroke per phrase. [S]
- Windows and Mac share an account, so the voice and model run on their servers, with a thin native client. [G]
- Free and paid tiers meter one pool, so a server proxy counts usage. [G]
- Coordinates come from the model looking at a screenshot. A frame in the film shows a small red label chip at a point, so the targeting is rough and the overlay adds labels. [G]

### Media URLs looked at

Landing page: https://www.heyclicky.com/ . Media found in the HTML (all under https://www.heyclicky.com/assets/):

- `heyclicky-draw.mp4` (2:20, the drawing film; frames viewed)
- `it-draws-too-omg.mp4` (founder draws on glass; frames viewed)
- `nohandstricklol.mp4`, `daddyshome.mp4` (downloaded, contact sheets made; short demos)
- `usecase.mov`, `hello.mov`, `hello-v3-preview.mp4`, `arches.mp4`, `faq-office.mp4`, `h-bw.mp4`, `fb-thumb.mp4` (listed only)
- posters: `hero-heyclicky-draw-poster.webp`, `hero-usecase-poster.webp`, `hero-it-draws-too-omg-poster.webp`, `hero-nohandstricklol-poster.webp`, `hero-daddyshome-poster.webp`, `hero-hello-v3-poster.webp`
- UI bits: `nav-control-center.png`, `nav-wifi.svg`, `nav-bluetooth.svg`, `btn-apple.svg`, `btn-windows-color.svg`, `footer-wordmark.webp`
- https://www.heyclicky.com/opengraph-image.jpg

I looked at frames of four videos. I did not view every poster or the `.mov` files.

---

## 2. Logical (https://logical.io/)

### Summary

"The First Proactive AI Assistant." A Mac app (macOS 14+, Apple Silicon only, beta, Windows "coming soon") that finds to-dos and offers help without being asked. Works in email, chats and threads, with "no integrations required". Private by design, runs on your Mac. [S] A newer product, **Nutmeg** (meeting notes that understand what was shown, "no bots"), is on the same site, with early access. The site also has a research page ("Logical Research develops the primitives beneath a proactive, ambient AI assistant": on-device inference, intent from context, memory that compounds). [S]

### Features, one by one

- **To-do detection.** New email arrives, a toast says "To-Do Detected" with Accept and Ignore. [S, `videos.md` and film]
- **Context chips** under the pill change by app: Gmail gets "Summarize Thread", "Draft Reply", "Refine Reply", "Check Availability". Excel gets "Analyze Selected", "Describe and Improve". [S]
- **Quick action on highlighted text.** The feature list says "Logical quick action on highlighted text" and "even proactive!". [S, from the site's feature cards]
- **Draft and apply.** "Apply suggestion" types the text into Gmail. "Ignore" dismisses. "Don't show email hints" turns the hints off for that kind. [S]
- **Calendar tasks.** "Find open 1 hour slot" returns options with "Schedule" buttons. [S]
- **Excel formulas.** Proposes a formula for a selected cell. [S]
- **Search past conversations** in plain language. [S]
- **Meetings** distilled into summaries, key moments, action items, no bots. [S]
- **Memory that compounds** (research page claim). [S, claim only]
- **Agent.** The changelog mentions an agent experience, "clearer progress updates", "safer controls around more powerful actions", "approval over sensitive operations". [S]

### Proactive suggestions: the details you asked about

| Question | What I found |
| --- | --- |
| Trigger | A new item appears in a supported app (a new email, a thread). The film shows the toast right after a mail arrives. Also the cursor moving into a field or selection changes the chips. [S for email, G for the rest] |
| Their own caveat | FAQ: "meant to be a proactive agent, but it is not perfect and cannot guess your intent all the time." Manual prompts do the complex work. [S] |
| Card look | Two shapes. (1) A **toast**, top right: a small dark card, one line of text, a green "Accept" and a grey "Ignore". (2) An **inline panel** hanging from the pill: dark, rounded, a short title, the draft, buttons "Apply suggestion" and "Ignore". [S] |
| Where it sits | The pill is top centre of the screen, over the browser's tab and address bar area, not in the notch. The suggestion panel drops below it. Toasts go top right. [S] |
| Accept / dismiss | Click a button. Accept does the thing (adds to-do, types the reply). Ignore dismisses. A "don't show these hints" option exists per type. No keyboard shortcut was visible. [S] |
| Apps | Seen: Gmail (Chrome), Excel, Google Calendar, a Chrome new tab. Claims "emails, chats, and threads". No list of supported apps on the page. [S] |
| Privacy | "End-to-end privacy, zero data collection, local-first processing." The legal text then says content is sent to third-party AI partners for analysis. The two claims are in tension. [S] The page says you decide "when to activate the application and what content to process." [S] |
| How it sees | No integrations. So it reads the screen, probably through Accessibility and screenshots, with local text detection to find to-dos. [G] |

### UI and visual style [S]

- Black rounded pill, ~380 px wide in the film, with: logo, a yellow context tag ("URGEN...", "Q4 Pipe..."), a field ("How can I help?"), a mic, a few round icons. Tag colour is yellow, text dark.
- Panels are near-black with white text and a red-tinted accent on the Excel panel header. User message is a blue bubble. Yellow send button.
- Marketing site is light, white with purple accents and big type ("Your **mind** understood"). Fonts: Inter, DM Sans, Outfit.

### Technical approach (visible or inferred)

- The site is a React single page (Vite). Analytics: PostHog and Google Ads tags. Downloads are `.dmg` with a SHA-256 shown. [S]
- The privacy/terms text names "AI partners", so cloud models do the thinking. A local model likely does cheap filtering. [G]
- A research page about on-device inference suggests they run small local models for detection. [G]

### Media URLs looked at

- Hero film: https://d7ip5vmw0ldi4.cloudfront.net/web/hero-1080p.mp4 (downloaded, 12 frames viewed)
- https://storage.googleapis.com/ignotus-web-hosting/logical-splash.png (listed in meta, not opened)
- https://storage.googleapis.com/ignotus-web-hosting/logical_black.svg
- The page is rendered by JavaScript (`/assets/index-DScgNQGF.js`). The feature screenshots (`/big-3.png`, `/big-4.png`) are named in the code. I did not open them.

---

## 3. D-Shift (https://github.com/Kylejeong2/d-shift)

### Summary

A macOS sidebar assistant. Double-tap Shift, ask, and Claude answers with what is on your screen plus local memory. Swift 5.9, SwiftPM, no third-party dependencies, macOS 14+. MIT licence (Kyle Jeong, 2026). Early (v0.x). [S]

### Features

- **Screen via the Accessibility tree**, not screenshots. Screenshots are the last resort: one per question, downscaled to 1568 px. [S]
- **Local memory** as markdown files (`me.md`, `notes.md`, `people/`, `projects/`, daily JSONL history). Searched with a read-only `rg`/`grep` policy. [S]
- **`draw_on_screen`** tool: draws circles, arrows, callouts, numbered steps, charts on the user's screen. [S]
- **`show_3d_model`** tool: floating interactive 3D model. [S]
- **`make_diagram`**: Mermaid to an image inside the chat. [S]
- **`use_computer`**: hands a task to Codex (computer-use) in the background, always asks first. [S]
- Tabs, token and cost stats, queue and interrupt. (The owner does not want this sidebar chat UI.) [S]

### How it draws on screen (`OverlayTool.swift`) [S]

1. Read the focused window's Accessibility tree **with the frame of every element** (`[x,y wxh]`).
2. Send a text description plus those frames to a fast model.
3. The model writes an **HTML fragment** (no body, no fences). It points at elements by their frames.
4. The fragment renders in a transparent `WKWebView` over the display. It re-renders at about 12 fps while streaming, so the drawing "appears live". [S]
5. A new drawing replaces the old one. It stays until Esc or an app switch. Cards can be dragged. Standalone drawings (not about the screen) skip the AX read and centre on the display.

Why it matters: **exact coordinates come from the AX tree, not from a vision guess.** That is the biggest difference from HeyClicky's likely approach. It fails for canvases, games and Electron apps without an AX tree. D-Shift sets `AXManualAccessibility` on the app so Chrome and Electron expose a full tree. [S]

### How it builds 3D (`ModelTool.swift`) [S]

- A model streams **JSON Lines**, one part per line. Each line is added to a native **SceneKit** scene the moment it finishes, so the model assembles in front of the user. No generated code runs. Parts are only data.
- Shapes: `sphere`, `box`, `cylinder`, `capsule`, `cone`, `torus`, `tube` (a curve through up to 200 points), `lathe` (a profile turned round), `extrude` (a 2D outline pushed out). A material key `"m"` picks a named material. Rotation, `from`/`to` for rods.
- Limits: 32,000 output tokens, 3,000 parts, max 2 calls per question. Effort `low` by default (higher effort delays the first part).
- A second "polish" pass can render the first build to an image and send it back to the model to fix and enrich it. [S]
- Latency is logged as "first part after Xs, done after Ys". The repo gives no numbers. [S for logging, no figure]
- A rebuild asks for a clearly different direction (cutaway, exploded view, x-ray) and sees the last four builds. [S]
- Interaction: drag, two-finger rotate or Option-drag, pinch to zoom, Esc to close. [S]
- Model names in the code are made-up or future names (for example "GPT-6.1 Sol Ultrafast", `claude-opus-5-5`). Treat the model choice as a config detail. [S]

Reusable for explainers: the **JSON-lines part schema**, streaming parts into a scene, the rule "data, not code", the two-pass polish. Polly's web office already has Three.js, so the same schema could drive Three.js primitives (spheres, boxes, `LatheGeometry`, `ExtrudeGeometry`, `TubeGeometry`). SceneKit is not needed. [G]

### Other pieces worth knowing [S]

- **Panel**: borderless `NSPanel`, `.nonactivatingPanel`, `.floating`, `.canJoinAllSpaces` and `.fullScreenAuxiliary`, so it does not steal focus and shows over fullscreen apps. Hidden from the model's own screenshots.
- **Hotkey**: `NSEvent` global and local monitors for `flagsChanged`. Double-Shift = two taps under 250 ms each, within 400 ms. A second class, `ModifierChordMonitor`, does Control+Shift. This needs the Accessibility permission. (Hold Control+Fn would use the same `flagsChanged` path, with the `.function` flag. [G])
- **Streaming text** revealed on a 60 Hz clock, `max(1, backlog/8)` characters a frame.
- **Computer use** command: `codex exec --json --ephemeral --sandbox read-only -C <dir> "<task>"`, progress parsed from the JSON event stream, 10 minute timeout, 3 per question, always asks. This is the same pattern as Polly's ACP agents.
- **Autocomplete roadmap** (tabled): `CGEventTap`, ghost text at `kAXBoundsForRangeParameterizedAttribute`, local MLX model, OCR via Vision only when the AX tree is thin, secure-input and IME checks. A good checklist for proactive typing help.
- Tests exist (shell policy, memory paths, stream parsing). CI and a release workflow exist. Builds are ad-hoc signed, not notarised.

---

## Open-source pieces that fit

Licences below are from my memory of each repo. **Check the licence file before use.**

| Piece | Use | Licence |
| --- | --- | --- |
| DynamicNotchKit (MrKai77) | Notch and floating "pill" windows that grow from the notch, with a fallback on Macs with no notch | MIT |
| NotchDrop (Lakr233) | Reference for a notch app: window over the notch, hover open, animation | MIT |
| D-Shift (Kylejeong2) | Reference for AX snapshot, overlay via `WKWebView`, SceneKit JSON-lines build, Codex bridge | MIT (seen in the repo) |
| ScreenCaptureKit (Apple) | Capture a window or display, exclude our own windows | Apple framework |
| Accessibility API (`AXUIElement`, `AXObserver`) | Read the tree and element frames, find click targets, type text | Apple framework |
| `CGEventTap` or `NSEvent` global monitor | See Control+Fn. The Fn key is a modifier flag (`maskSecondaryFn`), so hold-to-talk is a `flagsChanged` handler. Needs Accessibility or Input Monitoring. On some Macs Fn is also the Globe key (emoji or dictation), which the user may need to turn off in Keyboard settings. [G] | Apple frameworks |
| KeyboardShortcuts (sindresorhus) | User-chosen hotkeys. It cannot bind Fn alone, so not enough for this | MIT |
| Apple Vision `VNRecognizeTextRequest` | OCR when AX is thin | Apple framework |
| Three.js, `@react-three/fiber` | Already in Polly: explainers in the overlay surface | MIT |
| Mermaid | Diagrams in a web view | MIT |

---

## What to take for Polly

### Notch
- Take HeyClicky's **state text in the notch**: "Listening", "Thinking", "Speaking". It tells the user what is happening with no panel. (HeyClicky)
- Grow a black shape out of the notch with DynamicNotchKit or the NotchDrop approach, and fall back to a top-centre pill on Macs with no notch. Logical already shows that the pill works in the top centre. (Logical, OSS)
- A context tag in the pill (app name) and 2 to 4 chips that change per app. (Logical)
- Use a non-activating, floating, all-Spaces panel so the app the user asks about stays frontmost. (D-Shift)

### Voice
- Hold Control+Fn to talk, with hotkey code on `flagsChanged`. Add a three-tap Control for always-on as a setting. (HeyClicky, D-Shift)
- Meter by plan only if Polly ever sells hosted voice. Polly uses the user's own Gemini key, so it needs no meter. (HeyClicky pricing)
- Speak while drawing: one stroke per phrase. (HeyClicky)

### Guide drawing
- **Get coordinates from the Accessibility tree first** (element frames), then fall back to a screenshot and a vision guess for canvases, games and thin trees. This is D-Shift's edge, and it makes arrows land on the right button. (D-Shift)
- Ask the model for a **small shape list with coordinates** (arrow, box, circle, label, number) and draw it in a transparent click-through overlay (Polly already has `overlay.html`). Prefer a shape list over free HTML: it is safer and easier to animate. (HeyClicky, D-Shift; the HTML route is D-Shift's)
- Stream shapes as they arrive, redraw at about 12 fps. (D-Shift)
- A small cursor that flies to the target. (HeyClicky)
- Esc clears. A new drawing replaces the old one. Switching apps clears it. (D-Shift)

### Computer use
- Hand the task to the user's harness (Claude Code, Codex, Kiro) through ACP, as Polly does. Show live steps, ask before the final action, add a stop button, a time limit and a per-question cap. (D-Shift `use_computer`, Logical "Apply suggestion")
- Give the agent a "walkthrough all the way to done" mode: step 1, wait for the user's click, step 2. (HeyClicky Pro)

### Explainers
- Use D-Shift's **JSON-lines 3D parts** schema, streamed into a Three.js scene so the object builds in front of the user. Data only, no generated code. Cap parts and tokens. (D-Shift)
- Offer a "different direction" on retry (cutaway, exploded, x-ray). (D-Shift)
- Use Mermaid or Three.js cards for diagrams. Cards are draggable and close with Esc. (D-Shift, `videos.md` v4)

### Proactive
- Triggers: a new item in a known app (new email, new thread), a selection, an app switch. Keep to a short list of apps at first (mail, browser, a sheet, the calendar). (Logical)
- Card: a small dark toast top right with one line, **Accept** and **Ignore**, plus "Don't show these" per type. A second shape is an inline suggestion that Accept types into the field. (Logical)
- Show nothing unless it is useful. Logical admits it guesses wrong, so make Ignore cheap and learn from it. (Logical FAQ)
- Check secure input and IME before typing text for the user. (D-Shift roadmap)
- Say plainly what is read and when. State what leaves the Mac. Polly's own rule: agent data stays local. (Logical privacy, HeyClicky FAQ)

### Look
- Use Polly's sticker portraits and dither for the companion's face in the notch and on cards. (Polly's own look)
- Guide strokes in Polly's yellow `#ffd23f` with Ink labels. Cards cream or white, dark notch panel. No pink. Keep the amber-stroke, yellow-chip pattern that three of the owner's references share.
- Leave the Halloween theme alone.

## What not to copy

- D-Shift's **sidebar chat**, its tabs, token and cost bar. (The owner said no.)
- HeyClicky's **usage metering and plans**. Polly runs on the user's own keys and harness.
- HeyClicky's **hotkey-only, screenshot-per-question** model as the only way to see. Use the AX tree first.
- Logical's **"zero data collection" claim** next to cloud models. Do not promise what the design cannot keep.
- D-Shift's **model names and cloud-only drawing model**. Pick models by config.
- Generated HTML as the overlay. It runs model-written markup on the user's screen. A shape list is safer.
- Marketing art (chalk on a board, scrapbook page). It is not the product look.
- Copying any brand art, logos, copy or sounds from these sites.

---

## Limits of this study

- I did not hear the audio of any video. I read frames and captions.
- Logical's site is a JavaScript app. Its feature screenshots were not opened. Facts about its internals are guesses.
- I did not run D-Shift (it needs macOS). Latency numbers are not in the repo.
- OSS licences are from memory, except D-Shift (read in the repo).
- HeyClicky's real tech stack is a guess.
