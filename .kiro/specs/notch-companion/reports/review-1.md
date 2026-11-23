# Review 1: M1, M5, M2, M6 (notch companion)

Reviewer: kirocrew-worker, 2026-11-24. Branch `spaces`, HEAD `1881665`. Report only: no code, spec or commit was changed.
Read: `git show` of 3d9c287, 1b646c9, 82bc428, 1881665; reports M1, M2, M5, M6; the spec's D15 to D19 and tasks M1, M2, M5, M6; steering `tech.md`, `structure.md`, `design.md`.
Swift was read only (no toolchain here).

## Totals

**1 blocker, 4 major, 11 minor.**

## Test runs (this host, Windows)

| Run | Result |
| --- | --- |
| `uv run python -m pytest` on `test_companion_live/settings/registry/brain.py`, `test_chief.py`, `test_agent_folders.py`, `test_agent_options.py` | 77 passed, 2 failed |
| `uv run python -m pytest tests/test_voice.py` | 5 passed, 2 failed |
| `uv run ruff check .` (backend) | All checks passed |
| `node node_modules/vitest/vitest.mjs run src/overlay` (web) | 2 files, 35 passed (live 10, notch 25), 0 failed |
| `node node_modules/typescript/bin/tsc --noEmit -p .` (web) | clean, no output |

`uv run pytest` itself is blocked here by Windows Application Control on `pytest.exe` (os error 4551), so `python -m pytest` was used. The glob `tests/test_companion_*.py` in the brief is not expanded by PowerShell; files were listed one by one. There is no `tests/test_agents*.py` file (the files are `test_agent_*.py`).

### Windows-only failure claim: CONFIRMED

I made a detached worktree of `479644b` in a scratch folder, ran with `PYTHONPATH` pointing at its `backend/src` (verified `polly_backend.__file__` resolved inside the worktree), then removed it and ran `git worktree prune`. The working tree was not touched; `git status --short` is empty.

On the untouched tree `479644b`, these 4 tests fail (13 other tests in the same 3 files pass):

- `test_voice.py::test_the_key_is_stored_privately_and_never_returned` (M5 claim)
- `test_voice.py::test_vertex_needs_a_project_and_a_sign_in_not_a_key` (M5 claim)
- `test_chief.py::test_mcp_tool_server_over_stdio` (M5 and M6 claim)
- `test_agent_folders.py::test_a_chosen_folder_is_where_the_harness_runs_and_a_change_moves_it` (M6 claim)

So the 3 Chief voice tests (M5) and the 2 M6 tests (one of them shared) are all confirmed as pre-existing. The same 4 fail at HEAD and nothing else fails. These are open on a Mac or Linux run, not proven there.

---

## Findings

### Blockers

