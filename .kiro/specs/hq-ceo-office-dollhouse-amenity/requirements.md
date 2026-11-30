# Requirements Document

## Introduction

This feature extends the HQ interior of `hq-interior-lobby-lift-floors` (the First_Spec) in the Office 3D world (`web/src/office`). It adds five things:

1. (Built differently: the amenity floor is the Game Room, drawn in the top office storey of Plate_0, see Requirement 1.) **Two fixed floors in the upper tiers of the HQ.** An optional amenity floor (cafeteria, meeting rooms, game room) at about 110 m, and a CEO office at about 160 m. Both are reached by the existing lift and tablet.
2. **A CEO office.** It holds the user's desk, a big window, a wall screen that shows every agent and its status live (since `ceo-office-pass`, from the tablet's `hubStore`), and a couch area.
3. **A dollhouse view.** Inside the HQ, the existing World mode (`C`, the HUD World radio, `office.setMode` with `"world"`) switches to an orbit camera over the current floor with the ceiling and everything above it hidden. This replaces the explore lock of the First_Spec.
4. (Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).) **A web-only theme store.** It selects between a `default` and a `halloween` theme for the interior.
5. (Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).) **A Halloween interior.** A dim, purple-heavy Palette mapping and a small Dressing_Layer of instanced props (pumpkins on desks, cobwebs in corners).

This feature adds no Swift code, no backend route, no `/ws` message and no Bridge message type. The First_Spec has not been implemented yet. This document therefore depends on the interfaces that the First_Spec design defines, not on code that exists today.

**Future work (out of scope, no behavior defined here):** 1:1 call-up of an agent from the CEO office, a native `office.setTheme` message, and any theme other than `default` and `halloween`.

### Interfaces taken from the First_Spec

The First_Spec design (`.kiro/specs/hq-interior-lobby-lift-floors/design.md`) defines these, and this document extends them: `HQ_GRID` (`lobbyH` 7, `floorH` 4.0472 m, `spandrel` 0.4857 m), `dimensions.ts` (`CELL_LINES`, `CORE`, `LIFT_LOBBY`, `LIFT_CABIN_ZONE`, `GLASS_HALF`, `GLASS_DIAG`, `WALL_INSET`, `BODY_MARGIN`, `MAX_LEVEL` = 25, `floorY`, `ceilingY`), the `FloorLayout`, `Placement`, `Desk` and `Blocker` types, `layoutFor(level, seed)`, `isInteriorWalkable`, `interiorCast`, `buildInstanceGroups`, `Palette` and `setPalette`, `interiorStore`, `interiorSession`, `tabletEntries`, `tabletKey`, `tabletState`, `ride.ts`, `InteriorRuntime`, `rosterStore`, `deskStore` and the Dev_Panel.

### Relationship to the First_Spec

First_Spec criteria are written as "First_Spec N.M" (requirement N, criterion M).

| Status | First_Spec item | What changes |
| --- | --- | --- |
| Replaced | 2.1 (Explore_Mode stays active inside the HQ) | While Interior_Active, the mode may be `"world"`, which means Dollhouse (Requirements 5 and 6). |
| Replaced | 2.2 (world requests ignored inside the HQ, no `send`) | A world request inside the HQ is accepted and sends `office.mode` as outdoors, except during a Ride (Requirement 5). |
| Replaced | Design item `modeStore.lockExplore`, `isLocked`, `useModeLocked`, the disabled World radio, tasks 7.1, 7.2, the lock calls in task 9.2, and Property 20 | Not implemented. Requirement 5 replaces them. |
| Amended | 2.3 (`FOCUS_EVENT` keeps the Follow_Camera) | While Dollhouse_Active, `FOCUS_EVENT` returns to explore mode. |
| Amended | 3.5 (HQ exterior rendered unchanged while Interior_Active) | Exception for the HQ exterior above the Cut_Plane while Dollhouse_Active. |
| Amended | 4.1, 4.2, 4.3 (Follow_Camera settings and ray test) | Apply while Interior_Active and the mode is `"explore"`. |
| Amended | 5.2, 5.8 (tablet opens in the cabin zone) | The tablet stays hidden while Dollhouse_Active. |
| Amended | 6.1 (tablet entries: Lobby and Active_Floors) | Two Special_Floor entries are added above the Active_Floors (Requirement 3). |
| Amended | 6.9 (handled keys call `preventDefault`) | Also applies to the two Special_Floor keys. |
| Amended | 7.4 (counter updates once per level between origin and destination) | The counter steps once per Floor_Entry between origin and destination (Requirement 4). The 3.0 s Ride_Duration is unchanged. |
| Amended | 9.5, 11.6 (the 8-cell shell, `CELL_LINES`, `GLASS_HALF` and `CORE` fit every floor) | They fit Plate_0 only, which holds levels 0 to 25. Levels 26 and 27 have their own plates (Requirement 1). |
| Amended | 11.4, 11.7, 18.1 (Palette colours from Brand_Tokens only) | The Palette holds one mapping per Theme and is the only place with colour values; material colours are defined there and the brand colours are accents. |
| Amended | 12 (Dev_Panel) | Two controls are added: the Amenity_Setting toggle and the Theme switch. |
| Amended | 16 (Floor_Label) | Special_Floor labels are fixed text. |
| Amended | Design Properties 14, 17 and 18 and their test files | Updated for the entry-stepped counter and the Special_Floor keys (Requirement 17). |

Every other First_Spec criterion stays in force. Layout-generation criteria (9.x, 10.x) keep applying to `layoutFloor` for levels 1 to 25 and are not applied to the two Special_Floor layouts.

### Decisions made on the user's behalf

These were not decided by the user and are stated here so that they can be changed in review:

