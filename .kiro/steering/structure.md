# Project structure

```
Makefile                 all build/run entry points
apps/macos/              Swift app
  project.yml            XcodeGen spec (source of truth for the Xcode project)
  Polly/
    App/                 PollyApp, RootView, AppState, StatusChip, Brand.swift, BrandFonts.swift,
                         Navigation/ (NavItem, PageScaffold)
    Backend/             BackendProcess (spawns sidecar), BackendClient (HTTP/WS)
    Web/                 WebSurface (WKWebView + bridge), PollySchemeHandler (polly://)
    Features/
      Agents/ Canvas/
      Office/            OfficeView, OfficeMode, MouseRecenter
      MiniApps/          MiniApp.swift (protocol + registry), DiskSpace/, Snowfall/
      Companion/         the notch companion's Mac side: CompanionController (answers
                         office.backendRequest), CompanionView, OverlayPanel (also Snowfall's),
                         CompanionFeatures (the registry of feature handlers), CompanionSettings,
                         Permissions, GuideFeature, ProactiveFeature; Hotkey/ (HotkeyMonitor event
                         tap, HotkeyFeature), Audio/ (MicCapture), Notch/ (display following),
                         Context/ (ContextReader, AXSnapshot, AXWatch, ScreenGrab, NativeBridge: the
                         one socket to the backend, mints grants), Guide/ (GuideAnchors), Act/
                         (ActFeature, AXActions, EventSynth, ActionLog), Proactive/ (ProactiveMonitor),
                         Adapters/ (GenericReader, SheetsReader). Thin by rule: logic lives in the core
    Resources/           Info.plist, Polly.entitlements, Assets.xcassets, AppIcon.icon
  PollyCompanionCore/    Swift package, no UI, testable alone: HotkeyState, NotchGeometry,
                         CoordinateMap, AXSnapshotCaps, GrantStore (single-use grants, GrantTarget),
                         RiskGuard (the Swift copy of the backend's risk table)
  PollyTests/            XCTest for the core. Fixtures/ are JSON cases read by both XCTest and pytest or
                         vitest, so Swift and Python cannot drift: hotkey_cases, companion_risk (46
                         cases), companion_grants (digests, targets), ax_caps_cases
server/                  Cloudflare Worker for multiplayer (own pnpm project, wrangler.jsonc)
  src/                   index.ts (routes), officeRoom.ts (one office, PartyServer DO),
                         createLimit.ts (offices per IP), limits.ts (per-socket), origin.ts,
                         voice.ts (LiveKit tickets and tokens), table.ts (the office's
                         table-tennis table), meeting.ts (the office's one meeting), gameRoom.ts
                         (one match, PartyServer DO), env.d.ts
  test/                  vitest inside workerd (@cloudflare/vitest-plugin)
web/                     TypeScript surfaces (one Vite HTML entry each)
  office.html overlay.html canvas.html
  paddle.html            the phone paddle page (a phone browser, served by the Worker; not in the app)
  src/
    office/              OfficeScene.tsx, main.tsx
      characters/        avatars: Character, Crowd, appearance, catalog, accessories, store,
                         warmup, detail tiers
      world/             island scenery: terrain, water, sky, roads, trees, buildings, tower kit,
                         plaza/, shadows/, cull/, impostors/, colliders and BVH
      interior/          inside the HQ: floors, lift, lobby, furniture kit (modelKit.ts), decor,
                         wall screen, themes.ts + themeStore.ts (default / halloween)
      explore/           walking: input, movement, slide solver, follow camera, HUD
      agents/            agents in the world: staff panel, desk tablets, status markers, chat
      teams/             team floors, task board, Teams tab (TeamsView)
      departments/       department towers, the Media Studio's views and editors, the UI Studio's
                         designs view and editor host (designs/), wall screens, full screen,
                         New department; world/ and interior/
      design/            the design editor (2D canvas, layers, inspector, comments, references,
                         sync, undo), its API client and an in-memory demo
      computers/         agent computer pane: live view, take over, hand back, Daytona key field
      apps/              connected apps: Settings section, Access screen, app asks
      map/               Map tab: illustrated island, floor stack, dots, teleport, next need (G)
      meeting/           the Meeting floor (level 28) and meetings on it: meetingStore, meetingApi, rules,
                         the tablet section, the HUD cards and panel, join (lift or teleport, walk, sit),
                         the seat camera and keys, the hall's doorway gate, camera discs, the screens'
                         picture and shares (screens/), the screens' F hint, menu, full view, keys and
                         share flow (ScreenHud, screenRules, screenUi, screenKeys, screenActions,
                         screenPrompt, shareToScreen), the foyer sign (MeetingSign); the host's agent
                         (agentBridge: office room <-> host backend; meetingBackend: the record;
                         agentStore: chat, ask status, boards; BriefPanel: agent, brief, context;
                         MeetingPanel: people, chat with @asks, screens; MeetingAgent: the agent in
                         seat 0; screens/BoardFace and FullBoard); the agent's voice (agentFloor:
                         hold T, the mic; agentVoiceHost: the host's /voice bridge and `agent`
                         track; AgentVoiceHint: the T hint); notes (captions + captionSegments: the
                         host's caption source; notesStore; NotesView, NotesCard: the summary, the
                         end card and sheet, live captions; notesData: reading and downloading the
                         Markdown; PastMeetings; stillShot: Show the agent this screen); where everything stands is
                         layout data, interior/meetingFloor.ts (hall, seats, screens, disc heights)
      spaces/            spaces: spacesStore, wire, the sandboxed frame and its document (SpaceFrame,
                         spaceDoc, frameMessages, kit/ with the meeting boards' templates in
                         boards.css), the space page, Spaces tab, chat card,
                         owners, fake/ (demo spaces); screens/ (what each space screen shows,
                         its picture, live page, walk-up and F; where they stand is layout data,
                         `spaceScreens` in interior/layout.ts and deptLayouts.ts)
      voice/             office voice on LiveKit: hearing.ts, mix.ts, lkSession.ts, Boardroom
      multiplayer/       shared office: session.ts, interp.ts, RemotePeople.tsx, InvitePane.tsx,
                         config.ts (server address)
      games/             game floor: tableStore, matchClient, predict, GameLayer, GameHud
      talk/              sitting down with an agent: E prompt, talk nook seats, the dip, the talk camera,
                         the CEO's desk and calling people in (talkStore, TalkDirector, TalkLayer)
      hub/               the user's tablet (Tab): People, Needs you, Chief chat, Settings, slots,
                         device/ (the 3D iPad), voice/ (talking to agents), office/ (Chief and
                         desk tablet on the top floor), fake/ (demo data when no backend answers)
      ui/                puffy.css: Sticker + Puffy tokens (--pf-*) and classes (.pf-*)
      perf/              adaptive DPR, perf overlay, benchmark runner
    overlay/ canvas/     main.tsx per surface. overlay/ is also the notch companion's page:
                         features.ts finds each feature's register.ts; overlay.css; notch/ (shape,
                         reducer, hit rects, dither.ts, StepRows), hotkey/ (the same cases as Swift),
                         live/ (Live client, captions, audio out), guide/ (shapes, sequencer, anchors),
                         explain/ (3D and 2D cards), act/ (Allow card, run line), suggest/ (cards,
                         toasts, to-do list), demo/ (a browser demo, ?demo)
    paddle/              phone paddle page: main.tsx, orientation.ts (sensors, calibration)
    shared/              bridge.ts, brand.ts, base.css (fonts, --polly-* tokens)
      design/            the design document: types, ops (apply, inverse), node to CSS, presets,
                         fixtures/ the backend's design/ tests against too
      net/               multiplayer wire protocol, guards, invite codes: pure, imported by server/
                         as @polly/net. table.ts (table and match), voice.ts (tickets, screen lock),
                         meeting.ts (meeting messages, the hall rect, seats, the screens and their
                         share locks' rules, boards on screens), meetingAgent.ts (chat, asks, the
                         agent's face, state, answers and boards on the office socket), meetingNotes.ts
                         (captions, Stop my captions, the notes at the end, a still's chat line)
        games/           game kit (kit.ts, registry.ts) and tableTennis/: pure, imported as
                         @polly/games
  public/brand/          wordmark SVGs (served at polly://app/brand/...)
  public/fonts/          Anton, Urbanist (OFL)
  public/models/         3D models (Rocketbox characters and props; CREDITS.md per folder)
  public/models-opt/     built KTX2 / meshopt models (git-ignored)
  public/textures/ lightmaps/ basis/
  scripts/               characters/, agents/ (Blender: the tablet, the laptop, the Meeting floor's
                         round table and coffee set), assets/ (optimize), bake/, ao/, textures/
backend/                 Python sidecar
  src/polly_backend/     main.py (FastAPI app, /health, /harnesses, /ws, run(), installs each
                         area), config.py (POLLY_* settings), harnesses.py (ACP harness catalog)
    agents/              the agent engine: manager, session, store, events, practice_agent.py
    chief/               Chief of Staff: chief.py, engine.py, mcp_server.py (its tools), voice.py,
                         settings_store.py (keys in settings.json), fake_live.py
    teams/               team proposals, floors, goals, its tool server
    sandboxes/           agent computers: provider.py, daytona_provider.py, fake_provider.py,
                         stream.py (live view), its tool server
    apps/                connected apps: composio_client.py, fake_client.py, gate, grants, asks
    departments/         department kit: kinds/ (media_studio.py, ui_studio.py), jobs, tray, images
                         (gemini_images.py, fake_images.py), engine/ (HyperFrames), design/ (design
                         files, ops, renders, comments, design tools), its tool server
    companion/           the notch companion (Polly in the notch): service, store and routes (settings,
                         consent, delete data), deps.py (`require_companion_on`, the off switch),
                         registry.py (finds each `tools_*.py`), live.py (Live session lifecycle),
                         brain.py (the hidden agent on the user's harness), context.py, guide.py,
                         locate.py, explain.py, computer.py and risk.py (computer use and the one
                         risk table), native.py (the bridge and grants), suggest.py, `adapters/` (one
                         file per app: gmail, apple_mail, google_calendar, apple_calendar,
                         google_sheets, excel, numbers, slack; `site.example.json`), fake.py,
                         `mcp_server.py` (the polly-companion tool server, brain only)
    spaces/              spaces: store.py (pages, versions, history, saved state, screen choices),
                         extract.py (title, summary, highlights read from the page), service,
                         tools.py and mcp_server.py (the polly-spaces tools), routes, wiring
    meetings/            the meeting agent: models, store (one JSON per meeting), service (record,
                         asks queue, boards, captions, the notes at the end, tasks, past meetings,
                         stills), session.py (the meeting session and its permission rules),
                         captions.py (speech to text and its stand-in), notes.py (the notes turn,
                         reading them back, the notes space's page), preamble.py (meeting mode, the brief and attachments as text),
                         boards.py (board templates and the examples the agent reads), tools.py and
                         mcp_server.py (polly-meeting), routes, wiring
  tests/                 pytest suite (`cd backend && uv run pytest`)
design-lab/              stand-alone UI style lab (not in the app build); DIRECTION.md
.kiro/specs/             one folder per feature (requirements.md, design.md, tasks.md,
                         .config.kiro); README.md indexes them
.kiro/steering/          these docs; the 3d-*, cloudflare-worker, livekit-voice and
                         daytona-sandboxes docs are manual (#name)
```

