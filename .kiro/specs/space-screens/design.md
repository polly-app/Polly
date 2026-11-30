# Design: Pages screens

## Overview

The screens are layout data first. Each floor layout gets `spaceScreens: SpaceScreen[]` (pure, tested), and the shell draws the walls and bezels from `features` as it already does for meeting rooms and the studio's review wall. One new component, `spaces/screens/SpaceScreens.tsx`, draws the faces from that list and puts the live HTML over the one the player walks up to. The Pages feature will later bind content to a screen by its id and floor; nothing here knows what a page is.

## Where they go

### HQ office floors (`interior/layout.ts`, the `desks` module)

In the cell frame of a work area (u across the cell, v outward from the tower centre, the cell from the ring at v 6.3 to the glass at 16.3):

| Piece | Before | After |
| --- | --- | --- |
| Desk pod (2 x 2) | centred u 0, v 8.9 | centred u -0.8, v 8.9 |
| Pages wall | none | centre line u 4.1, v 6.7 to 11.1, 0.16 m thick, 2.9 m tall, `accentLobby` |
| Bezel | none | `display` box on the wall's face, screen plus 0.06 m each side, 0.035 m deep |
| Screen | none | 3.3 x 1.856 m (16:9), centre v 8.9 (the pod's line), 1.76 m up (bottom 0.83, top 2.69) |
| Credenza | none | under the screen against the wall, facing the pod |
| Standing places | none | two `stand` spots at u 2.1, v 8.3 and 9.5, facing the screen |
| Talk nook, plant | u 0, v 14.7; u -3.6, v 15.75 | unchanged |

- The wall stays inside the cell (the 2 m corridor between cells starts at u 4.3) and under the linear light fixtures (on the ceiling at 3.53 m on a 2.4 m grid; one row crosses x 4.1 in the front cell, so a wall to the ceiling would cut through it).
- 2.9 m sits above the meeting rooms' 2.62 m glass: the Pages wall reads as its own piece, a media wall, not a room.
- Nearest desk edge (u 0.805) to the screen (u 3.98): 3.2 m; farthest desk 6.4 m. Comfortable for a 3.3 m screen.
- The accent is `accentLobby`, the building's own accent (the HQ's slate blue; a department's own colour in its tower), as the studio's review wall uses. (Removed: the task board and `teams/boardPlace.ts` are gone, replaced by the team board served from the backend.) The task board finds the meeting room's display by its `accentMeeting` wall (`teams/boardPlace.ts`), so it never lands on a Pages screen.
- Ids: the cells in `DESK_ORDER` (c01, c21, c12) that hold desks, in that order: the first is `S1` (desks 1 to 4), the second `S2` (desks 5 to 8).

### Studio floors (`interior/deptLayouts.ts`)

The review wall stays on the left (x = -(h - 1)) with the media wall or the Designs screen. The Pages wall mirrors it on the right:

| Piece | Before | After |
| --- | --- | --- |
| Review wall, its screen spot, review lounge | | unchanged |
| Pages wall | none | x = h - 1.0, z -3 to 3, full clear height, `accentLobby` |
| Pages screen | none | `studioScreen`'s size and height, mirrored: facing -x |
| Residents' pod | x 6.2 + 0.6 s | x 4.6 + 0.6 s |
| Pod whiteboard | x 6.2 + 0.6 s | follows the pod |
| Pod plant | (pod + 2.6, -2.4) | (h - 2.2, -3.9), by the shelves |
| Reference bookcases | z -3.6, -4.9 | z -4.1, -5.4 |

`s` is the plate's extra half width over the smallest plate (10.25). On the smallest plates: middle table stools end at x 0.65, the pod's near chairs start at 3.06; its far chairs end at 6.15, the Pages wall's face is at 9.17 (3 m to stand in).

The two walls face each other across the floor, the same length and height, so the floor reads as one deliberate plan.

## Drawing

- `SpaceScreen = { id, x, y, z, w, h, yaw }` in building-local metres, y above the floor, yaw so a plane facing +z at yaw 0 faces the room.
- Walls and bezels: `features`, drawn and merged by `FloorShell` with the other features (painted plaster and display glass: no new material).
- Faces: (Removed: replaced in the `spaces` spec by one mesh per screen, each with its own 1024 x 576 picture in `spaces/screens/spaceCard.ts`.) One merged geometry of every screen plane on the floor, one `MeshBasicMaterial` per theme (unlit, not tone mapped, like every screen), its map drawn once per theme by `pagesPicture.ts` at 1600 x 900. Always mounted with the floor, so the floor's warm-up compiles and uploads it before the floor shows.
- Live HTML: `ScreenHtml` per screen, mounted only while the floor is the one shown (it then comes up by itself when the screen is large in view). It shows the space's live page, or the empty screen running live (`EmptyScreenLive.tsx`), in place of a `PagesScreenHtml.tsx`.
- Content for now: (Removed: replaced by the `spaces` spec's pictures and the sticker empty screen, `spaces/screens/emptyScreen.ts`.) A header ("Pages", "Kept up to date by your agents"), three faint skeleton page cards, "No pages yet" and one grey line. Studio screen colours (`#151518` ground), the brand purple only on the header mark.

## Cost

Per office floor: one face mesh, the `accentLobby` mesh (office floors had only `accentMeeting`, `accentKitchen` and `display`), the credenza's instance groups and its decor (books, a plant pot). No new programs: plaster, display glass, the screen material and the credenza's are all compiled for the lobby, the studios or the desk monitors already. Texture: one 1600 x 900 canvas per theme (about 7.7 MB with mips), shared by every floor and tower.

### Measured (headless Chrome on Windows, 1440 x 900, DPR 1, seed 1000, floor 1)

| View | Draw calls before | After | Triangles before | After |
| --- | --- | --- | --- | --- |
| HQ, toward the +x pod | 127 | 134 | 2.23M | 2.32M |
| HQ, across the +x pod | 160 | 167 | 2.30M | 2.39M |
| HQ, out of the lift | 151 | 157 | 2.31M | 2.39M |
| Media Studio, toward the media wall (the residents now sit nearer this camera, at full detail) | 130 | 137 | 1.12M | 1.29M |
| Media Studio, toward the Pages wall | 141 | 144 | 1.39M | 1.39M |
| UI Studio, toward the Pages wall | 159 | 163 | 1.42M | 1.42M |

The HQ floor's own meshes went from 98 to 105 (the face mesh, the accent paint, the credenza's parts, its books and plant), its triangles from 1.45M to 1.55M (mostly the two credenzas). Programs after load did not grow (123 to 124 in the studio runs: the live HTML's hole material, compiled the first time any screen's HTML comes up, as for the studio walls). Not measured on a Mac or in the app's WKWebView.

## Tests

- `interior/__tests__/space.screens.test.ts`: two per office floor for several seeds and every level, ids, inside the plate, under the wall top, the bezel on its wall, the standing places reachable; one per studio floor in every tower with both looks, the existing `studioScreen` unchanged, the space in front reachable.
- Existing: `layout.floor`, `reachability.property`, `deptLayouts`, `teams.floors`.

## Not verified here

Headless screenshots on Windows Chrome only; the WKWebView app and a real Mac display are not checked.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- `FloorLayout.pageScreens`, `PageScreen`, ids `L{level}-P{n}` -> `FloorLayout.spaceScreens`, `SpaceScreen`, ids `L{level}-S{n}`. `web/src/office/interior/types.ts`, `web/src/office/interior/spaceScreens.ts`.
- `interior/pageScreens.ts` -> `interior/spaceScreens.ts`. `web/src/office/interior/spaceScreens.ts`.
- `pages/screens/PagesScreens.tsx`, `PagesScreenHtml.tsx`, `pagesPicture.ts` -> `spaces/screens/SpaceScreens.tsx` with `spaceCard.ts`, `emptyScreen.ts` and `EmptyScreenLive.tsx`. `web/src/office/spaces/screens/`.
- One merged face mesh and one shared 1600 x 900 picture per theme -> one mesh per screen with its own 1024 x 576 picture (the `spaces` spec). `web/src/office/spaces/screens/SpaceScreens.tsx`.
- "No pages yet" content -> a space's picture and live page, or the sticker empty screen. `web/src/office/spaces/screens/emptyScreen.ts`.
- Task board kept on the meeting room's display (`teams/boardPlace.ts`) -> removed with the task board; the team board is served by the backend. `backend/src/polly_backend/teams/board.py`, `web/src/office/teams/` (no `boardPlace.ts`).
- Tests `pages.screens.test.ts` -> `interior/__tests__/space.screens.test.ts`, without the task board check. `web/src/office/interior/__tests__/space.screens.test.ts`.
- Office floors 1 to 25 -> 1 to 25 and 29 up; the Meeting floor (28) has no space screens. `web/src/office/interior/officeLevels.ts`, `web/src/office/interior/layouts.ts`.