- **Floor keys.** `F` selects the Amenity_Entry and `P` selects the CEO_Entry. `A` was the suggested key for the amenity floor, but `A` is the explore move-left key in `explore/input.ts`, and the tablet does not stop movement keys, so pressing `A` would also strafe the Player_Character. `F` has no other binding. The keys are matched by physical position (`KeyboardEvent.code`), like the explore keys.
- **Levels.** The Amenity_Floor is Level 26 and the CEO_Office is Level 27. The pure functions `activeFloors` and `topFloor` still cover levels 1 to `Top_Floor` only. Desk assignment, the Desk_Store and the New_Badge never see levels 26 and 27.
- **Amenity setting.** "Optional" means a persisted on/off setting, on by default, toggled in the Dev_Panel only.
- (Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).) **Theme.** The theme is web-only, persisted in `localStorage`, set by a Dev_Panel switch and by the `?theme=` URL parameter, and limited to the Interior (Palette and Dressing_Layer).
- **Ride gate.** A world request during a Ride is ignored. The tablet cannot open in the dollhouse, so no Ride can start while Dollhouse_Active.
- **HUD label.** The World radio keeps the label "World" inside and outside the HQ.

### Values to confirm against the code in design

The values below come from the clarify phase and from reading `world/Buildings.tsx` (HQ tiers `chamfer(w, d, 7)` up to `0.58 × H`, `chamfer(0.8w, 0.8d, 5.5)` from `0.58 × H` to `0.84 × H`, `chamfer(0.6w, 0.6d, 4)` above, and a 5 m HQ crown). With `H` = 190 m, `w` = `d` = 34 m. The design phase SHALL confirm each against the code, and the dev warning in Requirement 1 reports a mismatch: tier boundaries 110.2, 159.6 and 190 m above `baseY`; plate widths 34, 27.2 and 20.4 m; the HQ row height `floorH` = 4.0472 m; the crown height 5 m; and the HQ glass front-face-only rendering (First_Spec finding F7).

## Glossary

