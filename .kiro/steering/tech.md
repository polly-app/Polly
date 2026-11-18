# Tech stack and commands

## Stack
| Part | Tech |
| --- | --- |
| `apps/macos` | Swift 6.0, SwiftUI + AppKit, macOS 26.0 deployment target, Xcode 27, XcodeGen, `@Observable` / `@MainActor` state |
| `web` | TypeScript 7, React 19, Three.js 0.187 via `@react-three/fiber` 9 and `@react-three/drei` 10, Vite 8, pnpm, Node 24 |
| `server` | Cloudflare Worker in TypeScript: PartyServer Durable Objects (SQLite-backed, free Workers plan), wrangler 4, `@cloudflare/vitest-plugin`, pnpm. Talks to the web office with `partysocket` |
| `backend` | Python >= 3.13, FastAPI, uvicorn, pydantic-settings, `agent-client-protocol`, Composio, `google-genai`, uv, hatchling, ruff |

## Commands (run from repo root)
- `make setup`: `uv sync`, `pnpm install` (web and server), generate `Polly.xcodeproj`.
- `make project`: regenerate the Xcode project from `apps/macos/project.yml`.
- `make web-build`: `tsc --noEmit && vite build` into `web/dist`. The Xcode build copies it into the app.
- `make web-dev`: Vite dev server on `localhost:5173` (strict port).
- `make backend-dev`: backend alone on port 8765 with token `dev`.
- `make build`: `web-build`, `project`, then a command-line Debug `xcodebuild`.
- `make run`: build, quit any running Polly, launch the app.
- `make xcode`: generate and open the project.
- `make server-dev`: the multiplayer Worker on `localhost:8787` (`wrangler dev`), serving the built office from `web/dist` too.
- `make server-deploy`: `web-build`, then `wrangler deploy` to `https://polly.pollyos.workers.dev` (needs `cd server && pnpm wrangler login` once).
- `make clean`: remove `web/dist` and `apps/macos/build`.
- Web typecheck only: `cd web && pnpm typecheck`.
- Backend lint: `cd backend && uv run ruff check .` (line length 100, py313).
- Tests: `cd web && pnpm test` (vitest), `cd backend && uv run pytest`, `cd server && pnpm test` (inside workerd, no account or network needed).
- Server typecheck: `cd server && pnpm typecheck`.

