# Review 2: M3, M4, M7, M8, M9, M10, M11 (notch companion)

Reviewer: kirocrew-worker, 2026-11-24. Branch `spaces`, HEAD `5f73373`. Report only: no code, spec or commit was changed.
Read: `git show` of e22e57f, 57d6aeb, 9fff09f, 1d1a601, 4b4d338, c3b9969, 5f73373; reports M3, M4, M7, M8, M10, M11, fix-1; the Python in `backend/src/polly_backend/companion/` that these touch; the Swift under `apps/macos/Polly/Features/Companion/` and `PollyCompanionCore/`; requirements 3, 5, 9; design D18, D19, the data table.
Swift was read only (no toolchain here).

## Totals

**1 blocker, 6 major, 12 minor.**

## Test runs (this host, Windows)

| Run | Result |
| --- | --- |
| `uv run python -m pytest` on all 11 `tests/test_companion_*.py` files, listed one by one | 330 passed, 0 failed |
| `uv run ruff check src/polly_backend/companion` | All checks passed |
| `node node_modules/vitest/vitest.mjs run src/overlay src/office/settings` | 9 files, 192 passed |
| `node node_modules/typescript/bin/tsc --noEmit -p .` | clean |

No companion test fails here, so there was no Windows-only failure to confirm for these milestones. The 4 failures review-1 confirmed (`test_voice`, `test_chief`, `test_agent_folders`) are outside the companion files and were not rerun. Every test above uses fakes. None of them proves a finding below is absent: the findings are gaps the tests do not reach.

## Answers to the brief

| Question | Answer |
| --- | --- |
| Can anything other than `messageHandlers.polly` mint a grant or approve an ask? | Not an approval that runs an op. `AskLedger.resolve` is called only from the native socket. No HTTP route resolves an ask (M7 test, and I found none). A token holder can send a `grant` frame, which only unblocks the waiting tool call, and can take over the bridge (finding 5). Swift's `GrantStore` is the real gate. |
| Can a risky action run without a grant? | Not through the backend path: `Computer.act` asks first, and Swift re-judges the real element. Gaps: grant bound to the app the backend named (finding 3), spent grant reused (finding 2). |
| Is the brain gate keyed on the real tool? | Yes since fix-1 (`is_companion_tool`: ACP kind, `_meta` tool name, registry check). Not re-opened. |
| Screen text wrapped, never saved, never logged? | Wrapped: yes for `look`, `snapshot` and the brain prompt. Saved: **no**, see finding 1. Logged: action log keeps labels (minor 13). |
| Does every new route and socket use `require_companion_on`? | Yes. `/companion/native` and `/companion/live` (router dependency, then `attach` and a re-check), `/companion/brain-tools` (with `require_token`). No new HTTP route in M7 to M11. `routes.py` keeps settings, consent and delete open on purpose. |
| M7 dev button for a canned ask | Confirmed missing. Minor now: M10 makes real asks, so Mac check 2 can use a real action. |
| M8 no read at key-down | Confirmed (minor 14). `live.py` has no context read. The model must call `look`. |
| M11 Esc needs a Swift monitor | Confirmed, and nothing sends `companion.explain.esc` (finding 6). |
| Brand, pink, dots | Clean. A search of `web/src/overlay`, the settings group and all companion Swift for hex, `rgb(`, `Color(`, pink and dots found none. Settings `box-shadow rgb(16 14 30 / ...)` is the existing shadow style. |
| `#3d-performance` for the explainer | Meets it: React.lazy Three.js, nothing mounted when closed, `frameloop` demand unless an animation or drag runs, one shared material per colour key, no shadows, no transmission, flow marks instanced, DOM chips for labels, 600 part and 20 animation caps. Real draw calls in WKWebView stay a Mac number. |
| Shared files | No overreach beyond hooks, with two notes: M10 changed 57 lines of M7's `NativeBridge.swift` and 134 of its `RiskGuard.swift` (the table was M10's by plan), and `HotkeyFeature.swift` got 12 lines for the 2 s hold. See minor 16. |

---

## Findings

### Blocker