- **First_Spec**: The spec `hq-interior-lobby-lift-floors`. Its glossary terms (Office_Scene, Player_Character, Explore_Mode, World_View, Follow_Camera, HQ, Interior, Interior_Active, Entrance, Entrance_Threshold, Lobby, Office_Floor, Level, Lift, Lift_Cabin_Zone, Lift_Lobby, Lift_Tablet, Floor_Entry, Ride, Ride_Duration, Floor_Layout, Layout_Result, Core, Palette, Brand_Tokens, Agent_Roster, Interior_Agent, Department, Agent_Status, Desk, Desk_Id, Desk_Store, Active_Floors, Top_Floor, New_Badge, Floor_Label, Furniture_Kit, Dev_Panel, Interior_Walkability, Detail_Cull_Distance, City_Detail, Bridge, HQ_Seed) keep their meaning here.
- **Mode_Store**: `modeStore` in `web/src/office/explore/mode.ts`. It holds the mode (`"explore"` or `"world"`) and sends `office.mode`.
- **World_Request**: Any of: the user presses the mode-toggle shortcut while the mode is `"explore"`, the user activates the HUD World radio, or the native app sends `office.setMode` with `mode` equal to `"world"`.
- **Explore_Request**: Any of: the user presses the mode-toggle shortcut while the mode is `"world"`, the user activates the HUD Explore radio, the native app sends `office.setMode` with `mode` equal to `"explore"`, or the `FOCUS_EVENT` fires.
- **Plate**: The horizontal cross-section of the HQ at one height range. Plate_0 is the lowest tier, `chamfer(34, 34, 7)`, up to 110.2 m above `baseY`. Plate_1 is `chamfer(27.2, 27.2, 5.5)` from 110.2 m to 159.6 m. Plate_2 is `chamfer(20.4, 20.4, 4)` from 159.6 m to 190 m.
- **Plate_Shell**: The fixed structure of one Plate: its wall octagon (half-width, diagonal limit, chamfer), its outer vertex radius, and the Core, which is the same on every Plate.
- **Plate_Radius**: The distance from the HQ axis to the farthest vertex of a Plate's octagon: 19.72 m for Plate_0, 15.83 m for Plate_1, 11.94 m for Plate_2.
- **Special_Floor**: The Amenity_Floor or the CEO_Office.
- **Amenity_Floor**: The optional floor at Level 26 (`AMENITY_LEVEL`), built as the Game Room on Plate_0 (`interior/gameRoom.ts`).
- **CEO_Office**: The floor at Level 27 (`CEO_LEVEL`) on Plate_2.
- **Special_Floor_Module**: The pure module `interior/specialFloors.ts` that holds `AMENITY_LEVEL`, `CEO_LEVEL`, the slab rows, `plateFor(level)` and the Special_Floor heights and labels.
- **Special_Layout**: The fixed, hand-authored Layout_Result of a Special_Floor. It is a pure function `specialLayout(level)` with no seed.
- **Amenity_Setting**: A persisted boolean. When off, the Amenity_Floor does not mount and has no tablet entry.
- **Amenity_Entry**: The Floor_Entry of the Amenity_Floor.
- **CEO_Entry**: The Floor_Entry of the CEO_Office.
- **Floor_Key**: A letter key that selects a Special_Floor entry on the Lift_Tablet: `KeyF` for the Amenity_Entry, `KeyP` for the CEO_Entry.
- **Executive_Desk**: The user's desk in the CEO_Office. It is not a Desk of the Desk_Store and has no Desk_Id.
- **Big_Window**: A floor-to-ceiling span of the CEO_Office outer wall with no interior mullions and no sill.
- **Couch_Area**: The seating group of the CEO_Office, made of sofas and a coffee table.
- **Wall_Screen**: The screen on a CEO_Office wall that lists every agent of the Agent_Roster with its status.
- **Screen_Row**: One agent line on the Wall_Screen: name, Department, status text and a status swatch.
- **Screen_Capacity**: The maximum number of Screen_Rows shown at once. Its value is 24.
- **Status_Colour**: A Palette role (`statusBusy` or `statusIdle`) used for the status swatch of a Screen_Row.
- **Dollhouse**: The indoor meaning of the World mode: an orbit camera outside the HQ glass over the current floor, with the Cut_Plane and everything above it hidden.
- **Dollhouse_Active**: The state in which Interior_Active is true and the mode is `"world"`.
- **Cut_Plane**: The horizontal plane at the ceiling underside of the current floor (7.0 m above `baseY` for the Lobby).
- **Upper_Geometry**: The ceiling of the current floor and the HQ exterior geometry above the Cut_Plane (upper tiers, terraces, crown).
- **Dollhouse_Camera**: The camera while Dollhouse_Active: the scene's `OrbitControls` with the Dollhouse_Bounds, no panning, looking at `dollhouseCenter(level)`.
- (Not built: the Dollhouse uses the scene's `OrbitControls`, see Requirement 7.) **Dollhouse_View**: The triple (yaw, pitch, horizontal radius) of the Dollhouse_Camera about the HQ axis. The orbit target is the HQ axis at 1.5 m above the current floor surface.
- **Dollhouse_Bounds**: The orbit limits of the Dollhouse (`DOLLHOUSE` in `interior/dollhouse.ts`): distance 12 m to 85 m, polar angle 8° to 72°, and the target within 4 m of the floor centre.
- **Dollhouse_Blend**: The camera transition between the Follow_Camera rig and the Dollhouse orbit: the existing explore flight of `explore/Explorer.tsx`, 1.0 s to 2.0 s long (`FLIGHT` in `explore/constants.ts`).
- **Ride_Gate**: The rule that a World_Request is ignored while a Ride is in progress.
- (Removed, see Requirement 12.) **Theme**: One of `default` and `halloween`.
- (Removed, see Requirement 12.) **Theme_Store**: The module that holds the current Theme, persists it in `localStorage` and notifies subscribers.
- (Removed, see Requirement 12.) **Theme_Param**: The URL query parameter `theme`.
- (Removed, see Requirement 12.) **Dressing_Layer**: The set of instanced decorative props that the halloween Theme adds to a floor.
- (Removed, see Requirement 12.) **Dressing_Prop**: One entry of the Dressing_Layer: a pumpkin or a cobweb.
- (Removed, see Requirement 12.) **Dressing_Selector**: The pure function `selectDressing(layout, theme)` that returns the Dressing_Props of a floor.
- **Fill_Light**: The always-mounted ambient light `InteriorFill` of the First_Spec.

## Requirements

### Requirement 1: Special floors and the stacked plates

**User Story:** As a user, I want the amenity floor and the CEO office at their own heights in the narrower upper tiers of the HQ, so that the interior matches the building I see from outside.

#### Acceptance Criteria

1. THE Special_Floor_Module SHALL define `AMENITY_LEVEL` as 26 and `CEO_LEVEL` as 27, and SHALL leave `MAX_LEVEL` of the First_Spec at 25.
2. THE Special_Floor_Module SHALL place the Amenity_Floor (the Game Room) slab on HQ_GRID row 24, the top office storey of Plate_0, whose row start is `lobbyH + 24 × floorH` (104.13 m above `baseY` for `floorH` 4.0472 m).
3. THE Special_Floor_Module SHALL place the CEO_Office slab on HQ_GRID row 38, whose row start is `lobbyH + 38 × floorH` (160.81 m above `baseY`), being the lowest row start at or above the lower boundary of Plate_2 (159.6 m).
4. THE Special_Floor_Module SHALL compute the floor surface of a Special_Floor as its row start plus `HQ_GRID.slab` (the spandrel band, 0.4857 m), and the ceiling underside as its row start plus `floorH`, so that the clear height equals that of an Office_Floor (3.56 m, tolerance 0.01 m) and the slab edges line up with the spandrel bands of the HQ facade.
5. THE Special_Floor_Module SHALL keep the ceiling underside of the CEO_Office at or below 185.0 m above `baseY`, which is the top of Plate_2 (190 m) minus the HQ crown height (5 m).
6. THE Special_Floor_Module SHALL expose a pure function `plateFor(level)` that returns the Plate_0 shell constants of the First_Spec for levels 0 to 25, the Plate_0 shell for level 26 as well, and the Plate_2 shell for level 27 (half-width 10.2 m, diagonal limit 16.4 m, chamfer 4.0 m).
7. THE Core, the Lift_Lobby, the cabin, the Lift_Cabin_Zone and the Ride stand point SHALL have the same horizontal positions on both Special_Floors as on every floor of the First_Spec.
8. THE Interior_Walkability and the interior camera ray test SHALL take the wall octagon of the floor from `plateFor(level)`, so that the Player_Character and the camera stay inside the Plate of the current floor.
9. WHERE the build is a development build, IF the HQ tier boundaries or the crown height drawn by `world/Buildings.tsx` differ from 110.2 m, 159.6 m, 190 m and 5 m, THEN THE Special_Floor_Module SHALL log a console warning that names the differing value.
10. THE Special_Floor_Module SHALL import no React, Three.js or browser API, so that Node can load it.

### Requirement 2: Amenity setting

**User Story:** As a developer, I want the amenity floor to be switchable, so that the lift can run without it.

#### Acceptance Criteria

1. THE Amenity_Setting SHALL be on when no value is stored.
2. THE Amenity_Setting SHALL be stored in `localStorage` under the versioned key `polly.interior.amenity.v1`, using the in-memory state, listeners and `useSyncExternalStore` pattern of `web/src/office/characters/store.ts`.
3. WHERE the build is a development build, THE Dev_Panel SHALL show a toggle for the Amenity_Setting.
4. WHEN the user changes the Amenity_Setting toggle, THE Amenity_Setting store SHALL update its value within 1 frame and write the new value to `localStorage` within 1 s.
5. WHERE the build is a production build, THE Amenity_Setting store SHALL use the stored value if one exists, and SHALL otherwise use the value on.
6. IF `localStorage` is blocked, throws on write, or holds a value that is not a valid stored setting, THEN THE Amenity_Setting store SHALL use the value on, keep working in memory, and ignore write failures without throwing.
7. WHILE the Amenity_Setting is off and the Player_Character is not on the Amenity_Floor, THE Lift_Tablet SHALL list no Amenity_Entry and THE Office_Scene SHALL NOT mount the Amenity_Floor.
8. WHILE the Amenity_Setting is off and the Player_Character is on the Amenity_Floor, THE Office_Scene SHALL keep the Amenity_Floor mounted and its Amenity_Entry listed until the Player_Character leaves that floor by a Ride, and SHALL then remove both.
9. IF a floor selection request names the Amenity_Floor while the Amenity_Setting is off and the Player_Character is not on that floor, THEN THE Office_Scene SHALL ignore the request.

### Requirement 3: Tablet entries, order and Special_Floor keys

**User Story:** As a user, I want the CEO office and the amenity floor on the lift tablet with their own keys, so that I can reach them without disturbing the work floors.

#### Acceptance Criteria

1. THE Lift_Tablet SHALL list its Floor_Entries in this order from top to bottom: the CEO_Entry, the Amenity_Entry (when listed under Requirement 2), the Meeting floor entry (level 28, from `meeting-floor`), one Floor_Entry for each office floor that exists from the highest down, and the Lobby entry (`entryLevels` in `interior/tabletEntries.ts`).
2. THE Lift_Tablet SHALL show each Special_Floor entry with an accessible name that contains the Floor_Label and the Floor_Key letter, with no level number (for example "CEO Office, key P"), plus the text "current floor" when it is the current floor.
3. THE Special_Floor_Module SHALL provide the Floor_Label "CEO Office" for level 27 and "Game Room" for level 26 as a pure function of the level (`specialLabel`).
4. THE Lift_Tablet SHALL show the Floor_Key letter of each Special_Floor entry as visible text on that entry.
5. Desk assignment and `activeFloors` SHALL cover office levels only (`isOfficeLevel` in `interior/officeLevels.ts`: 1 and up, except 26, 27 and 28), and THE Desk_Store SHALL NOT assign a Desk on level 26 or 27.
6. THE Desk_Store SHALL NOT set a New_Badge on level 26 or 27, and THE Lift_Tablet SHALL NOT show "New" on a Special_Floor entry.
7. WHILE the Player_Character is on a Special_Floor, THE Desk_Store SHALL use the pin level 0, so that no work floor is held open by that position.
8. WHILE the Lift_Tablet is shown, WHEN the user presses `KeyP` with no modifier key held and no text input focused, THE Lift_Tablet SHALL select the CEO_Entry.
9. WHILE the Lift_Tablet is shown and the Amenity_Entry is listed, WHEN the user presses `KeyF` with no modifier key held and no text input focused, THE Lift_Tablet SHALL select the Amenity_Entry.
10. WHILE the Lift_Tablet is shown and no Amenity_Entry is listed, WHEN the user presses `KeyF`, THE Lift_Tablet SHALL ignore the key press and SHALL NOT call `preventDefault`.
11. IF a text input has keyboard focus, THEN THE Lift_Tablet SHALL ignore the Floor_Keys.
12. WHEN the Lift_Tablet handles a Floor_Key, THE Lift_Tablet SHALL call `preventDefault` on that key event.
13. WHEN the user selects the Floor_Entry of the current Special_Floor, THE Lift_Tablet SHALL hide without starting a Ride, as First_Spec 6.7 requires for any floor.
14. THE Lift_Tablet SHALL keep the digit keys `0` to `9`, where a digit selects the entry whose button shows that number (floors are numbered by their place in the list, the Lobby is 0), so that no digit selects a Special_Floor.

### Requirement 4: Rides to and from the Special_Floors

**User Story:** As a user, I want the lift to take me straight to the amenity floor or the CEO office, so that I do not ride through floors that are not there.

#### Acceptance Criteria

1. WHEN a Ride starts whose origin or destination is a Special_Floor, THE Lift SHALL use the same timeline as every other Ride: doors close over 0 s to 0.5 s, the counter steps over 0.5 s to 2.5 s, doors open over 2.5 s to 3.0 s.
2. WHILE a Ride is in progress, THE Lift SHALL update the floor counter once for each Floor_Entry that lies between the origin and the destination in the ordered entry list, including the destination, spaced evenly across the travel phase, using the entry list as it was when the Ride started.
3. THE Lift SHALL NOT update the counter for a level that has no Floor_Entry, so that a Ride from level 3 to level 27 with the Amenity_Entry listed steps through 26 and 27 only.
4. THE Lift SHALL show the mark of the current entry in the floor counter: the floor number, "L" for the Lobby, "CEO" for level 27 and "Games" for level 26 (`levelMark` in `interior/specialFloors.ts`).
5. WHILE the doors are fully closed during a Ride to a Special_Floor, THE Office_Scene SHALL unmount the interior of the origin floor and mount the Special_Layout of the destination.
6. WHEN a Special_Floor interior is mounted, THE Office_Scene SHALL report it ready through the same readiness mechanism and the same 5 s fallback timer as an Office_Floor, so that First_Spec 7.8 applies.
7. WHEN the doors have finished opening at a Special_Floor, THE Office_Scene SHALL place the Player_Character inside the Lift_Cabin_Zone, facing out of the Lift, with movement input enabled and the Lift_Tablet hidden.
8. IF the Amenity_Setting becomes off while a Ride to the Amenity_Floor is in progress, THEN THE Office_Scene SHALL complete that Ride to the Amenity_Floor.
9. THE Special_Layout of a Special_Floor SHALL be the same for every HQ_Seed, and THE Office_Scene SHALL NOT call `layoutFloor` for level 26 or 27.

### Requirement 5: Replacement of the explore lock

**User Story:** As a user, I want C and the World switch to work inside the HQ, so that I can look at the floor from outside instead of being blocked.

#### Acceptance Criteria

1. THE Mode_Store SHALL provide no `lockExplore`, `isLocked` or `useModeLocked`, and THE Office_Scene SHALL NOT implement First_Spec 2.1 and 2.2, which this requirement replaces.
2. THE HUD World radio SHALL stay enabled while Interior_Active is true, except while a Ride is in progress.
3. WHEN a World_Request occurs while Interior_Active is true and no Ride is in progress, THE Mode_Store SHALL set the mode to `"world"` and call the Bridge `send` function with `office.mode` and mode `"world"`, with the same message shape as outdoors.
4. WHEN an Explore_Request occurs while Dollhouse_Active is true, THE Mode_Store SHALL set the mode to `"explore"` and call the Bridge `send` function with `office.mode` and mode `"explore"`.
5. WHILE a Ride is in progress, WHEN a World_Request occurs, THE Mode_Store SHALL leave the mode unchanged and SHALL NOT call the Bridge `send` function.
6. WHILE a Ride is in progress, THE HUD World radio SHALL be disabled.
7. WHEN the `FOCUS_EVENT` fires while Dollhouse_Active is true, THE Office_Scene SHALL set the mode to `"explore"`, which amends First_Spec 2.3 for the Dollhouse.
8. WHILE Interior_Active is false, THE Office_Scene SHALL apply the outdoor behavior of `character-explore-and-ui-revamp` and First_Spec 2.4 without change.
9. IF the Interior error boundary exits the Interior while Dollhouse_Active is true, THEN THE Office_Scene SHALL set the mode to `"explore"` and place the Player_Character at the outdoor spawn point, as First_Spec requires for an Interior error.
10. THE Office_Scene SHALL add no Bridge message type, and SHALL keep the shapes of `office.mode` and `office.setMode` unchanged.

### Requirement 6: Dollhouse scene behavior

**User Story:** As a user, I want the dollhouse to show the current floor with its ceiling removed while everything keeps running, so that I can see the office at work.

#### Acceptance Criteria

1. WHEN Dollhouse_Active becomes true, THE Office_Scene SHALL keep the interior of the current floor (the Lobby, an Office_Floor or a Special_Floor) mounted, and SHALL keep exactly one floor interior mounted, as First_Spec 8.1 requires.
2. WHILE Dollhouse_Active is true, THE Office_Scene SHALL hide the Upper_Geometry of the current floor, which is the ceiling plate and the HQ exterior geometry above the Cut_Plane.
3. WHILE Dollhouse_Active is true, THE Office_Scene SHALL keep visible the HQ exterior geometry at and below the Cut_Plane, the floor interior, the Player_Character and the Interior_Agents of the current floor.
4. WHEN Dollhouse_Active becomes false, THE Office_Scene SHALL show the Upper_Geometry again within 1 frame.
5. WHILE Dollhouse_Active is false, THE Upper_Geometry hook of the HQ exterior SHALL leave every rendered output of the HQ unchanged, so that First_Spec 18.6 still holds.
6. WHILE Dollhouse_Active is true, THE Office_Scene SHALL keep Interior_Active true, SHALL perform zero shadow-map updates (First_Spec 3.2) and SHALL keep the City_Detail culling around the Player_Character (First_Spec 3.3).
7. WHILE Dollhouse_Active is true, THE Office_Scene SHALL render all city objects and the HQ exterior at and below the Cut_Plane with the same geometry, positions and materials as outdoors, which is the First_Spec 3.5 rule with the Upper_Geometry as its only exception.
8. WHILE Dollhouse_Active is true, THE Office_Scene SHALL pass no movement input to the Player_Character, so that the Player_Character stands still once it has landed.
9. WHILE Dollhouse_Active is true, THE Interior_Agents of the current floor SHALL keep running their behavior of First_Spec 17 and their animation on every frame.
10. WHEN Dollhouse_Active becomes true while the Lift_Tablet is shown, THE Lift_Tablet SHALL hide within 200 ms.
11. WHILE Dollhouse_Active is true, THE Lift_Tablet SHALL stay hidden, and THE `interiorStore` SHALL refuse `startRide`.
12. WHEN Dollhouse_Active becomes false while the Player_Character is in the Lift_Cabin_Zone, no Ride is in progress and the tablet was not dismissed, THE Lift_Tablet SHALL be shown within 200 ms, as First_Spec 5.2 requires.
13. WHILE Dollhouse_Active is true, THE Office_Scene SHALL NOT evaluate the Entrance_Threshold crossing, so that Interior_Active stays true and the current floor stays mounted.
14. WHEN the current floor remounts while Dollhouse_Active is true (a seed change or a Theme change), THE Office_Scene SHALL keep Dollhouse_Active true and hide the Upper_Geometry of the remounted floor in the frame in which the floor mounts.
15. FOR ALL sequences of 20 switches into and out of the Dollhouse, THE Office_Scene SHALL end with the same number of live geometries, materials and textures as after the first switch (invariant: no resource growth per dollhouse switch).
16. THE Dollhouse state SHALL be a pure function of the mode, Interior_Active and the Ride state, with no dependency on React or Three.js.

### Requirement 7: Dollhouse camera

**User Story:** As a user, I want to orbit around the floor from outside the glass, so that I can look at any side of the office.

#### Acceptance Criteria

1. WHILE Dollhouse_Active is true, THE Office_Scene SHALL drive the camera with the scene's `OrbitControls` set to the Dollhouse_Bounds, with no panning and no zoom to cursor (`OfficeScene.tsx`).
2. THE Dollhouse_Camera SHALL look at `dollhouseCenter(level)`, the middle of the current floor 0.8 m above it, and `OfficeScene.tsx` SHALL keep the orbit target within 4 m of it.
3. (Not built: the bounds are the `OrbitControls` limits of Requirement 7.1.) THE Dollhouse_Camera SHALL provide a pure function `clampDollhouseView(view, level)` that returns a view with the pitch in 15° to 70° and the horizontal radius in `Plate_Radius(level) + 1.5 m` to 60 m, so that the camera stays outside the glass of the current Plate and near the HQ.
4. (Not built.) THE function `clampDollhouseView` SHALL return a view equal to its own result when applied again to that result, and SHALL return a view unchanged when the input already lies within the Dollhouse_Bounds.
5. WHILE Dollhouse_Active is true, WHEN the user drags the pointer on the canvas, THE Dollhouse_Camera SHALL orbit, and WHEN the user scrolls or pinches, THE Dollhouse_Camera SHALL zoom, in each case within the `OrbitControls` limits.
6. WHEN Dollhouse_Active becomes true, THE Dollhouse_Camera SHALL start from the yaw of the Follow_Camera, a pitch of 54° and a distance of 44 m from `dollhouseCenter(level)` (`DOLLHOUSE.pitch`, `DOLLHOUSE.dist`).
7. WHEN Dollhouse_Active changes, THE Office_Scene SHALL fly the camera between the Follow_Camera rig and the Dollhouse orbit with the existing explore flight (1.0 s to 2.0 s, by distance), with no jump in camera position at the start or at the end.
8. WHEN Dollhouse_Active changes again before a Dollhouse_Blend has finished, THE Office_Scene SHALL start the new blend from the current camera pose.
9. WHILE a Dollhouse_Blend is running, THE Mode_Store SHALL report the flying state as true, so that the HUD treats the blend like the existing camera flight.
10. (Not built: the flight in `explore/Explorer.tsx` does not read Reduce Motion.) WHERE the system setting "Reduce Motion" is on, THE Office_Scene SHALL replace the Dollhouse_Blend with an instant change of camera pose.
11. WHILE Dollhouse_Active is true, THE Office_Scene SHALL NOT apply the Follow_Camera ray test (First_Spec 4.2 to 4.4) to the Dollhouse_Camera.
12. WHILE Dollhouse_Active is true, THE mouse look of Explore_Mode SHALL stay inactive, so that the pointer is not locked.

### Requirement 8: Special_Layout data

**User Story:** As a developer, I want the two fixed floors expressed as layout data, so that walkability, camera and instancing code works on them without special cases.

#### Acceptance Criteria

1. THE Special_Floor_Module SHALL provide a pure function `specialLayout(level)` for levels 26 and 27 that returns a Layout_Result with the same fields as the First_Spec `FloorLayout`, with an empty `desks` list, and that returns an equal value for equal arguments.
2. THE Special_Layout SHALL contain the named zones of Requirement 9 or 11 in place of the 8 Zone_Cells, and the First_Spec criteria 9.5, 9.6, 9.9 and 10.1 to 10.4 SHALL NOT apply to it.
3. THE Special_Layout SHALL place every furniture item fully inside the wall octagon of its Plate (inset by `WALL_INSET`), outside the Core, and without overlapping the footprint of another item.
4. THE Special_Layout SHALL leave a walkable route from the centre of the Lift_Lobby to the centre of every named zone and to the approach point of the Executive_Desk, with a clear width of at least the Player_Character collision width plus 0.2 m, as First_Spec 10.6 requires.
5. THE Special_Layout SHALL list the Core, the cabin walls, partition walls and furniture footprints as `walkable.blockers`, so that the Interior_Walkability and the interior camera ray test use one source.
6. THE function `layoutFor(level, seed)` SHALL return the Special_Layout of the level for levels 26 and 27 for every `seed`.
7. WHERE the build is a development build, THE Office_Scene SHALL run `validateLayout` on each Special_Layout when it mounts and SHALL log a console error for every violation.
8. THE Furniture_Kit SHALL add the types `executiveDesk`, `wallScreen`, `coffeeTable` and `diningTable`, each within its triangle budget in `FURNITURE_TRIANGLES` (`interior/furniture.ts`; for example `coffeeTable` 1900, `executiveDesk` 1550, `wallScreen` 750). `gameTable` and `arcadeCabinet` were not added; the Game Room has its own pieces (`gameRoom.ts`).
9. THE Office_Scene SHALL keep the total rendered triangles of one floor, including the shell, the furniture and the Dressing_Layer, at or below 12,000, and the shell at or below 2,000.
10. THE Special_Layout code SHALL import no React, Three.js or browser API.

### Requirement 9: CEO office contents

**User Story:** As a user, I want a CEO office with my own desk, a view and a screen of all my agents, so that I can see the whole office at a glance.

#### Acceptance Criteria

1. THE CEO_Office SHALL contain exactly one Executive_Desk (an L-desk) with one executive chair in its notch, placed between the Core and the Big_Window, the chair facing the room with the Big_Window behind it.
2. THE CEO_Office SHALL contain one Big_Window that spans at least 6.0 m of the outer wall opposite the Lift_Lobby, floor to ceiling, with no interior mullion and no sill across that span.
3. THE CEO_Office SHALL contain one Couch_Area with at least one sofa and one coffee table, inside the Plate_2 octagon and clear of the aisle in front of the Lift_Lobby.
4. THE CEO_Office SHALL contain one Wall_Screen on a wall other than the Big_Window wall, facing the Couch_Area.
5. THE CEO_Office SHALL have no Desk and no Desk_Id, and THE Office_Scene SHALL render no Interior_Agent on the CEO_Office.
6. THE CEO_Office SHALL keep a clear aisle at least 3 m wide in front of the Lift_Lobby.
7. THE CEO_Office SHALL make no backend request and send no `/ws` message.

### Requirement 10: Wall screen

**(Removed: replaced by the live agents dashboard on the wall screen in `ceo-office-pass` (`interior/dashboardModel.ts`, `interior/wallScreenCanvas.ts`). `screenRows` is gone.)**

**User Story:** As a user, I want a wall screen that lists every agent and whether it is busy or idle, so that I can read the state of the team without leaving the office.

#### Acceptance Criteria

1. THE Wall_Screen SHALL show one Screen_Row for each agent of the Agent_Roster, in roster order, up to the Screen_Capacity of 24 rows.
2. THE Screen_Row SHALL show the agent name, the agent Department, the status text "Busy" or "Idle", and a status swatch.
3. THE Wall_Screen SHALL colour the status swatch with the Status_Colour for the agent status, and SHALL show the status as text as well, so that the status does not rely on colour alone.
4. WHEN the Agent_Roster adds an agent, removes an agent or changes an Agent_Status while the CEO_Office is mounted, THE Wall_Screen SHALL show the new list within 1 s.
5. IF the Agent_Roster holds more than 24 agents, THEN THE Wall_Screen SHALL show the first 24 Screen_Rows and one extra line with the text "+N more", where N is the number of agents not shown.
6. IF the Agent_Roster holds no agent, THEN THE Wall_Screen SHALL show the text "No agents".
7. THE Wall_Screen SHALL redraw only when the Agent_Roster changes, and SHALL NOT redraw on every frame.
8. WHILE the CEO_Office is not mounted, THE Wall_Screen SHALL hold no subscription to the Agent_Roster.
9. THE Wall_Screen SHALL take its row list from a pure function `screenRows(roster, capacity)` with no dependency on React or Three.js.
10. THE Wall_Screen SHALL read the Agent_Roster only, with no backend call and no `/ws` message.

### Requirement 11: Amenity floor contents

**(Removed: replaced by the Game Room (`interior/gameRoom.ts`, `game-room-floor`). Level 26 has a bar with high tables and stools, and no meeting rooms.)**

**User Story:** As a user, I want an amenity floor with a cafeteria, meeting rooms and a game room, so that the building has places to gather as well as to work.

#### Acceptance Criteria

1. THE Amenity_Floor SHALL contain three named zones, a cafeteria, meeting rooms and a game room, each a rectangle inside the Plate_1 octagon, with no two zones overlapping and no zone overlapping the Core or the Lift_Lobby.
2. THE cafeteria zone SHALL contain at least one kitchen counter run, at least 3 dining tables and at least 12 chairs.
3. THE meeting rooms zone SHALL contain at least 2 rooms, each with one meeting table and at least 4 chairs, separated by partition walls, with a doorway of at least 1.4 m clear width in each room.
4. THE game room zone SHALL contain at least 1 game table and at least 2 seats (a sofa or armchairs) to watch from. *(Amended by `hq-interior-redesign` Requirement 8.3: the arcade cabinets were replaced by lounge seating.)*
5. THE Amenity_Floor SHALL keep a clear aisle at least 3 m wide in front of the Lift_Lobby.
6. THE Amenity_Floor SHALL have no Desk and no Desk_Id, and THE Office_Scene SHALL render no Interior_Agent on the Amenity_Floor.
7. THE partition walls of the meeting rooms SHALL be listed as `walkable.blockers` of kind `"wall"` with a height, so that the interior camera ray test treats them as colliders.

### Requirement 12: Theme selection

**(Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).)**

