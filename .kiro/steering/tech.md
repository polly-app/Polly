---
inclusion: always
---

# Tech stack, commands and hard rules

## Stack

| Part | Tech |
| --- | --- |
| `apps/macos` | Swift 6.0, SwiftUI + AppKit, macOS 26.0 target, Xcode 27, XcodeGen, `@Observable` / `@MainActor` state. Details: `#mac-app` |
| `web` | TypeScript 7, React 19, Three.js 0.187 via `@react-three/fiber` 9 and `@react-three/drei` 10, Vite 8, vitest 5, `partysocket` 1.3.0, `livekit-client` 2.24.1, `chess.js` 1.4.0, `katex` 0.16.22, `uqr` 0.1.3, `fast-check` (property tests), `react-markdown` + `remark-gfm` + `highlight.js`; agent chat on `@copilotkit/react-core` 1.90 (headless `/v2`) with `@ag-ui/client` / `@ag-ui/core` 1.0.5. zod stays on 3.25 so CopilotKit and AG-UI share one `@ag-ui/client`. pnpm, Node 24 |
| `backend` | Python >= 3.13, FastAPI, uvicorn, pydantic-settings, `agent-client-protocol`, `composio`, `daytona<1`, `google-genai`, httpx, `keyring`, uv, ruff. Details: `#backend`, `#acp-harnesses` |
| `server` | TypeScript 5.9 on Node 24 Lambdas (arm64), `@aws-sdk/*` v3, `livekit-server-sdk` 2.20, vitest 4. Details: `#multiplayer-aws` |
| `infra` | AWS CDK 2 in TypeScript (`aws-cdk-lib` 2.278), one stack per stage, `us-east-1` by default |
| Asset tools | Blender (headless), gltf-transform, Khronos `toktx` (KTX2). Details: `#3d-assets` |
| `tools/dev-mcp` | Dev-only stdio MCP server `polly-dev` (Node + TS via `tsx`, `@modelcontextprotocol/sdk`, `playwright-core`). Kiro starts it from `.kiro/settings/mcp.json`. Details: `#dev-mcp` |

## Commands (from the repo root)

- `make setup`: `uv sync`, `pnpm install` (web and server), generate `Polly.xcodeproj`.
- `make run`: build everything, quit any running Polly, launch the app. `make build` builds without launching.
- `make web-dev`: Vite on `localhost:5173` (strict port). `make backend-dev`: backend alone on port 8765, token `dev`.
- `make server-dev`: the multiplayer server in memory on `localhost:8787`.
- `make server-deploy`: `web-build` then `cdk deploy` (`STAGE=test` for a throwaway stage, `RESERVED=0` for a small account). Check a deploy with `cd server && pnpm smoke <site>`.
- `make project`: regenerate the Xcode project from `apps/macos/project.yml`; `make xcode` also opens it. `make clean` removes `web/dist` and `apps/macos/build`.
- Checks: `cd web && pnpm typecheck && pnpm test`, `cd backend && uv run ruff check . && uv run pytest`, `cd server && pnpm typecheck && pnpm test`, `cd infra && pnpm test`, `cd tools/dev-mcp && pnpm typecheck && pnpm test`. More in `#testing`.
- Assets (`cd web`): `pnpm assets` (KTX2 / meshopt into `public/models-opt/`), `pnpm bake` (lightmaps), `pnpm bake:ao`, `pnpm textures`.

## How the pieces connect

- **Three processes on the Mac.** The Swift app spawns the Python backend as a sidecar (Debug builds only) on `127.0.0.1` with a random port and a per-launch token, and loads the web surfaces in WKWebViews. Details: `#mac-app`.
- **Web to backend.** The office page talks to the backend over HTTP and `/ws` with the token. With no backend it runs on demo data.
- **Agents.** The backend drives the user's CLIs over ACP and gives each agent Polly's own tools as stdio MCP servers (`*/mcp_server.py`) that call back into the backend. Polly's tools never hand an agent a Daytona, Composio, Gemini, ElevenLabs or Twilio key, and every harness process starts without Polly's own secrets (`harnesses.harness_env`, `SECRET_ENV`: the backend token above all). Details: `#acp-harnesses`.
- **Multiplayer.** `server/` is a public serverless server on AWS for presence, games, meetings, phone pads and share links. No agent data goes there. Details: `#multiplayer-aws`.
- **Outside services.** Gemini Live (voice), LiveKit (people's voice and video), Daytona (agent computers), Composio (apps), ElevenLabs + Twilio (phone calls). Each sits behind a small interface with a stand-in. Before writing against a library or service API, read its current docs through Context7 (AWS through `aws-mcp`); do not guess model names or API shapes.

## Hard rules

1. **`Polly.xcodeproj` is generated and git-ignored.** Never edit it. Change `apps/macos/project.yml` and run `make project`.
2. **Brand tokens live in three files and change together:** `apps/macos/Polly/App/Brand.swift`, `web/src/shared/base.css` (`--polly-*`) and `web/src/shared/brand.ts`. Never hard-code a brand hex elsewhere. No pink. See `#design`.
3. **The backend stays on `127.0.0.1` and token-protected.** It can drive local agents. Do not change the ready line (`POLLY_BACKEND_READY port=<n>`), the `POLLY_` env names or the token check without changing both sides.
4. **The app stays unsandboxed** (`ENABLE_USER_SCRIPT_SANDBOXING: NO` is needed for the web copy script).
5. **Never commit** `web/dist`, `apps/macos/build`, `.env`, `server/.dev.vars`, `infra/cdk.out`, `infra/.build`, or any key. Keys live in the Keychain, the user-only `settings.json`, or Parameter Store.
6. **The server stays serverless and pay per use.** No always-on servers, no timers or polling while a room is idle, every resource goes with `cdk destroy`.
7. **Untrusted content stays boxed.** Agent-written HTML (spaces, boards, lessons) runs only in a sandboxed frame with no network (`#spaces`). Screen text the companion reads is untrusted and never written to disk (`#companion`); Private Intelligence's memory is the one encrypted exception, from the sources the user turns on.
8. **Tool servers take ids from their environment, never from arguments.** An agent cannot act as another agent, team or meeting.
9. **Tests never need a real key, socket or network.** Every outside service has a `POLLY_*_FAKE` stand-in (`#testing`).
10. **Privacy-sensitive features have their own rules.** Read `#companion` before touching the notch companion and `#meetings` before touching the meeting agent or captions.

## Code style

- `.editorconfig`: UTF-8, LF, final newline, 2-space indent, 4 spaces for Swift and Python, tabs in the Makefile.
- Python: ruff, line length 100, type hints, pydantic models for API payloads.
- TypeScript: ES modules, function components, strict `tsc` (`make web-build` fails on type errors). Pure logic in plain `.ts` files with tests beside it.
- Swift: logic that can be tested goes in a package with no UI (`PollyCompanionCore`); views stay thin.
