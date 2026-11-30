# Design Document

Existing parts: `interior/ModelPrewarm.tsx`, `interior/destinationReady.ts`, `interior/entrance.ts`, `world/hqEntrance.ts`, `characters/warmup.ts`, `perf/`. Plan: (1) profile the door approach to find the stall (shader compile, texture upload, BVH build, model parse); (2) add a proximity trigger that runs prewarm in small slices; (3) render the lobby behind the glass as a cheap low-detail stand-in (baked lobby plane or the real lobby kept hidden but compiled) until the full interior mounts; (4) call `renderer.compile` and texture upload ahead of time.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: a proximity trigger that runs prewarm in slices. Built: the lobby is already mounted, hidden and warmed outdoors; the trigger (`APPROACH.show` 50 m, `hide` 58 m) shows it and reveals it `REVEAL_PER_FRAME` (2) materials per frame, each batch drawn once with frustum culling off (`web/src/office/interior/approach.ts`, `web/src/office/interior/reveal.ts`, `web/src/office/interior/Interior.tsx`).
- Plan: a cheap stand-in (baked plane) or the real lobby kept hidden. Built: the real lobby. The HQ's lobby glazing and porch fade from the curtain-wall shader's painted rooms to see-through glass once the reveal is done, and close before the lobby hides (`web/src/office/interior/approach.ts`, `web/src/office/world/glass.ts`, `web/src/office/world/Buildings.tsx`).
- Added: reflection probes skip the HQ interior and the characters, whose render-target programs were compiling in the frame-420 probe sweep as the player walked up (`web/src/office/world/probeSkip.ts`).
- Added: a department's tower works the same way while it is the current building; its front window opens (`web/src/office/interior/approach.ts`).
- Plan: verify no frame above 50 ms on entry. Not done: no measurement is recorded in code.
- Plan: both themes. Removed later: there is no default/Halloween theme in the code now (`interior/themeStore.ts` is deleted).