**User Story:** As a developer, I want to switch the interior between the default look and a Halloween look without a native change, so that I can test and show both.

#### Acceptance Criteria

1. THE Theme_Store SHALL hold one Theme, `default` or `halloween`, and SHALL provide `get`, `set`, `subscribe` and a `useTheme` hook, using the pattern of `web/src/office/characters/store.ts`.
2. WHEN the Office_Scene loads, THE Theme_Store SHALL choose the Theme in this order: the value of the Theme_Param if it is exactly `default` or `halloween`, else the stored value if it is valid, else `default`.
3. IF the Theme_Param is absent or has any other value, THEN THE Theme_Store SHALL ignore the Theme_Param.
4. THE Theme_Store SHALL persist the Theme in `localStorage` under the versioned key `polly.interior.theme.v1` when the Theme is set through `set`, and SHALL NOT write the value of the Theme_Param to `localStorage`.
5. IF `localStorage` is blocked, throws on write, or holds a value that is not a valid Theme, THEN THE Theme_Store SHALL use the Theme chosen by the other sources, keep working in memory, and ignore write failures without throwing.
6. WHERE the build is a development build, THE Dev_Panel SHALL show a switch between `default` and `halloween`.
7. WHEN the user changes the Dev_Panel Theme switch, THE Theme_Store SHALL update its value within 1 frame and persist it within 1 s.
8. THE Theme_Param SHALL work in production builds as well as development builds.
9. THE Theme SHALL affect the Interior only, which is the Palette mapping and the Dressing_Layer, and SHALL leave the outdoor scene, the HUD, the Lift_Tablet and `base.css` unchanged.
10. THE Theme resolution SHALL be a pure function `resolveTheme(search, stored)` with no dependency on React, Three.js or the DOM.
11. THE Office_Scene SHALL add no native Swift code and no `office.setTheme` Bridge message for the Theme.

