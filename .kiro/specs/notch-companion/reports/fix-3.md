# Fix 3: fixes for review 3 (fix-2, M12, M13, M14)

Branch `spaces`. Fix list items 1 to 10 of `review-3.md`. Findings 1 to 9 are fixed, 10 to 12 are left (no change was asked for). Five new Python tests fail on the old `backend/src` and pass now (checked by stashing `backend/src`).

| # | Result | Where and test |
| --- | --- | --- |
| 1 Major (finding 18) | Fixed | `companion/routes.py`: `PUT /companion/settings` with `computerUse: true` answers 403 `computer-use-only-from-the-app`; turning it off stays allowed. The app sends a `set-computer-use` frame on `/companion/native` (needs the per-launch secret), handled in `routes.make_router`. Swift: `CompanionController.enableComputerUse()` shows an `NSAlert`, then sends the frame; `OfficeView` takes `companion.computerUse.enable` from `messageHandlers.polly` and tells the page `companion.settings.changed`; the Mac page's switch calls the same method. Web: `setComputerUse` in `companion.ts` (on sends the bridge message and never PUTs; off PUTs `false`), used by `CompanionGroup.tsx`. Tests: `test_companion_native.py::test_a_set_computer_use_frame_from_the_app_turns_it_on_and_http_cannot`, `test_companion_settings.py::test_http_cannot_turn_computer_use_on_or_loosen_mutes_and_the_deny_list`, `companion.test.ts` "Let Polly use my Mac" (2). Mac check 95. |
| 2 Major (`todos.json`) | Fixed (kept, documented) | Decision (a). `TodoStore` already stored only accepted card text, at most 200 characters and 200 items. `tech.md` hard rule 3 now names it as the one exception; `design.md`'s privacy table has its own row. Tests: `test_companion_suggest.py::test_the_todo_file_caps_the_count_and_the_text_and_holds_only_what_was_given`, `test_the_todo_file_goes_with_delete_my_data`. The consent screen text was not changed (it is pinned word for word and carries a version; changing it would make every user accept again). |
| 3 Major (Mac checks) | Fixed | `reports/M14.md` Part O, checks 95 to 105 (finding 18, check 36 with the secret, gate limits, "Don't show these", deny-listed app, changed field, to-do file, key-down read, mic elsewhere, settle time, HTTP loosening). `tasks.md` M14 item 5 points at them. |
| 4 Minor (seen key) | Fixed | `suggest.py`: `_remember` runs after the model answered, so a failed call is retried. Test: `test_a_failed_model_call_is_retried_and_an_answered_one_is_not`. |
| 5 Minor (`settledMs`) | Fixed (Swift) | `ProactiveMonitor.swift` sends the real quiet time since the last change. Not compiled. Mac check 104. |
| 6 Minor (key-down read) | Fixed | `live.py` `_read_at_key_down`: on key-down one `snapshot` (`image: never`, the app applies M8's caps, deny list, secure fields and private windows) goes to the session through `send_text` as `<untrusted_screen_text>` before the first audio. No bridge, no `send_text`, an empty read, or more than 400 ms: go on without it. It also sets the taint and the brain's context like `look`. `chief/voice.py` `_GeminiSession.send_text` uses `send_realtime_input(text=...)` (not tried against the real API); `fake.ScriptedLive.send_text` for tests. Tests: `test_companion_context.py::test_key_down_hands_one_capped_untrusted_read_...`, `test_a_missing_or_slow_app_does_not_hold_up_the_first_audio`. One older test now reads `mac.asked[-1]` (the key-down read comes first). Requirement 3.1 unchanged. Mac check 102. |
| 7 Minor (hang) | Fixed | `test_an_ask_that_ends_sends_ask_ended...` receives through a thread with a 3 s timeout and fails instead of hanging. |
| 8 Minor (loosening) | Fixed | `routes.loosens`: HTTP may not remove a `denyApps` entry or lower or drop a `mutedKinds` entry (403). Adding stays allowed. Same test as item 1. Side effect: the tablet's and the Mac page's "Remove" on a deny-list app now fail with 403 (no native path yet; listed in M14 open items). One existing round-trip test was changed to keep the defaults. |
| 9 Minor (docs) | Fixed | `tech.md`: `DELETE /companion/suggest/todos/{id}`, `fact` is fake-only, the 403 rules. `M14.md` counts updated. |
| 10 Minor (expire) | Left | The review says no change is needed. |
| 11 Minor (worktrees) | Done | `git worktree prune` still printed `Permission denied`; `Remove-Item -Recurse -Force` on `.git/worktrees/r3wt` and `r3wt1` then worked, and `git worktree list` shows only the main tree. |
| 12 Minor (fix-2 report) | Left | Nothing to do. |

## Tests (Windows host)

- Backend: 13 `test_companion_*` files, `test_chief*.py`, `test_agent_*.py`, `test_clear_chat.py`, `test_harness_setup.py`: 462 passed, 2 failed. The 2 are the known Windows-only ones (`test_chief::test_mcp_tool_server_over_stdio`, `test_agent_folders::..._moves_it`). There is no `test_agents*.py` file.
- `ruff check src/polly_backend/companion src/polly_backend/chief`: clean.
- Web: `tsc --noEmit` clean; `vitest run src/overlay src/office/settings`: 10 files, 208 passed.

## Not checked

The Swift (`CompanionController`, `OfficeView`, `CompanionView`, `ProactiveMonitor`) is not compiled. The `send_realtime_input(text=...)` call was not run against Gemini. The `NSAlert` flow and the page refresh after it are Mac checks 95 and 102.
