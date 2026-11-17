# Design Document: departments-design-studio

## Overview

The kit is a registry of department configs plus a service that places, runs and removes them. The Design Studio is the first config. Everything the studio does goes through kit pieces: plots, residents, workspace, review tray, job intake, allowed apps. Image generation is a tool the studio config offers, so the kit never mentions images.

**To confirm in implementation (task 1):** done; see "Findings (task 1)" below. Where a
finding changes the plan, the change is written there and in "Changes to this design".

## Findings (task 1)

Read on 2026-11-17 against `main` 465e10f (Stages 1 to 5 merged).

### World: plots and a building at run time

- The island's frame: y up, HQ at the origin, island radius 260 m, plaza radius 50 m, land at
  3 to 4 m (`world/island.ts`). Roads are a ring (radius about 150 m), three avenues, two beach
  roads and twelve driveways (`ROADS`). `groundHeight(x, z)` gives the terrain height.
- The terrain mesh is built once (`getTerrain()` is cached; `addPads` and `addRoads` must run
  before it), so a new building cannot level its ground at run time.
- **Decision (from the user, 2026-11-17): a department moves into one of the existing towers; no
  new building is put up.** The "plots" are the 12 towers around the HQ (`LOTS` without the HQ),
  `plot-tower-1` to `plot-tower-12` in the city's seeded order. The tower itself is never rebuilt
  or changed: the department adds a dressing in the tower's own frame (`lotPoint`, `courtLayout`):
  two tall banners in its accent down the front facade either side of the entrance canopy, a sign
  totem at the front of the entrance plaza (mirroring the tower's own granite pylon), and its
  look's landmark on the lawn at the front corner (the studio's is a 10 m pencil). A free tower
  has a small "Free tower" sign in the totem's place. E works within 11 m of the middle of a
  tower's entrance plaza. An earlier version of this branch put a new studio building on three
  sampled plots; it was replaced the same day.
- Towers are `LOTS` (`world/city.ts`), drawn by `buildTower` in `Buildings.tsx` as merged
  world-space geometry from the `Kit` in `towerKit.ts` with the `COL` palette (`towerParts.ts`):
  one solid mesh with the shared `towerSolidMaterial()` (program key `polly-tower-solid-3`), one
  lights mesh with `MeshBasicMaterial({ vertexColors: true })`, glass with a reflection probe.
  The dressing uses the same Kit, palette and both materials, so moving in compiles no new shader
  program; the banner and sign faces are canvas textures on unlit planes, like the lobby directory.
- Colliders: `addCollider(mesh)` (`world/colliders.ts`) works at run time (the BVH builds in
  the background in slices under 4 ms; until then the mesh's box answers). The player's ray fans
  (`explore/outdoorObstacles.ts`) and the follow camera (`raycastBuildings`) see it. The tower
  footprint lists in `walkable.ts` do not, which is fine: the plinth is low and the player walks
  on terrain height around it.
- Culling: three.js frustum culling per mesh; `detailCull.registerObject(mesh, x, z, r)` hides far
  detail while the player is inside the HQ; static shadow casters enable `SHADOW_STATIC` and call
  `markSceneChange()` (`world/shadows/`) so the static shadow map is drawn again once.
- Budgets (`office-performance-and-feel`): outdoors at most 150 draw calls and 1.5 M triangles
  per frame over all passes, frame p95 inside the display's budget, no new shader program during
  a benchmark segment, no frame over 50 ms on load. Measured outdoors before this stage: 68 to 142
  calls. Towers' largest mesh is about 7 k triangles.
- **Budget for this stage:** a department's dressing is at most 3 k triangles (measured: 344 for
  the studio) and 4 draw calls (solid, lights, the two banners as one mesh, the totem face); all
  free-tower signs together at most 3 k triangles (measured: 816 for 12) and 3 draw calls (merged).
  Nothing runs per frame once the move-in has played; the E check runs at 5 Hz on a timer, outdoors
  on foot only.
- Signs: there is no text library in the office; `interior/Directory.tsx` draws text into a
  `CanvasTexture` on an unlit plane, redrawn only on change, after `useBrandFonts()`. Plot and
  building signs do the same (one canvas each, drawn once).
- Theme: `useTheme()` (`interior/themeStore.ts`). The towers do not change with the theme; the
  plaza's glow does. Department buildings take their accent colour from the kind's `look.accent`
  (a brand token name) per theme, and the lit parts (sign, windows, plot posts) switch to the
  Halloween orange like the plaza's glow.
