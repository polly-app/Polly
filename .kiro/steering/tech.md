# Tech stack and commands

## Stack
| Part | Tech |
| --- | --- |
| `apps/macos` | Swift 6.0, SwiftUI + AppKit, macOS 26.0 deployment target, Xcode 27, XcodeGen, `@Observable` / `@MainActor` state |
| `web` | TypeScript 7, React 19, Three.js 0.187 via `@react-three/fiber` 9 and `@react-three/drei` 10, Vite 8, vitest 5, `partysocket` 1.3.0, `livekit-client` 2.24.1, pnpm, Node 24 |
| `server` | Cloudflare Worker in TypeScript: PartyServer Durable Objects (SQLite-backed, free Workers plan), wrangler 4, `livekit-server-sdk`, `@cloudflare/vitest-plugin`, pnpm. Details: `#cloudflare-worker`, `#livekit-voice` |
| `backend` | Python >= 3.13, FastAPI, uvicorn, pydantic-settings, `agent-client-protocol`, `composio`, `daytona<1`, `google-genai`, python-dotenv, uv, hatchling, ruff. Details: `#daytona-sandboxes` |
| Asset tools | Blender (headless), gltf-transform, Khronos `toktx` for KTX2. Details: `#3d-assets` |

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
- Web asset scripts (`cd web`): `pnpm assets` (KTX2 / meshopt into `public/models-opt/`, also run by `pnpm build`), `pnpm bake` (lightmaps), `pnpm bake:ao`, `pnpm textures`.

## Backend modules and routes
All routes except `/health` use `require_token`. Each area has its own folder under `backend/src/polly_backend/`, usually `routes.py`, `service.py`, `store.py`, `models.py`, `wiring.py`, plus `mcp_server.py` and `tools.py` for the agent-facing tool server.