**1. Blocker. M10 (with fix-1). `backend/src/polly_backend/agents/session.py:540`, `agents/manager.py:121`, `companion/computer.py:323`.**
Screen text is saved to disk. The brain's `snapshot` tool returns the screen inside its result. The harness reports that result as a tool-call update, and `session._tool` puts it in `activity.detail`. `manager.activity()` stores the activity in the transcript and `_save_transcript` writes `transcripts/<id>.json`. Fix-1 only changed the prompt (`saved=task`), and its test checks the prompt path. The same goes for `raw_input` of an ask (the text the brain is about to type, in `request_permission`) and for the brain's own replies that quote the screen. Requirement 3.4 and the brief say screen text is never saved.
Fix: for `kind == "companion"` records, `_tool` keeps `title` and `status` only (no `detail`, no `raw_input` text in approvals), and the brain's message text is kept as is only if you decide so (spec line 160 allows the brain's transcript). Extend `test_screen_text_is_never_saved_...` to run a `snapshot` tool call through the practice agent and scan every saved file.

### Major

**2. Major. M10. `companion/computer.py:473` and `:477`, `Context/NativeBridge.swift:159`.**
The "user is typing, go on?" path breaks for every ask-class action on the real app. Swift spends the grant (`grants.use` returns `ok`) before it runs the op. `ActFeature.run` then answers `user-typing`. The backend asks "Go on?", and resends with the same `ask_id`, which Swift now answers `used`. The user sees "That Allow was already used". The fake bridge test does not spend the grant before `user-typing`.
Fix: in `NativeBridge.run`, check the typing condition before `grants.use` (move it into `describe` or a pre-check), or have the backend open a fresh ask for the resend. Add a fake-bridge test where `user-typing` comes after a spent grant.

