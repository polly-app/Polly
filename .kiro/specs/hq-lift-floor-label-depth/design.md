# Design Document

See `interior/Lift.tsx`, `interior/liftCabin.ts`, `interior/liftCounter.ts`, `interior/liftFrame.ts`. The cause was a DOM label (drei `Html`) that ignored depth. Fixed by moving it into the scene: `liftCounter.ts` draws the floor mark and a direction arrow on one canvas texture, and `liftCabin.ts` builds the display faces it is shown on as ordinary depth-tested meshes, merged into one geometry per floor.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: likely `depthTest: false`, a high `renderOrder` or an `Html` label; fix depth test or hide by occlusion. Built: the `Html` overlay is gone; the counter is an in-world canvas texture on depth-tested meshes (`web/src/office/interior/liftCounter.ts`, `web/src/office/interior/Lift.tsx`).
- Plan: no change to its look. Built: a new look, lit digits in the brand yellow and an arrow on black glass, unlit and not tone mapped (`web/src/office/interior/liftCounter.ts`).
- Plan: one label. Built: faces over the doors outside and inside, a hall station beside the doors, and the cabin's back-wall display and operating panel (`web/src/office/interior/liftCabin.ts`).
- The source file is `liftCounter.ts`, not `floorLabel.ts`; `floorLabel.ts` is the tablet's floor names (`web/src/office/interior/floorLabel.ts`).
- Tested in `web/src/office/interior/__tests__/liftCounter.test.ts`: arrow only while riding, redraw only on change, one depth-tested material, faces mounted on every floor.