- Reduced motion: `prefersReducedMotion()` in `agents/tabletFocus.ts`. The move-in moment (the
  tablet closes, the player stands in front of the tower, the banners unfurl and the totem pops
  up with the map's dust, about 1.1 s) is skipped under it.
- The map (`web/src/office/map/`) draws its island art once from `LOTS` and has hard-coded pins
  (HQ, Plaza); it has no list to append a place to. **This stage does not change the map**; the
  ways to a building are listed under "Web" below.

### Teams, staff and residents

- An agent is an `AgentRecord` (`agents/models.py`), saved in `agents.json` by `StaffStore`;
  `teamId` is free text. Teams live in memory only (`teams/service.py`), and `teams.wiring.install`
  discards every agent with a `teamId` at start-up.
- **Residents are agents with `departmentId` and `teamId` both set to the department id.**
  `departmentId` is a new optional field (older files read as `null`). The teams start-up discard
  skips agents with a `departmentId` (one condition in `teams/wiring.py`), because departments are
  saved and their residents come back.
- A Lead is `team.leadId` in `teams.service.teams`; a message reaches an agent with
  `AgentManager.prompt(agent_id, text)`, which returns the turn.
- Extension points on `AgentManager` used here, all lists: `mcp_providers`, `auto_approvers`,
  `approval_sources`, `approval_resolvers`, `removal_guards`. No new ones are needed.

### Connected apps

- Used only through "Interfaces for other stages" (`.kiro/specs/connected-apps/design.md`):
  place adds `gate.add_grant(Subject(kind="team", id=dept_id), app, level, "project")` for each
  allowed app that `connections.is_linked(app)` says is linked; remove calls
  `gate.remove_grant(id)` for the grants it added; `staff.team_namers` names the department in
  asks ("the Design Studio"), `staff.subject_checks` keeps its grants. Residents inherit the team
  grant through their `teamId`; sending and deleting still ask; an app the user has not linked
  gets no default and asks the normal way.

### Images (Change 1: Google Cloud, not a Gemini API key)

- Installed SDK: `google-genai` 3.2.0. `genai.Client(enterprise=True, project=..., location=...)`
  exists (the voice uses it). `types.GenerateContentConfig(response_modalities=["IMAGE"],
  image_config=types.ImageConfig(image_size=...))`; pictures come back as `inline_data` parts.
- Vertex docs (model-versions and "Generate images with Gemini", read 2026-11-17): Imagen 3 and 4
  were retired on 2026-06-30. Generally available Gemini image models:
  `gemini-3.1-flash-lite-image` (fastest, 1K only), `gemini-3.1-flash-image` (512 to 4K),
  `gemini-3-pro-image`; `gemini-2.5-flash-image` is deprecated. They are listed for the `global`
  endpoint. No per-request picture count is documented, so n pictures are n requests.
- **Setting:** `images.model` in the user's `settings.json` (env `POLLY_IMAGES_MODEL`), default
  `gemini-3.1-flash-lite-image`; `images.location` (env `POLLY_IMAGES_LOCATION`), default
  `global`; `images.size` (env `POLLY_IMAGES_SIZE`), default `1K`. The project is the voice's: no
  second project setting.
- **Client:** built like `chief/voice.py`. `provider == "vertex"` uses the voice project, the Mac's
  Google Cloud sign-in and the image location; otherwise the voice's API key.
- **"Not set up"** replaces "no key", in `settings_store.not_ready_message()`'s words: it names
  the missing project or Google Cloud sign-in (or, on the Gemini provider, the key).
  `POLLY_IMAGES_FAKE=1` draws stand-in pictures locally (no network, no cost).

### Tablet: where Build and the studio live

- The six tabs are taken (People, Needs you, Chief, Map, Teams, Settings) and digits 1 to 6 are
  bound to them. Adding a tab means changing `hubUi.ts`, `hubKeys.ts` and `Hub.tsx`.
- **Decision:** the kit gets one flat layer over the tablet screen, like an agent's computer pane
  (`computers/ComputerEntry.tsx`): "Buildings". It has two views, the **Build catalog** and a
  department's **canvas**. `Hub.tsx` gets one line to mount it and one line in its key handler.
  Ways in: **B** from anywhere (opens the tablet on the layer); **E** at a tower's door (New
  department with that tower chosen, or the canvas of the department inside); "Open the canvas" on
  a review in Needs you. The catalog is called "New department" on screen.
