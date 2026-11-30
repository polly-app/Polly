# Requirements Document

## Introduction

Phase 1 of the meeting plan (`docs/plans/meeting-floor.md`). A new named HQ floor, **level 28, "Meeting floor"**, built for meetings: a foyer, a meeting hall with a round table for 12 and four big screens, a coffee point and a huddle corner. This spec builds the floor only. The screens show a calm empty state. Meetings, voice rules, shares and agents come in later specs (`meetings`, `meeting-screens`, `meeting-agent`).

The Amenity floor (26) and the CEO office with its boardroom (27) are not changed.

**Out of scope:** meeting state, invites, seats that sit you down for a meeting, hall voice, screen content, screen menus.

**Terms.**
- Meeting floor: HQ level 28, a named floor like 26 and 27.
- Meeting hall: the zone inside the slat screens, around the round table. Later specs use its rect for voice and entry rules.
- Meeting screen: one of four displays in the hall, called S1 to S4 in the plan and "Screen 1" to "Screen 4" in the UI. Ids are `L28-M1` to `L28-M4`, so they never mix with space screen ids (`L{level}-S{n}`). Data in `FloorLayout.meetingScreens`.
- Seat: one of the 12 places at the round table; one is the agent's seat.

## Requirements

### 1. Level 28 is a named floor

**User story:** As the user, I want a meeting floor I can reach like any other floor, so meetings have a home in the HQ.

1. Level 28 SHALL be a named HQ floor, like 26 and 27, and SHALL take no office desks.
2. Office levels SHALL be 1 to 25, then 29 and up, in `web/src/office/interior/officeLevels.ts` and `backend/src/polly_backend/floors.py` alike (`officeOrdinal`, `officeLevelAt`, `isOfficeLevel`, `is_office_level`, `office_levels`, `lowest_free`).
3. A team or open office saved on level 28 SHALL move to the lowest free office level when the backend loads its store. The move SHALL be saved, and a team's floor SHALL keep its goals and desks.
4. The floor SHALL be drawn in an office storey, the way virtual floors are, and SHALL show in the lift, the map's floor stack and the floor directory as "Meeting floor".
5. Lift, map and teleport SHALL treat it like 26 and 27: reachable, never offered as a team floor.

### 2. Layout

**User story:** As the user, I want a calm, light meeting room with clear zones, so a meeting feels separate from the waiting and side talks around it.

1. From the lift, the floor SHALL have: a foyer, the meeting hall (most of the plate), a coffee point inside the hall, and a huddle corner outside the hall.
2. The foyer SHALL have a meeting sign, two lounge chairs, a credenza and plants.
3. The hall SHALL have one round table for 12 in light wood with a frosted glass inset at each place and an inlaid star pattern in the middle, and 12 meeting chairs.
4. One of the 12 seats SHALL be marked as the agent's seat (`seat.agent = true`), the head seat facing S1.
5. A timber slat ceiling with light coves SHALL hang over the table.
6. Tall wood slat screens SHALL split the hall from the foyer and the huddle corner. The façade side SHALL stay glass.
7. The coffee point SHALL have a credenza with coffee things, a tall plant and art, inside the hall rect.
8. The huddle corner SHALL have a curved sofa and a round coffee table, outside the hall rect.
9. Plants SHALL line the walls. The look SHALL be pale wood, white walls, glass and green plants, using the theme palette (both `default` and `halloween` render).
10. Every seat, the coffee point and the huddle corner SHALL be reachable from the lift; the floor SHALL pass `validateSpecialLayout`, as 26 and 27 do.

### 3. Four screens

**User story:** As the user, I want four screens around the table, so everyone sees at least two without turning far.

1. The hall SHALL have four screens: S1 on the hall's deep green wall between the two foyer doorways (4.1 x 2.31 m, 16:9, the default share screen; the storey's 3.56 m clear height leaves no room for the plan's 4.8 x 2.7 m), S2 and S3 facing each other on white panels in the side walls (3.6 x 2.03 m), S4 opposite S1 on a free-standing white panel by the glass, over a credenza (3.6 x 2.03 m).
2. Screens SHALL be thin and frameless, on the painted wall and display glass the space screens use.
3. The screens SHALL be video walls topped out just under the ceiling, with their bottom edge at 1.15 m or higher (`SCREEN_BOTTOM_MIN`). They reach down past the seated camera discs (see `meetings`), so what stays clear is their upper part: seen from every seat, the disc of the seat across the table SHALL NOT cover any screen's top third. The layout SHALL export the disc's top (`DISC_TOP_SEATED`) so `meetings` uses the same number.
4. From every seat, at least two screens SHALL be within 70° of the seat's facing.
5. Each screen SHALL show an empty picture: "Meeting floor", "No meeting right now". Later specs replace it.
6. `FloorLayout.meetingScreens` SHALL list the four slots (id, centre, size, facing) and `FloorLayout.meetingHall` the hall rect.

### 4. Assets and cost

1. New models: round conference table, meeting chair, wood slat screen, timber ceiling slats. Each SHALL have a `CREDITS.md` line and a compatible licence, or be built in code from kit boxes.
2. Reused from the kit: pendant, credenza, sofa_curved, coffee_table_round, lounge_chair, plants, art, the space screens' display glass and painted wall.
3. The floor SHALL have a baked lightmap and AO like the other floors.
4. The floor SHALL stay inside the indoor budget (100 to 200 calls, up to ~2.8M triangles across all passes) and SHALL add no new shader program after load.
5. The layout SHALL be pure and tested; `pnpm test`, `pnpm typecheck` and `cd backend && uv run pytest` SHALL pass.