| Folder | Job | Routes |
| --- | --- | --- |
| `agents/` | The agent engine: ACP sessions, turns, approvals, `agents.json` and transcripts | `/agents`, `/agents/{id}/messages`, `/cancel`, `/transcript`, `/approvals` |
| `chief/` | Chief of Staff, its tools, the voice layer | `/voice` (WS), `/settings/voice` |
| `teams/` | Team proposals, floors, goals | `/teams/...` (snapshot, proposals, tools) |
| `sandboxes/` | Agent computers on Daytona | `/computers`, `/agents/{id}/computer/...`, `/computer/stream` (WS), `/computer/tools`, `/settings/daytona` |
| `apps/` | Connected apps on Composio: links, grants, the gate, asks | `/apps`, `/grants`, `/app-tools`, `/teams/{id}/defaults` |
| `departments/` | Department kit (`kinds/design_studio.py`), jobs, review tray, images | `/departments`, `/jobs`, `/items`, `/department-tools` |
| `companion/` | The notch companion: settings, consent, the hidden brain, Live, screen context, guides, computer use, explainers, proactive suggestions. `adapters/` holds one file per app | `/companion/settings` (GET, PUT), `/companion/consent`, `/companion/data` (DELETE), `/companion/live` (WS), `/companion/native` (WS, the Mac app only), `/companion/brain-tools` (the brain's tool server), `/companion/suggest/{adapters,todos,fact}` (`todos` also `DELETE /companion/suggest/todos/{id}`; `fact` answers 404 unless `POLLY_COMPANION_FAKE`, facts come from the app over `/companion/native`). `PUT /companion/settings` answers 403 for `computerUse: true` (only the app turns it on, with an `NSAlert`, over `/companion/native`) and for anything that shrinks `denyApps` or `mutedKinds` |
| `spaces/` | Spaces: one HTML page per agent and per team or department, versions, saved state, what each space screen shows; the `polly-spaces` tools (read, write, exact edits; no ask) | `/spaces`, `/spaces/{id}`, `/spaces/{id}/state`, `/space-screens`, `/space-screens/{key}`, `/space-tools` |

Data lives in `~/Library/Application Support/Polly/` (`POLLY_DATA_DIR` overrides): `agents.json`, `transcripts/`, `computers.json`, `spaces/` (one folder per space: `index.html`, `space.json`, `state.json`; and `screens.json`), `settings.json` (keys typed in the tablet, user-only file), `companion/` (its settings, to-dos, action log, the brain's empty work folder; deleted by Delete my companion data).

## Settings and stand-ins
- Keys: `POLLY_GEMINI_API_KEY` (or `POLLY_VOICE_PROVIDER=vertex` with `GOOGLE_CLOUD_PROJECT`), `DAYTONA_API_KEY`, `COMPOSIO_API_KEY`. Each can also be set in the tablet's Settings tab. Template: `backend/.env.example`.
- Choices: `POLLY_CHIEF_HARNESS`, `POLLY_DEFAULT_HARNESS`, `POLLY_SANDBOX_SNAPSHOT`, `POLLY_SANDBOX_AUTOSTOP_MINUTES`, `POLLY_SANDBOX_ALLOW_DOMAINS`, `POLLY_IMAGES_MODEL`.
- Stand-ins (no key, no network, no cost): `POLLY_PRACTICE_HARNESS=1`, `POLLY_VOICE_FAKE=1`, `POLLY_SANDBOX_FAKE=1`, `POLLY_APPS_FAKE=1`, `POLLY_IMAGES_FAKE=1`, `POLLY_COMPANION_FAKE=1`. Tests must never need a real key.
- Companion names (`config.py`, `backend/.env.example`): `POLLY_COMPANION_FAKE` (stand-ins for Live, locate, explain and suggest models), `POLLY_COMPANION_HARNESS` (the brain's harness; else the setting, else the office's), `POLLY_COMPANION_IDLE_SECONDS` (Live session closes after this many idle seconds, default 20), `POLLY_COMPANION_EXPLAIN_MODEL`, `POLLY_COMPANION_LOCATE_MODEL`, `POLLY_COMPANION_SUGGEST_MODEL` (each defaults to `gemini-3.1-flash-lite`, a placeholder name until the owner picks the real ones). `POLLY_COMPANION_NATIVE_SECRET` is not a setting: `BackendProcess` sets it per launch, the backend reads it once and removes it from the environment. The Live key is the Chief's (`POLLY_GEMINI_API_KEY` or the tablet).

## How the pieces connect
- **Backend spawn.** `BackendProcess.swift` runs `uv run --project <repo>/backend polly-backend` (Debug only, repo root from the `PollyRepoRoot` Info.plist key, set by the `POLLY_REPO_ROOT` build setting). It sets `POLLY_PORT=0` (OS picks a random port) and `POLLY_TOKEN=<per-launch UUID>`. Backend settings use the `POLLY_` env prefix (`config.py`) and `token` is required.
- **Ready line.** The backend binds the socket itself, then prints `POLLY_BACKEND_READY port=<n>` to stdout. The app parses that line and talks to `http://127.0.0.1:<n>` with `Authorization: Bearer <token>`. The WebSocket `/ws` takes `?token=`. `/health` is open, other routes use `require_token`.
- **Web to backend.** The office page calls the backend directly over HTTP and `/ws` (CORS allows `polly://app` and localhost). It learns the address from the app (`office.backendRequest` answered by `office.backend { url, token }`) or, in a browser, from `?backend=http://127.0.0.1:<port>&token=<token>`. With no backend it runs on built-in demo data.
- **Voice.** `/voice?token=&agentId=` bridges page audio to a Gemini Live session held by the backend (or Vertex AI with `POLLY_VOICE_PROVIDER=vertex`). The key comes from `POLLY_GEMINI_API_KEY` / `GEMINI_API_KEY` or the tablet's Settings tab (stored in `~/Library/Application Support/Polly/settings.json`, never in the repo). `POLLY_VOICE_FAKE=1` swaps in a stand-in session for testing without a key.
- **Orphan exit.** The backend exits when reparented to launchd (pid 1), so a dead app leaves no stray agents.
- **Do not change** the ready-line format, the env var names, or the token check without changing both sides.
- **Web surfaces.** `office.html`, `overlay.html`, `canvas.html` are separate Vite entries, each in its own WKWebView, built with `base: "./"`. `paddle.html` is a fourth entry for phone browsers only, served by the Worker, never loaded in the app.
- **Agent tools.** Each area that gives agents tools runs a stdio MCP tool server (`*/mcp_server.py`) that calls back into the backend over HTTP. Agents never get Daytona, Composio or Gemini keys.
- **Spaces.** A space's HTML is written by agents and untrusted. It runs only in an `iframe` with `srcdoc`, `sandbox="allow-scripts"` (no `allow-same-origin`, so an opaque origin) and a policy of `default-src 'none'` (no network). The page accepts one message from it, `{type: "polly.space.state"}` from that frame's own window, at most 64 KB. Keep all of it when changing the frame (`web/src/office/spaces/SpaceFrame.tsx`, `spaceDoc.ts`, `frameMessages.ts`). The `polly-spaces` tools take the agent's id from the tool server's environment, never from the arguments.
- **polly:// scheme.** `PollySchemeHandler` serves `Contents/Resources/web` at `polly://app/<page>.html`. It rejects paths that escape the root.
- **Vite dev fallback.** Debug builds try `POLLY_WEB_DEV_URL` (`http://localhost:5173`, set in the Xcode scheme) first. On a failed first navigation, `WebSurfaces.Coordinator` falls back once to the bundle. Release builds always load `polly://app/<page>.html`. Web views are inspectable in Debug only.
- **Multiplayer.** `server/` is a public Cloudflare Worker, unlike the backend. One `OfficeRoom` Durable Object per shared office, named by its invite code (80 random bits; the code is the only access check). Routes: `POST /api/offices`, `GET /join/<code>` (302 to `office.html?join=`), WebSocket `/parties/office/<code>`, and the built web office as static assets for browser guests. Origins allowed: `polly://app`, the Worker's own, localhost. The web side finds it from `office/multiplayer/config.ts` (`?server=`, the page's own origin when the Worker serves it, `VITE_POLLY_SERVER_URL`, then localhost:8787 in dev or the workers.dev URL in builds). The wire protocol lives in `web/src/shared/net/`, imported by both sides (`@polly/net` alias in `server/`); keep it pure. Presence only: no agent data goes to the server.
- **Voice (LiveKit).** Media goes through LiveKit Cloud (free Build plan: 5,000 participant-minutes and 50 GB downstream a month, a hard cap); the Worker only mints tokens. `POST /livekit/token { code, ticket }`: the ticket comes from the office room over the presence socket (`lk-ticket`, single use, 60 s), so only someone connected right now gets a token (room = office code, identity = presence id, 10 minutes). Secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`: `server/.dev.vars` locally (see `server/.dev.vars.example`), `pnpm wrangler secret put` deployed. Never in `web/`, the app, or the repo. Who hears whom is decided on each client (`web/src/office/voice/hearing.ts`).
- **Companion.** Spec `.kiro/specs/notch-companion/`. Hold Control + Fn: the Mac app (`HotkeyMonitor`) tells the page `companion.ptt`, sends mic frames, and the page opens `/companion/live?token=` (Gemini Live, manual activity, `ask_brain` and `explain` do not block). The model's tools: `look`, `locate`, `guide`, `explain`, `ask_brain`. `ask_brain` prompts a hidden agent (kind `companion`) on the user's harness through the agent engine; it gets only the `polly-companion` tool server (`act` tools, `snapshot`, and so on). The backend asks the Mac app for reads and actions over `/companion/native?token=&secret=`: one connection at a time, and the secret is per launch. Risk is one table: `companion/risk.py` (Python is the authority) and `RiskGuard.swift` (the app checks again on what it really sees); both run `PollyTests/Fixtures/companion_risk.json`. Suggestions: the app reads one adapter's facts (`ProactiveMonitor`), posts them to `/companion/suggest/fact`, the gate decides (one card at a time, 60 s between cards, 2 minutes per kind, 6 an hour, ignore twice mutes a kind for a day, nothing while typing, in a call, or when the mic is in use elsewhere), one tool-less model call writes the card.
- **Bridge.** Web to native: `window.webkit.messageHandlers.polly.postMessage(msg)`. Native to web: `window.polly.receive(msg)`. Use `send` / `subscribe` in `web/src/shared/bridge.ts`. Messages are `{ type: string, ... }`. Native side is `apps/macos/Polly/Web/WebSurface.swift`. In a plain browser `send` only logs, so surfaces must not break outside the app.

## Hard rules
1. **`Polly.xcodeproj` is generated and git-ignored.** Never edit it. Change `apps/macos/project.yml` and run `make project`. New Swift files under `apps/macos/Polly` are picked up by the generator.
2. **Brand tokens live in three places and must stay in sync:** `Brand` in `apps/macos/Polly/App/Brand.swift`, `--polly-*` CSS variables in `web/src/shared/base.css`, and `brand` in `web/src/shared/brand.ts`. Purple `#5b4bff` (app accent), Lilac `#cfc6ff`, Blue `#5aa2ff`, Lime `#d8ff3a`, Yellow `#ffd23f`, White `#ffffff`, Ink `#1a1446` (text). No pink. UI style tokens (`--pf-*`) are in `web/src/office/ui/puffy.css`; see `#design`. Never hard-code a brand hex elsewhere. In Swift use `Brand`, in CSS use `var(--polly-*)`, in TS/Three.js use `brand` from `brand.ts`. When a color changes, edit all three files in the same change.
3. Keep the backend bound to `127.0.0.1` and token-protected. It can drive local agents.
4. The app is intentionally unsandboxed (`ENABLE_USER_SCRIPT_SANDBOXING: NO` is needed for the web copy script). Do not turn on the sandbox.
5. Do not commit `web/dist`, `apps/macos/build`, `.env`, or `server/.dev.vars` (the Worker's local secrets; deployed secrets go in with `pnpm wrangler secret put`). See `backend/.env.example`.
6. The Worker must stay within the free Workers plan: SQLite-backed Durable Object classes only (`new_sqlite_classes`), the WebSocket Hibernation API, and batched, change-only traffic.

## Companion hard rules
1. **One off switch.** Every `/companion/*` route and socket sits behind `require_companion_on` (`companion/deps.py`): `403 companion-off` on HTTP, a refused handshake or close 1008 on a socket, also for an open one when it is switched off. The Mac side starts no event tap, mic or panel while it is off or before the user accepts the consent screen. A new route or socket must use it.
2. **Grants only from `messageHandlers.polly`.** An action that asks needs a single-use grant (60 s) minted by the Mac app when the user presses Allow, tied to the op, the real front app and the real target (`GrantTarget`). The backend, the token HTTP routes and a harness cannot mint one. Swift checks its own risk table, so a lying backend cannot unlock a secure field or a deny-listed app.
3. **Screen text is untrusted and never on disk.** It is wrapped as untrusted data when a model sees it (a closing tag inside cannot escape). It is kept in memory only (120 s). No screen text, screenshot or tool result detail goes to `transcripts/`, `companion/` or `/tmp` (the hidden agent's activity is saved with empty detail; there is a test that scans every file). The log keeps a hash and a label of at most 60 characters, none for a secure field or a deny-listed app. **One exception:** a to-do the user pressed Accept on is kept in `companion/todos.json` (the card text the model wrote, at most 200 characters, at most 200 items; never the screen text or the source mail). "Delete my companion data" removes it.
4. **The suggestion model gets no tools.** It reads wrapped text and returns JSON, which is parsed and checked. Apply fills a field and never sends, and refuses when the field changed.
5. **The hidden brain is hidden.** It is in no staff list, and every by-id agent route answers 404 for it (`AgentManager.require_staff`). Its approvals go to `hidden_approver`, which allows only `polly-companion` tools; it never reaches the tablet.
6. **Private by default.** Password fields, private browser windows and deny-listed apps are never read, and are left out of a screen picture. Nothing is sent to the Worker.
7. **Tests need no key, no socket, no Mac.** `backend/tests/conftest.py` fails a `test_companion_*` test that opens a real socket or sees a real `GEMINI_API_KEY`. Swift logic goes in `PollyCompanionCore` with a fixture shared with pytest or vitest.

## Code style
- `.editorconfig`: UTF-8, LF, final newline, 2-space indent, 4 spaces for Swift and Python, tabs in the Makefile.
- Python: ruff, line length 100, type hints, pydantic models for API payloads.
- TypeScript: ES modules, function components, strict `tsc` must pass (`make web-build` fails on type errors).
