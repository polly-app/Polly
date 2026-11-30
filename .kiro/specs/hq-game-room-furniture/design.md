# Design Document

Game room section of `interior/specialLayout.ts` (line ~216) and `furniture.ts` footprints. Add the new items to `modelKit.ts` or `furnitureKit.ts`. Check triangle budget.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: replace the four `arcadeCabinet` items and the table with new furniture. Built first: a table-tennis table, a sofa and two lounge chairs on rugs, plants in the corners, and `arcadeCabinet` removed (commit a9adb6a). Later replaced: level 26 became the Game Room (`game-room-floor`), and no `arcadeCabinet` type exists (`web/src/office/interior/furniture.ts`).
- Plan: the `need(count("arcadeCabinet") >= 4 ...)` rule. Now: `need(count("arcade") >= 2, "the Game Room needs its arcade cabinets")` in the Game Room rules (`web/src/office/interior/specialLayout.ts`).
- Plan: new items in `modelKit.ts` or `furnitureKit.ts`. Now: the Game Room's pieces (arcade, pingPong, beanBag and more) are downloaded models in `MODEL_SPECS`, credited in `web/public/models/interior/CREDITS.md` (`web/src/office/interior/modelKit.ts`).
