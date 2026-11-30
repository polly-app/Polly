# Design Document

Clock placement is in `interior/decorLayout.ts`; the clock model is `DECOR_SPECS.clock` in `modelKit.ts`. (Not built) Add a wall-slot reservation so wall items do not share space. Built instead: wall pieces hang from their back face (`mount: "wall"`) at `WALL_GAP` (5 mm) off the surface, and the office floors' clock moves onto the faces of the Core flank's slats beside the lift doors. Review every floor.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: clock placement in `interior/dressing.ts`, `featureWalls.ts`, `panelPosts.ts`. Built: the clock is placed in `decorLayout.ts`, one per office floor at `x: -3.25, y: 2.25`, on the slats (`core.z1 + CORE_CLADDING.depth + WALL_GAP`) (`web/src/office/interior/decorLayout.ts`). `dressing.ts` no longer exists.
- Plan: a wall-slot reservation, or a larger depth offset. Built: wall pieces (art, the clock) hang from their back face, `mount: "wall"`, with a 5 mm `WALL_GAP` (`web/src/office/interior/modelKit.ts`, `web/src/office/interior/decorLayout.ts`). No wall-slot reservation.
- The lobby and the special floors have no clock (`web/src/office/interior/decorLayout.ts`).
- Plan: a test that no wall item overlaps another wall item or furniture. Not built: no test checks clock or wall-piece placement (`web/src/office/interior/__tests__/`).
