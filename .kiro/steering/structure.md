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
web/                     TypeScript surfaces (one Vite HTML entry each)
  office.html overlay.html canvas.html
  src/
    office/              OfficeScene.tsx, main.tsx
      characters/        avatars: Character, Crowd, appearance, catalog, accessories, store
      world/             island scenery: terrain, water, sky, roads, trees, buildings, tower kit
    overlay/ canvas/     main.tsx per surface
    shared/              bridge.ts, brand.ts, base.css
  public/brand/          wordmark SVGs (served at polly://app/brand/...)
  public/models/         3D models (Rocketbox characters, see LICENSE file)
  scripts/characters/    Python and shell pipeline that converts avatar/animation assets
backend/                 Python sidecar
  src/polly_backend/     main.py (FastAPI app, /health, /harnesses, /ws, run()),
                         config.py (POLLY_* settings), harnesses.py (ACP harness catalog)
```

## Conventions
- **Feature folders.** Swift code is grouped by feature under `Features/`. Shared app plumbing goes in `App/`, `Backend/`, `Web/`.
- **New web surface.** Add `web/<name>.html`, `web/src/<name>/main.tsx`, an entry in `vite.config.ts` `rollupOptions.input`, and a native view that calls `WebSurfaces.makeWebView(page: "<name>", transparent:onMessage:)`. Use `WebSurfaces.send(_:to:)` for native to web messages.
- **New mini app.** Add a folder under `Features/MiniApps/<Name>/` with a class that conforms to the `MiniApp` protocol (`@MainActor`, `@Observable`; needs `id`, `name`, `summary`, `systemImage`, `isRunning`, `start()`, `stop()`), then add an instance to the hardcoded `apps` array in `MiniAppRegistry` (`MiniApp.swift`).
- **New harness.** Add a `Harness(...)` entry to `HARNESSES` in `harnesses.py` (id, name, required binary, ACP stdio command, docs link).
- **New API route.** Add it in `main.py` with `Depends(require_token)`. Agent session events will flow over `/ws` as JSON with a `type` field.
- **Office world code.** 3D scenery goes in `office/world/`, characters in `office/characters/`. Keep palette values on the brand tokens and support both themes.
