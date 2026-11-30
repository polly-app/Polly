# Design Document

Find rugs in `interior/furniture.ts`, `FurnitureKit.tsx`, `rugs.ts`. Typical fix: small Y lift plus `polygonOffset`, `depthWrite` off for thin decals, and consistent `renderOrder`. Check interplay with the baked lightmap and the contact-shadow stamps from cf98241.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: rugs in `DressingLayer.tsx`. Built: `DressingLayer.tsx` is gone; each rug is one instanced piece from `rugGeometry` and `rugMaterial`, drawn by `FurnitureKit.tsx` (`web/src/office/interior/rugs.ts`, `web/src/office/interior/FurnitureKit.tsx`).
- Plan: small Y lift, `polygonOffset`, `depthWrite` off, consistent `renderOrder`. Built: rugs are 12 to 14 mm slabs and take the same `DECAL_OFFSET` (factor -2, units -2) as the floor patches (4 mm) and the contact shade (16 mm, `SHADE_LIFT`); their heights order the layers at any angle. No `depthWrite` or `renderOrder` change (`web/src/office/interior/rugs.ts`, `web/src/office/interior/FloorShade.tsx`, `web/src/office/interior/furniture.ts`).
- Edges and texture: the slab's top is inset 2 cm so the bound edge slopes to the floor; the wool field is drawn on a canvas at 200 px per metre with the upholstery weave as its normal map at its own scale (`web/src/office/interior/rugs.ts`).
- Rugs cast no contact-shadow stamp (`web/src/office/interior/__tests__/furniture.shading.test.ts`).
- Plan: a test of rug height and polygon offset. Not built: no test reads `DECAL_OFFSET`, `SHADE_LIFT` or the rug geometry (`web/src/office/interior/__tests__/`).