### Requirement 13: Palette per theme and fill light

**User Story:** As a developer, I want each theme to be one mapping in the Palette, so that a theme changes colours in one place.

#### Acceptance Criteria

1. THE Palette module SHALL hold one mapping from every surface role to a colour (`buildPalette` in `interior/palette.ts`), applied through `setPalette`. There is no mapping per Theme.
2. THE Palette mapping of the `default` Theme SHALL keep the shell roles `floorStone`, `wall`, `ceiling` and `core` light (luminance above 0.5) and neutral (saturation below 0.3), so that the brand colours read as accents.
3. THE Palette SHALL add the roles `statusBusy`, `statusIdle`, `screenBackground`, `screenText` and the roles that the Special_Layout furniture needs. (Removed: `pumpkin`, `pumpkinStem` and `cobweb`, with the Halloween dressing.)
4. THE Palette SHALL be the interior TypeScript module that holds the surface colour values, except the wall dashboard's `DASH_LOOK` in `wallScreenCanvas.ts`. Brand colours come from Brand_Tokens; material colours (stone, oak, carpet, charcoal, glass) are defined in the Palette.
5. (Removed, see Requirement 12.) THE halloween mapping SHALL give the roles `floor`, `wall`, `ceiling` and `core` a lower luminance than the `default` mapping gives the same roles.
6. (Removed, see Requirement 12.) THE halloween mapping SHALL give the roles `floor`, `wall`, `ceiling` and `core` a hue within 30° of the hue of `brand.purple`.
7. THE interior files that import `shared/brand.ts` SHALL be `palette.ts`, `screens.ts`, `liftCounter.ts`, `wallScreenCanvas.ts` and `LobbyDecor.tsx`.
8. WHILE Interior_Active is true, THE interior lights (an ambient fill and a soft key light from above, both always mounted so the light count never changes) SHALL use the colours of the roles `fill` and `lamp`, at intensities 0.24 and 0.7 (`interior/InteriorFill.tsx`).
9. THE Fill_Light SHALL stay mounted for every Theme, so that the number of lights does not change when the Theme changes.
10. (Removed: the wall dashboard takes its colours from `DASH_LOOK` in `wallScreenCanvas.ts`, see `ceo-office-pass`.) THE Palette SHALL hold the status colours so that the Wall_Screen reads `statusBusy` and `statusIdle` from the Palette, and not from `brand.ts` directly.

