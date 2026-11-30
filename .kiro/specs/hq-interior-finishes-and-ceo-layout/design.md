# Design Document

Existing: `interior/palette.ts`, `shellFinish.ts`, `FloorShade.tsx`, `interior/bake/`, and the `hq-ceo-office-dollhouse-amenity` and `hq-interior-redesign` specs. This spec supersedes the wood finish choices in those. CEO layout is in `specialLayout.ts` and `furniture.ts` footprints; check the `__tests__` for overlap tests and extend them.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: finish choices in `palette.ts` and `shellFinish.ts`. Built: the floors are photographed CC0 scans in `SCANNED`, graded to their finish when textures are built, and placed by zone (`web/src/office/interior/floorTextures.ts`, `web/src/office/interior/floorZones.ts`, `web/scripts/textures/manifest.mjs`).
- Plan: light oak or dark walnut. Built: light white oak (office floors), smoked oak planks (office lounges, libraries, commons, arrival), smoked oak herringbone (`baseFinish` of the CEO office), polished concrete under kitchens, Carrara and terrazzo in the lobby (`web/src/office/interior/floorZones.ts`).
- Plan: planter and vase materials. Built: the plant urns use the `plantPot` palette role, matte warm-white ceramic (`web/src/office/interior/palette.ts`); `vase_1` and `vase_2` take the same white ceramic (`web/src/office/interior/modelKit.ts`).
- Plan: present 2 options from a quick render. Not built: no option render or choice step in the code.
- Plan: cover both themes. Removed later: `themeStore.ts` and `themes.ts` are gone and there is one palette; only the CEO office has seasonal decor (`web/src/office/interior/palette.ts`, `web/src/office/interior/seasons/season.ts`).
- CEO office: the west library credenza wedged between the bookcases and the glass became a reading chair, so each side face of the Core has bookcases and a reading chair (`web/src/office/interior/specialLayout.ts`).
- Re-bake: one lightmap per bake type, no per-theme files (`web/public/lightmaps/`).
