# Design Document: departments-design-studio

## Overview

The kit is a registry of department configs plus a service that places, runs and removes them. The Design Studio is the first config. Everything the studio does goes through kit pieces: plots, residents, workspace, review tray, job intake, allowed apps. Image generation is a tool the studio config offers, so the kit never mentions images.

**To confirm in implementation (task 1):**

- World: where empty plots can go (`web/src/office/world/island.ts`, `city.ts`, `Buildings.tsx`, `hqGrid.ts`, `colliders.ts`, `cull/`, `plaza/`), how a building is drawn and collided, and how to add one at run time without a special case.
- Teams: how hire, remove, roles and floors work after `teams-and-floors` (`backend/src/polly_backend/teams/`, `agents/manager.py`), and how `teamId` is stored, so `departmentId` follows it.
- Apps: the `connected-apps` gate and grants (`backend/src/polly_backend/apps/`) and how a department's allowed apps become a default grant.
- Images: the `google-genai` SDK on the installed version (`pyproject.toml`: `google-genai>=3.2.0`) and the current image model name and call shape. Read the docs; do not guess.
- Voice and settings: how the Gemini key is read (`chief/settings_store.py`, `POLLY_GEMINI_API_KEY`), to reuse it.
- Canvas: the existing `canvas.html` surface is a video canvas. Decide whether the studio canvas reuses it or is a tablet pane. This design assumes a tablet pane and a flat view.
- Tablet tabs: `hub/hubUi.ts` tab list, `slots.ts`. The two empty slots are map and teams, both taken by earlier specs. Decide where Build and the studio canvas live (a new tab or inside Settings and People).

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
