# Design Document

Reception is part of the lobby: see `interior/lobby.ts`, `interior/LobbyDecor.tsx`, `interior/featureWalls.ts`, `interior/decorLayout.ts`. The blue wall was a `featureWall(..., "accentLobby")` backdrop in `lobby.ts`, the mirror of the waiting lounge's media wall. The workstation is the existing `monitor` item placed on the desk in `lobby.ts`, with the keyboard, mouse and desk phone built into the `receptionDesk` kit piece in `furnitureKit.ts`.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Plan: the blue wall is a `featureWalls` entry or a palette colour; confirm. Found: a lobby feature wall in `lobby.ts`. Only the waiting lounge's slate blue media wall (`MEDIA_WALL`) is left (`web/src/office/interior/lobby.ts`).
- Plan: replace it with a logo wall, wood slats, shelving or art. Built: no wall; the view out of the glass stays open, with a low walnut `credenza` 1.95 m behind the desk holding books, a brass vase and a plant (`web/src/office/interior/lobby.ts`, `web/src/office/interior/decorLayout.ts`).
- Plan: a new desk-computer item with its own footprint in `furniture.ts`. Built: the `monitor` (ultrawide) item at `RECEPTION_DESK.z - 0.17`, turned to face the receptionist; keyboard, mouse and desk phone are part of the `receptionDesk` kit piece, whose working top sits behind the raised counter (`web/src/office/interior/lobby.ts`, `web/src/office/interior/furnitureKit.ts`).
- Added with the rework: a small Polly wordmark on the desk's walnut front, facing the doors (`web/src/office/interior/LobbyDecor.tsx`), and two vases and a small plant on the counter (`web/src/office/interior/decorLayout.ts`).
- The receptionist stands behind the desk at the monitor, facing the entrance (`RECEPTIONIST` in `web/src/office/interior/lobby.ts`).
