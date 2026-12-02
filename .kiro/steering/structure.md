---
inclusion: always
---

# Project structure

Top two levels only. Each area's own steering doc lists its files in detail and loads when you open them.

```
Makefile                 all build and run entry points
apps/macos/              Swift app (#mac-app)
  project.yml            XcodeGen spec, the source of truth for the Xcode project
  Polly/App/             PollyApp, RootView, AppState, Brand.swift, BrandFonts.swift
  Polly/Backend/         BackendProcess (spawns the sidecar), BackendClient
  Polly/Web/             WebSurface (WKWebView + bridge), PollySchemeHandler (polly://)
  Polly/Features/        Office/, Agents/, Canvas/, MiniApps/, Companion/ (#companion)
  PollyCompanionCore/    Swift package, no UI, testable alone (#companion)
  PollyTests/            XCTest; Fixtures/ JSON cases shared with pytest and vitest
backend/                 Python sidecar (#backend)
  src/polly_backend/     main.py, config.py, harnesses.py and one folder per area:
                         agents/ chief/ teams/ sandboxes/ apps/ departments/ companion/
                         spaces/ meetings/ calls/ skills/ memory/ schedules/ ui/ games/
                         marketplace/ sharing/
  tests/                 pytest
web/                     TypeScript surfaces, one Vite HTML entry each
  office.html overlay.html canvas.html pad.html
  src/office/            the 3D office and its UI, one folder per feature
    world/ interior/ characters/ explore/ heli/ intro/ perf/     3D (#3d-art-direction)
    hub/ teams/ map/ settings/ marketplace/ sharing/ onboarding/  tablet (#design-tablet)
    spaces/ meeting/ games/ voice/ multiplayer/ calls/ computers/ departments/ design/
    dev/                 the dev hook `window.__polly` (#dev-mcp)
    ui/                  puffy.css: the --pf-* tokens and .pf-* classes (#design)
  src/overlay/           the notch companion's page, with Private Intelligence's ask/ and fill/ (#companion)
  src/pad/               the Game Room phone pad (phone browsers only)
  src/shared/            bridge.ts, brand.ts, base.css; net/ the wire protocol (#multiplayer-aws)
  public/                models/, models-opt/ (built, git-ignored), textures/, lightmaps/, logos/, fonts/
  scripts/               Blender and asset scripts: assets/, bake/, ao/, textures/, characters/ (#3d-assets)
server/                  multiplayer server on AWS Lambda, or one Node process locally (#multiplayer-aws)
infra/                   AWS CDK app (#multiplayer-aws)
tools/dev-mcp/           polly-dev, the dev-only MCP server (#dev-mcp)
design-lab/              stand-alone UI style lab, not in the app build
docs/plans/              longer plans
.kiro/specs/             one folder per feature: requirements.md, design.md, tasks.md; README.md indexes them
.kiro/steering/          these docs
.kiro/settings/mcp.json  the polly-dev MCP server for Kiro
.kiro/agents/            custom agents, one per area: polly-world, -assets, -harness, -companion, -multiplayer, -ship;
                         prompts in prompts/; guards and stop checks from .kiro/hooks/scripts/polly-hooks.mjs
.kiro/hooks/             IDE hooks and the one hook script they and the agents share
```

## Conventions

- **Feature folders.** Swift code is grouped under `Features/`; shared plumbing in `App/`, `Backend/`, `Web/`. On the web each office feature has its own folder with a `*Store.ts`, an `*Api.ts`, pure logic in plain `.ts` files (tested) and its own `.css`.
- **New backend area.** A folder under `polly_backend/` with a `wiring.py` whose `install(app, require_token, ...)` adds its router; call it from `main.py`. Outside services go behind a small interface with a fake. Details: `#backend`.
- **New agent tools.** In that area's `tools.py` and `mcp_server.py`, not in the harness. The companion is the exception: a new `companion/tools_*.py` found by `registry.py`.
- **New harness.** One `Harness(...)` entry in `harnesses.py` plus its logo. Details: `#acp-harnesses`.
- **New app.** One line in `apps/catalog.py` (the Composio slug) and an icon in `office/apps/appIcons.tsx`.
- **New department kind.** A file in `departments/kinds/` and one line in `departments/registry.py`. Config only, no new world code.
- **New web surface.** `web/<name>.html`, `web/src/<name>/main.tsx`, an entry in `vite.config.ts`, and a native view. Details: `#mac-app`.
- **Tablet tabs.** Fill a section through `registerHubSlot(...)` from `office/hub/slots.ts`; do not edit `Hub.tsx` for a new slot.
- **Keys.** Search `onShortcut(` and `code === "Key` in `web/src` before taking a key (`#design-world-hud` lists the keys in use).
- **3D code.** Scenery in `office/world/`, characters in `office/characters/`, HQ interior in `office/interior/`. Palette values on the brand tokens.
- **Specs.** New features start as a spec in `.kiro/specs/<name>/`, then get a row in `.kiro/specs/README.md`.
