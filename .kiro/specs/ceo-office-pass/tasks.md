# Implementation Plan: ceo-office-pass

## Overview

Five fixes from `docs/plans/ceo-office-pass.md`. Fixes 1, 2, 3 and 5 are mostly in the working tree (uncommitted, see the design's "State on 2026-11-21"); their tasks are checks and the missing pieces. Fix 4 is new work. TypeScript (`web/`) and one Blender script. No backend or Swift changes.

## Tasks

- [ ] 1. Read and confirm
  - Read the working-tree diffs for fixes 1, 2, 3 and 5 against the requirements
  - Confirm `decorLayout.ts` turns each laptop to its chair and the CEO
  - Check `toktx` is installed for `pnpm assets`
  - Check F is free for the agents wall (`onShortcut(`, `code === "Key`)
  - Update the design's state table
  - _Requirements: 2.6, 4.7_

- [ ] 2. Faster walking and running
  - [x] 2.1 New speeds, acceleration and clip switch in `explore/constants.ts`; comments in `catalog.ts`, `rigTemplate.ts`
    - _Requirements: 1.1, 1.2, 1.3, 1.4_
  - [ ] 2.2 Run `slide.property.test.ts` and explore tests
    - _Requirements: 1.7_
  - [ ] 2.3 Check by eye: no foot slide, clean walk to run, crisp stops, camera keeps up, remote people too
    - _Requirements: 1.5, 1.6_

- [ ] 3. Laptops
  - [x] 3.1 `web/scripts/agents/build_laptop.py`, new `models/interior/laptop.glb`
    - _Requirements: 2.2, 2.3, 2.4_
  - [x] 3.2 `DECOR_SPECS.laptop` finishes in `modelKit.ts`; `CREDITS.md`
    - _Requirements: 2.5, 2.9_
  - [x] 3.3 No stale `models-opt/interior/laptop.glb`, so the source loads
    - _Requirements: 2.1_
  - [x] 3.4 Fix laptop facing in `decorLayout.ts` if task 1 finds it wrong
    - _Requirements: 2.6_
  - [ ] 3.5 Run `pnpm assets` with `toktx`; compare every interior model before and after
    - _Requirements: 2.8_
  - [ ] 3.6 Screenshot each laptop from its chair: lid at back, keys clear, no z-fighting
    - _Requirements: 2.7_

- [ ] 4. Talk view
  - [x] 4.1 Landscape 16:10 tablet and dim in `device.css`
    - _Requirements: 3.1, 3.6_
  - [x] 4.2 `ShoulderRig.reach` and `lift` in `talkCamera.ts`
    - _Requirements: 3.3, 3.4_
  - [ ] 4.3 Keep framing no tighter than head to knees
    - _Requirements: 3.5_
  - [ ] 4.4 Check nook, Chief group and CEO desk at 1440×900 and 2000 px
    - _Requirements: 3.2, 3.7_

- [ ] 5. Agents wall dashboard
  - [x] 5.1 Pure `dashboardModel(hub, departments, now)` with vitest tests
    - _Requirements: 4.1, 4.4, 4.10_
  - [x] 5.2 `WallScreen.tsx` reads `hubStore` and `departmentStore`, not `rosterStore`
    - _Requirements: 4.1, 4.2_
  - [x] 5.3 Redraw `wallScreenCanvas.ts` as the light card layout; portraits decoded first
    - _Requirements: 4.3, 4.4, 4.11_
  - [x] 5.4 Redraw only on a changed key; minute timer for ages; test it
    - _Requirements: 4.5_
  - [x] 5.5 `officeUi.ts` store, `officeKey` in the `Hub.tsx` key path, "F View the dashboard" hint
    - _Requirements: 4.6, 4.7, 4.9_
  - [x] 5.6 `AgentsFullScreen.tsx`: open chat, answer approval, teleport; Esc closes
    - _Requirements: 4.7, 4.8, 4.9_
  - [ ] 5.7 Check with the fake hub and the backend: reads from the door, numbers match the tablet, no per-frame draws
    - _Requirements: 4.10, 6.1_

- [ ] 6. Called in by the guest chair
  - [x] 6.1 `AgentBrain.appearBeside(spot)`; `talkStore` arrival `"call"`
    - _Requirements: 5.3, 5.4_
  - [x] 6.2 `bindBrain.ts` puffs and appears; reduced motion skips puffs; `Visitors.tsx` not in the lift
    - _Requirements: 5.1, 5.2, 5.5, 5.9_
  - [x] 6.3 `talk.test.ts` covers `appearBeside`
    - _Requirements: 5.10_
  - [x] 6.4 Warm the dust material when the desk is staged
    - _Requirements: 5.6, 6.1_
  - [ ] 6.5 Check: call the Chief and a floor agent, seated within a second, tablet after, leaving on foot
    - _Requirements: 5.7, 5.8_

- [ ] 7. Final checks
  - `cd web && pnpm typecheck && pnpm test`, then `make web-build`
  - Perf benchmark on the top floor: no new programs after load, budgets hold
  - Update `.kiro/steering/design.md` (talk view, agents wall) and `product.md`
  - _Requirements: 6.1, 6.2, 6.3_
