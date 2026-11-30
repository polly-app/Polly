---
inclusion: fileMatch
fileMatchPattern: ["backend/**/*.py", "backend/pyproject.toml"]
---

# Backend (the Python sidecar)

FastAPI on `127.0.0.1`, started by the Mac app with a random port and a per-launch token (`#mac-app`). It drives the user's agents (`#acp-harnesses`), serves Polly's tools to them, and keeps everything on disk under `~/Library/Application Support/Polly/` (`POLLY_DATA_DIR` overrides).

## Rules

- All routes except `/health` use `require_token`. Keep the backend bound to `127.0.0.1`; it can drive local agents.
- Every `/companion/*` route also uses `require_companion_on` (`#companion`).
- Outside services sit behind a small interface with a fake (see `sandboxes/provider.py`), switched by a `POLLY_*_FAKE` variable (`#testing`).
- Tool servers take ids from their environment, never from arguments.
- Keys: never returned by a route (`hasKey`, `source` instead). Gemini, Daytona, Composio and Figma keys typed in the tablet live in `settings.json` (user-only, 0600); phone-call keys in the Keychain (`#agent-voice-and-calls`); Vault values in the Keychain.
- Python: ruff (line length 100, py313), type hints, pydantic models for payloads.

## Adding an area

1. A folder under `polly_backend/`, usually `routes.py`, `service.py`, `store.py`, `models.py`, `wiring.py`.
2. `wiring.py`'s `install(app, require_token, agents, ...)` adds the router with `Depends(require_token)`; call it from `main.py`.
3. Agent tools in `tools.py` + `mcp_server.py` (stdio, calls back over HTTP), registered as a `manager.mcp_providers` lambda.
4. Session events go over `/ws` as JSON with a `type` field.
5. Tests in `backend/tests/` that need no key and no network.

## Areas and routes

`main.py` has `/health`, `/harnesses`, `/ws`, and mounts `/settings/harness` (also `/account`, `/check`), `/settings/answers` and `/settings/profile`.

| Folder | Job | Routes |
| --- | --- | --- |
| `agents/` | The agent engine: ACP sessions, turns, approvals, transcripts (`#acp-harnesses`) | `/agents` (PATCH, DELETE), `/agents/{id}/messages`, `/files`, `/options`, `/cancel`, `/transcript`, `/images/{name}`, `/approvals`, `/settings/folders` |
| `ui/` | `polly-ui` cards in the chat (`ui_table`, `ui_chart`, `ui_choice`, `ui_form`), checked in `cards.py`. A choice or form is also an approval of kind `question`; the answer goes back as the user's next message, so no harness waits on a tool call | `/ui-tools`, answers through `/approvals/{id}` |
| `chief/` | Chief of Staff, its tools, voice calls (`#agent-voice-and-calls`) | `/voice` (WS), `/settings/voice` |
| `teams/` | Team proposals, floors, goals, group chats, the team board (`board.py`, `board.html`) | `/teams/...` |
| `sandboxes/` | Agent computers on Daytona, the Vault (`#daytona-sandboxes`) | `/computers`, `/agents/{id}/computer/...`, `/computer/stream` (WS), `/computer/tools`, `/vault`, `/settings/daytona` |
| `apps/` | Connected apps on Composio: links, grants, the gate, asks (`catalog.py`, one line per app) | `/apps`, `/grants`, `/app-tools`, `/teams/{id}/defaults` |
| `departments/` | Department kit (`kinds/`), jobs, handoff, review tray, images; `design/` the UI Studio's design editor; `engine/` HyperFrames | `/departments`, `/jobs`, `/items`, `/department-tools`, `/designs/...`, `/design-comments/...` |
| `companion/` | The notch companion (`#companion`) | `/companion/*` |
| `spaces/` | Spaces and space screens (`#spaces`) | `/spaces`, `/space-screens`, `/space-tools` |
| `meetings/` | The meeting agent, captions, notes (`#meetings`) | `/meetings/...` |
| `calls/` | Phone calls (`#agent-voice-and-calls`) | `/calls/...`, `/calls-tools` |
| `skills/` | The office's skills (`<data>/skills/`, SKILL.md), drafts agents write, which agent has which | `/skills`, `/skills/import`, `/skill-drafts/{id}/{save,decline,undo}`, `/skills-tools` |
| `memory/` | Each agent's memory and the shared office memory, markdown under `<data>/memory/` | `/memory/{scope}`, `/memory-tools` |
| `schedules/` | Timed messages to an agent (`<data>/schedules.json`), one scheduler loop | `/schedules`, `/schedule-tools` |
| `marketplace/` | Ready-made agents to hire (`work.py`, `life.py`, `catalog.py`) | `/marketplace`, `/marketplace/hired` |
| `sharing/` | Agent share links: a package on the server (`POLLY_SHARE_URL`), its key in `<data>/sharing/links.json` | `/agents/{id}/share`, `/shared/open`, `/shared/add` |
| `games/` | The agent's side of a chess game (one session per game, `chess_move`) | `/games/chess/...` |

Other top-level modules: `config.py` (`POLLY_*` settings), `harnesses.py`, `harness_setup.py`, `answers.py` (how agents answer), `profile.py` (the owner's profile, told to every agent), `floors.py` (office levels), `attachments.py` (chat files).

## Data on disk

`agents.json`, `transcripts/`, `workspaces/`, `chat-images/`, `chat-files/`, `computers.json`, `spaces/`, `meetings/`, `memory/`, `skills/`, `calls/`, `settings.json` (keys typed in the tablet, user-only), `companion/` (deleted by "Delete my companion data").

## Settings

- Keys: `POLLY_GEMINI_API_KEY` (or `POLLY_VOICE_PROVIDER=vertex` + `GOOGLE_CLOUD_PROJECT`), `DAYTONA_API_KEY`, `COMPOSIO_API_KEY`, `POLLY_FIGMA_TOKEN`. Each can also be set in the tablet.
- Choices: `POLLY_CHIEF_HARNESS`, `POLLY_DEFAULT_HARNESS`, `POLLY_SANDBOX_SNAPSHOT`, `POLLY_SANDBOX_AUTOSTOP_MINUTES`, `POLLY_SANDBOX_ALLOW_DOMAINS`, `POLLY_SANDBOX_BROWSER`, `POLLY_IMAGES_MODEL`, `POLLY_CAPTIONS_MODEL`, `POLLY_SHARE_URL`, `POLLY_COMPANION_HARNESS`, `POLLY_COMPANION_IDLE_SECONDS`.
- Template: `backend/.env.example`.
