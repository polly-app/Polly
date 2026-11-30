# Implementation Plan: departments-design-studio

## Overview

Needs `teams-and-floors` and `connected-apps` finished. Order: read and confirm, kit core, studio, backend tools and routes, web kit, web canvas, checks of the flat studio; then the towers' taken look and the interior of a department tower (added during the stage, tasks 8 to 10). Languages: Python (`backend/`) and TypeScript (`web/`). No Swift changes expected.

## Tasks

- [x] 1. Read the code and confirm design assumptions
  - Read the files listed in the design "To confirm" note
  - Find how a department can be shown on the island at run time (first as new buildings on plots; changed to the existing towers, see design)
  - Read the `google-genai` image docs for the installed version and pick the model setting name
  - Decide where Build and the studio canvas live in the tablet
  - Write the findings into `design.md`
  - _Requirements: 1.2, 2.1, 3.8_

- [x] 2. Kit core (backend)
  - [x] 2.1 Add `models.py`, `registry.py` and the config shape
    - _Requirements: 1.1_
  - [x] 2.2 Add `rules.py` with tests
    - Can place, versions, job done, item state moves
    - _Requirements: 2.5, 3.4, 4.5_
  - [x] 2.3 Add `store.py`
    - Atomic write; load without restarting work
    - _Requirements: 2.4, 5.4_
  - [x] 2.4 Add `service.py`: place and remove
    - Hire residents with know-how, default grants, workspace folder; files stay on removal
    - _Requirements: 1.3, 1.4, 1.6, 1.7, 2.7, 5.8_
  - [x] 2.5 Add `departmentId` to the agent model
    - Keep older data readable
    - _Requirements: 1.7_

- [x] 3. Design Studio and images
  - [x] 3.1 (Removed: renamed to `kinds/media_studio.py` in `media-studio`.) Add `kinds/design_studio.py`
    - Art director and image maker; know-how; allowed apps; tray actions
    - _Requirements: 3.1, 3.2_
  - [x] 3.2 Add `images.py`, `fake_images.py` and `POLLY_IMAGES_FAKE`
    - _Requirements: 5.7_
  - [x] 3.3 Add `gemini_images.py`
    - Existing key; model from settings; no key means a plain message
    - _Requirements: 3.8, 3.9, 5.2_
  - [x] 3.4 Add `tray.py`: approve, comment with new version, redo
    - _Requirements: 3.4, 3.5_

- [x] 4. Jobs, tools and routes
  - [x] 4.1 Add `jobs.py`
    - User and team jobs; approval step; done check; message back to the Lead
    - _Requirements: 3.7, 4.2, 4.3, 4.4, 4.5, 4.6_
  - [x] 4.2 Add `tools.py`
    - Caller identity from the session token; Lead acts for its team only; resident for its own department
    - _Requirements: 4.1, 4.7, 5.1_
  - [x] 4.3 Add routes with `Depends(require_token)` and `department.*`, `job.*`, `item.*` events
    - File route stays under the department folder
    - _Requirements: 3.11, 5.3_
  - [x] 4.4 Backend tests with the fake image maker
    - Place and remove, job with and without approval, comment makes a version, restart, file escape refused
    - _Requirements: 5.4, 5.7_
  - [x] 4.5 Kit test: add a dummy second kind by config only and place it
    - _Requirements: 1.2_

- [x] 5. Web kit
  - [x] 5.1 Add `departmentApi.ts`, `departmentStore.ts`, `plots.ts` (the free-tower picker) with tests
    - _Requirements: 2.1, 2.5_
  - [x] 5.2 Add the free-tower signs (`VacantTowers.tsx`) and a taken tower's dressing (`DepartmentTower.tsx`); no new buildings or plots
    - Look-driven; colliders and culling; both themes
    - _Requirements: 2.1, 2.4, 2.8_
  - [x] 5.3 Add `BuildCatalog.tsx`
    - Kinds, tower pick, confirm, no-free-tower state, move out with confirm
    - _Requirements: 2.2, 2.3, 2.6, 2.7_
  - [x] 5.4 Confirm no kind id appears in `web/src`
    - _Requirements: 1.2_

- [x] 6. Web studio
  - [x] 6.1 Add `canvasLayout.ts` with tests
    - _Requirements: 3.3, 3.5_
  - [x] 6.2 Add `StudioCanvas.tsx` and `ReviewTray.tsx`
    - Items, versions, approve, comment, redo, new job form, no-key and failed states
    - _Requirements: 3.3, 3.4, 3.5, 3.7, 3.9, 3.10_
  - [x] 6.3 Show review items and job approvals in Needs you
    - _Requirements: 3.6, 4.4_
  - [x] 6.4 Studio setting "teams may use without asking" (its switch is on the canvas rail, `StudioSide.tsx`, which the Media and UI Studios do not show)
    - _Requirements: 4.3, 4.4_
  - [x] 6.5 Themes, demo data in a plain browser, plain text
    - _Requirements: 5.5, 5.6_

- [x] 7. Checks
  - [x] 7.1 `cd backend && uv run ruff check . && uv run pytest`
  - [x] 7.2 `cd web && pnpm typecheck && pnpm test`
  - [x] 7.3 `make web-build`
  - [x] 7.4 Manual with a real Gemini key: move the Design Studio into a tower; request an image set and approve it on the canvas; comment on one item and get a new version; a team Lead sends a job and gets the result back; moving it out keeps the files
    - _Requirements: 2.3, 2.7, 3.3, 3.5, 4.2_

- [x] 8. A taken tower, outside
  - [x] 8.1 Lit lobby: the tower's ground-floor glazing glows in the department's colour, without touching the tower's meshes
    - _Requirements: 2.4_
  - [x] 8.2 No people outside: the residents work at their desks inside, so they are not also drawn by the entrance
    - _Requirements: 2.4_

- [x] 9. Inside a department tower (read and plan first)
  - [x] 9.1 Read the interior code; check where the HQ shell fits in each tower; write the findings and the plan into `design.md`
    - _Requirements: 6.1, 6.5_
  - [x] 9.2 A "current building" for the interior, with the HQ as the default and HQ behaviour unchanged
    - Frame, entrance, store, camera and obstacles follow the building the player is in; one interior live at a time
    - _Requirements: 6.1_
  - [x] 9.3 Walk into a taken tower through its front door; lobby, lift and floors as in the HQ
    - _Requirements: 6.1_
  - [x] 9.4 The department's palette and furniture dressing, from its config; both themes; HQ bakes reused
    - _Requirements: 6.2, 6.6_

- [x] 10. The studio's wall screen
  - [x] 10.1 (Removed: replaced by the Video and Posters screens in `media-studio`.) A wall screen on every studio floor showing the canvas, redrawn only on change
    - _Requirements: 6.3_
  - [x] 10.2 Walk-up prompt and a full-screen canvas over the 3D (the tablet's canvas, Esc closes)
    - _Requirements: 6.4_
  - [x] 10.3 Benchmark: enter and ride the lift in a department tower and in the HQ; checks
    - _Requirements: 6.6_

- [x] 11. Walk into a department's tower as into the HQ
  - [x] 11.1 Its front window turns see-through and its doorway opens as the camera comes near; rays pass through the open doorway
    - _Requirements: 6.1_
  - [x] 11.2 The interior moves to the walk-in tower the camera is near, and back to the HQ; one interior live at a time
    - _Requirements: 6.1_
  - [x] 11.3 Threshold, corridor and steps up to the lobby floor (E later removed at walk-in towers: they are entered through the doorway)
    - _Requirements: 6.1_