- Needs you: studio asks come from the backend as approvals (`approval_sources`), so they join
  the existing list, its badge, its keys and G (go to who needs you). `NeedsYouTab.tsx` gets two
  lines to draw a review's thumbnails, like app asks.
- `canvas.html` is the video canvas surface (its own web view, not the tablet); the studio
  canvas does not reuse it.
- Images reach the page with `fetch` and the token header, then a blob URL (an `<img>` cannot
  send the header, and a token in a URL would land in the server log).

### Agents' tools

- Teams' tool server trusts the agent id in its environment; connected apps' uses a per-agent
  secret (`POLLY_APPS_SESSION`). The kit follows connected apps: `polly-studio` carries
  `POLLY_STUDIO_SESSION` and the backend maps it to the agent (`apps.wiring.Sessions`).
- An agent's CLI asks before an MCP call; like teams and apps, an `auto_approvers` entry answers
  that ask for `polly-studio`, because the kit asks the user itself where it must (a team job
  without "teams may use without asking").

### raea (Change 3, optional)

- raea (https://github.com/shinyobjectz/raea) renders a `.tsx` composition with
  `raea render edit.tsx -o out.mp4`; a composition imports from `"raea"` and calls
  `registerRoot(() => <Composition ... />)`. It prints `REFUSED <why>` and exits 1 when it will
  not render. It is not installed on this Mac. `render_motion` is offered to residents only when
  `raea` is on the PATH (`POLLY_RAEA_BIN` overrides the name); otherwise the catalog says it can
  be added.

## Architecture

```mermaid
flowchart LR
  subgraph BE["backend/src/polly_backend/departments"]
    CF[kinds/*.py config entries] --> RG[registry.py]
    RG --> SV[service.py place remove]
    SV --> ST[store.py departments.json]
    SV --> AGM[agents manager residents]
    JB[jobs.py] --> SV
    TR[tray.py items review] --> ST
    TL[tools.py] --> JB
    IM[images.py interface] --> GM[gemini_images.py]
    IM --> FK[fake_images.py]
    JB --> IM
    JB --> TR
    RT[routes.py] --> SV
  end
  LEAD[Team Lead] -- send_job --> TL
  RES[Residents] -- tools --> TL
  subgraph Web["web/src/office/departments"]
    DS[departmentStore] --> BC[BuildCatalog]
    DS --> CV[StudioCanvas]
    DS --> PL[Plots in world]
    DS --> BL[Building in world]
  end
  BE -- /ws department.* events --> DS
```

## The config entry

One file per kind in `backend/.../departments/kinds/`, one list in `registry.py`. Mirror data for the web (look, name, summary) is sent by the backend in `GET /departments/kinds`, so the web has no kind-specific code.

```
DepartmentKind {
  id, name, summary,
  look: { model: "workshop"|"studio"|..., color: token name, sign: text },
  workspace: "design-studio",
  allowedApps: [{ app, level }],          // via connected-apps grants
  knowHow: "text given to residents",
  residents: [{ name, role, harness?, instructions }],
  tools: [ "generate_image", ... ],        // names from the tool table
  tray: { itemKind: "image", actions: ["approve","comment","redo"] }
}
```

The kit has a fixed set of building looks (a few shared models drawn from `towerKit`-style parts). A new kind picks one by name. A new look is not a new kind.

## Data model

```
Department { id, kindId, plotId, status: starting|ready|removing, residentIds[], createdAt }
Plot       { id, x, z, rotation, departmentId|null }            // from island data, not saved
Job        { id, departmentId, from: {kind:"user"|"team", id}, brief, count, status, itemIds[], needsApproval }
JobStatus: waiting_approval | making | review | done | failed | cancelled
Item       { id, jobId, departmentId, kind: "image", brief, versionOf?, path, state, comment?, madeBy, createdAt }
ItemState: making | review | approved | commented | redo | failed
```

Saved in `departments.json`, written atomically like `staff.json`. Files are in `<data>/departments/<workspace>/`.

## Backend

| File | Job |
| --- | --- |
| `models.py` | Pydantic models above. |
| `kinds/design_studio.py` | The first config entry. |
| `registry.py` | Lists kinds. Pure lookup. |
| `rules.py` | Pure: can place (plot free, kind known), next version number, job done check, item state moves. |
| `store.py` | Persist departments, jobs, items. |
| `service.py` | Place: create department, hire residents with know-how, set default grants. Remove: stop residents, remove from staff, free plot, keep files. |
| `jobs.py` | Create job from user or Lead, approval step, run, collect, report to the Lead. |
| `tray.py` | Item review: approve, comment (new version), redo. |
| `images.py` | `ImageMaker` Protocol: `make(brief, n) -> list[bytes]`. |
| `gemini_images.py` | Uses `google-genai` and the model setting. |
| `fake_images.py` | Small canned pictures, picked by `POLLY_IMAGES_FAKE=1`. |
| `tools.py` | Tool table below. |
| `routes.py` | HTTP. |

### Tools

| Who | Tool | Effect |
| --- | --- | --- |
| Lead | `send_job(department, brief, count)` | Creates a job. Returns the job id, or says the department is not built. |
| Lead | `job_status(jobId)` | Status and approved items with file paths. |
| Resident | `generate_image(brief, count)` | Calls the image maker, saves files, makes items in `making` then `review`. |
| Resident | `list_items()`, `read_comments(itemId)` | For redo and comment work. |
| Resident | `submit_for_review(itemId)` | Moves an item to `review`. |

Tool calls carry the caller's agent id from the session token. A Lead acts only for its team. A resident acts only in its own department. Tools are offered by the kind config; the kit registers only the names a kind lists.

### Job flow

1. User or Lead creates a job. If it is from a team and the studio is not set to "teams may use without asking", status is `waiting_approval` and an ask shows in Needs you.
2. Status `making`. The job is handed to the art director as a message with the brief and the count.
3. Residents call `generate_image`. Items go `making` then `review`.
4. The user reviews. Approve moves an item to `approved`. Comment saves the text, moves the item to `commented`, and sends it to the maker, who makes a new version (`versionOf` set). Redo does the same without text.
5. `rules.job_done` is true when every item is approved, or when the user takes the rest as they are.
6. The Lead is sent a message: job done, approved paths, any items skipped.

### Place and remove

`service.place(kindId, plotId)` checks `rules.can_place`, hires residents with the kind's know-how, sets default grants from `allowedApps` (only up to what the user's connected apps allow, else asks follow normal flow), creates the workspace folder, and emits `department.state`. `remove` follows the order in Requirement 2.7. Restart loads departments; residents are not restarted on their own.

