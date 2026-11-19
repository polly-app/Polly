# Polly

macOS desktop app: a 3D office of AI agents, a screen-aware companion, a video canvas, and built-in mini apps.

## Layout

```
apps/macos/   Swift / SwiftUI + AppKit app (XcodeGen spec in project.yml)
web/          TypeScript surfaces loaded in WKWebViews: office (Three.js), overlay, canvas
backend/      Python sidecar (FastAPI, uv): agents, ACP harnesses, Composio, Gemini
```

How the pieces connect:

- The app spawns the backend on launch (`uv run polly-backend`) with a random port and a per-launch token. The backend prints `POLLY_BACKEND_READY port=<n>`, and the app connects to `http://127.0.0.1:<n>` with `Authorization: Bearer <token>`. The backend exits if the app dies.
- Web surfaces are served from the app bundle at `polly://app/<page>.html`. Debug builds try the Vite dev server (`http://localhost:5173`) first and fall back to the bundle.
- Web → native: `window.webkit.messageHandlers.polly.postMessage(msg)`. Native → web: `window.polly.receive(msg)`. See `web/src/shared/bridge.ts` and `apps/macos/Polly/Web/WebSurface.swift`.
- Harnesses (Kiro, Claude Code, Codex, Gemini CLI, OpenCode, Goose, Hermes Agent) are driven over the Agent Client Protocol. The catalog is in `backend/src/polly_backend/harnesses.py`.

## Requirements

macOS 26+, Xcode 27, XcodeGen (`brew install xcodegen`), uv, Node 24 + pnpm.

## Getting started

```sh
make setup      # uv sync, pnpm install, generate Polly.xcodeproj
make web-build  # bundle web surfaces into web/dist (copied into the app at build time)
make xcode      # open in Xcode, then Run
```

During development, run `make web-dev` in a terminal for hot reload of the web surfaces while the app runs from Xcode.

Other targets: `make build` (command-line Debug build), `make backend-dev` (backend alone on port 8765, token `dev`).

`Polly.xcodeproj` is generated and git-ignored. Change `apps/macos/project.yml`, then run `make project`.

## Brand

| Name   | Hex       |
| ------ | --------- |
| Pink   | `#f01b79` |
| Yellow | `#feeb30` |
| White  | `#ffffff` |
| Blue   | `#4da7e2` |
| Purple | `#7717ef` (app accent) |

- App icon: `apps/macos/Polly/Resources/AppIcon.icon` (Icon Composer). Open it in Icon Composer to edit.
- Wordmarks: `web/public/brand/wordmark-{gradient,purple,blue}.svg`, served at `polly://app/brand/...`.
- Code tokens: `Brand` in `apps/macos/Polly/App/Brand.swift`, `--polly-*` CSS variables in `web/src/shared/base.css`, `brand` in `web/src/shared/brand.ts`. Keep the three in sync.

## Signing and distribution

Automatic signing with team `5Q3KU6MZ8A`. The app is not sandboxed (it spawns CLIs and needs Screen Recording and Accessibility), so it ships outside the Mac App Store: Developer ID signing plus notarization. Release builds don't bundle a Python runtime yet; the backend only launches in Debug builds for now.
