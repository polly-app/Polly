# Design Document

`interior/modelKit.ts` defines `laptop` (file, scale, offset, rotation). Decide the model (thin_laptop is lighter at 190 KB FBX; EC-0002 is heavier with 8 MB textures). Convert with Blender as in the trees pipeline, export to `web/public/models/interior/`. Fix orientation with the kit's rotation field, then check desks where the laptop is placed in `decorLayout.ts` and `furniture.ts`. Do not rotate per desk; fix it once in the kit.