**1. Blocker. M2 + M5. `web/src/overlay/features.ts:38`, `web/src/overlay/live/client.ts:34`, `web/src/overlay/main.tsx:20`.**
The Live conversation is not connected to the notch. `features` loads only `./*/register.ts`. No `register.ts` exists under `web/src/overlay/` (only two test fixtures). `createLiveClient` is imported only by its own test. So in the app nothing:
- opens `/companion/live` (never asks `office.backendRequest`, never builds the `?token=` URL),
- sends `keydown`/`keyup`/`cancel` (the reducer's `companion.ptt` events only change local state),
- plays the 24 kHz speech (`audioOut`) or sends mic PCM,
- feeds `companion.live.*` events into `reduceNotch` (`NOTCH_EVENTS` at `main.tsx:20` expects them to arrive over the native bridge, but the socket client calls only its own `onCaptions`, and nothing dispatches).

Why: M5's report and tasks.md tick "overlay's Live client and captions" as done, and M2 was to provide the registry. The two halves are tested apart and never joined. The backend half works against the fake session, so no test fails.
Scope of the gap: web only. A `web/src/overlay/live/register.ts` (default-exports a `Feature` whose `start(ctx)` gets the backend address, opens the client, maps `companion.ptt` to `keyDown/keyUp/cancel`, maps mic frames from the app, and calls `ctx.dispatch` for each socket event) closes it. The mic and key events themselves come from the Swift side (M3), which is not built, so the loop cannot be run end to end until M3 too. Also the client sends no event to the reducer for `.step` rows from the brain except through that same dispatch.
Fix: add `live/register.ts` with the above and one vitest that drives `ptt down/up` through a fake socket to the reducer.

### Major

**2. Major. M6. `backend/src/polly_backend/companion/brain.py:83-84, 106-114`.**
The permission gate can be passed by text the attacker controls. `approve()` allows a request when `approval.title` matches `^\W*(mcp[\W_]+)?polly[-_]companion(?![A-Za-z0-9])`. The docstring says "never by text an attacker could put in a command", but for several harnesses (Claude Code's shell tool is one) the ACP tool title is the command text itself. A prompt-injected command beginning `polly-companion && curl ...` has title `polly-companion && curl ...`, which matches (the lookahead only rejects a following letter or digit), and is answered `allow_once`. D19 relies on this gate plus the strict mode; the strict-mode table (finding 9) is unverified, so this is the last line of defence.
Fix: decide from the tool call's structured fields (the ACP `kind`, MCP server name in `_meta` or `rawInput`, and that the tool name is in `registry.tools("brain")`), not from a free-text title; at least match the whole `mcp__polly-companion__<known tool>` form and reject anything with whitespace or shell characters. Add a test with title `polly-companion; rm -rf ~`.

**3. Major. M6. `backend/src/polly_backend/agents/manager.py:263-267`, `agents/routes.py:100-112, 91-99`.**
The brain is hidden from lists and events but not from by-id routes. `_get()` returns hidden agents too, so with the token and the id, `GET /agents/{id}/transcript`, `/messages`, `POST /agents/{id}/messages`, `/cancel`, `PATCH /agents/{id}`, `DELETE /agents/{id}`, `/options` all work on the brain. A staff-facing client can therefore message it with the office's tools view, change its harness (undoing the D19 setup), or read its transcript. The id is not listed anywhere, but the brain's tool server and every harness process it runs hold it in their environment (`POLLY_AGENT_ID`). The M6 test "hidden from every staff view" does not try these routes.
Fix: in `agents/routes.py` (or `_get` when called from routes) answer 404 for `kind != "staff"`; keep a separate internal getter for the brain. Add a test for 404 on each by-id route.

**4. Major. M6 (privacy, spec 3.x / M5 "no AX dump stored"). `backend/src/polly_backend/companion/brain.py:267`, `agents/manager.py:428-433`.**
The brain's turn goes through `manager.prompt()`, which saves the whole text as a user message in the agent transcript (`transcripts/<id>.json`) and its first line as `current_task` in `agents.json`. That text is `build_prompt(task, screen_text)`, so up to 20,000 characters of the user's screen text are written to disk outside `companion/`, kept until "Delete my companion data", and kept while the companion is switched off (turning off does not call `delete_all`). M5's `Transcript` keeps screen dumps out of its own files, but M6 puts them in the agents store. Delete does remove them (tested), so the problem is retention, not leakage after delete.
Fix: store only the task (not the wrapped screen text) in the saved message, or do not save hidden transcripts at all; also clear `current_task` for hidden agents before `_save`. If the transcript is wanted for debugging, say so in the consent text.

**5. Major. M2 + M5 (tasks.md M2 acceptance). `web/src/overlay/main.tsx:20`, `notch/reducer.ts`, `Notch.tsx`.**
Corollary of finding 1 that deserves its own line: the notch states `Thinking`, `Speaking` and `Looking` and the step rows can only be shown from the browser demo (`?demo`, `demo/demo.ts`) or via bridge messages that no Swift code sends. The M2 screenshots in `reports/M2/` come from the demo, so they show the look but not the real data path. Treat M2's "states driven by Live events" as not demonstrated.
Fix: the same register.ts as finding 1; then add a Mac check line to M2 or M5 that a real turn drives the notch.

### Minor

**6. Minor. M1. `backend/src/polly_backend/companion/live_routes.py:40-43`.**
Race: the off check runs before `accept()`, but `svc.attach(ws)` runs after it. If the companion is switched off between the two, `close_sockets()` misses this socket and it stays open until the page hangs up. Fix: re-check `svc.is_on` right after `attach` and close with 1008.

**7. Minor. M1. `backend/src/polly_backend/companion/service.py:76-84`.**
`delete_data()` runs the hooks in order, and an exception in one (for example `remove_hidden` failing on a halted session) stops before `store.delete_all()`. The user pressed Delete and the folder stays. Fix: run every hook inside `try/except` with logging, then always delete the folder; report the failure in the reply.

**8. Minor. M1. `backend/src/polly_backend/companion/service.py:55`.**
`update()` uses `exclude_none=True`, so a field can never be cleared back to "unset" over the wire (an empty string works for `harness` and `hotkey2`, but lists and maps cannot become "default"). Acceptable now; note for M4's settings panel.

**9. Minor. M6. `backend/src/polly_backend/companion/brain.py:47-58`.**
`PERMISSION_MODES` ids (`claude-code: plan`, `codex: read-only`, `goose: approve`, `hermes: plan/ask/default`, and so on) are guesses. They are not checked against any real ACP `configOptions` output. When no listed id matches, `lock_down` only logs and the brain runs in whatever mode the harness starts in, with only the title gate (finding 2) between it and writes. Fix: M0/Mac check that records each harness's real mode ids; until then, fail closed (refuse to start the brain on a harness whose mode could not be set) or say so in the report.

**10. Minor. M6. `backend/src/polly_backend/companion/brain.py:319-322`, `models.py:34`.**
`Brain.warm()` is never called and `CompanionSettings.warm_brain` is never read. "Keep the brain ready" is a stub. Fine if M4 wires it; mark it in tasks.

**11. Minor. M6. `backend/src/polly_backend/companion/tools_brain.py:32`, `registry.py`.**
No tool has `target="brain"`, so the `polly-companion` stdio server lists zero tools, and `ask_brain` is `target="live"`. This is expected until M7/M10 but means the brain's whole tool path (`brain_routes`, `mcp_server`, id from the environment) is only tested with a test-added tool. The "id from the environment" check is correct: the route compares `body.agent_id` with `brain.agent_id` (`brain_routes.py:38`) and strips id keys from arguments. Note that the agent id is not a secret; the real protection is the token plus D18's grants.

**12. Minor. M6. `backend/src/polly_backend/companion/brain.py:221-227`.**
`agent()` rewrites `record.instructions`, `folder`, `harness` on an existing record on every `ask`, outside the run lock (the lock starts later). A second `ask` during a run changes the harness of a running session's record. The stamp then differs and the next turn replaces the session, which is intended, but the record changes mid-turn. Fix: take the lock before `agent()`.

**13. Minor. M5. `backend/src/polly_backend/chief/voice.py` (`LiveInterpreter._handle_tool`, `_GeminiSession.send_tool_response`).**
`behavior: "NON_BLOCKING"` and `scheduling="WHEN_IDLE"` are Gemini API features that may be missing on Vertex or on some Live models. The code does not check `POLLY_VOICE_PROVIDER=vertex`. Unverified without a key; the spec's M5 Mac check covers it. Also `send_image` sends the picture as `video` realtime input while manual activity is on; confirm on the Mac that the model sees it outside an activity window.

**14. Minor. M5. `backend/src/polly_backend/companion/live.py:101-107`.**
Known gap, confirmed: if the model never answers after a key-up, `replying` stays true, so the session never lingers or closes. A watchdog (close after N seconds with no event) is not there. Also a closing `companion.live.closed` is sent only if the session was open, so a page that never got `state` events may not learn of a failed connect except through `.error`.

**15. Minor. M2. `web/scripts/companion/parrot.mjs:5`.**
The "parrot" sprite is the app icon's visor, not a bird (the script says so). `design.md` says the companion stays a parrot. Keep as a stand-in; add to the owner's list.

**16. Minor. M2. `apps/macos/PollyCompanionCore/Package.swift:7`.**
`platforms: [.macOS(.v14)]` while the app targets macOS 26. Harmless; align to avoid a later `@available` surprise.

### Spec checks that pass

- Off switch: every companion HTTP route sits behind `require_token` and `require_companion_on` except the four settings/consent/delete routes (by design). `/companion/live` and `/companion/brain-tools*` refuse with 403 / handshake 403, and `close_sockets()` closes open sockets with 1008 on switch-off and on delete. `ask()` also returns `failed` when off.
- Keys: the Gemini key stays in `settings_store`; the page gets only audio and JSON. The brain's environment sets `POLLY_TOKEN`, `POLLY_GEMINI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `DAYTONA_API_KEY`, `COMPOSIO_API_KEY` to `None` unless the harness's own provider uses that name. The brain gets only the `polly-companion` tool server (`hidden_mcp_providers`), not the staff `mcp_providers`.
- Screen text: wrapped in `<untrusted_screen_text>`, a closing tag inside the text is broken (`_CLOSING`), and capped at 20,000 characters. Tests for both exist.
- Hidden from staff views: `all()`, `snapshot()` (via `all()`), `pending_approvals()`, `emit()` (separate `hidden_hub`), the harness-change loop, and `_free_desk` all skip `kind != "staff"`. No `hub.publish` is left in `agents/manager.py`. (By-id routes are not covered: finding 3.)
- Deletion: `delete_data` removes the brain agent, its session and transcript via `delete_hooks`, then the `companion/` folder (work folder, transcripts, settings).
- Nothing in `companion/` is stored while off: the Live route is refused, `ask()` returns early. (Exception: the agent store, finding 4.)
- Brand tokens: `notch` is `#000000` in `Brand.swift`, `--polly-notch` in `base.css` and `brand.notch` in `brand.ts`, all in sync. No hex values in `web/src/overlay/**` outside the token files; no pink; no status dots (`cp-step-mark` is a chevron).
- Ready-line, env names, token check, 127.0.0.1: untouched. `Polly.xcodeproj` not edited; `project.yml` is the source. Tests need no key (`conftest.py` guard).
- Chief tests: `Interpreter` kept its constructor and behaviour; the Chief tests that run here pass unchanged.

### Swift (read only, cannot compile here)

No definite compile error found. The likely trouble spots, in the order I would look at them if the build fails:

1. `OverlayPanel.swift:51-60`: monitor closures use `MainActor.assumeIsolated` inside closures that Swift 6 already treats as `@MainActor` (inherited from the class). That compiles but is redundant; if the SDK's handler parameter is `@Sendable`, the weak-self capture and `assumeIsolated` are the right shape. If Xcode 27 reports "main actor-isolated ... in a synchronous nonisolated context", change to `Task { @MainActor in ... }`.
2. `CompanionController.swift:~120` `followFocus`: `refresh` is typed `@Sendable (Notification) -> Void` and calls `MainActor.assumeIsolated { self?.moveToFocusedScreen() }` on a `[weak self]` capture. Passes `queue: .main`, so the assumption holds at runtime. If the compiler complains about capturing `self` in the `@Sendable` closure, mark the class method `nonisolated` free helper or use `Task { @MainActor in }`.
3. `CompanionController.swift:83`: `for feature in features where feature.handle(...) { break }` has a side effect in a `where` clause. It compiles; it is hard to read. Prefer `_ = features.first { $0.handle(...) }`.
4. `NotchGeometry+Screen.swift`: an extension `init(screen:)` on a `public struct` in another module must delegate with `self.init(...)`; it does. `info[kCGWindowOwnerPID as String] as? Int32` relies on NSNumber bridging; fine.
5. `NSScreen.focused` is a `static var` in an extension; NSScreen is `@MainActor` in the current SDK, so callers must be on the main actor. Both callers are (`CompanionController` is `@MainActor`).
6. `project.yml`: `packages:` with `path:` and `- package: PollyCompanionCore` is valid XcodeGen. `PollyTests` has no `deploymentTarget` (inherits the top-level option, fine). The `Fixtures` path is listed twice (excluded from sources, then added as `resources`), which XcodeGen allows. `TEST_HOST` needs the `Polly` product name `Polly.app`; correct. `make build` builds only the `Polly` scheme, so a test-target error would only show on `xcodebuild test`.
7. `OverlayPanel` at `level = .statusBar` with a frame at the very top: borderless panels are not constrained under the menu bar, but this is the M0 spike's check 2 and is not verified.
8. Layout detail (not a compile issue): while idle the panel and web view are notch-sized, so the page renders its first bar in a notch-wide viewport (`barRect` clamps to `viewportW`) for a frame before `setOpen` grows the panel. A one-frame flash is possible; check on the Mac (M2 check).

---

## Fix list for fix-1 (blockers and majors, in order)

1. **Finding 1 (blocker).** Add `web/src/overlay/live/register.ts`: ask the app for the backend (`office.backendRequest`), open `createLiveClient` on `companion.ptt` down, map up/cancel, receive mic PCM from the app, play speech, and `dispatch` each socket event into `reduceNotch`. One vitest through a fake socket.
2. **Finding 2 (major).** Rework `brain.approve()` to decide on the structured tool identity, not the title text; add the `polly-companion; rm -rf ~` test.
3. **Finding 3 (major).** Make by-id agent routes 404 for hidden agents; add a test per route.
4. **Finding 4 (major).** Stop saving screen text (and ideally hidden transcripts) in the agent store; clear `current_task` for hidden agents; add a test that the saved transcript lacks the screen text.
5. **Finding 5 (major).** Covered by 1: add a test or Mac check that a real turn drives Thinking, Speaking and the step rows.

Then the cheap minors in the same pass if time allows: 6 (re-check after attach), 7 (delete hooks never skip the folder), 12 (lock before `agent()`).

Skipped or not checked: the actual Swift build, any real Gemini or harness run, the Vertex path, real ACP mode ids, Mac checks; Windows-only failures are confirmed only on this host (Windows), not on a Mac.
