# Design: Meeting floor

## Overview

Level 28 joins 26 and 27 as a named floor. Its layout is pure data in a new `interior/meetingFloor.ts`, returned by `specialLayout(28)` and checked by `validateSpecialLayout`. It is drawn on `Plate_0` in an office storey, like a virtual floor, so no new shell is needed. The four meeting screens and the hall rect are new layout fields that later specs read. Nothing here knows what a meeting is.

## Level numbering

| File | Change |
| --- | --- |
| `web/src/office/interior/officeLevels.ts` | `MEETING = 28`. `isOfficeLevel` skips 26, 27, 28. `officeOrdinal`: `level > 28 ? level - 3 : level`. `officeLevelAt`: `ordinal > 25 ? ordinal + 3 : ordinal`. Header comment updated (office levels 1 to 25, then 29 and on). |
| `web/src/office/interior/specialFloors.ts` | `MEETING_LEVEL = 28`, `SpecialLevel` gains it, `isSpecialLevel` too. `plateFor(28)` returns `PLATES[0]`. Its facade row is the storey given by `storeyOf` for a virtual floor (pick storey 1, as level 28 uses today, since 28 was the first virtual office floor). |
| `backend/src/polly_backend/floors.py` | `MEETING_LEVEL = 28`, added to `NAMED_LEVELS`. Docstring updated. |
| `backend/src/polly_backend/agents/manager.py` load | Teams and open offices have no level of their own: a floor is its agents' desks. On load, `_move_off_named_floors` groups the seated agents by team and level and calls `floors.move_off_named`, which gives each group on 28 the lowest free level (`lowest_free`, teams from `FIRST_TEAM_LEVEL`, open offices from 1). Desk index kept, saved once, and logged. |
| `backend/src/polly_backend/spaces/store.py` | Space screen choices keyed on a named floor (`hq:L28-S*`) are dropped on load. |

Every caller of these helpers is found with `grep -rn "officeOrdinal\|officeLevelAt\|isOfficeLevel\|CEO_LEVEL\|AMENITY_LEVEL" web/src` and `grep -rn "NAMED_LEVELS\|lowest_free" backend`. Map labels, lift buttons, `floorLabel.ts`, `teams/teamFloors.ts`, `map/mapSources.ts`, `departments/teamPlaces.ts` and `spaces/screens/screenChoice.ts` are checked one by one. A space screen choice saved for `L28-S1` or `L28-S2` (an office floor before this change) is dropped.

## Layout (`interior/meetingFloor.ts`)

