---
inclusion: fileMatch
fileMatchPattern: ["backend/src/polly_backend/agents/**", "backend/src/polly_backend/harnesses.py", "backend/src/polly_backend/harness_setup.py", "backend/src/polly_backend/answers.py", "backend/src/polly_backend/attachments.py", "backend/src/polly_backend/*/mcp_server.py", "web/src/office/harness/**", "web/src/office/hub/chat/agui.ts", "web/src/office/agents/agentEvents.ts", "backend/tests/fake_acp_agent.py"]
---

# Agents on the user's own harnesses (ACP)

Polly has no agent loop. Every agent is a real coding-agent CLI the user already has, driven over the Agent Client Protocol (JSON-RPC over stdio, the `agent-client-protocol` Python package). Polly is the ACP **client**: it starts the harness, sends prompts, streams updates, answers permission asks, and gives each agent Polly's own tools as stdio MCP servers. The same pipeline runs staff agents, the Chief, the hidden companion brain and scout, meeting sessions and chess games.

## Harnesses (`harnesses.py`)

| id | ACP command | Sign-in, model and effort |
| --- | --- | --- |
| `kiro` | `kiro-cli acp` | `kiro-cli login` (Builder ID, Google or GitHub). Listed first. Model and effort come over ACP options |
| `claude-code` | `npx -y @agentclientprotocol/claude-agent-acp@latest` | `claude auth status --json`; `ANTHROPIC_MODEL`, `CLAUDE_CODE_EFFORT_LEVEL`; Polly keeps its own model list (Fable 5.2, Opus 5.5, Sonnet 5.5) because adapters lag |
| `codex` | `npx -y @agentclientprotocol/codex-acp@latest` | effort over ACP |
| `cursor` | `agent acp` | the binary is `agent` |
| `gemini` | `gemini --acp` | `GEMINI_MODEL` |
| `opencode` | `opencode acp` | |
| `goose` | `goose acp` | `GOOSE_PROVIDER` via `extra`, `GOOSE_MODEL` |
| `hermes` | `hermes acp` | leaves out its messaging and cron tools in ACP mode |
| `practice` | `python -m polly_backend.agents.practice_agent` | only with `POLLY_PRACTICE_HARNESS=1`; acts out turns with no account |

- `Harness` fields: `id, name, requires` (binary), `command`, `docs`, `account`, `sign_in`, `providers`, `effort`, `model_env`, `models`, `install`, `account_status`. `Provider` holds API-key env names; `_compat()` makes Anthropic-compatible providers.
- `default_id()`: `POLLY_DEFAULT_HARNESS`, else the first installed, preferring Claude Code then Codex. `search_path()` adds `~/.local/bin` and Homebrew for GUI launches.
- OpenClaw is left out on purpose: its ACP bridge cannot take the tools Polly gives each agent.
- **Never offer Haiku** (`never_offered`). Show current, versioned model names.

## One office harness (`harness_setup.py`)

- Every staff agent runs on the office's one harness from Settings (`harness_setup.harness_id()`). `change_harness` refuses any other; `set_option` refuses `model` and `thought_level` ("Change them in Settings").
- `run()` builds the session environment: it first unsets every variable of every provider, then sets the chosen provider's key. `apply_model_effort` sends model and effort as ACP `choices` when the harness offers them as options (matched by category, then name), else as env variables.
- `check()` (`POST /settings/harness/check`) starts the harness in a temp folder to prove it works.

## A turn, end to end

