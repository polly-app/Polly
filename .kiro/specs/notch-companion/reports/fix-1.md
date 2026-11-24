# Fix 1: fixes for review 1 (M1, M5, M2, M6)

Branch `spaces`. Findings 1 to 16 of `review-1.md`: 12 fixed, 4 declined or noted.

| # | Result | Where |
| --- | --- | --- |
| 1 | Fixed | `web/src/overlay/live/register.ts` (new, found by `features.ts`): asks `office.backendRequest`, takes `office.backend` (loopback only), opens the Live client on `companion.ptt` down, maps up and cancel, takes mic frames from the app as `companion.mic { pcm }` (base64 PCM16, 16 kHz; the app side is M3), plays speech, and dispatches every socket event (and a lost socket) into the notch reducer. `live/client.ts` gained `onEvent`. Test: `live/__tests__/register.test.ts` (fake socket). |
| 2 | Fixed | `companion/brain.py` `is_companion_tool`: refuses ACP kinds execute/edit/delete/move/fetch/switch_mode; the identity (`_meta` tool name, else title) must match the whole of `mcp__polly-companion__<tool>` or `polly-companion: <tool>`, and the tool must be in `registry.tools("brain")`. `Approval` has `tool_kind`, `tool_name` (not sent, not saved), filled in `agents/session.py`. Test: `test_the_gate_judges_the_tool_identity...` incl. `polly-companion; rm -rf ~`. |
| 3 | Fixed | `AgentManager.require_staff`, called first in all 9 by-id routes in `agents/routes.py`. Test: `test_every_by_id_agent_route_answers_404_for_the_hidden_brain`. |
| 4 | Fixed | `manager.prompt(..., saved=)`: the brain saves the task, not the wrapped screen text. `set_state` keeps `current_task` empty for hidden agents. Test: `test_screen_text_is_never_saved...` (scans every saved file). |
| 5 | Fixed | `register.test.ts` "a real turn drives Listening, Thinking, Speaking and the step rows". A Mac check (real app turn) stays open with M3. |
| 6 | Fixed | `live_routes.py` re-checks `svc.is_on` after `attach`, closes with 1008. (Not unit tested: the window is a few microseconds.) |
| 7 | Fixed | `service.delete_data` runs every hook in `try/except`, always deletes the folder, returns the failed hooks; the route adds `deleteFailed`. Test in `test_companion_settings.py`. |
| 8 | Noted | Nothing to change now; M4's settings panel must send `""` or use a reset route. Recorded here. |
| 9 | Declined (fail closed) | The mode ids are guesses until the Mac check; refusing to start would make the brain unusable on every harness. The gate (finding 2) is now the strong part, and the mode check is listed as Mac check 3 in tasks.md M6. |
| 10 | Marked | `tasks.md` M6 Mac check 3: `warm()` and `warm_brain` are not wired yet. |
| 11 | Noted | No code. Expected until M7/M10. |
| 12 | Fixed | `Brain.ask` takes the run lock before `agent()`. |
| 13 | Declined | Cannot be checked without a key or Vertex account; the fix would be a guess that may disable a working feature. Stays on the M5 Mac check. |
| 14 | Fixed | `CompanionLive` silence watchdog (`reply_seconds`, 45 s): after a key-up with no event, no tool and no key held, it sends `no_answer` and closes. Any event restarts the count. Test: `test_a_model_that_never_answers_is_given_up_on`. |
| 15 | Noted | The sprite is the visor stand-in, not a parrot. For the owner's list. |
| 16 | Fixed | `Package.swift`: `.macOS("26.0")` (Swift not compiled here). |

## Tests (Windows host)

- Backend: `test_companion_*`, `test_chief*`, `test_agent*`, `test_voice*`: 87 passed, 4 failed. The 4 are the confirmed Windows-only ones (`test_chief::test_mcp_tool_server_over_stdio`, `test_agent_folders::..._moves_it`, two in `test_voice`), unchanged.
- New backend tests: 6 (gate, hidden 404, screen text not saved, watchdog, failing delete hook) and the `companion` test now registers its tool.
- `ruff check .`: clean.
- Web: `vitest run src/overlay`: 3 files, 39 passed (4 new). `tsc --noEmit`: clean.

## Decisions

- The mic reaches the page as `companion.mic` over the bridge (base64). M3 must send it.
- `test_screen_text_is_wrapped...` now spies on `manager.prompt`, since the transcript no longer holds the wrapped text.

Not checked: Swift build, real harnesses, Gemini, Vertex, Mac behaviour.
