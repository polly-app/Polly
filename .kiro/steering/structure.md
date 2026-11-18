# Project structure

```
Makefile                 all build/run entry points
apps/macos/              Swift app
  project.yml            XcodeGen spec (source of truth for the Xcode project)
  Polly/
    App/                 PollyApp, RootView, AppState, Brand.swift
    Backend/             BackendProcess (spawns sidecar), BackendClient (HTTP/WS)
    Web/                 WebSurface (WKWebView + bridge), PollySchemeHandler (polly://)
    Features/
      Agents/ Canvas/ Office/ MiniApps/
      Companion/         CompanionController, OverlayPanel, Permissions
    Resources/           Info.plist, Polly.entitlements, Assets.xcassets, AppIcon.icon
server/                  Cloudflare Worker for multiplayer (own pnpm project, wrangler.jsonc)
  src/                   index.ts (routes), officeRoom.ts (one office, PartyServer DO),
                         createLimit.ts (offices per IP), limits.ts (per-socket), origin.ts,
                         table.ts (the office's table-tennis table), gameRoom.ts (one match, any
                         kit game, PartyServer DO), pairing routes for the phone paddle in index.ts
  test/                  vitest inside workerd (@cloudflare/vitest-plugin)
web/                     TypeScript surfaces (one Vite HTML entry each)
  office.html overlay.html canvas.html
  paddle.html            the phone paddle page (a phone browser, served by the Worker; not in the app)
  src/
    office/              OfficeScene.tsx, main.tsx
      characters/        avatars: Character, Crowd, appearance, catalog, accessories, store
      world/             island scenery: terrain, water, sky, roads, trees, buildings, tower kit
      hub/               the user's tablet (Tab): People, Needs you, Chief chat, slots, settings,
                         voice/ (talking to agents), office/ (Chief and desk tablet on the top
                         floor), fake/ (built-in demo data when no backend answers)
    overlay/ canvas/     main.tsx per surface
    office/multiplayer/  shared office: session.ts (socket, people), interp.ts (smoothing),
                         RemotePeople.tsx (other people + sending your state), InvitePane.tsx
                         (tablet section, join prompt, status chip), config.ts (server address)
    office/games/        game floor: tableStore.ts (ends, match ticket), matchClient.ts (match
                         socket, view, netcode), predict.ts (pure prediction), mouseInput.ts,
                         GameLayer.tsx (E prompt, player hold, ball and paddles), GameHud.tsx
    paddle/              phone paddle page: main.tsx, orientation.ts (sensors, calibration)
    shared/              bridge.ts, brand.ts, base.css
      net/               multiplayer wire protocol, guards, invite codes: pure, imported by server/
                         table.ts: table and match messages
        games/           game kit (kit.ts, registry.ts) and tableTennis/ (physics, rules, hits,
                         paddle mapping, codec, table placement): pure, the server imports it as
                         @polly/games
  public/brand/          wordmark SVGs (served at polly://app/brand/...)
  public/models/         3D models (Rocketbox characters, see LICENSE file)
  scripts/characters/    Python and shell pipeline that converts avatar/animation assets
backend/                 Python sidecar
  src/polly_backend/     main.py (FastAPI app, /health, /harnesses, /ws, run()),
                         config.py (POLLY_* settings), harnesses.py (ACP harness catalog)
    chief/               Chief of Staff: chief.py, mcp_server.py (its tools), voice.py (the voice
                         interpreter), settings_store.py (voice key), fake/ (stand-in agent store
                         until the real agent engine lands)
  tests/                 pytest suite (`cd backend && uv run pytest`)
```

## Conventions
- **Feature folders.** Swift code is grouped by feature under `Features/`. Shared app plumbing goes in `App/`, `Backend/`, `Web/`.
- **New web surface.** Add `web/<name>.html`, `web/src/<name>/main.tsx`, an entry in `vite.config.ts` `rollupOptions.input`, and a native view that calls `WebSurfaces.makeWebView(page: "<name>", transparent:onMessage:)`. Use `WebSurfaces.send(_:to:)` for native to web messages.
- **New mini app.** Add a folder under `Features/MiniApps/<Name>/` with a class that conforms to the `MiniApp` protocol (`@MainActor`, `@Observable`; needs `id`, `name`, `summary`, `systemImage`, `isRunning`, `start()`, `stop()`), then add an instance to the hardcoded `apps` array in `MiniAppRegistry` (`MiniApp.swift`).
- **New harness.** Add a `Harness(...)` entry to `HARNESSES` in `harnesses.py` (id, name, required binary, ACP stdio command, docs link).
- **New API route.** Add it in `main.py` with `Depends(require_token)`. Agent session events will flow over `/ws` as JSON with a `type` field.
- **Tablet tabs.** The tablet's Map and Teams tabs are empty slots. Fill one with `registerHubSlot("teams", Component)` from `office/hub/slots.ts`; do not edit `Hub.tsx` for it.
- **Office world code.** 3D scenery goes in `office/world/`, characters in `office/characters/`. Keep palette values on the brand tokens and support both themes.