### Requirement 14: Halloween dressing layer

**(Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).)**

**User Story:** As a user, I want the Halloween interior to have pumpkins and cobwebs, so that it looks like a different season and not only a different colour.

#### Acceptance Criteria

1. WHILE the Theme is `default`, THE Dressing_Selector SHALL return no Dressing_Prop.
2. WHILE the Theme is `halloween`, THE Dressing_Selector SHALL return exactly one pumpkin for each furniture placement of type `desk`, `executiveDesk` or `receptionDesk` of the floor layout, positioned on the top surface of that placement, and one larger pumpkin on the floor beside each `tallPlant`.
3. WHILE the Theme is `halloween`, THE Dressing_Selector SHALL return exactly one cobweb for each of the 8 vertices of the wall octagon of the Plate of the floor and one for each of the 4 outer corners of the Core, placed at the ceiling height of the floor and turned into the room.
4. THE Dressing_Selector SHALL be a pure function of the floor layout and the Theme, with no random source, no side effect and no import of React or Three.js, so that equal arguments give equal results.
5. THE Dressing_Layer SHALL render all Dressing_Props of one type with one instanced mesh, with module-level shared geometry and material.
6. THE pumpkin geometry SHALL have at most 64 triangles, THE cobweb geometry SHALL have at most 16 triangles, and THE Dressing_Layer of one floor SHALL have at most 900 triangles in total.
7. THE Dressing_Layer SHALL take every colour from the roles `pumpkin`, `pumpkinStem` and `cobweb` of the Palette.
8. THE Dressing_Props SHALL add no `walkable.blockers`, SHALL NOT take part in the interior camera ray test, and SHALL NOT change the Interior_Walkability of any point.
9. WHEN a floor interior is unmounted, THE Office_Scene SHALL dispose the instance buffers of its Dressing_Layer, as First_Spec 8.2 requires for the furniture.

