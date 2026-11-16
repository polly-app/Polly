# Design Document

Existing parts: `interior/ModelPrewarm.tsx`, `interior/destinationReady.ts`, `interior/entrance.ts`, `world/hqEntrance.ts`, `characters/warmup.ts`, `perf/`. Plan: (1) profile the door approach to find the stall (shader compile, texture upload, BVH build, model parse); (2) add a proximity trigger that runs prewarm in small slices; (3) render the lobby behind the glass as a cheap low-detail stand-in (baked lobby plane or the real lobby kept hidden but compiled) until the full interior mounts; (4) call `renderer.compile` and texture upload ahead of time.
