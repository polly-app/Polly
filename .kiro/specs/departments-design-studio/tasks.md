# Implementation Plan: departments-design-studio

## Overview

Needs `teams-and-floors` and `connected-apps` finished. Order: read and confirm, kit core, studio, backend tools and routes, web kit, web canvas, checks. Languages: Python (`backend/`) and TypeScript (`web/`). No Swift changes expected.

## Tasks

- [x] 1. Read the code and confirm design assumptions
  - Read the files listed in the design "To confirm" note
  - Find how a building and empty plots can be added to the island at run time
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
  - [x] 3.1 Add `kinds/design_studio.py`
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

- [ ] 5. Web kit
  - [ ] 5.1 Add `departmentApi.ts`, `departmentStore.ts`, `plots.ts` with tests
    - _Requirements: 2.1, 2.5_
  - [ ] 5.2 Add `PlotMarkers.tsx` and `DepartmentBuilding.tsx`
    - Look-driven; colliders and culling; both themes
    - _Requirements: 2.1, 2.4, 2.8_
  - [ ] 5.3 Add `BuildCatalog.tsx`
    - Kinds, plot pick, confirm, no-plot state, remove with confirm
    - _Requirements: 2.2, 2.3, 2.6, 2.7_
  - [ ] 5.4 Confirm no kind id appears in `web/src`
    - _Requirements: 1.2_

- [ ] 6. Web studio
  - [ ] 6.1 Add `canvasLayout.ts` with tests
    - _Requirements: 3.3, 3.5_
  - [ ] 6.2 Add `StudioCanvas.tsx` and `ReviewTray.tsx`
    - Items, versions, approve, comment, redo, new job form, no-key and failed states
    - _Requirements: 3.3, 3.4, 3.5, 3.7, 3.9, 3.10_
  - [ ] 6.3 Show review items and job approvals in Needs you
    - _Requirements: 3.6, 4.4_
  - [ ] 6.4 Studio setting "teams may use without asking"
    - _Requirements: 4.3, 4.4_
  - [ ] 6.5 Themes, demo data in a plain browser, plain text
    - _Requirements: 5.5, 5.6_

- [ ] 7. Checks
  - [ ] 7.1 `cd backend && uv run ruff check . && uv run pytest`
  - [ ] 7.2 `cd web && pnpm typecheck && pnpm test`
  - [ ] 7.3 `make web-build`
  - [ ] 7.4 Manual with a real Gemini key: place the Design Studio on a plot; request an image set and approve it on the canvas; comment on one item and get a new version; a team Lead sends a job and gets the result back; removing the building keeps the files
    - _Requirements: 2.3, 2.7, 3.3, 3.5, 4.2_
