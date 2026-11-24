# Review 3: fix-2, M12, M13, M14, and the whole companion end to end

Reviewer: kirocrew-worker, 2026-11-24. Branch `spaces`, HEAD `8e43c26`. Report only: no code, spec or commit was changed. The temporary worktree `r3wt` was removed (see "Cleanup").
Swift was read only (no toolchain on this host).

## Totals

**0 blockers, 3 major, 9 minor.** Review-2's blocker and six majors are fixed and their Python tests fail on the old code (table below). Finding 18 is still open (major 1, exact fix below).

## Check runs (this host, Windows)

| Run | Result |
| --- | --- |
| `uv run python -m pytest` on the 13 `tests/test_companion_*.py` files, listed one by one | 435 passed |
| `uv run ruff check src/polly_backend/companion` | All checks passed |
| `tsc --noEmit -p .` in `web` | exit 0 |
| `vitest run src/overlay` | 9 files, 192 passed |

The 4 failures outside the companion files (review-1) were not rerun.

## 1. Did fix-2 really fix review-2's blocker and six majors?

Method: a detached worktree at `a2f1872^` (= `5f73373`), the new test files and fixtures from `a2f1872` copied over it (`git checkout a2f1872 -- <tests>`), the old `backend/src` on `PYTHONPATH`, one test at a time.

| Review-2 | Test | On the old code |
| --- | --- | --- |
| 1 Blocker, screen text saved | `test_companion_brain.py::test_screen_text_from_the_brains_tools_is_never_saved` | FAILS (`assert all(...)` on the saved files). Fixed on `a2f1872`. |
| 7 Major, `ask_brain` resets stop | `test_companion_computer.py::test_a_stop_holds_until_the_user_speaks_not_until_the_model_calls_ask_brain` | FAILS (`'ok' == 'stopped'`) |
| 3 Major, grant tied to backend's app | `test_companion_computer.py::test_a_grant_is_tied_to_the_front_app_the_app_sees` | FAILS (`'ok' == 'failed'`) |
| 2 Major, spent grant reused | `test_companion_computer.py::test_the_typing_resend_never_reuses_a_spent_grant` | FAILS (resend asks list differs) |
| 5 Major, native socket takeover | `test_companion_native.py::test_a_second_native_connection_cannot_take_the_bridge` | FAILS (`DID NOT RAISE WebSocketDisconnect`) |
| 5 Major, secret | `test_companion_native.py::test_the_per_launch_secret_is_needed_and_is_not_left_in_the_environment` | FAILS (secret still in `environ`) |
| 10 Minor, ask-ended | `test_companion_native.py::test_an_ask_that_ends_sends_ask_ended_so_the_app_can_drop_the_card` | FAILS by hanging (killed at 40 s) |
| 11 Minor, NON_BLOCKING | `test_companion_live.py::test_ask_brain_and_explain_are_non_blocking_and_the_rest_are_not` | FAILS |
| 8, 9 Minor, look taint and names | `test_companion_context.py::test_look_taints_the_task_and_cleans_the_window_and_app_names` | FAILS |
| 4 Major, display capture | Swift only | Not testable here. Not compiled. |
| 6 Major, Esc for explainer | `explain.test.ts` "asks the app to listen for Esc only while a card is open" | Not run on old code (web). The Swift half (`GuideFeature` global Esc monitor) is not compiled. |

Not run on the old code: `test_the_ask_digest_is_the_one_the_app_builds_for_every_op`, `test_the_target_string_is_the_fixture_one`, the secure-paste and action-log-cap tests, and `test_the_native_bridge_asks_the_one_table_not_a_second_one`. They are small; I read them and they assert new behaviour. Fix-2 itself said only the blocker was confirmed failing before; this review adds eight more.

Verdict: the blocker and majors 2, 3, 5 and 7 are fixed in Python and proven by a test that fails before. Majors 3, 2 and 5 also need Swift (`GrantTarget.of`, `NativeBridge.precheck`, `?secret=`); that half is uncompiled (Mac checks 9, 35, 36, 65). Majors 4 and 6 are Swift only, so they stay "fixed on paper" until Mac checks 45 and 74.

