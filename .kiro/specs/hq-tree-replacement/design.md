# Design Document

Locate the placement code by searching for the tree kind in `world/`. Swap the geometry source, keep the placement list. If the replacement is heavy, use an impostor via `world/impostors`. Check triangle count against the `office-performance-and-feel` budget.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: find the bad kind among the `Trees.tsx` stand-ins, the `towerParts.ts` planter trees and the `Vegetation.tsx` blob trees. Found: the `gleditsia_3` model in `Trees.tsx`. It is no longer a `ModelId`, and its GLB is gone from `web/public/models/trees` (`web/src/office/world/Trees.tsx`).
- Plan: real GLB trees (honey locust, leafy, pine, palms) or a user model. Built: `leafy` takes `gleditsia_3`'s share in the same draw, so placement and density are unchanged (`web/src/office/world/Trees.tsx`).
- Plaza trees use the `TreeSpecies` `"leafy" | "gleditsia_1" | "gleditsia_5"` (`web/src/office/world/plaza/layout.ts`).
- Plan: works in both themes. Removed later: there is no default/Halloween theme in the code now (`web/src/office/world/plaza/Planting.tsx` has no theme input; `interior/themeStore.ts` is deleted).
