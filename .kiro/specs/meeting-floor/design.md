# Design: Meeting floor

## Overview

Level 28 joins 26 and 27 as a named floor. Its layout is pure data in a new `interior/meetingFloor.ts`, returned by `specialLayout(28)` and checked by `validateSpecialLayout`. It is drawn on `Plate_0` in an office storey, like a virtual floor, so no new shell is needed. The four meeting screens and the hall rect are new layout fields that later specs read. Nothing here knows what a meeting is.

## Level numbering

| File | Change |
| --- | --- |
| `web/src/office/interior/officeLevels.ts` | `MEETING = 28`. `isOfficeLevel` skips 26, 27, 28. `officeOrdinal`: `level > 28 ? level - 3 : level`. `officeLevelAt`: `ordinal > 25 ? ordinal + 3 : ordinal`. Header comment updated (office levels 1 to 25, then 29 and on). |
| `web/src/office/interior/specialFloors.ts` | `MEETING_LEVEL = 28`, `SpecialLevel` gains it, `isSpecialLevel` too. `plateFor(28)` returns `PLATES[0]`. Its facade row is the storey given by `storeyOf` for a virtual floor (pick storey 1, as level 28 uses today, since 28 was the first virtual office floor). |
| `backend/src/polly_backend/floors.py` | `MEETING_LEVEL = 28`, added to `NAMED_LEVELS`. Docstring updated. |
| `backend/src/polly_backend/teams/` store load | On load, any team or open-office record on 28 is moved with `lowest_free(used, FIRST_TEAM_LEVEL)` (open offices from 1), saved once, and logged. |
| Agents store | Agents seated on 28 follow their floor's move (desk index kept). |

Every caller of these helpers is found with `grep -rn "officeOrdinal\|officeLevelAt\|isOfficeLevel\|CEO_LEVEL\|AMENITY_LEVEL" web/src` and `grep -rn "NAMED_LEVELS\|lowest_free" backend`. Map labels, lift buttons, `floorLabel.ts`, `teams/teamFloors.ts`, `map/mapSources.ts`, `departments/teamPlaces.ts` and `spaces/screens/screenChoice.ts` are checked one by one. A space screen choice saved for `L28-S1` or `L28-S2` (an office floor before this change) is dropped.

## Layout (`interior/meetingFloor.ts`)

HQ-local frame as in `specialLayout.ts`: lift core in the middle, +z toward the plaza. Rough plan on `Plate_0` (exact numbers chosen in task 2 against the plate's real core and columns):

| Zone | Where | Contents |
| --- | --- | --- |
| Foyer | in front of the lift doors | sign (`meetingSign` feature), 2 `lounge_chair`, `credenza`, 2 plants |
| Hall | the plate's larger side, ~14 x 12 m | round table (Ø ~5.2 m) at the hall centre, 12 chairs every 30°, slat ceiling 4.5 m square with coves, 4 screens |
| Coffee point | hall corner by the façade | `credenza` with coffee decor, tall plant, art |
| Huddle corner | outside the hall, the far side from the foyer | `sofa_curved`, `coffee_table_round`, plant |
| Slat screens | hall edges facing foyer and huddle | `slatScreen` features 2.7 m tall (`PARTITION_HEIGHT`), with a doorway ≥ `MIN_DOORWAY` from the foyer |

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

Seated head top ≈ 1.30 m. Disc: 0.7 m across, a 0.08 m gap over the head, so its top ≈ 2.08 m. Screens bottom at ≥ 2.2 m; S1 4.8 x 2.7 m reaches 4.9 m, so the hall ceiling must be at least that. If the plate's ceiling is lower (Plate_0 storey height, checked in task 2), S1 shrinks to keep the 16:9 shape under the ceiling and the plan's 4.8 m is noted as not met. A test checks, from each seat's eye (1.15 m), that the line to each screen's bottom edge passes over the disc of the seat across.

### Screens

Each screen uses `hangScreen` from `interior/spaceScreens.ts` for the bezel and face, with the bezel margin set to 0 for the frameless look (a thin dark edge only). S1 front wall, S2 and S3 on the side walls facing each other, S4 on the back wall over a credenza. The face draws a picture made once per theme (`meeting/screens/emptyPicture.ts`): "Meeting floor" and "No meeting right now". It is one shared texture for all four, so it adds one texture and no program.

## Assets

| Piece | Plan |
| --- | --- |
| Round table | A GLB if a CC0 or CC-BY one under 5k triangles exists; else built in code: a cylinder top of the kit's light wood, glass insets as thin discs of the display glass material, the star inlay as a decal on the top's texture. |
| Meeting chair | Reuse the kit's office chair if it reads well; else a CC0 GLB under 5k triangles, through the recipe in `#3d-assets`. |
| Slat screen, ceiling slats | Built in code as instanced boxes of the kit's wood material (`towerSolidMaterial` style reuse), merged per floor. |
| Others | Kit: pendant, credenza, sofa_curved, coffee_table_round, lounge_chair, plants, art. |

Lightmap and AO baked with `pnpm bake` and `pnpm bake:ao` for the new floor key. No new material types: wood, glass, paint and fabric come from existing kit materials, so `compileAsync` covers them in the prewarm already.

## Testing

- `interior/__tests__/meetingFloor.test.ts`: 12 seats, one agent seat, all seats and zones reachable from the lift, hall contains the coffee point and not the huddle corner, two screens within 70° of every seat, sightlines over the discs.
- `officeLevels` and `floors.py` tests: 28 is not an office level, ordinals round-trip, `lowest_free` skips 28, a saved team on 28 moves.
- Perf: draw calls, triangles and programs on the floor, with the benchmark runner (`#3d-verification`).