### Requirement 15: Runtime theme swap

**(Removed: the interior themes and the Halloween dressing were replaced by the seasonal CEO office decor in `interior/seasons/` (Halloween and Christmas, CEO office only).)**

**User Story:** As a developer, I want to change the theme while I am inside the HQ, so that I can compare the two looks without walking out.

#### Acceptance Criteria

1. WHEN the Theme changes while Interior_Active is true, THE Office_Scene SHALL show the mounted floor with the Palette mapping, the Fill_Light setting and the Dressing_Layer of the new Theme within 1 s.
2. THE Office_Scene MAY remount the current floor to apply a Theme change, and WHEN it does, THE Office_Scene SHALL keep the Player_Character position, the current level, the mode and the Lift_Tablet state unchanged.
3. WHEN a Theme change replaces shared geometries or materials, THE Office_Scene SHALL dispose the replaced objects.
4. FOR ALL sequences of 20 Theme changes, THE Office_Scene SHALL end with the same number of live geometries and materials as after the first Theme change (invariant: no resource growth per Theme change).
5. WHEN the Theme changes while Interior_Active is false, THE Office_Scene SHALL apply the new Theme at the next floor mount and SHALL mount no interior for the change.
6. WHEN a floor interior mounts, THE Office_Scene SHALL build it with the Palette mapping and the Dressing_Layer of the Theme that is current at that moment.