**3. Major. M7 and M10. `Context/NativeBridge.swift:158`, `Act/ActFeature.swift` `describe`.**
The grant is tied to the app name the backend sent, not the app that is in front. `RiskGuard` judges the real front app, but `GrantStore.digest(op, app: app, target)` uses `message["app"]` and `message["target"]`. The user pressed Allow for "Notes: Save"; the click lands in whatever is front when it runs. The op's args (`el`, `text`) are not in the digest either, so only the label text the backend wrote is bound.
Fix: build the digest from what Swift sees (real front app name, the found element's label, for `type` the length and hash of `args.text`), and compare it with the ask's digest. Refuse on a mismatch with `wrong-app` or `wrong-digest`. Add a GrantStoreTests case.

**4. Major. M8. `Context/ScreenGrab.swift:36`, `Context/ContextReader.swift` (`blockedReason`).**
`look` with `scope: "screen"` captures the whole display and excludes only Polly's windows. The deny list, private browser windows and secure content are checked for the front app only. A 1Password or private Safari window on the same display goes into the picture, then to Gemini Live. The same applies to `locate` with scope screen.
Fix: for scope screen, also put windows of deny-listed apps (by bundle or name) and known-browser windows whose title shows a private marker into `excludingWindows`, or refuse scope screen when any such window is on that display. Add a Mac check (below).

**5. Major. M7. `companion/native_routes.py:44`, `native.py` (module note).**
Any holder of the backend token can open `/companion/native` and replace `native.bridge`. The brain's MCP server process holds `POLLY_TOKEN` in its environment, and the brain is the party this design treats as untrusted. A second connection becomes the bridge: it receives every later op (`snapshot` returns screen text) and every ask frame, can answer ops with chosen data, and can send `grant` frames. The real Swift still refuses a real op without a press, but the screen reads and the answers are exposed, and the real app silently loses the bridge. The module's own `shortcut` note covers only the `grant` frame.
Fix: accept one native connection at a time. Refuse a second while one is open (close it with 1008), or require a per-launch secret that the app passes and the harness does not get (the app already spawns the backend and can set one more env var). Keep the token out of the brain's environment if the tool server can use a narrower one. Add a test that a second `/companion/native` connection does not take the bridge.

**6. Major. M11 (and M9 Esc). `web/src/overlay/explain/register.ts:3`, `:18`; no Swift sender.**
Esc cannot close an explainer card in the real app. The overlay window never takes focus, so the page's `keydown` listener does not fire. Nothing in Swift sends `companion.explain.esc` (M11 says so). Only `GuideAnchors` has a global Esc monitor, and it runs only while a guide shows. Requirement for explainers: Esc closes.
Fix: add one global Esc monitor in a feature that runs while the overlay runs (or while a card is open: the page can send `companion.explain.watch` and `unwatch` as the guide does) and send `companion.explain.esc`. Reuse `GuideAnchors`' pattern. Add it to the M11 Mac check.

**7. Major. M10. `companion/computer.py:213` called from `companion/tools_brain.py:15`.**
`ask_brain` calls `begin_task()`, which clears the stop, the action and time limits, and the injection taint. `ask_brain` is a tool the Live model calls by itself. After the user presses Stop (or a limit hits), the model can call `ask_brain` again and the stop is gone. Text on the screen that the Live model read through `look` can do the same: it asks the model to call `ask_brain`, which resets the taint that was meant to force an ask for every action. The comment says "until the next user request", but the trigger is a model tool call.
Fix: reset only from a real user turn (`CompanionLive.key_down`, the first event of a hold), not from `ask_brain`. Keep the halt until then. Add a test: stop, then `ask_brain` from the model, then `act` still refuses.

### Minor

**8. Minor. M10. `companion/computer.py:324`.** `looks_injected` runs only on the brain's `snapshot`, not on `look` (`tools_look.py`), where the Live model reads the screen. Run it there too and set `computer.tainted`.

**9. Minor. M8, M10. `tools_look.py:43`, `computer.py:323`.** `window` (title) and `app` are returned outside `<untrusted_screen_text>`. A web page title is untrusted text. Put them inside the wrapper, or strip control and newline characters and cap them.

**10. Minor. M7. `Context/NativeBridge.swift:129`, `act/register.ts:63`.** A pending ask lives until the app stops. The backend times an ask out after 120 s but sends no `askEnded`, and Swift never sends it either, so the Allow card can stay on screen for an ask that is gone, and a late press mints a grant nobody uses. Have the backend publish an `ask-ended` frame on timeout, resolve and cancel, and have Swift forward `companion.askEnded` and drop `pending`.

**11. Minor. M5/M11. `companion/live.py:38`.** `NON_BLOCKING = {"ask_brain", "act"}`. `act` is not a live tool (act tools are brain tools), so the name is dead. `explain` (up to 90 s), `locate` and `guide` block the Live turn while they run. If the model should keep talking while an explainer builds, add `explain` to the set. Needs a decision, not a bug.

**12. Minor. M10. `companion/native.py:38`.** Two risk tables exist: `native.OP_CLASSES` (M7 skeleton, used by `run_op` and `FakeNativeBridge`) and `risk.py`. `run_op` is used only for `snapshot` now. Remove `OP_CLASSES` and `run_op`'s ask branch, or make them call `risk.risk`, so a future caller cannot use the weak table.

**13. Minor. M10. `computer.py:~265` (`_log`), `Act/ActionLog.swift:25`.** The action log writes the element label to disk. A label can be screen text (an email subject, a document name). Requirement 5.3 allows "the element label", so this follows the spec. Cap it (60 characters) and skip it for secure or deny-listed elements, or note it in the consent text.

**14. Minor. M8. `companion/live.py` (no read at key-down), `Context/ContextReader.swift:~48`.** No automatic read at key-down, and `AXManualAccessibility` is set on the first `look`, not on key-down (requirement 3.1). In Chrome and Electron the first read after the switch is often empty, which makes a thin tree and a picture. Have `key_down` ask the bridge to switch accessibility on for the front app (a cheap op), and prompt the model to call `look` first.

**15. Minor. M10. `companion/risk.py` (`press`), `computer.py:_build`.** `press` is treated as secure only when the key is a single character and the last snapshot said the focus was secure (a stale flag). A click on an element with no label and no point (`el` given, label empty) is `allow` once the app is allowed. Also `Cmd+V` into a secure field passes. Swift re-checks the focused field, so this is defence in depth only. Treat an unlabeled `el` like `unseen-target`, and deny `press` with any `cmd` paste or `return` while `focused_secure`.

**16. Minor. M3 and M10. `Hotkey/HotkeyFeature.swift:20`, `Act/ActFeature.swift:84`.** Control + Fn held 2 s stops a run (requirement 5.7). That is also how long someone holds to talk, so talking more than 2 s during a run stops it. `halt` ignores the hold unless an action ran in the last 20 s, so it only bites mid-run. Also Esc and the hold do nothing while the first ask waits for Allow (no action ran, so not `active`): the brain keeps waiting. Make `active` true from the first ask until the run ends, and count the 2 s hold only after the talk turn has closed or the key was held without speech.

**17. Minor. M3. `Permissions.swift:1`.** The diff shows line 1 (`import AppKit`) changed with no visible difference: a byte-order mark was likely added. Remove it so the file matches the rest.

**18. Minor. M4/M10. `companion/routes.py` (`PUT /companion/settings`).** `computerUse` and `denyApps` can be changed by anything holding the token, without the app. Same trust model as the rest, so no fix needed now. If you want "Let Polly use my Mac" to need the user, have the app (not the page or the token) apply `computerUse = true`, via `messageHandlers.polly`.

**19. Minor. M7. no `file:line`.** No dev button for a canned ask (M7 Mac check 2). Use a real action in a Notes window for the check, or add a Debug-only "Send a test ask" next to the existing test card.

---

## Fix list for fix-2 (in order)

1. Stop saving screen text for the hidden brain: no `detail` on its tool activities, no typed text in its approvals; extend the test to a real `snapshot` call (finding 1).
2. Reset the stop, limits and taint only on a real user turn, not on `ask_brain` (7).
3. Bind the grant to what Swift sees: real front app, found element label, the text hash for `type`; refuse a mismatch (3).
4. Fix the typing resend: check typing before the grant is spent, or open a fresh ask (2).
5. One native connection at a time, or a per-launch secret; a test that a second connection cannot take the bridge (5).
6. Exclude deny-listed and private windows from a screen-scope capture, or refuse scope screen when one is visible (4).
7. Send `companion.explain.esc` from Swift while a card is open (6).
8. Run `looks_injected` on `look`; wrap or clean `window` and `app` in tool results (8, 9).
9. Send `ask-ended` and clear `pending` and the card (10).
10. Remove the old `native.OP_CLASSES` table or make it call `risk.risk` (12).
11. Cap the action log label and skip it for secure elements (13).
12. Read at key-down: switch Chromium accessibility on at key-down (14).
13. Treat an unlabeled `el` click and a paste into a secure field as `ask` or `deny` (15).
14. Make Esc and the hold work while an ask waits; keep the 2 s hold from stopping a normal talk (16).
15. Remove the BOM in `Permissions.swift` (17).
16. Decide `NON_BLOCKING` for `explain`, `locate`, `guide` (11).

## Mac checks to add

Add to the milestone checks in `tasks.md` (each ends with a yes/no or number in `spike/NOTES.md`):

- **M7/M10, grant tie.** Ask Polly to click a button in Notes. Press Allow. Before the click lands, switch to Terminal. Pass: the click is refused (`wrong-app`) and nothing happens in Terminal.
- **M7/M10, second socket.** With the app running, run `websocat ws://127.0.0.1:<port>/companion/native?token=<token>` from a shell. Pass: it is refused, and Polly's next `look` still works.
- **M10, typing.** Ask Polly to type into a Notes document. Press Allow, then type with your hands during the 2 s before it types. Pass: Polly asks "You are typing here. Go on?", and after Allow the text goes in once.
- **M10, stop.** Start a three-click task. Press Esc after the first click. Then say "do it again". Pass: Polly runs a new task only because you spoke, and the first task did not resume after Esc.
- **M10, brain saved files.** After a run that used `snapshot` on a window with known text, search `~/Library/Application Support/Polly` for that text (`grep -r`). Pass: it is not found in `transcripts/` or `companion/`.
- **M8, screen scope.** Open 1Password (deny-listed) and a Safari private window next to a Notes window. Ask "what is on my whole screen" (scope screen). Pass: neither window is in the picture Polly describes.
- **M8, private titles.** Check what title Safari, Chrome, Edge and Brave give to a private window in the AX tree, and that each is refused. Pass: the four give nothing.
- **M8, Chromium first read.** Hold the keys in Chrome, cold, and ask about the page. Pass: Polly reads the page on the first try, not only on the second.
- **M11, Esc.** Open an F-35B explainer, press Esc with another app in front. Pass: the card closes and no GL context is left (Activity Monitor GPU near 0).
- **M10, hold.** Talk to Polly for 4 s during a run. Pass: you can finish the sentence, and a held Control + Fn with no speech for 2 s stops the run.
- **M7, ask expiry.** Let an Allow card sit for 130 s. Pass: the card is gone, and a press after that does nothing.
- **M4, deny list.** Add "Notes" to the deny list, hold the keys in Notes, say "look". Pass: Polly says it does not look at this app, and no picture is taken.

Not checked: the Swift build (no toolchain here), `xcodegen` output (the `project.yml` read looks complete for the files present: `Polly` sources are a folder, `PollyCompanionCore` is a package, the tests and fixtures are listed), real harness strict-mode ids, Gemini, any real window behaviour.