1. `POST /agents/{id}/messages` → `AgentManager.send` (`agents/manager.py`): attachments resolved, the user message recorded, `_turn` started as a task.
2. `_turn` holds the agent's lock (one turn at a time; a message queued before Clear is dropped by `generation`), sets `working`, snapshots the folder, gets a session.
3. A live session is reused only if its stamp matches (harness, env, choices, computer access). Otherwise `AcpSession` (`agents/session.py`) spawns the harness, `initialize` with **no fs or terminal capability**, `new_session(cwd, mcp_servers)`, reads `configOptions`, applies saved choices. Start timeout 90 s.
4. ACP has no system prompt, so the first prompt is the preamble (`preamble_of`, `answers.instructions()`, each area's `preamble_parts`) plus the text. A changed answer style is a note on the next message.
5. `session_update` maps ACP updates to Polly items and events on `/ws`:

| ACP update | Polly | Event |
| --- | --- | --- |
| `AgentMessageChunk` | streaming `Message` (images saved by hash) | `agent.message` |
| `AgentThoughtChunk` | `Activity(kind="thought")` | `agent.activity` |
| `ToolCallStart` / `ToolCallProgress` | `Activity(kind="tool")` with diffs, command, output, locations, input (24 k / 8 k caps, `truncated` flag) | `agent.activity` |
| `AgentPlanUpdate` | plan activity | `agent.activity` |
| `ConfigOptionUpdate` / `CurrentModeUpdate` | settings | `agent.options` |

6. End of turn: open steps become `failed`; `refusal`, `max_tokens` or an empty `end_turn` add a failed step ("No reply"); files changed outside tool calls are reported; the transcript is saved. An `AgentError` drops the session and marks the agent `stuck`.
7. Web: `hub/chat/agui.ts` (`toAgUi`) turns items into AG-UI messages: a step is a tool call `acp_<kind>` whose arguments are the whole activity, a card `polly_ui_<type>`, a plan an `activity` of type `PLAN`. CopilotKit draws them headless (`#design-tablet`).

## Tools reach agents as MCP servers

- Areas register `manager.mcp_providers`. Each returns `McpServerStdio(command=sys.executable, args=["-m", "polly_backend.<area>.mcp_server"], env=[POLLY_BACKEND_URL, POLLY_TOKEN, POLLY_AGENT_ID or a session secret])`. The server calls back into the backend over HTTP.
- Every staff agent: `polly-memory`, `polly-spaces`, `polly-ui`, `polly-calls`, `polly-schedules`, `polly-skills`, `polly-apps` (keyed by a session token).
- Some: `polly-computer` (computer access on), `polly-team` (team members), `polly-studio` (studio residents), `polly` (the Chief only).
- Hidden brain: only `polly-companion`. Scout: no tools. Meeting sessions: `polly-meeting` and a read-only `polly-apps`. Games: `polly-games`.
- **Identity comes from the environment, never from tool arguments.** `companion/mcp_server.py` drops `agentId` / `agent_id` arguments, and the backend drops them again.

## Approvals

- `AcpSession.request_permission` → `_Runtime.approve`:
  1. Hidden agents go to `hidden_approver` (`companion.brain.approve`: only exact `polly-companion` tools; never execute, edit, delete, move, fetch or switch_mode).
  2. `auto_approvers` match a server by name (the Chief's own tools pass, except `remove_agent`, `dismiss_team`, `remove_team_member`; `polly-calls` passes because the call card is the real ask).
  3. Otherwise the ask is parked, `approval.requested` goes out, the agent shows `needs_you`, and the user answers in Needs you or the chat (`POST /approvals/{id}`).
- Meetings judge their own asks (`meetings/session.judge`); games allow only `polly-games`.

## Session lifecycle

- Every session is `session/new`; **sessions are never resumed** (no `session/load`).
- Cancel resolves waiting approvals, sends `session/cancel`, and kills the process after 8 s.
- Clear (`DELETE /agents/{id}/messages`) bumps the generation, halts the session, empties the transcript and chat images, emits `agent.cleared`.
- On disk under `~/Library/Application Support/Polly/`: `agents.json`, `transcripts/<id>.json` (last 300 messages; approvals never saved), `workspaces/<id>/`, `chat-images/<id>/`, `chat-files/<id>/`, `folders.json`.
- Attachments are copied to `<cwd>/.polly/attachments/` (with a `.gitignore` of `*`) and named in the prompt; pictures up to 8 MB also go as image blocks when the harness says it takes images.
- The orphan rule: the backend exits when reparented to launchd, so no harness outlives the app.

## Environment

- Every harness process starts from `harnesses.harness_env()`: the backend's environment without Polly's own secrets (`SECRET_ENV`: `POLLY_TOKEN`, `POLLY_COMPANION_NATIVE_SECRET`, Gemini, Daytona, Composio and Figma keys), on the full search path, then the session's `extra_env`. A key the chosen harness's provider signs in with is kept. Tool servers get the token only through their own MCP entry. Tests: `backend/tests/test_harness_env.py`.

## Hidden agents

- `kind:"companion"` (`create_hidden`): never in a staff list, by-id routes answer 404 (`require_staff`), events on `hidden_hub`, activity stripped of detail.
- The brain (`companion/brain.py`) runs on its own harness and model, in the harness's strictest mode (`PERMISSION_MODES`: kiro `kiro_default`, claude-code `default`, codex `read-only`, opencode `plan`, …).

## Adding a harness

1. A `Harness(...)` in `HARNESSES`: ACP command, `requires`, sign-in, providers, and `model_env` / `effort` / `models` only if it does not send them over ACP.
2. Its strict mode in `companion/brain.PERMISSION_MODES`.
3. Its logo in `web/public/logos/harness/` and the `LOGOS` map in `office/agents/HarnessLogo.tsx`.
4. Optionally `marketplace/service.CODE_HARNESSES`.
5. Run it once with `POLLY_ACP_TAP=<dir>`: `agents/acp_tap.py` writes the JSON-RPC traffic as JSONL (env and header values redacted). Check tool names (OpenCode 2 puts them in `name`, not `title`), output keys (Codex uses `aggregated_output`), and code fences (`_unfence`).

## Testing

- `backend/tests/conftest.py` adds a `test-agent` harness (`fake_acp_agent.py`, provider `testai`) and points `POLLY_DEFAULT_HARNESS` / `POLLY_CHIEF_HARNESS` at it. No real CLI or account is needed.
- `cd backend && uv run pytest tests/test_harness_setup.py tests/test_agent_options.py tests/test_turn_failures.py tests/test_clear_chat.py tests/test_rich_chat.py tests/test_attachments.py tests/test_practice_script.py`
- `cd web && pnpm test` covers `hub/chat/__tests__/agui.test.ts`, `harness/__tests__/harnessForm.test.ts`, `agents/__tests__/agentEvents.test.ts`.
- Drive real agents and read the ACP wire with `#dev-mcp` (agents tools, `acp_tap`).

## Do not

- Do not add an agent loop to Polly, or call a model API directly for agent work. Work goes to the user's harness.
- Do not advertise fs or terminal client capabilities.
- Do not let a tool server read an agent, team or meeting id from its arguments.
- Do not let model or effort be set per agent; they belong to the office.
- Do not move a missing folder silently; it is an error.