HQ-local frame as in `specialLayout.ts`: lift core in the middle, +z toward the plaza. Rough plan on `Plate_0` (exact numbers chosen in task 2 against the plate's real core and columns):

| Zone | Where | Contents |
| --- | --- | --- |
| Foyer | in front of the lift doors | sign (`MEETING_SIGN`) on the foyer face of the green S1 wall, `credenza` under it, 4 `armchair` (the `lounge_chair` model) on two rugs with side tables, tall plants and plants |
| Hall | the front of the plate up to the glass, 13.5 x 15.8 m (`MEETING_HALL_RECT`) | round table (Ø 5.2 m) at (0, 8.0), 12 chairs every 30° turned 15° off the screens' axes, slat ceiling 7.2 m square (`MEETING_CEILING`) with coves on all four sides, 4 screens |
| Coffee point | hall corner by the façade | `credenza` with coffee decor, tall plant, art |
| Huddle corner | outside the hall's east screen, by the east glass | `sofa_curved`, `coffee_table_round`, two armchairs, tall plants |
| Slat screens | hall edges facing foyer and huddle | `slats` features 2.7 m tall (`SLAT_SCREEN_H`), with two 1.6 m doorways from the foyer either side of the green S1 wall (the validator wants ≥ `MIN_HALL_DOORWAY`, 1.4 m) and one to the huddle corner near the glass |

New layout fields in `interior/types.ts`:

```ts
export type MeetingSeat = { id: number; x: number; z: number; yaw: number; agent: boolean };
export type MeetingScreen = { id: `L28-M${1 | 2 | 3 | 4}`; n: 1 | 2 | 3 | 4; x: number; y: number; z: number; yaw: number; width: number; height: number };
// FloorLayout
meetingHall?: Rect;
meetingSeats?: MeetingSeat[];
meetingScreens?: MeetingScreen[];
```

Exports for later specs: `MEETING_HALL`, `MEETING_SEATS`, `MEETING_SCREENS`, `DISC_TOP_SEATED` (the top of a seated camera disc, metres above the floor) and `SCREEN_BOTTOM_MIN`.

### Screen heights

Seated head top 1.30 m (`SEATED_HEAD_TOP`). Disc (`DISC`): 0.62 m across, a 0.16 m gap over the head that holds the disc's mic and camera marks, so its top is 2.08 m (`DISC_TOP_SEATED`). The storey's clear height is 3.56 m, so S1 cannot be 4.8 x 2.7 m: the plan's 4.8 m is not met. Every screen is a 16:9 video wall topped out just under the ceiling (`screenTop`: 0.06 m gap and the 0.008 m edge): S1 4.1 x 2.31 m, S2 to S4 3.6 x 2.03 m. They reach down past the discs, so the bottom edge only has to be at least `SCREEN_BOTTOM_MIN` (1.15 m). What stays clear is the upper part: a test checks, from each person's seat eye (1.15 m, `SEATED_EYE`), that the disc of the seat across never covers a screen's top third (`discCoversScreen`, `CLEAR_TOP`).

### Screens

Each screen uses `hangScreen` from `interior/spaceScreens.ts` for the bezel and face, with the bezel margin set to `MEETING_BEZEL` (0.008 m) for the frameless look (a thin dark edge only). S1 on the deep green wall between the foyer doorways, S2 and S3 on white panels in the side walls facing each other, S4 opposite S1 on a free-standing white panel by the glass, over a credenza. The face draws a picture made once per theme (`meeting/screens/emptyPicture.ts`): "Meeting floor" and "No meeting right now". It is one shared texture for all four, so it adds one texture and no program.

## Assets

| Piece | Plan |
| --- | --- |
| Round table | `round_table.glb`, built by `web/scripts/agents/build_round_table.py` (no source model, a `CREDITS.md` line): an oak top and drum, frosted glass place panels, a compass star of walnut and bleached oak, a brass ring. `modelKit.ts` gives its parts kit materials. A code-built cylinder (`furnitureKit.ts`) stays as the fallback. |
| Meeting chair | Reuses the CEO suite's oak guest chair (`guest_chair.glb`, Poly Haven CC0) with its cushions in light oatmeal fabric (`modelKit.ts` `meetingChair`). |
| Slat screen, ceiling slats | Built in code in `interior/shellFinish.ts`: `slatScreen` for each `slats` feature, and the slat raft over `MEETING_CEILING`. |
| Others | Kit: pendant, credenza, sofa_curved, coffee_table_round, lounge_chair, plants, art. |

Lightmap baked with `pnpm bake --only meeting` (`web/public/lightmaps/meeting.webp`). AO is baked per model by `pnpm bake:ao`, not per floor. No new material types: wood, glass, paint and fabric come from existing kit materials, so `compileAsync` covers them in the prewarm already.

## Testing

- `interior/__tests__/meetingFloor.test.ts`: 12 seats, one agent seat, all seats and zones reachable from the lift, hall contains the coffee point and not the huddle corner, two screens within 70° of every seat, each screen's top third clear of the disc across, the floor in front of each screen clear.
- `officeLevels` and `floors.py` tests: 28 is not an office level, ordinals round-trip, `lowest_free` skips 28, a saved team on 28 moves.
- Perf: draw calls, triangles and programs on the floor, with the benchmark runner (`#3d-verification`).

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Move off level 28 in the teams store -> done in the agents manager on load (`_move_off_named_floors` with `floors.move_off_named`), since a floor is its agents' desks. `backend/src/polly_backend/agents/manager.py`, `backend/src/polly_backend/floors.py`.
- Stale `L28-S*` screen choices -> dropped by the backend spaces store. `backend/src/polly_backend/spaces/store.py`.
- S1 about 4.8 x 2.7 m -> 4.1 x 2.31 m; S2 to S4 3.6 x 2.03 m, all topped out under the 3.56 m ceiling. `web/src/office/interior/meetingFloor.ts`.
- Screen bottoms above the seated disc top (≥ 2.2 m) -> screens reach down past the discs (bottom ≥ 1.15 m); the disc across keeps clear of each screen's top third. `web/src/office/interior/meetingFloor.ts`, `web/src/office/interior/__tests__/meetingFloor.test.ts`.
- Disc 0.7 m with a 0.08 m gap -> 0.62 m with a 0.16 m gap (top still 2.08 m). `web/src/office/interior/meetingFloor.ts` (`DISC`).
- S1 on the front wall, S4 on the back wall -> S1 on the green wall by the foyer, S4 opposite it on a free-standing panel by the glass. `web/src/office/interior/meetingFloor.ts`.
- Bezel margin 0 -> `MEETING_BEZEL` 0.008 m. `web/src/office/interior/meetingFloor.ts`.
- Hall ~14 x 12 m, slat ceiling 4.5 m square -> hall 13.5 x 15.8 m, ceiling 7.2 m square; seats turned 15° off the screens' axes. `web/src/shared/net/meeting.ts` (`MEETING_HALL_RECT`), `web/src/office/interior/meetingFloor.ts`.
- Foyer 2 lounge chairs -> 4 armchairs (the `lounge_chair` model) with rugs and side tables; huddle corner gains two armchairs; doorway rule `MIN_DOORWAY` -> `MIN_HALL_DOORWAY` (1.4 m), with two 1.6 m foyer doorways. `web/src/office/interior/meetingFloor.ts`, `web/src/office/interior/modelKit.ts`.
- Round table as a found GLB or a code cylinder -> `round_table.glb` built by our own script. `web/scripts/agents/build_round_table.py`, `web/public/models/interior/CREDITS.md`.
- Meeting chair from the office chair or a new GLB -> the CEO suite's guest chair with oatmeal cushions. `web/src/office/interior/modelKit.ts`.
- Slats as instanced boxes -> built in `shellFinish.ts`. `web/src/office/interior/shellFinish.ts`.
- AO baked for the floor key -> AO is per model; only the lightmap is per floor. `web/scripts/ao/bake-ao.mjs`, `web/scripts/bake/bake-lightmaps.mjs`.