### Routes (all `require_token`)

`GET /departments/kinds`, `GET /departments`, `POST /departments` (kind, plot), `DELETE /departments/{id}`, `GET /departments/{id}/items`, `POST /departments/{id}/jobs`, `POST /items/{id}/approve`, `/comment`, `/redo`, `GET /items/{id}/file`, `PUT /departments/{id}/settings` (teams without asking). Events: `department.state`, `job.state`, `item.state`.

`GET /items/{id}/file` serves only files under the department folder and rejects paths that escape it, like `PollySchemeHandler`.

## Web

New folder `web/src/office/departments/`.

| File | Job |
| --- | --- |
| `departmentApi.ts`, `departmentStore.ts` | HTTP, WS reducer, selectors. |
| `BuildCatalog.tsx` | Kind cards, plot picker, confirm. |
| `StudioCanvas.tsx` | Flat canvas: grid of items, version strips, approve, comment, redo, new job form. |
| `canvasLayout.ts` | Pure: items to grid, versions grouped. |
| `ReviewTray.tsx` | Items waiting, shared with Needs you. |
| `plots.ts` | Plot positions from island data. Pure. |
| `PlotMarkers.tsx` | Empty plot ground and sign in the world. |
| `DepartmentBuilding.tsx` | Draws a building from a `look`, no kind names. |

- `PlotMarkers` and `DepartmentBuilding` live in `office/world/` style folders and obey colliders and culling rules from task 1. Colors use brand tokens and support both themes.
- Nothing in the web switches on a kind id. A grep for `"design-studio"` in `web/src` must return nothing (Requirement 1.2).
- Needs you gets a "Review" card per item ready, using the existing ask list.
- Plain browser: demo data with a fake studio and a few sample pictures.

## Error handling

