---
inclusion: fileMatch
fileMatchPattern: ["backend/src/polly_backend/companion/**", "web/src/overlay/**", "apps/macos/Polly/Features/Companion/**", "apps/macos/PollyCompanionCore/**", "apps/macos/PollyTests/**", "backend/tests/test_companion*.py"]
---

# Polly in the notch (the companion)

Spec: `.kiro/specs/notch-companion/`. The companion watches, guides and teaches on the user's whole Mac, so its rules are stricter than anything else in Polly. **Read the hard rules before changing any of it.**

## What it does

- Hold Control + Fn (or Control + Option + Space) and talk. A Gemini Live voice answers. Gemini Live is **only the voice**: everything with content goes through `ask_brain` to a hidden "brain" agent on the user's own harness (`#acp-harnesses`), which never shows as staff. Settings › Companion picks its model and effort (recommended: Opus 5.5 on high for Claude Code and Kiro).
- The brain reads the front window (accessibility tree; a picture only when asked, with the user's ink marks), draws guides one step at a time, uses the Mac with approvals, teaches with lessons (three.js and 2D drawings it writes, narrated step by step), and hands work to the office (`hand_off` to the Chief, an agent or a team, with screenshots).
- A hidden scout gives proactive tips, at most once every 3 minutes, in Gmail, Apple Mail, Google and Apple Calendar, Google Sheets, Excel, Numbers and Slack.
- Off until the user accepts a consent screen. One switch turns every part off.
- **Private Intelligence** (spec `.kiro/specs/private-intelligence/`): a mode of the companion that runs only on the Mac. Two downloaded models on MLX (an assistant model picked for the Mac's memory, and a search model), a memory built each night from the sources the user turns on, Ask (a box under the notch, opened by resting the pointer on it or a Control + Fn hold), Fill (three Control taps in a text field, Tab puts the draft in) and suggestions on the local model. While it is on there is no voice, no harness and no Gemini.

## Hard rules

1. **One off switch.** Every `/companion/*` route and socket sits behind `require_companion_on` (`companion/deps.py`): `403 companion-off` on HTTP, a refused handshake or close 1008 on a socket, also for an open one when it is switched off. The Mac starts no event tap, mic or panel while it is off or before consent. A new route or socket must use it.
2. **Grants only from `messageHandlers.polly`.** An action that asks needs a single-use grant (60 s) minted by the Mac app when the user presses Allow, tied to the op, the real front app and the real target (`GrantTarget`). The backend, token routes and a harness cannot mint one. Swift checks its own risk table, so a lying backend cannot unlock a secure field or a deny-listed app.
3. **Screen text is untrusted and never on disk.** It is wrapped as untrusted data when a model sees it (a closing tag inside cannot escape) and kept in memory only (120 s). No screen text, screenshot or tool result detail goes to `transcripts/`, `companion/` or `/tmp`; a test scans every file. The log keeps a hash and a label of at most 60 characters, none for a secure field or deny-listed app. **One exception:** an accepted to-do (`companion/todos.json`, the card text only, at most 200 characters and 200 items). A `hand_off` puts its screenshots in the receiver's chat like any attached file. **Second exception:** Private Intelligence's memory (`companion/local/memory.db`, SQLCipher, key in the Keychain, handed over on the native socket and held in memory only), and only from sources the user turned on. Screen text from Ask, Fill and suggestions never enters it.
4. **The scout gets no tools.** It reads wrapped text and returns JSON, which is parsed and checked. Apply fills a field, never sends, and refuses when the field changed.
5. **The hidden brain is hidden.** In no staff list; every by-id agent route answers 404 for it (`AgentManager.require_staff`). Its approvals go to `hidden_approver`, which allows only `polly-companion` tools and never reaches the tablet. It runs in its harness's ask-first mode without Polly's secrets.
6. **Private by default.** Password fields, private browser windows and deny-listed apps are never read and are left out of a screen picture. Nothing goes to the multiplayer server. `PUT /companion/settings` answers 403 for `computerUse: true` (only the app turns it on, with an `NSAlert`) and for anything that shrinks `denyApps` or `mutedKinds`.
7. **Risk is one table, in two languages.** `companion/risk.py` is the authority; `RiskGuard.swift` checks again on what the app really sees. Both run `PollyTests/Fixtures/companion_risk.json`. Change the fixture, then both sides.
8. **Tests need no key, no socket, no Mac.** `backend/tests/conftest.py` fails a `test_companion_*` test that opens a real socket or sees a real `GEMINI_API_KEY`. Swift logic goes in `PollyCompanionCore` with a fixture shared with pytest or vitest.

9. **Private Intelligence is additive and offline.** With it off, nothing else changes. With it on, `brain.ask` and `warm` refuse, `/companion/live` closes with `private-mode`, and suggestions use `local/suggest.py`; the only network use is the setup's runtime install and model download (`local/download.py`), checked against pinned SHA-256s in `local/models.json`. A Fill goes in only on the user's Tab, after `FillGuard`; it never sends. Other apps' databases are read from SQLite backup snapshots with their columns checked, failing closed with a reason.

## How it is wired

- **Voice.** The Mac app's `HotkeyMonitor` tells the page `companion.ptt` and sends mic frames; the page opens `WS /companion/live` (`live.py`, the Chief's Gemini model and key). Key-down starts activity, key-up ends it. Its only tools: `ask_brain` (non-blocking, its answer comes back when idle), `guide_next`, `guide_clear`, `explain_close`. The session closes 20 s after the last reply (`POLLY_COMPANION_IDLE_SECONDS`); a 45 s watchdog covers a model that never answers.
  - Quirk: Gemini closes with 1007 when a turn has no audio, so a tap under 0.3 s is padded with 0.2 s of silence, its reply muted, and the page told it heard nothing.
- **Brain.** A hidden agent (`kind: companion`, `brain.py`) in an emptied `companion/work/` folder, with only the `polly-companion` tool server (`registry.py` finds each `tools_*.py`; do not edit the registry): `look`, `guide`, `guide_step`, `begin_lesson`, `show_lesson`, the `act` tools, `snapshot`, `hand_off`, `clip_screen`, `office_staff`, `office_updates`.
- **Lessons** (`lesson.py`): the brain writes three.js or 2D code against the lesson kit, which runs in a sandboxed frame with no network (`web/src/overlay/explain/`, bundled as `virtual:lesson-kit`) and reports errors, warnings and a picture of the last step so the brain can fix its drawing.
- **Hand-off** (`office.py`): posts the request with screenshots into the Chief's, an agent's or a team's chat and follows it as `companion.office` events; the chat marks it "From Polly".
- **Native bridge.** The backend asks the Mac app for reads and actions over `/companion/native?token=&secret=`: one connection at a time, the secret per launch (`POLLY_COMPANION_NATIVE_SECRET`, set by `BackendProcess`, read once and removed from the environment).
- **Suggestions.** `ProactiveMonitor` reads one adapter's facts and posts them to `/companion/suggest/fact`. The gate: one card at a time, 60 s between cards, 2 minutes per kind, 6 an hour, ignoring twice mutes a kind for a day, nothing while typing, in a call or when the mic is in use elsewhere. The scout writes the card (`SCOUT_GAP` 180 s).

- **Private Intelligence** (`companion/local/`): `service.py` (on and off, setup, status, Repair, delete, the build's timing), `runtime.py` (MLX in one worker thread; `FakeRuntime` under `POLLY_LOCAL_FAKE=1`), `memory/` (readers, `snapshot.py`, `skip.py`, `store.py`, `graph.py`, `build.py`, `search.py`), `fill.py`, `ask.py`, `prompts.py`. The Mac app's `Local/` sends `local.key`, `local.idle` (idle, power, thermal) and `local.fill`, runs `local_read` (Calendar via EventKit, screenshot text via Vision) and inserts fills. The overlay's `ask/` and `fill/` draw the box and the card; Settings › Private Intelligence is `office/settings/LocalGroup.tsx`.

## Routes

`/companion/settings` (GET, PUT), `/companion/brain-options` (the models and effort the harness lists, and the recommended pick), `/companion/consent`, `/companion/data` (DELETE), `/companion/live` (WS), `/companion/native` (WS, the Mac app only), `/companion/brain-tools` (the brain's tool server), `/companion/suggest/{adapters,todos,fact}` (`todos` also `DELETE /companion/suggest/todos/{id}`; `fact` answers 404 unless `POLLY_COMPANION_FAKE`, since facts come from the app over `/companion/native`). There are no companion model names: Gemini Live is only the voice, and lessons, looking and suggestions run on the harness. Private Intelligence adds `/companion/local/{status,settings,consent,download,repair,build,request,memory}` (see `local/routes.py`); its typed request route is `request`, since no companion HTTP route may be named like an approval.

## Files

- Backend `companion/`: service, store and routes (settings, consent, delete data), `deps.py`, `registry.py`, `live.py`, `brain.py`, `context.py`, `guide.py`, `lesson.py`, `office.py`, `computer.py`, `risk.py`, `native.py`, `suggest.py`, `adapters/` (one file per app; `site.example.json`), `fake.py`, `mcp_server.py`.
- Mac `Features/Companion/`: `CompanionController`, `OverlayPanel`, `CompanionFeatures` (feature registry), `Permissions`, `PermissionGuide` (the drag helper beside System Settings), `Hotkey/`, `Audio/MicCapture`, `Notch/`, `Ink/InkTrail`, `Context/` (`ContextReader`, `AXSnapshot`, `ScreenGrab`, `WorkApp`: the user's app, never Polly; `NativeBridge`: the one socket, mints grants), `Guide/`, `Act/` (`AXActions`, `EventSynth`, `ActionLog`), `Proactive/`, `Adapters/`. **Thin by rule: logic lives in the core.**
- `PollyCompanionCore/` (no UI, testable alone): `HotkeyState`, `NotchGeometry`, `CoordinateMap`, `AXSnapshotCaps`, `GrantStore`, `RiskGuard`, `TargetMatch`, `SheetCell`, `JSONSafe`.
- `PollyTests/Fixtures/`: `hotkey_cases`, `companion_risk`, `companion_grants`, `ax_caps_cases`, read by XCTest and by pytest or vitest so Swift and Python cannot drift.
- Web `src/overlay/`: `features.ts` finds each feature's `register.ts`; `notch/`, `hotkey/`, `live/`, `guide/`, `explain/` (lessons), `ink/`, `office/`, `act/`, `suggest/`, `demo/` (`?demo`).
- Data: `~/Library/Application Support/Polly/companion/` (settings, to-dos, action log, the brain's empty work folder), removed by "Delete my companion data".

## Look

The companion is the one exception to the professional look in `#design` (the owner asked for it on 2026-11-24, spec decision D14).

- The notch shape is flat `--polly-notch` (`#000000`) so it meets the hardware notch. Panels are flat ink. White system type, 13 to 14 px, 600 for titles. Radii 14 to 16 px. One accent, purple. No gradients, glows, pink or status dots: state is one word (Listening, Thinking, Working, Speaking, Looking).
- Dither only on Polly's visor, the phase glyph and the listening waveform, drawn on small pixel canvases (`notch/pixels.ts`, `PixelCanvas.tsx`, `Waveform.tsx`, one helper `notch/dither.ts`). Never on text or guide strokes.
- The shape grows out of the notch with a spring; `prefers-reduced-motion` gets a fade. Idle, the page draws only the flat notch and runs no frame loop.
- CSS uses `--cp-*` aliases of the `--polly-*` and `--pf-*` tokens. No hex outside the three token files.
- Cards beside the notch are black: suggestions top right (a thin bar for the card's 30 s life), work handed to the office bottom right, the computer-use line bottom centre (what Polly is doing, Stop, what changed, Undo).
- Guides: thick yellow strokes with an ink halo, sticker chips, Polly's purple cursor, a caption bar with segmented progress. The user's ink is a purple pen line over a soft lilac glow.
- Private Intelligence (the owner asked for these on 2026-12-01): Polly's mark is a diamond, never a circle. While Polly has the Mac's hands, a spectrum line turns round the display with a bloom and a band of printed dots at the edges, and Polly's own cursor rides on the pointer (`overlay/takeover/`; the app streams `companion.pointer` only then). Fill shows a dithered orbit at the caret and a dotted outline round the field, then the card (`overlay/fill/`). The ask box grows out of the notch and glows Polly's spectrum on its sides and foot while it thinks, never on the top edge (`overlay/ask/`). Parts drawn over the display that take no click are marked `data-show`.
- Settings › Private Intelligence is light: the real macOS app icons for sources (`public/logos/apple/`, rendered from the system apps), the Gemini mark on Gemma models, a dithered progress ring, and the memory as a light map with a dithered colour wash and the diamond for "you" (`office/settings/memoryGraph/`).
- Lessons are the one light surface: a white window at about 44% of the screen that drags, resizes and goes full screen; a paper stage with a fine dot grid (colours from `kit/palette.ts`); the step Polly is saying with KaTeX math and highlighted code.

## Testing

- `POLLY_COMPANION_FAKE=1` gives stand-ins for every outside service. `POLLY_LOCAL_FAKE=1` gives Private Intelligence a scripted runtime and made-up sources (`memory/readers/sample.py`); `POLLY_LOCAL_FAKE_MISSING=1` starts it with no models, to show the setup. `backend/tests/test_local_*.py` cover it, with made-up Mail, Messages, Notes and AddressBook databases (`tests/local_fixtures.py`).
- The real models, by hand only: `backend/scripts/local_probe.py`.
- `cd backend && uv run pytest tests/test_companion*` (Live alone has about 30 tests); XCTest for `PollyCompanionCore`; `cd web && pnpm test` for the overlay.
- On a real Mac, see `#dev-mcp` and its limits: a locked screen freezes the page, and a hidden pane freezes frames.