## Conventions
- **Feature folders.** Swift code is grouped by feature under `Features/`. Shared app plumbing goes in `App/`, `Backend/`, `Web/`. On the web, each office feature has its own folder under `office/` with a `*Store.ts`, an `*Api.ts`, pure logic in plain `.ts` files (tested), and its own `.css`.
- **New web surface.** Add `web/<name>.html`, `web/src/<name>/main.tsx`, an entry in `vite.config.ts` `rollupOptions.input`, and a native view that calls `WebSurfaces.makeWebView(page: "<name>", transparent:onMessage:)`. Use `WebSurfaces.send(_:to:)` for native to web messages.
- **New mini app.** Add a folder under `Features/MiniApps/<Name>/` with a class that conforms to the `MiniApp` protocol (`@MainActor`, `@Observable`; needs `id`, `name`, `summary`, `systemImage`, `isRunning`, `start()`, `stop()`), then add an instance to the hardcoded `apps` array in `MiniAppRegistry` (`MiniApp.swift`).
- **New harness.** Add a `Harness(...)` entry to `HARNESSES` in `harnesses.py` (id, name, required binary, ACP stdio command, docs link).
- **New backend area.** Make a folder under `polly_backend/` with a `wiring.py` whose `install(app, require_token, agents, ...)` adds its router with `Depends(require_token)`, and call it from `main.py`. Put outside services behind a small interface with a fake (see `sandboxes/provider.py`). Agent session events flow over `/ws` as JSON with a `type` field.
- **New agent tools.** Add them to that area's `tools.py` and `mcp_server.py` (stdio tool server that calls the backend), not to the harness.
- **New department kind.** Add a file in `departments/kinds/` (know-how, building look, interior, residents, allowed apps) and register it. Config only, no new world code.
- **Tablet tabs.** Map and Teams are filled through `registerHubSlot(...)` from `office/hub/slots.ts` (`map/index.ts`, `teams/TeamsPanel.tsx`). Do not edit `Hub.tsx` for a new slot.
- **Office world code.** 3D scenery goes in `office/world/`, characters in `office/characters/`, HQ interior in `office/interior/`. Keep palette values on the brand tokens and support both themes. Read the `#3d-*` docs before 3D work.
- **Specs.** New features start as a spec in `.kiro/specs/<name>/`, then get a row in `.kiro/specs/README.md`.
