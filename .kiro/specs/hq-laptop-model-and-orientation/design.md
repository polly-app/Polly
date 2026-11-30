# Design Document

`interior/modelKit.ts` defines `laptop` in `DECOR_SPECS` (file, fit, size, screen, material). The model is built from scratch by `web/scripts/agents/build_laptop.py` (Blender), exported to `web/public/models/interior/laptop.glb`. Its keyboard and display face +z, the kit's front, so orientation is fixed once in the model, not by a rotation field. Laptops are placed in `decorLayout.ts`, on meeting tables and the executive desk. Do not rotate per desk; fix it once in the kit.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: pick one of the downloaded zips (thin_laptop or EC-0002) and convert it. Built: EC-0002 first, later replaced by a laptop built from simple shapes with no source model (`web/scripts/agents/build_laptop.py`, `web/public/models/interior/CREDITS.md`).
- Plan: the kit entry `laptop` has file, scale, offset and rotation. Built: `DECOR_SPECS.laptop` with `file`, `fit: "width"`, `size: { w: 0.32 }`, `screen: "Screen"` and a `material` swap using the `LAPTOP` finishes (`web/src/office/interior/modelKit.ts`).
- Plan: fix orientation with the kit's rotation field. Built: the model itself has the keyboard and display toward +z, open about 110 degrees (`web/scripts/agents/build_laptop.py`).
- Plan: reduce and compress textures like the tree pipeline, 5k to 20k triangles. Built: about 5.9k triangles, no textures (`web/public/models/interior/CREDITS.md`).
- Plan: check desks in `decorLayout.ts` and `furniture.ts`. Built: laptops are placed only in `decorLayout.ts`, two per meeting table and one on the executive desk (`web/src/office/interior/decorLayout.ts`).
- The screen keeps the dashboard canvas at 16:10: `withScreenUV(g, keepAspect)` shows the canvas's left part instead of squashing it (`web/src/office/interior/FurnitureKit.tsx`).