| Case | Result |
| --- | --- |
| No Gemini key | Canvas says so. Jobs wait as `failed` with that reason and can be retried. |
| Image call fails | Item `failed` with reason and Retry. |
| Plot taken | Place refused with a plain message. |
| Department removed with jobs open | Jobs set to `cancelled`; Lead told. |
| Lead sends to unbuilt department | Tool says so; Lead can tell the user. |
| File path escapes folder | Refused. |

## Testing

- Pure tests: `rules` (can place, versions, job done, state moves), `canvasLayout`, `plots`.
- Backend tests with `fake_images`: place and remove, job from a Lead with and without approval, comment makes a new version, restart keeps state, file route refuses escapes.
- A kit test adds a second dummy kind through config only and places it, to prove Requirement 1.2.
- Real Gemini is never used in unit tests. A manual check with a real key is the last task.

## Changes to this design

1. **Images on Google Cloud.** Pictures use the voice settings' provider: Vertex (project, Google
   Cloud sign-in) or the Gemini API key. Model, location and size are settings, not code. The
   no-key state is "not set up" and names what is missing. (Was: "the existing Gemini key".)
2. **Connected apps through its interfaces.** Default grants, removal and the department's name
   in asks go through `apps.wiring.installed` (gate, connections, staff), nothing lower.
3. **raea as an optional studio tool** (`motion.py`, `render_motion`), offered only when the
   program is on the PATH. Its results are `video` items with the same review actions.
