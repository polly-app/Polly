# Requirements Document

> Renamed (2026-11-23): the feature is called Spaces, so these are now space screens: `FloorLayout.spaceScreens`, ids `L{level}-S{n}`, code in `web/src/office/spaces/screens/` and `interior/spaceScreens.ts`. What they show is the `spaces` spec. The text below keeps the words it was written with; code names, ids and paths are synced to the code (2026-12-01).

## Introduction

Big wall screens for the coming Pages feature (live pages that agents build and keep up to date). This spec builds only the screens and the floor changes around them; what they show comes with the Pages spec. Until then each screen shows a calm "No pages yet" state.

- **HQ office floors** (levels 1 to 25, and 29 up): two Pages screens a floor, one beside each desk pod.
- **Department studio floors** (Media Studio, UI Studio, any tower with an interior): one Pages screen a floor, facing the existing wall screen across the floor. The existing wall (the Media Studio's 2 x 2 media wall, the UI Studio's Designs screen) is not changed.
- **Not on** the HQ lobby, the Amenity floor (26), the CEO office (27), the Meeting floor (28) or a tower's lobby.

**Out of scope:** page content, a walk-up prompt or key for the Pages screens, a Pages tablet section, backend routes.

**Terms.**
- Pages screen: a display hung on a free-standing painted wall, with a picture (texture) and, near enough to read, live HTML over it (`worldScreen/ScreenHtml`).
- Pages wall: the free-standing wall a Pages screen hangs on.
- Screen slot: the data of one Pages screen in a floor layout (`FloorLayout.spaceScreens`): id, centre, size, facing.

## Requirements

### 1. Two Pages screens on every HQ office floor

**User story:** As the user, I want each team area of an office floor to have its own big screen, so a team's pages can be up where its agents work.

1. Every office floor (1 to 25, every seed) SHALL have exactly two Pages screens, one in each desk pod cell.
2. Each SHALL hang on a free-standing Pages wall along the side of its pod cell, facing the pod, centred on the pod's line, in the building's accent paint (`accentLobby`).
3. The wall SHALL stop below the ceiling's light fixtures (2.9 m), the screen SHALL be 16:9, about 3.3 x 1.86 m, its bottom above a low credenza.
4. The pod SHALL move away from the wall so the nearest desk is at least 3 m from the screen; the talk nook and the plant SHALL stay where they are.
5. Two standing places in front of each screen SHALL be offered to idle agents.
6. Every desk, spot and talk nook SHALL stay reachable from the lift; the floor SHALL still pass `validateOfficeLayout`.
7. Screen ids SHALL be `L{level}-S1` for the pod with desks 1 to 4 and `L{level}-S2` for desks 5 to 8.
8. (Removed: the team task board and `teams/boardPlace.ts` were replaced by the team board served from the backend.) The team task board SHALL stay over the meeting room's display, never on a Pages screen.

### 2. A second screen on every studio floor

**User story:** As the user, I want every studio floor to have a Pages screen next to the studio's own wall, so the studio can keep its pages up too.

1. Every studio floor (level 1 and up of a department tower) SHALL have one Pages screen, id `L{level}-S1`.
2. It SHALL hang on a free-standing wall in the department's accent on the side opposite the existing wall, facing it across the floor, the same size and height as the existing wall's screen spot.
3. The existing wall, its screen spot (`studioScreen`), the review lounge in front of it, and `MediaWall` SHALL NOT change.
4. The residents' pod SHALL move toward the middle so its far chairs keep at least 2 m in front of the Pages screen; the reference shelves and the pod's plant SHALL move clear of the new wall.
5. Every tower's layout SHALL still fit its plate, keep its pieces apart and reach every desk and the space in front of both screens from the lift.

### 3. What the screens show for now

(Removed: replaced by the `spaces` spec. A screen shows a space's picture and live page, or the sticker empty screen, each screen with its own picture.)

**User story:** As the user, I want the new screens to look finished before Pages exists.

1. Each Pages screen SHALL show "Pages", an empty state ("No pages yet") and one plain line saying what will show there, in the system font, on the dark screen colours of the studio screens, with no status dots, gradients or glow.
2. The picture SHALL be drawn once per theme and shared by every Pages screen (no per-frame drawing, no per-screen texture).
3. Near enough to read, the same content SHALL show as live HTML, sharp at the display's resolution, only on the floor the player is on.
4. Both themes SHALL render without errors (Halloween not polished).

### 4. Cost and checks

1. An office floor SHALL stay inside the indoor budget (about 100 to 200 draw calls, up to about 2.8M triangles, every pass counted) and add no new shader program: the walls reuse the painted plaster, the bezels the display glass, the faces the screens' unlit material (one merged mesh for all of a floor's screens), the credenzas and their decor the lobby's.
2. Pure tests SHALL cover: two screens per office floor across seeds, ids, inside the plate and under the wall top, nothing overlapping, the standing room in front reachable; one Pages screen per studio floor in every tower, the existing spot unchanged; the task board still on the meeting room (Removed with the task board).
3. `pnpm test`, `pnpm typecheck` and `vite build` SHALL pass.
