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
  Ways in: **B** from anywhere (opens the tablet on the layer); **E** at a taken tower's door
  that can't be walked into (the department inside; a free tower and a walk-in tower have no E); "Open the canvas" on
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
  not render. It is not installed on this Mac. `render_motion` is offered to residents only with
  `POLLY_RAEA=1` and `raea` on the PATH (`POLLY_RAEA_BIN` overrides the name); otherwise the catalog says it can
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
  look: { model: "workshop"|"studio"|..., accent: token name, sign: text },
  workspace: "design-studio",
  allowedApps: [{ app, level }],          // via connected-apps grants
  knowHow: "text given to residents",
  residents: [{ name, title, harness?, instructions }],
  tools: [ "generate_image", ... ],        // names from the tool table
  itemKind: "poster", trayActions: ["approve","comment","redo"]   // "image" reads as "poster"
}
```

The kit has a fixed set of building looks (a few shared models drawn from `towerKit`-style parts). A new kind picks one by name. A new look is not a new kind.

## Data model

```
Department { id, kindId, plotId, status: starting|ready|removing, residentIds[], createdAt }
Plot       { id, x, z, rotation, departmentId|null }            // from island data, not saved
Job        { id, departmentId, from: {kind:"user"|"team", id}, brief, count, status, itemIds[], needsApproval }
JobStatus: waiting_approval | making | review | done | failed | cancelled
Item       { id, jobId, departmentId, kind: "poster", brief, versionOf?, file, state, comment?, madeBy, createdAt }   // "image" reads as "poster"
ItemState: making | review | approved | commented | redo | failed
```

Saved in `departments.json`, written atomically like `staff.json`. Files are in `<data>/departments/<workspace>/`.

## Backend

| File | Job |
| --- | --- |
| `models.py` | Pydantic models above. |
| `kinds/design_studio.py` | (Removed: renamed to `kinds/media_studio.py` in `media-studio`.) The first config entry. |
| `registry.py` | Lists kinds. Pure lookup. |
| `rules.py` | Pure: can place (plot free, kind known), next version number, job done check, item state moves. |
| `store.py` | Persist departments, jobs, items. |
| `service.py` | Place: create department, hire residents with know-how, set default grants. Remove: stop residents, remove from staff, free plot, keep files. |
| `jobs.py` | Create job from user or Lead, approval step, run, collect, report to the Lead. |
| `tray.py` | Item review: approve, comment (new version), redo. |
| `images.py` | `ImageMaker` Protocol: `make(brief, n) -> list[Picture]`. |
| `gemini_images.py` | Uses `google-genai` and the model setting. |
| `fake_images.py` | Small canned pictures, picked by `POLLY_IMAGES_FAKE=1`. |
| `tools.py` | Tool table below. |
| `routes.py` | HTTP. |

### Tools

| Who | Tool | Effect |
| --- | --- | --- |
| Lead | `send_job(department, brief, count)` | Creates a job. Returns the job id, or says the department is not built. |
| Lead | `job_status(jobId)` | Status and approved items with file paths. |
| Resident | `generate_image(job_id, brief, count)` | Calls the image maker, saves files, makes items in `making` then `review`. |
| Resident | `list_items()`, `read_comments(itemId)` | For redo and comment work. (`read_comments`: not built.) |
| Resident | `submit_for_review(itemId)` | (Not built; see change 6.) Moves an item to `review`. |

Tool calls carry the caller's agent id from the session token. A Lead acts only for its team. A resident acts only in its own department. Tools are offered by the kind config; the kit registers only the names a kind lists.

### Job flow

1. User or Lead creates a job. If it is from a team and the studio is not set to "teams may use without asking", status is `waiting_approval` and an ask shows in Needs you.
2. Status `making`. The job is handed to its owner, one resident, as a message with the brief and the count.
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
| `world/VacantTowers.tsx` | The free towers' signs in the world. |
| `world/DepartmentTower.tsx` | A taken tower's dressing from a `look`, no kind names. |

- `VacantTowers` and `DepartmentTower` live in `office/world/` style folders and obey colliders and culling rules from task 1. Colors use brand tokens and support both themes.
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
3. **raea as an optional studio tool** (`motion.py`, `render_motion`), offered only with
   `POLLY_RAEA=1` and the program on the PATH. Its results are `video` items with the same review actions.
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
  materials (Dollhouse cut, see-through lobby glass). Other towers have a closed glass vestibule
  (a department's tower opens a doorway through it while its lobby shows: see "Walk-in" below).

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

### Built (tasks 9.2 to 10.3)

Built on 2026-11-17, on `dev/department-interiors-32c87d`.

- **The current building** (`interior/building.ts`). A `Building` is `{ id, lot, plates, grid,
  maxLevel, entrance, look, special, deptId, name, lobbyLift }`. `HQ_BUILDING` is built from the
  constants that were there before (`LOTS[0]`, `PLATES`, `HQ_GRID`, 27 levels, the doorway, no
  look) and is the default. `plateFor`, `slabRow`, `rowStart`, `floorY`, `ceilingY`, `layoutFor`,
  `hqFrame` (`worldToLocal`, `localToWorld`, the yaws; `frameLot()` for the inlined copies in
  `interiorCamera`, `interiorRayWorld`, `interiorObstacles`, `interiorWorld`, `dollhouse`,
  `Interior`, `InteriorRuntime`, `DevPanel`, `teleport`) read the current building. Plates have a
  unique `id` (the HQ's are "0", "1", "2", as their index was, so its cache keys are unchanged);
  `liftFrame`, `liftCabin`, `shellGeometry`, `shellFinish`, `FloorShade`'s daylight and
  `interiorRay`'s planes are keyed by it. `floorKey`, the layout memo and `Explorer`'s camera-ray
  cache take a building prefix that is empty for the HQ. `interiorStore.setBuilding` (outdoors
  only) switches it and clears `ready`, `pending`, the ride and the level. Code that is always about
  the HQ (the desk assignment, the map's floors, the teleport's targets) runs in `inHq(...)`.
  `bakedShellFor` returns null in a tower: checking the HQ's bakes against a tower's floors would
  have marked them stale for the session.
- **Which towers.** A compact plate per tower (`compactPlate`): an octagon as wide as the tower's
  narrow side allows less 0.3 m (between the CEO plate's half 10.2 and 12), cut to clear a
  chamfered tower's corners; one plate for every level; floors under the first tier, at most 4. The
  chamfered and stepped towers fit: 2, 4, 5, 6, 8, 9, 10, 11. **Round towers (1, 7) and terraced
  towers (3, 12) are not offered to a new department** (`OFFERED_PLOTS`; New department shows them
  dimmed): a round shaft has no octagon worth the name, tower 12 is too narrow, and tower 3's front
  is 4 m from any plate that fits. A department already in one keeps working from outside, and E
  there still opens its canvas.
- **Going in and out** (`interior/towerVisit.ts`, `departments/interior/TowerDoor.tsx`). Replaced
  by the walk-in (task 11, below); the fade remains for the benchmark, a department moving out with
  the player inside, the teleport and the error boundary. As first built: at a taken
  tower's door E says "Go into the Design Studio" (the canvas stays on B and on the wall screens).
  The screen fades (0.28 s), the interior moves into the tower (the HQ's lobby unmounts, the
  tower's mounts hidden and warms exactly as the HQ's lobby does outdoors), and once it reports
  ready the player stands inside the front doors and the screen clears. Walking onto the doormat
  inside the doors does the same the other way (the HQ's lobby mounts and warms behind the fade)
  and puts the player on the doorstep. One interior is live at a time. The HQ's walk-in is
  unchanged (its doorway, its glass reveal); a tower has no doorway, so its entrance is a fade, not
  the reveal. The world view (the Dollhouse) is refused in a tower (its cut plane is the HQ's). The
  map's teleport leaves the tower first; the interior's error boundary puts the player on the
  doorstep; a department moving out takes the player out.
- **Layouts** (`interior/deptLayouts.ts`). The lobby: a doormat, planters along the walk to the
  lift, reception before the department's accent wall, a lounge. A studio floor: the review corner
  (a free-standing wall in the accent colour with the big wall screen, a lounge, armchairs, a low
  table), a pod of four workplaces for the residents, a pin-up board, a shared table toward the
  front glass with storage either side, plants. Drawn for the plate, so a wider tower gets the same
  plan with more room. The lobby floor sits 0.57 m up, over the tower's capped granite base course.
  The tower's floors are unbaked (live lights, the daylight shade, the furniture AO stamps) and get
  their own curtain glass (the HQ's facade is its glass).
- **Look** (`look.interior` in the kind's config, `towerBuilding.ts`). Colours by surface role over
  the default theme and, separately, over Halloween; furniture choices (workplace, lounge, table,
  plant, rug, storage). `paletteFor` and the caches built from it (`sharedGfx`, `shellMaterials`,
  `furnitureKit`, `modelKit`, `DressingLayer`, `rugs`) take a look key: the theme for the HQ (its
  keys are unchanged), `theme|look` in a tower. `Theme` signatures are unchanged. Halloween's shell
  is taken darker in a tower, because live light lifts it well above the HQ's baked dusk.
- **Residents** sit at the workplaces of the first studio floor, then the next, with their
  names and titles. Each is driven by an `AgentBrain`, as in the HQ: they work at their desk and
  can walk to the floor's talk nook with the user, then back (`departments/interior/DeptFloor.tsx`).
- **Wall screen** (`StudioWallScreen`) on every studio floor's review wall, sized to the ceiling;
  F at it opens the canvas full screen. (Removed: replaced by the Video and Posters screens in
  `media-studio`.)
- **Benchmark.** The perf overlay has an "In" choice: the HQ, or a department's tower. A tower run
  plays the same outdoor loop, then goes in with E at the door (instead of the walk-in) and rides to
  every floor of the tower and back.


### Checks (task 10.3)

Run on 2026-11-17: `cd web && pnpm typecheck && pnpm test` (562 passed; every HQ test unchanged),
`make web-build`, `cd backend && uv run ruff check . && uv run pytest` (211 passed). In the browser
pane with demo data: walked from the plaza into the Design Studio's tower (tower 5), rode its lift,
used the wall screen and F, walked out over the doormat, and walked into the HQ; default theme and
Halloween. The office's benchmark, seed 1, 1440×900 at DPR 2, 60 Hz, default theme, the pane in
view. For the HQ runs the demo studio was moved back to tower 1, where it stood for the baseline.

| Segment | HQ before (`main`): calls · triangles | HQ after: fps · p95 · frames > 50 ms · calls · triangles |
| --- | --- | --- |
| outdoor | 181 · 1,687,067 | 60.0 · 18.0 ms · 0 · 181 · 1,686,857 |
| walk-in | 209 · 1,809,261 | 60.0 · 17.9 ms · 0 · 209 · 1,809,051 |
| ride-1 | 196 · 2,446,684 | 60.0 · 17.9 ms · 0 · 190 · 2,437,542 |
| ride-26 | 162 · 1,679,713 | 60.0 · 18.6 ms · 0 · 162 · 1,679,503 |
| ride-27 | 162 · 1,782,178 | 59.9 · 18.4 ms · 1 (53 ms) · 162 · 1,781,968 |

The baseline was taken with the pane hidden, so its frame times are not comparable (calls and
triangles are). No new shader program in any segment beyond the baseline's 120 (one program that
the baseline had compiled before it started compiles during ride-1 in the after runs).

Design Studio tower (tower 5), the "In: Design Studio" run:

| Segment | fps · p95 · frames > 50 ms · calls · triangles |
| --- | --- |
| outdoor | 57.0 · 22.4 ms · 2 (149 ms, page still settling) · 181 · 1,686,787 |
| going in (E, fade) | 59.6 · 18.1 ms · 1 (100 ms, behind the fade) · 235 · 1,822,982 |
| ride-1 | 59.9 · 18.2 ms · 1 (51 ms) · 125 · 1,371,245 |
| ride-2 | 60.0 · 18.0 ms · 0 · 122 · 1,362,937 |
| ride-3 | 60.0 · 18.0 ms · 0 · 122 · 1,362,693 |
| ride-4 | 60.0 · 18.0 ms · 0 · 122 · 1,362,617 |

No new shader program (117 throughout). Going in has one long frame while the screen is dark (the
tower's lobby mounting, about 100 ms; about 380 ms the first time in a session, when the tower's
shell and look are first built). Found while benchmarking: a placement across the HQ's threshold
plane (the benchmark jumping to a tower's door) counted as walking through the HQ's doors; steps
over 2 m between two frames no longer count.

## Walk-in (task 11)

A department's tower is walked into as the HQ is, with no E and no fade. Built on 2026-11-19.

- **The doorway** (`interior/building.ts` `towerEntrance`, `world/glass.ts`). The tower's meshes are
  not changed (the vestibule's numbers moved to `world/vestibule.ts`, same geometry). A tower that
  can take an interior gets its own openness uniform on its glass (`towerLobbyGlass`). As it opens,
  only the front window turns see-through: the vestibule and the compact plate's front face
  (`half - chamfer` either side), so the gap between the facade and the plate never shows. Once it
  is over a half, the shader stops drawing the doorway: 2.6 m wide through the vestibule's back
  wall, the facade and the vestibule's front (2.3 m high under the transom, 3.4 m behind it).
  Vacant towers draw exactly as before (the uniform stays 0).
- **Collision** (`world/colliders.ts` `addColliderHole`). The doorway is a hole in the colliders
  while the glass is open: a ray hitting inside it carries on from just past the hit, so the
  player's probes and the follow camera pass through. The tower's footprint is never reached: the
  threshold is inside the vestibule.
- **Crossing and floor** (`interior/entrance.ts` `doorwayOf`, `explore/interiorObstacles.ts`). The
  threshold sits 0.3 m inside the vestibule's front; crossing it toggles the interior as at the HQ.
  The lobby gets a walkable corridor from the vestibule's front into the plate. The lobby floor is
  on the base course (0.57 m), so three granite steps rise inside the vestibule and the floor
  height follows their noses (`entranceDrop`); each step is under the 0.32 m kerb limit.
- **Which lobby is loaded** (`interior/InteriorRuntime.tsx`, `approach.ts` `outdoorBuilding`). One
  interior is live at a time. Outdoors, once the current building's glass is shut and its lobby
  hidden, the interior moves to the nearest walk-in tower the camera is within 50 m of (the HQ's
  approach distance), else back to the HQ. The new lobby mounts hidden and warms, then is revealed
  and the glass opens, exactly as the HQ's approach. The department layer says which towers can be
  walked into (`setWalkInTowers`); a department moving out sends the interior back to the HQ.
- **Dressing** (`departmentGeometry.ts` `buildEntrance`). The steps, and a stone reveal round the
  window (a soffit at the lobby's ceiling and two sides) closing the gap behind the facade. Not a
  collider. The lit-lobby glow fades out as the real lobby shows.
- **E** at a walk-in tower was later removed: it is entered through its doorway, and E works only
  at a taken tower that can't be walked into (`world/DepartmentsWorld.tsx`). The doormat no longer
  takes the player out.

Checked in the office (demo studio on tower 5, pane hidden, so frame times are not comparable):
walking in switches the interior on at the threshold and climbs to the lobby floor; walking out
steps down and switches it off at the threshold, carrying on outdoors without touching the glass;
walking away sends the interior back to the HQ, whose lobby shows through its glass again and is
walked into as before.

| Where | calls · triangles · programs |
| --- | --- |
| 80 m from the studio (HQ current) | 176 · 1,711,108 · 143 |
| 15 m from the studio, lobby shown | 217 · 1,381,808 · 143 |
| 15 m from the HQ, lobby shown (for comparison) | 222 · 1,864,568 · 143 |

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- `kinds/design_studio.py` with an art director and image maker -> renamed to `kinds/media_studio.py` (id `media-studio`, three peer media makers); `design-studio` is an alias (`backend/src/polly_backend/departments/registry.py`).
- Moving a department out -> still in the kit, but built-in kinds (Media Studio, UI Studio) are placed at start-up and refused on move-out (`departments/rules.py` `can_remove`, `service.py` `ensure_built_in`).
- The studio's flat canvas in the tablet -> the Media Studio shows its dashboard and editors; `StudioCanvas.tsx` stays for kinds that make neither media nor designs (`web/src/office/departments/editors/StudioViews.tsx`).
- New job form on the canvas -> for the Media Studio, new work starts by messaging a maker; "Another like this" starts a job (`media/MediaView.tsx`, `editors/EditorShell.tsx`).
- "Teams may use without asking" switch -> kept on the canvas rail (`StudioSide.tsx`), which the current kinds do not show; the setting itself still works (`departments/models.py` `DepartmentSettings`).
- One wall screen showing the canvas -> replaced by the Video and Posters screens (`interior/DeptFloor.tsx`); F opens the shown piece in its editor (`deptUi.ts`).
- E at a free tower (New department) and at a walk-in tower -> E only at a taken tower that can't be walked into (`world/DepartmentsWorld.tsx`).
- Residents seated, not walking about -> driven by `AgentBrain`, with walks to the talk nook (`interior/DeptFloor.tsx`).
- Config: `look.color`, resident `role`, `tray` -> `look.accent`, `title`, `itemKind` and `trayActions` (`departments/models.py`).
- Item `kind: "image"`, `path` -> `poster` (old `image` read as poster) and `file` (`models.py`).
- `ImageMaker.make` returns bytes -> returns `Picture` (`images.py`).
- `generate_image(brief, count)` -> `generate_image(job_id, brief, count)`; `read_comments` was never built (`departments/tools.py`).
- Web `PlotMarkers.tsx`, `DepartmentBuilding.tsx` -> `world/VacantTowers.tsx`, `world/DepartmentTower.tsx`.
- `render_motion` when raea is on the PATH -> also needs `POLLY_RAEA=1` (`departments/motion.py`).