## 2. M12 and M13 (suggestions)

| Rule | Where | Result |
| --- | --- | --- |
| One card at a time, 60 s global, 2 min per kind, 6 an hour, ignore twice mutes a day, "Don't show these" | `suggest.py` `Gate.blocked`, `on_action` | Correct. The gate runs before the model and again after it (`late`). Tests cover each. |
| Not while typing, in a call, Meet, mic open elsewhere, deny-listed front app | `proxy_block`, `sharing_likely`, `parse_fact` | Correct. `idle` and `micOther` come from the app (`ProactiveMonitor.swift:180`). |
| Model call gets no tools | `Request.tools = ()`, `gemini_source` passes no `tools` | Correct. A test asserts it. Same client pattern as `locate.py` and `explain.py`. |
| Screen text untrusted | `build_request` uses `brain.wrap_screen_text` (closing tag escaped) | Correct. |
| Screen text never on disk | facts, items, cards in memory; saved: mute table and accepted to-dos | Mostly. See major 2 (to-dos). |
| Apply never sends, refuses a changed field | `_apply`: `comp.snapshot`, fresh `snapshot` op, `field_sig` compare, `type` through `computer.act`, trailing newline stripped | Correct. Goes through the risk table, the Allow card and the action log. A refusal on a changed window title (Gmail puts an unread count in it) is the safe direction. |
| `require_companion_on` on every new route | `suggest_routes.py` router dependency; `POST /fact` is 404 unless fake; no HTTP route applies a card | Correct. Facts and actions come only over `/companion/native`, which needs the secret. |
| A card can only come from a Mac app fact | `native.frame_handlers["fact"]` | Correct. |

Findings: minor 4, minor 5 and major 2 below.

## 3. M14 docs

- `tech.md` routes match `*_routes.py`: `/companion/settings` (GET, PUT), `/consent`, `/data` (DELETE), `/live`, `/native`, `/brain-tools`, `/suggest/adapters`, `/suggest/todos` (GET, DELETE one), `/suggest/fact`. The text says `/companion/suggest/{adapters,todos,fact}`; the `DELETE .../todos/{id}` is not named (minor 9).
- `POLLY_COMPANION_*` names in `tech.md`: `FAKE`, `HARNESS`, `IDLE_SECONDS`, `EXPLAIN_MODEL`, `LOCATE_MODEL`, `SUGGEST_MODEL`, plus `NATIVE_SECRET` (not a setting). They match `config.py` lines 44 to 50 and `backend/.env.example`. Complete.
- Folders in `structure.md` match the tree: Swift `Act Adapters Audio Context Guide Hotkey Notch Proactive`, backend `companion/` with `adapters/`, web `overlay/` with `act demo explain guide hotkey live notch suggest`. Complete.
- `tech.md` hard rule 3 ("No screen text ... goes to `transcripts/`, `companion/` or `/tmp`") disagrees with the code: `todos.json` in `companion/` holds model text drawn from the screen (major 2).
- `reports/M14.md` test counts are stale (353 backend, 181 overlay): now 435 and 192 (minor 9).
- The Mac list in `M14.md` has 94 checks. The order is sensible: the three gates, the rest of the spike, build and XCTest, then the shell and hotkey, real key, grants, screen, guides, computer use, explainers, suggestions, four features on real apps, the off switch, screenshots. Fix-2's checks are folded in at 24, 35 to 37, 45 to 47, 65 to 68. Gaps to add are under "Mac checks to add".

## 4. End to end: one real Live turn