## How the pieces connect
- **Backend spawn.** `BackendProcess.swift` runs `uv run --project <repo>/backend polly-backend` (Debug only, repo root from the `PollyRepoRoot` Info.plist key, set by the `POLLY_REPO_ROOT` build setting). It sets `POLLY_PORT=0` (OS picks a random port) and `POLLY_TOKEN=<per-launch UUID>`. Backend settings use the `POLLY_` env prefix (`config.py`) and `token` is required.
- **Ready line.** The backend binds the socket itself, then prints `POLLY_BACKEND_READY port=<n>` to stdout. The app parses that line and talks to `http://127.0.0.1:<n>` with `Authorization: Bearer <token>`. The WebSocket `/ws` takes `?token=`. `/health` is open, other routes use `require_token`.
- **Web to backend.** The office page calls the backend directly over HTTP and `/ws` (CORS allows `polly://app` and localhost). It learns the address from the app (`office.backendRequest` answered by `office.backend { url, token }`) or, in a browser, from `?backend=http://127.0.0.1:<port>&token=<token>`. With no backend it runs on built-in demo data.
- **Voice.** `/voice?token=&agentId=` bridges page audio to a Gemini Live session held by the backend. The key comes from `POLLY_GEMINI_API_KEY` / `GEMINI_API_KEY` or the tablet's Settings tab (stored in `~/Library/Application Support/Polly/settings.json`, never in the repo). `POLLY_VOICE_FAKE=1` swaps in a stand-in session for testing without a key.
- **Orphan exit.** The backend exits when reparented to launchd (pid 1), so a dead app leaves no stray agents.
- **Do not change** the ready-line format, the env var names, or the token check without changing both sides.
- **Web surfaces.** `office.html`, `overlay.html`, `canvas.html` are separate Vite entries, each in its own WKWebView, built with `base: "./"`.
- **polly:// scheme.** `PollySchemeHandler` serves `Contents/Resources/web` at `polly://app/<page>.html`. It rejects paths that escape the root.
- **Vite dev fallback.** Debug builds try `POLLY_WEB_DEV_URL` (`http://localhost:5173`, set in the Xcode scheme) first. On a failed first navigation, `WebSurfaces.Coordinator` falls back once to the bundle. Release builds always load `polly://app/<page>.html`. Web views are inspectable in Debug only.
- **Multiplayer.** `server/` is a public Cloudflare Worker, unlike the backend. One `OfficeRoom` Durable Object per shared office, named by its invite code (80 random bits; the code is the only access check). Routes: `POST /api/offices`, `GET /join/<code>` (302 to `office.html?join=`), WebSocket `/parties/office/<code>`, and the built web office as static assets for browser guests. Origins allowed: `polly://app`, the Worker's own, localhost. The web side finds it from `office/multiplayer/config.ts` (`?server=`, the page's own origin when the Worker serves it, `VITE_POLLY_SERVER_URL`, then localhost:8787 in dev or the workers.dev URL in builds). The wire protocol lives in `web/src/shared/net/`, imported by both sides (`@polly/net` alias in `server/`); keep it pure. Presence only: no agent data goes to the server.
- **Voice (LiveKit).** Media goes through LiveKit Cloud (free Build plan: 5,000 participant-minutes and 50 GB downstream a month, a hard cap); the Worker only mints tokens. `POST /livekit/token { code, ticket }`: the ticket comes from the office room over the presence socket (`lk-ticket`, single use, 60 s), so only someone connected right now gets a token (room = office code, identity = presence id, 10 minutes). Secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`: `server/.dev.vars` locally (see `server/.dev.vars.example`), `pnpm wrangler secret put` deployed. Never in `web/`, the app, or the repo. Who hears whom is decided on each client (`web/src/office/voice/hearing.ts`).
- **Bridge.** Web to native: `window.webkit.messageHandlers.polly.postMessage(msg)`. Native to web: `window.polly.receive(msg)`. Use `send` / `subscribe` in `web/src/shared/bridge.ts`. Messages are `{ type: string, ... }`. Native side is `apps/macos/Polly/Web/WebSurface.swift`. In a plain browser `send` only logs, so surfaces must not break outside the app.

## Hard rules
1. **`Polly.xcodeproj` is generated and git-ignored.** Never edit it. Change `apps/macos/project.yml` and run `make project`. New Swift files under `apps/macos/Polly` are picked up by the generator.
2. **Brand tokens live in three places and must stay in sync:** `Brand` in `apps/macos/Polly/App/Brand.swift`, `--polly-*` CSS variables in `web/src/shared/base.css`, and `brand` in `web/src/shared/brand.ts`. Pink `#f01b79`, Yellow `#feeb30`, White `#ffffff`, Blue `#4da7e2`, Purple `#7717ef` (app accent). Never hard-code a brand hex elsewhere. In Swift use `Brand`, in CSS use `var(--polly-*)`, in TS/Three.js use `brand` from `brand.ts`. When a color changes, edit all three files in the same change.
3. Keep the backend bound to `127.0.0.1` and token-protected. It can drive local agents.
4. The app is intentionally unsandboxed (`ENABLE_USER_SCRIPT_SANDBOXING: NO` is needed for the web copy script). Do not turn on the sandbox.
5. Do not commit `web/dist`, `apps/macos/build`, `.env`, or `server/.dev.vars` (the Worker's local secrets; deployed secrets go in with `pnpm wrangler secret put`). See `backend/.env.example`.
6. The Worker must stay within the free Workers plan: SQLite-backed Durable Object classes only (`new_sqlite_classes`), the WebSocket Hibernation API, and batched, change-only traffic.

## Code style
- `.editorconfig`: UTF-8, LF, final newline, 2-space indent, 4 spaces for Swift and Python, tabs in the Makefile.
- Python: ruff, line length 100, type hints, pydantic models for API payloads.
- TypeScript: ES modules, function components, strict `tsc` must pass (`make web-build` fails on type errors).