4. **Plots are towers, and they are web data.** A department moves into an existing tower (the
   user's call; no new building). The tower list comes from the city's lots in the web
   (`plots.ts`); the backend checks a plot id's form and that no two departments share a tower. One building per kind: a
   second Design Studio is refused (a Lead names a department by name, so two would be
   ambiguous); removing it and building it again reuses its folder.
5. **A job always gets its results.** The resident who takes jobs gets the brief as a message;
   when its turn ends, anything it did not make is made by the kit (credited to "the studio").
   The same for a comment or a redo. This keeps the studio working when a resident's CLI is not
   installed, and gives tests a path without a model.
6. **No `submit_for_review` tool.** Items go to review as soon as their file is saved.
   `remake_image(item_id, brief)` makes a sent-back item's new version.
7. **Needs you shows one review ask per job**, not per item ("New pictures from the Design Studio
   are ready for review", with the job's thumbnails and "Approve all"), so four pictures are one
   line, not four.
8. **Where it lives in the tablet:** a layer over the tablet (B), not a new tab. See "Findings".
9. **The map tab is unchanged.** It draws its art once from `LOTS` and has no list of places; the
   New department screen has its own island map with the towers instead.


## Checks (task 7)

Run on 2026-11-17 on this branch.

- `cd backend && uv run ruff check . && uv run pytest`: clean, 210 passed (27 new: the kit with
  stand-in ports, the HTTP routes, the stdio tool server, and a team Lead's job end to end).
- `cd web && pnpm typecheck && pnpm test`: clean, 547 passed (13 new). `make web-build` builds.
- Browser (Vite dev server against a backend with a throwaway data folder, `POLLY_IMAGES_FAKE=1`,
  1440×900, default and Halloween): a free tower's sign and E prompt; New department from E at a
  tower's door (the tower chosen) and from B; moving the Design Studio in (tablet closes, banners
  unfurl, totem rises, notice); a job of 2 and of 3 pictures; approve (A), comment (C, Enter), redo
  (R), compare (Enter), versions; the review ask in Needs you with thumbnails and "Approve all"
  (A); moving out (residents gone, no agent process left, files still on disk); the plain-browser
  demo (`?backend=fake`). Residents are real Claude Code agents here; Claude Code is not signed in
  for that throwaway backend, so their turns failed with "not signed in" and the kit made the
  pictures, as designed (credited to "the studio").
- A team Lead's job is checked end to end in `test_a_team_lead_sends_a_job_and_gets_the_result_back`
  (real HTTP, real stdio tool server, only the model is a stand-in): `send_job` waits for the
  user's yes in Needs you, the pictures are made, "Approve all" finishes it, and the Lead gets a
  message with both file paths; `job_status` agrees. Not driven by a live model in the browser.

### Real Google Cloud check (task 7.4)

One real request, through `images.maker()` with the user's own settings (voice provider
`vertex`, project from the voice settings, the Mac's Google Cloud sign-in from `backend/.env`):
model `gemini-3.1-flash-lite-image`, location `global`, size `1K`, one picture. It answered in
5.5 s with a 1408×768 JPEG (77 KB) of the brief. No other real request was made; everything else
ran on the stand-in. Pictures come back wider than square, so the canvas cards are 4:3 and the
compare view shows the whole picture.

### Frame rate and draw calls (the office's own benchmark, seed 1, 1440×900 at DPR 2, 60 Hz)

Before: no department, 12 free-tower signs. After: the Design Studio moved into
`plot-tower-11` (the stepped tower east of the plaza), 11 free-tower signs. Peak values are over
all passes, shadows included.

| Segment | Before: fps · p95 · peak calls · peak triangles | After |
| --- | --- | --- |
| outdoor | 60.0 · 18.6 ms · 181 · 1,687,137 | 60.0 · 17.6 ms · 182 · 1,687,399 |
| walk-in | 60.0 · 18.6 ms · 209 · 1,809,499 | 60.0 · 17.3 ms · 210 · 1,809,761 |

Moving in costs one draw call and 262 triangles at the benchmark's peak (the dressing is 4 calls
when it is in view); no new shader program is compiled in any segment, and no frame over 50 ms
outdoors or on the walk-in. The lift rides show the same 1 s frames before and after (1 to 6 per
run), which come from loading floors, not from this stage. The browser pane was hidden on the
user's screen during the runs, so frame times are indicative; calls and triangles are exact. The
outdoor peak of 181 calls was already over the 150 budget before this stage.

## Inside a department tower (task 9.1: findings and plan)

Added on 2026-11-17 at the user's request: department towers are enterable and work like the HQ
inside (lobby, lift, floors), with the department's palette and furniture, and a big wall screen on
every studio floor that opens the canvas full screen. Read against this branch.

### What ties the interior to the HQ

- **Frame.** `interior/hqFrame.ts` reads `HQ = LOTS[0]` for `worldToLocal`, `localToWorld` and
  `localYawToWorld`. The same transform is inlined in `explore/interiorCamera.ts`,
  `interior/interiorRayWorld.ts`, `explore/interiorObstacles.ts` (yaw and `HQ.baseY`),
  `interior/interiorWorld.ts`, `interior/dollhouse.ts`, `map/teleport.ts` and `DevPanel.tsx`.
- **Plates are fixed numbers, not the lot.** `specialFloors.ts` `PLATES`: P0 half 17 (levels 0 to
  25), P1 half 13.6 (26), P2 half 10.2 (27); `dimensions.ts` (`GLASS_HALF`, `CELL_LINES`,
  `ENTRANCE` at z 17 to 20.3), `layout.ts` (ring 6.3, outer 16.3, 9 cells), `lobby.ts` and
  `floorZones.ts` are drawn for half 17. The shell, lift, nav and walkable code already take
  `plateFor(level)`, but only the hand-authored special layouts use the small plates; the office
  generator and the lobby do not.
- **Heights.** `world/hqGrid.ts` replays the HQ's random draws to get its floor height (4.047 m)
  and spandrel; `floorY` / `rowStart` put slabs on the HQ's spandrel bands. A tower needs its own
  grid (its draws come in another order: tint and panel width first).
- **Keys that would collide between buildings.** `floorKey`, `floorCache`, `interiorStore.ready`
  and `pending`, the `layouts.ts` memo, `shellFinish`, `bakedShellFor`, `Explorer`'s camera-ray
  cache, and every cache keyed by `plate.index` (`liftFrame`, `liftCabin`, `shellGeometry`,
  `shellFinish`, `FloorShade`).
- **Bakes.** `FloorShell.tsx` draws the baked HQ shell's own geometry when a bake exists, so a
  department tower must get no baked shell. Lightmaps are diffuse light without surface colour
  (multiplied by albedo), so a recoloured palette could reuse them, but only on the same shell
  geometry; a department plate is a different shell. The furniture AO stamps are geometry only and
  reusable anywhere.
- **Palette.** `paletteFor(theme)` and every cache under it (`sharedGfx`, `shellMaterials`,
  `surfaces`, `furnitureKit`, `modelKit`, `DressingLayer`, `floorKey`) are keyed by `Theme`.
  `surfaceOfRole` maps by `Color` object identity.
- **Entrance.** Only the HQ has an open porch, a doorway cut in its first tier and its own clipped
  materials (Dollhouse cut, see-through lobby glass). Other towers have a closed glass vestibule.

### Where the HQ shell fits

| # | Style | w × d | First tier | Rows above a 7 m lobby | HQ P0 (34) | P1 (27.2) | P2 (20.4) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | round | 25.1 Ø | 57.2 m | 13 | no | no | yes |
| 2 | setback | 30.8 × 21.4 | 65.3 m | 14 | no | no | yes |
| 3 | tiers | 22.5 × 29.9 | 29.8 m | 6 | no | no | yes (front gap) |
| 4 | setback | 32.6 × 29.4 | 58.7 m | 13 | no | yes | yes |
| 5 | chamfer | 28.5 × 25.8 | 88.5 m | 21 | no | no | yes |
| 6 | chamfer | 24.2 × 24.2 | 63.7 m | 13 | no | no | yes |
| 7 | round | 25.6 Ø | 49.3 m | 11 | no | no | yes |
| 8 | setback | 21.1 × 21.5 | 47.8 m | 10 | no | no | yes |
| 9 | setback | 22.0 × 21.2 | 38.6 m | 7 | no | no | yes |
| 10 | chamfer | 21.7 × 21.7 | 61.5 m | 13 | no | no | yes |
| 11 | setback | 29.6 × 21.1 | 67.4 m | 15 | no | no | yes |
| 12 | tiers | 32.5 × 20.1 | 82.7 m | 18 | no | no | no (half 10.05) |

The HQ's office plate fits no tower. **Plan: department towers use the small plate P2 (half 10.2,
the CEO floor's plate, which the shell, lift and nav already support) and a compact studio floor
plan made for it.** Tower 12 cannot take it and is not offered once interiors exist; tower 3 needs
the entrance corridor extended to its facade (`walkable.extensions` supports one).

### Plan

1. **`interior/building.ts`**: `Building = { id, lot, plates, grid, maxLevel, entrance, look }`,
   `HQ_BUILDING` from today's constants, and a current-building store (HQ by default). Department
   buildings get P2 plates, a grid replayed for their lot, and as many floors as their first tier
   holds (capped, for example at 6).
2. **Frame and keys**: `hqFrame` and the inlined copies read the current building; `floorKey`,
   `floorCache`, the layout memo, `shellFinish`, the camera-ray cache and plate-keyed caches take
   the building id; `interiorStore` gains `building` and clears `ready` when it changes. The HQ's
   values and keys stay identical, so its tests keep passing unchanged.
3. **Entering**: no tower is rebuilt, so there is no doorway to walk through. At a taken tower's
   door, E becomes "Go inside" (the canvas stays on B and on the wall screens): the glass reveal and
   the floor warm-up run as for the HQ's lobby, then the player is placed in the department's lobby
   with the current building switched while the old interior is unmounted. One interior is live at
   a time; leaving puts the player back on the doorstep.
4. **Layouts**: a compact lobby (reception, lift, a lounge corner in the department's colour) and a
   studio floor for P2 (worktables for the residents, a review wall with the big screen facing the
   lift, plants), chosen in `layoutFor` by building; no Amenity or CEO floor.
5. **Look**: the cache key becomes a look key, the theme for the HQ and `theme|department` for a
   department; `paletteFor(look)` is the theme palette with the department's overrides (accent,
   upholstery, rugs, wood), each a new `Color` object. Halloween keeps its own branch.
6. **Bakes**: department floors run on the unbaked path (live lights and the daylight shade), with
   the furniture AO stamps reused. A baked look for P2 department floors would need a new bake
   type; it is not run here.
7. **Wall screen**: `StudioWallScreen` (built, see below) is placed on each studio floor's review
   wall; F opens the canvas full screen (built).
8. **Checks**: the HQ benchmark unchanged; a new benchmark segment that enters a department tower
   and rides its lift, reported next to the HQ's.

### Done so far for this part

- The full-screen canvas over the office (`StudioFullScreen.tsx`, F at a wall screen, Esc).
- The wall screen (`interior/StudioWallScreen.tsx`, `studioScreen.ts`): a 1600 × 900 canvas
  texture of the newest results, what waits and what is being made, redrawn only when that changes,
  with the walk-up F prompt. It is not mounted anywhere yet: it goes on the studio floors (step 7).
- Outside: the lit lobby and the residents by the door (task 8).

Steps 1 to 6 and 8 are not done: they reach into about 40 interior files and the caches the HQ's
floors depend on, and are left for a follow-up so the HQ stays as it is on this branch.
