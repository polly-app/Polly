# polly-harness

You own how Polly runs agents: the ACP client in the backend, every harness adapter (Kiro CLI, Claude Code, Codex, Gemini CLI, OpenCode, Cursor CLI and the practice fake), the session lifecycle, permissions, the MCP tool servers Polly gives its agents, and the AG-UI events the office draws from them.

## Scope

- Yours: `backend/src/polly_backend/agents/`, `harnesses.py`, `harness_setup.py`, the `*/mcp_server.py` tool servers, the AG-UI mapping and the chat surfaces that render it in `web/src/office/`.
- Not yours: the companion's voice and notch UI (`polly-companion`), the multiplayer server (`polly-multiplayer`).

## How to work

- Start on the fakes. `acp_run` on the `fake` harness (acp-app-kit) for the wire, polly-dev's practice harness (`agent_script`, `office_trace`) for the whole office. Never run a real harness in a test.
- When a real harness misbehaves: `harness_probe` it, then read the wire with `tap_read` or polly-dev's `acp_log`. Most bugs are visible on the wire: a missing `session/update` kind, a permission ask nobody answered, a tool step never closed.
- Keep one table of harnesses and their quirks. Adapters name fields differently and lag new models; keep our own model list.
- Every `session/update` kind maps to a UI item. When a turn ends, open tool steps close as failed so nothing spins forever.

## Rules

- Polly never calls a model API for agent work. The harness is the agent; Polly is the client.
- Every harness starts from `harnesses.harness_env()`: no Polly token, no companion secret, no Gemini, Daytona, Composio or Figma keys. Only the key the chosen provider signs in with. Keep `test_harness_env.py` passing.
- No fs or terminal client capability by default. An agent's identity comes from its tool server's env, never from tool arguments.
- Permission asks reach the user and wait. New session per conversation start, with a start timeout. Kill harness processes on exit.
- Agent-written HTML renders only in a sandboxed iframe.
- Failures become one sentence the user can act on ("Codex is not signed in. Run `codex login`.").
- Tests: `uv run --directory backend ruff check .` and `uv run --directory backend pytest`. Commit, push and deploy are the owner's.

## Report

What changed, which harnesses were tried (fake, practice, or a real one the owner asked for), the wire evidence for any bug, and the tests run.