### Requirement 16: Boundaries, brand rules and performance

**User Story:** As a developer, I want the feature to follow the project rules, so that it merges cleanly and stays fast.

#### Acceptance Criteria

1. THE feature SHALL add no Swift code, no backend route, no `/ws` message type and no Bridge message type, and SHALL leave the backend ready line, the `POLLY_*` environment variable names, the token check and the `127.0.0.1` binding unchanged.
2. THE feature SHALL take every brand colour from Brand_Tokens (`brand` in TypeScript through the Palette, `var(--polly-*)` in CSS), keep every other colour in the Palette (CSS may use neutral black or white with alpha for shadows), and SHALL change no Brand_Token value.
3. THE feature SHALL place the new interior modules under `web/src/office/interior/`, and SHALL limit its changes under `web/src/office/world/` to the Upper_Geometry hook of the HQ exterior and the dev warning of Requirement 1.
4. THE web project SHALL pass `pnpm typecheck` with strict TypeScript and zero errors after this feature is added.
5. WHILE Interior_Active is true on the reference Mac for this project, THE Office_Scene SHALL sustain an average of at least 30 frames per second over a 60-second period, and SHALL NOT fall below 20 frames per second in any 1-second interval, for each of these views: the CEO_Office with the Wall_Screen, the Amenity_Floor, and the Dollhouse over a fully furnished Office_Floor with its Interior_Agents, each with the halloween Theme on.
6. WHILE the Office_Scene runs in a plain browser outside the macOS app, THE Office_Scene SHALL support the full behavior of this document without throwing an uncaught error.
7. THE production build SHALL NOT contain the Amenity_Setting toggle of the Dev_Panel (the Theme switch was removed with Requirement 12), because the Dev_Panel is absent from production builds (First_Spec 12.2).

### Requirement 17: Verification

**User Story:** As a developer, I want the new pure logic covered by property tests, so that the new floors, the dollhouse and the themes can be checked without rendering.

#### Acceptance Criteria

1. THE Special_Floor_Module, `specialLayout`, the Dollhouse state function, the Amenity_Setting parser and the extended `tabletEntries`, `tabletKey` and `ride.ts` functions SHALL be importable and executable in Node without a DOM.
2. THE test suite SHALL contain at least one `fast-check` property, run with at least 100 runs, for each of: the slab heights and tier fit of Requirement 1, `plateFor`, `specialLayout` validity (Requirement 8 criteria 3 to 5), the tablet entry list and its order, the Floor_Keys, the entry-stepped ride counter, the Dollhouse state function, and the stored-value parser of the Amenity_Setting. (Removed or not built: `clampDollhouseView`, `screenRows`, `resolveTheme`, the Theme parser, the Dressing_Selector and the Palette theme rules.)
3. THE test suite SHALL replace First_Spec Property 20 (the mode lock) with a property that, for any sequence of World_Requests, Explore_Requests and Ride state changes, the Mode_Store follows a reference model with the Ride_Gate and sends `office.mode` exactly when the mode changes.
4. THE test suite SHALL update First_Spec Properties 14, 17 and 18 and their test files to cover the entry-stepped counter, the order with the CEO_Entry and the Amenity_Entry, and the Floor_Keys.
5. (Not built: there is no scan test in `interior/__tests__/`.) THE scan test of the First_Spec SHALL cover the new interior files, and SHALL fail on any `#hex`, `rgb(`, `rgba(` or `hsl(` literal in them, on any `shared/brand.ts` import outside `palette.ts`, and on any `react`, `three` or `@react-three/*` import in a pure module.
6. THE manual check list SHALL cover: entering the Dollhouse from the Lobby, an Office_Floor and each Special_Floor; the ceiling and upper tiers hiding and returning; 20 Dollhouse switches and 20 Theme changes with `window.__interior.counts()`; the Wall_Screen updating when the Dev_Panel changes an agent status; the `?theme=halloween` parameter in a plain browser; and Reduce Motion on and off.