| Step | Code | Reachable in the real app? |
| --- | --- | --- |
| Control + Fn down | `HotkeyMonitor` tap, `HotkeyFeature.onKeyDown` (`CompanionFeatures.swift:49`) calls `ContextReader.prepare` (switches the front app's AX on), then `companion.ptt down` to the page | Yes, if the Swift compiles (Mac check 9) |
| Page opens the socket | `overlay/live` client to `/companion/live?token=` | Yes |
| Backend | `live_routes` -> `CompanionLive.key_down` (`live.py:388`): `computer.begin_task()`, then `lifecycle.key_down` opens the Gemini Live session (manual activity) | Only with a key. Tests use `fake.py`. |
| `look` | `tools_look` -> native `snapshot` op -> `ContextReader` -> wrapped screen text, image before result, taint check, safe names | Yes |
| `guide`, `locate` | `tools_guide`, `tools_locate` -> page shapes, `GuideAnchors` | Yes. `locate` needs the vision model and a key. |
| `explain` | `tools_explain` -> builder -> page 3D or 2D card; Esc through `explain.watch` and `GuideFeature` | Yes |
| `ask_brain` | `tools_brain` -> `brain.py` -> hidden agent on the user's harness -> `polly-companion` tools (`act`, `snapshot`) -> `computer.act` -> risk table -> Allow card -> `GrantStore` -> `ActFeature` | Yes, with a real harness (never run) |
| Suggestions | `ProactiveMonitor` -> `fact` frame -> `suggest.on_fact` -> card -> page -> `companion.suggest.action` -> `ProactiveFeature` -> `suggest-action` -> `on_action` | Yes |

Reachable only from tests: `POST /companion/suggest/fact` (by design, fake only), `fake_source`, `fake_brain_agent`, `FakeNativeBridge`. Nothing else found. Every tool and card the model or app can reach has a Swift or page sender (I checked `todo-done`, `never`, `copy`, `expire`, `ask-ended`).

M8's gap (no context read at key-down): half closed. Fix-2 added the AX switch at key-down (`prepare`, so the first `look` is not empty in Chrome) and a prompt line (`live.py:55`) telling the model to call `look` first for "this" and "here". There is still no automatic read at key-down; the model must choose to call `look`. Requirement 3.1 says "on a turn, the app SHALL read"; the code reads only when `look` is called. Open as minor 6. Check 47 tests the Chrome half only.

## 5. Steering rules

No hex, `rgb(`, `Color(` or `NSColor(` in `web/src/overlay` (non-test), the companion settings group or `Features/Companion/**/*.swift`. No pink. No status dots: the `border-radius: 50%` hits are a 16 px mark in the explainer and a badge on a guide chip, not state dots. Clean.

## 6. Swift since review-2

New: `Adapters/GenericReader.swift`, `Adapters/SheetsReader.swift`, `Proactive/ProactiveMonitor.swift`, and edits to `ProactiveFeature.swift`, `CompanionFeatures.swift`, `ContextReader.swift`, `NativeBridge.swift`. `project.yml` takes `path: Polly` and `PollyTests` as directories, so every new file is in its target. `PollyCompanionCore` sources are picked up by the package. Fixtures are a resources path. No file is missing.

Read for errors (no compiler):
- `GenericReader.swift:64` ff: reads `selection.focusedSecure` and skips secure elements. Good. Roles for Mail and Calendar are guesses (already Mac check 86).
- `ProactiveMonitor.swift:180`: `"settledMs": 1500` is a constant, so the backend's `SETTLE_MS` test is always met. The real wait is in Swift. Harmless, see minor 5.
- `ProactiveMonitor.swift:188` ff: `micRunningElsewhere()` reads `kAudioDevicePropertyDeviceIsRunningSomewhere`. It is also true while Polly itself holds the mic; the comment says that is intended.
- Nothing else looked wrong by reading. Concurrency annotations (`@MainActor` enums, `nonisolated` on `blockedReason`) are the usual compile risk and are already named in Mac check 9.

## Findings

### Blocker

None.

### Major

**1. Major. Review-2 finding 18, still open. `backend/src/polly_backend/companion/routes.py:20` (`PUT /companion/settings`), `web/src/office/settings/CompanionGroup.tsx:182`.**
Anything with the token (the brain's tool server holds it) can send `{"computerUse": true}` and switch on "Let Polly use my Mac". The conductor decided only the app (`messageHandlers.polly`) may turn it on. Exact fix for fix-3:
1. `routes.py` `put_settings`: before `svc.update`, `if patch.computer_use is True: raise HTTPException(403, "computer-use-only-from-the-app")`. Turning it off over HTTP stays allowed.
2. `suggest.py` is not the place; put the handler in `native.py` or a new `companion/settings_frames.py` that registers `native.frame_handlers["set-computer-use"]`. It takes `{"on": true}` and calls `svc.update(SettingsPatch(computer_use=True))`. The native socket needs the per-launch secret, so a token holder cannot send it.
3. Swift: `CompanionController` (the `office.*` message owner) or `ProactiveFeature`-style handler accepts a page message `companion.computerUse.enable` that comes from `messageHandlers.polly`, shows a native confirm (`NSAlert`: "Let Polly use your Mac? Polly will still ask before each new app"), and only on Allow sends `["type": "set-computer-use", "on": true]` through `NativeBridge`. Then it pushes the new settings to the page.
4. `CompanionGroup.tsx`: the switch, when turned on, calls `send({ type: "companion.computerUse.enable" })` (from `shared/bridge.ts`) and refreshes `GET /companion/settings`; turning off keeps `patch({ computerUse: false })`. In a plain browser `send` only logs, so the switch stays off there, which is the intent.
5. Tests: pytest, `PUT {"computerUse": true}` -> 403 and the setting unchanged; a `set-computer-use` frame on a fake native socket turns it on. vitest: the switch sends the bridge message and does not call `PUT` when turning on. Add a Mac check: from `curl` the PUT is refused; from the switch an `NSAlert` shows.
Also remove "Planned for fix-3" from the open items in `M14.md` once done.

**2. Major. `backend/src/polly_backend/companion/suggest.py:466` (`on_action`, `accept`), `TodoStore`; `.kiro/steering/tech.md` companion hard rule 3.**
Accepting a to-do writes `card.body`, text the model drew from the screen, to `companion/todos.json`. Hard rule 3 and requirement 3.4 say no screen text goes to `companion/`. The user did press Accept and the module docstring lists `todos.json` as saved, so this may be right, but the rule text and `design.md`'s data table do not say so, and the "scan every file" test excludes it by never accepting a to-do with screen text.
Fix: the conductor decides one way. (a) Keep it: add one sentence to hard rule 3 in `tech.md`, to `design.md`'s privacy table and to the consent screen ("To-dos you accept are kept until you delete them"), and add a test that `todos.json` holds only accepted text of at most 200 characters. (b) Drop it: keep to-dos in memory only. I recommend (a): the user asked for the list, and "Delete my companion data" removes it.

**3. Major. Mac check list, `reports/M14.md` checks 33 to 37, 56.**
Finding 18's check is missing (the list lists it as known open at the foot but has no step to prove the fix), and check 36 uses `websocat ... ?token=<token>` with no `secret`: it passes only because a native connection is already open, not because the secret is needed. Fix: add the checks under "Mac checks to add" below.

### Minor

**4. Minor. `suggest.py` `on_fact` (`self._remember(seen_key, now)` before the model call).** A model failure (`model-failed`) or a `late` result still marks the text seen for 24 h, so the card is never retried. Fix: call `_remember` after a successful parse, or drop the key on `model-failed`.

**5. Minor. `ProactiveMonitor.swift:180`.** `settledMs` is the constant 1500, so the backend's check proves nothing. Fix: send the real time since the last change, or delete the field and the backend check.

**6. Minor. `live.py:388` and `tools_look.py`.** No automatic read at key-down (see section 4). Fix: either have `key_down` ask the bridge for one capped `snapshot` and hand it to the Live session as the first context, or change requirement 3.1 to "when asked to look". Needs a conductor decision.

**7. Minor. `test_companion_native.py::test_an_ask_that_ends_sends_ask_ended...`.** On a regression it hangs instead of failing (awaits a frame that never comes). Fix: wrap the receive in `asyncio.wait_for(..., 3)`.

**8. Minor. `routes.py` `PUT /companion/settings`.** The same token route can clear `muted_kinds` and shrink `deny_apps`, which re-enables a muted card or a deny-listed app. Same trust model as finding 18, lower impact. Fix with item 1: refuse `deny_apps` removals and `muted_kinds` changes from HTTP, or accept them only on the native socket.

**9. Minor. Docs.** `tech.md` does not name `DELETE /companion/suggest/todos/{id}` and says nothing of `POST .../fact` being fake-only; `M14.md` test counts are stale (435 backend, 192 overlay now). Fix: one line each.

**10. Minor. `suggest.py` `on_action` (`expire`).** An `expire` action does not count as an ignore, so a card the user never touches never builds toward the mute. That fits "ignore twice", so no change needed. Listed so the owner knows the 45 s timeout is not a vote.

**11. Minor. Cleanup note.** `git worktree remove --force` and `prune` printed `Permission denied` for two stale admin folders `.git/worktrees/r3wt` and `.git/worktrees/r3wt1` (left by the killed run; a Windows file lock). `git worktree list` shows only the main tree. Deleting those two empty folders by hand is safe once nothing holds them.

**12. Minor. Fix-2 report.** It says only the blocker was shown failing before. Section 1 shows nine more failing; fix-3 need not redo that.

## Fix list for the fix-3 worker

1. Finding 18, steps 1 to 5 above (major 1). Include the Swift `NSAlert`, the `set-computer-use` frame and the tests.
2. Decide and apply major 2 (recommended: document `todos.json` as the one allowed file and test its limits).
3. Add the Mac checks below to `M14.md` and `tasks.md`; change check 36 to include a run with the secret removed.
4. `suggest.py`: `_remember` only after a parsed answer (minor 4).
5. `ProactiveMonitor.swift`: send the real settle time or drop the field (minor 5).
6. Decide minor 6 (key-down read) and either build it or edit requirement 3.1.
7. Add a 3 s `wait_for` in `test_an_ask_that_ends_sends_ask_ended...` (minor 7).
8. Refuse `muted_kinds` and `deny_apps` loosening over HTTP (minor 8), together with item 1.
9. Update `tech.md` (todos DELETE, fake-only fact) and the test counts in `M14.md` (minor 9).
10. Re-run: the 13 companion test files, `ruff check src/polly_backend/companion`, `tsc --noEmit`, `vitest run src/overlay`.

## Mac checks to add

- **A. Finding 18.** `curl -X PUT .../companion/settings -d '{"computerUse":true}'` with the token. Pass: 403, switch still off. Turn the switch on in Settings. Pass: the native confirm shows; Deny leaves it off; Allow turns it on.
- **B. Check 36 with the secret.** `websocat` with a wrong `secret`: refused. With no companion open and no secret: refused.
- **C. Suggestion gate limits.** Make two Gmail tasks in 30 s: one card. Wait 61 s and make a second task: a second card (different kind) and not another to-do inside 2 min. Reach 6 cards in an hour: the seventh waits.
- **D. Don't show these.** Press it on a to-do card. Pass: no more to-do cards until reset, and it survives a restart.
- **E. Deny-listed front app.** Add Mail to the deny list, open a mail with a task. Pass: no card and no `fact` in the backend log.
- **F. Changed field.** Apply a draft, but first type one letter in the reply field. Pass: "The field changed", nothing filled. Also change the window title (open a second mail) and press Apply. Pass: refused.
- **G. To-do file.** Accept a to-do, then open `~/Library/Application Support/Polly/companion/todos.json`. Pass: only accepted text, at most 200 characters each. "Delete my companion data" removes it.
- **H. Key-down read.** Hold the keys in Chrome on a page and say "summarise this". Pass: Polly calls `look` once and answers from the page (this covers minor 6).
- **I. Mic elsewhere.** Start a voice memo in another app. Pass: no suggestion card while it records.

Not checked in this review: any Mac behaviour, the Swift build, a real model or key, the vitest test of review-2's Esc fix on the old code, and the four test failures outside the companion files.
