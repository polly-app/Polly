# Requirements Document

## Introduction

This feature has two parts.

**Part 1: Explore mode.** The user plays a third-person character in the Office 3D world (`web/src/office`). The character spawns near the central building (the HQ tower, `LOTS[0]` in `world/city.ts`, at the plaza centre). The user walks it with WASD or arrow keys, runs with Shift, and jumps with Space. A third-person follow camera tracks the character. The user can switch at any time between the follow camera and the existing orbit ("world view") camera. The character cannot enter water. The 3D world itself does not change.

**Part 2: App UI revamp.** The native macOS shell (`apps/macos/Polly/App/RootView.swift`) replaces its `NavigationSplitView` sidebar. As built, the window has no sidebar or tabs: the current page fills the window under a see-through toolbar (wordmark and status chip), and the sections are in the Go menu (Command-1 to Command-5). The content of the 3D world and the web surfaces does not change.

Grounding facts from the workspace:

- The character clips in `web/public/models/characters/anims/` are `idle`, `talk`, `walk`, `brisk`, `run`, `sprint`, `wave`, `phone`, `sit` (male and female). There is no jump clip, so jump uses a procedural vertical motion and pose. The player's walk plays the `brisk` clip and the run plays the `sprint` clip, both sped up to match the ground speed.
- `Character.tsx` pins the root bone horizontally, so movement comes from code, not from the clip.
- `Crowd.tsx` already renders the user avatar on the plaza at `[0, GROUND, 3.2]` with the `idle` clip. Explore mode drives that avatar.
- `groundHeight(x, z)` in `world/island.ts` gives terrain height. Sea level is height 0, and `CameraBounds` in `OfficeScene.tsx` already treats `groundHeight <= 0` as under water. `nearLot` and `LOTS` in `world/city.ts` describe building footprints.
- No theme-switching code exists in `apps/macos/Polly`. The web office has seasonal decor (Halloween or Christmas) as a setting, added later (`web/src/office/settings/SeasonSettings.tsx`). This spec requires new visuals to read its colours from the brand tokens so a later theme can re-skin them, and it does not add theme switching (see Open Questions).
- Native-to-web and web-to-native messages use `send` / `subscribe` in `web/src/shared/bridge.ts`.
- The web app has a Vitest suite (`cd web && pnpm test`, with `fast-check`). Verification is `pnpm typecheck` / `pnpm test` / `make web-build`, `make build`, and manual checks.

## Glossary

- **Office_Scene**: The React Three Fiber scene in `web/src/office/OfficeScene.tsx`.
- **Player_Character**: The user's avatar, controlled by the user in Explore mode.
- **Explore_Mode**: The state in which the Follow_Camera is active and the Player_Character responds to keyboard input.
- **World_View**: The existing orbit camera driven by `OrbitControls` and `CameraBounds`.
- **Follow_Camera**: A third-person camera that stays behind and above the Player_Character.
- **Movement_Controller**: The web module that reads input and updates the Player_Character position, heading and animation.
- **Walkable_Area**: The set of ground positions where `groundHeight(x, z)` is above the Water_Margin and that lie outside every building footprint.
- **Water_Margin**: A height threshold above sea level (0 m) below which the Movement_Controller treats ground as water. Initial value: 0.3 m.
- **Walk_Speed**: 3.3 m/s. **Run_Speed**: 7.8 m/s. Speed eases in at 15 m/s² and out at 18 m/s². (The walk plays the `brisk` clip and the run the `sprint` clip, each at a playback rate scaled to match speed; see `explore/constants.ts`.)
- **Spawn_Point**: A Walkable_Area position on the plaza 8 m to 14 m out from the HQ's front edge, then moved to one spot of a small ring round it (up to 2.1 m), picked once per page (`findSpawn`, `spreadSpawn` in `explore/walkable.ts`).
- **Mode_Toggle**: The control (key `C` or `V`, and a two-button Walk around / World view switch in the HUD dock) that switches between Explore_Mode and World_View.
- **Bridge**: The messaging layer in `web/src/shared/bridge.ts`.
- **App_Shell**: The SwiftUI root of the macOS app (`RootView`) and its navigation.
- **Navigation_Bar**: (Removed: the window has no navigation bar; the sections Office, Agents, Companion, Canvas and Mini Apps are in the Go menu, see `RootView.swift` and `NavItem.swift`.) The replacement for the sidebar, listing Office, Companion, Canvas, Mini Apps and Agents & Harnesses.
- **Brand_Tokens**: The colours in `Brand.swift`, `--polly-*` in `base.css` and `brand` in `brand.ts`.

## Requirements

### Requirement 1: Spawn the player near the central building

**User Story:** As a user, I want my character to start next to the central building, so that I begin in the middle of the world.

#### Acceptance Criteria

1. WHEN the Office_Scene finishes loading and the Player_Character avatar assets have loaded, THE Player_Character SHALL appear at the Spawn_Point within 1 second, facing away from the HQ building center (the HQ behind, the city ahead).
2. THE Spawn_Point SHALL be located 8 m to 14 m out from the HQ's front edge, plus the spawn ring offset of up to 2.1 m.
3. THE Spawn_Point SHALL have a ground height between PLAZA_HEIGHT minus 0.5 m and PLAZA_HEIGHT plus 0.5 m, so that the Player_Character stands on the plaza surface.
4. WHEN the Player_Character is positioned, THE Movement_Controller SHALL set the vertical position of the Player_Character to `groundHeight(x, z)` at that position, with a tolerance of 0.01 m.
5. IF the Player_Character avatar assets fail to load, THEN THE Office_Scene SHALL keep rendering World_View without Explore_Mode, SHALL NOT place a Player_Character in the scene, and SHALL write one console error entry identifying the failed asset.

### Requirement 2: Keyboard movement

**User Story:** As a user, I want to move my character with WASD or the arrow keys, so that I can walk around like in an open-world game.

#### Acceptance Criteria

1. WHILE Explore_Mode is active and W or ArrowUp is held, THE Movement_Controller SHALL move the Player_Character away from the Follow_Camera along the camera's horizontal forward direction, which is the camera's view direction projected onto the ground plane with vertical component zero.
2. WHILE Explore_Mode is active and S or ArrowDown is held, THE Movement_Controller SHALL move the Player_Character toward the Follow_Camera along the reverse of the camera's horizontal forward direction.
3. WHILE Explore_Mode is active and A or ArrowLeft is held, THE Movement_Controller SHALL move the Player_Character perpendicular to the camera's horizontal forward direction, toward the camera's left.
4. WHILE Explore_Mode is active and D or ArrowRight is held, THE Movement_Controller SHALL move the Player_Character perpendicular to the camera's horizontal forward direction, toward the camera's right.
5. WHILE Explore_Mode is active and two non-opposing movement keys are held, THE Movement_Controller SHALL normalise the combined direction to unit length so that diagonal speed equals single-axis speed within 1 percent.
6. IF Explore_Mode is active and two opposing movement keys are held (W with S, ArrowUp with ArrowDown, A with D, or ArrowLeft with ArrowRight), THEN THE Movement_Controller SHALL cancel the movement on that axis, and if the net direction on both axes is zero, THE Movement_Controller SHALL treat the state as no movement key held.
7. WHILE Explore_Mode is active and a movement key is held, THE Movement_Controller SHALL turn the Player_Character to face its movement direction at a turn rate of 12 rad/s when slow and 7 rad/s at a run, and SHALL stop turning once the facing is within 1 degree of the movement direction.
8. WHILE Explore_Mode is active and no movement key is held, THE Movement_Controller SHALL play the `idle` clip on the Player_Character and keep the Player_Character's position unchanged.
9. WHILE Explore_Mode is active and a net movement direction is non-zero, THE Movement_Controller SHALL move the Player_Character at Walk_Speed and play the `brisk` walk clip.
10. THE Movement_Controller SHALL compute movement distance as Walk_Speed multiplied by the frame delta time so that the distance covered over 1 second of real time is the same within 2 percent at 30, 60 and 120 frames per second.
11. IF a single frame delta time exceeds 100 milliseconds, THEN THE Movement_Controller SHALL clamp that frame's delta time to 100 milliseconds so that the Player_Character does not jump across the scene after a stall or tab resume.
12. IF the browser window or the web view loses focus, THEN THE Movement_Controller SHALL clear all held keys within one frame so that the Player_Character stops moving and plays the `idle` clip, and the Player_Character SHALL NOT resume moving until a movement key is pressed again after focus returns.

### Requirement 3: Run with Shift

**User Story:** As a user, I want to hold Shift to run, so that I can cross the island faster.

#### Acceptance Criteria

1. WHILE Explore_Mode is active and at least one movement key is held and Shift is held, THE Movement_Controller SHALL move the Player_Character at Run_Speed.
2. WHILE the Player_Character is running, THE Movement_Controller SHALL play the `sprint` run clip at a playback rate matched to the ground speed. The run clip takes over above 4.5 m/s and hands back to the walk clip below 4.0 m/s.
3. WHEN Shift is released while a movement key is held, THE Movement_Controller SHALL ease the Player_Character's speed down to Walk_Speed at the deceleration rate, and the clip and its playback rate follow the speed.
4. WHEN Shift is pressed while no movement key is held, THE Movement_Controller SHALL keep the Player_Character stationary and play the `idle` clip.
5. WHEN the Player_Character changes between idle, walk and run, THE Character SHALL cross-fade between clips over 0.35 s, matching the existing cross-fade in `Character.tsx`.
6. IF the browser window loses focus while Shift is held, THEN THE Movement_Controller SHALL treat Shift as released and return the Player_Character to Walk_Speed if a movement key is still held, or to idle otherwise.

### Requirement 4: Procedural jump

**User Story:** As a user, I want to jump with Space, so that the character feels like a game character. I accept that it can be removed later if it looks bad.

#### Acceptance Criteria

1. WHILE the Player_Character is grounded in Explore_Mode, WHEN Space is pressed, THE Movement_Controller SHALL launch the Player_Character upward with an initial vertical velocity of `sqrt(2 * 20 * 0.85)` (about 5.83 m/s), which produces a jump apex of 0.85 m above the take-off height under the 20 m/s² downward acceleration.
2. WHILE the Player_Character is airborne, THE Movement_Controller SHALL apply a constant downward acceleration of 20 m/s² and SHALL set the horizontal velocity on each frame to the take-off horizontal velocity plus a current-input contribution, limited so that the contribution never exceeds 35 percent of the take-off horizontal speed (or of the maximum walk speed, if take-off speed was 0).
3. WHEN the Player_Character's vertical position reaches or falls below `groundHeight(x, z)` while its vertical velocity is negative, THE Movement_Controller SHALL set the vertical position to `groundHeight(x, z)`, set the vertical velocity to 0, and mark the Player_Character as grounded within the same frame.
4. WHILE the Player_Character is airborne, THE Character SHALL show a procedural jump pose, passed in through its `motion` prop, because the character assets contain no jump clip. A landing harder than 2.6 m/s down adds a short landing squat (0.28 s, scaled by the impact).
5. WHEN the Player_Character becomes grounded after a jump, THE Movement_Controller SHALL resume the `walk` clip, or the idle pose if no movement input is active, within the same frame.
6. WHILE the Player_Character is airborne, THE Movement_Controller SHALL ignore Space presses and SHALL NOT queue them for execution after landing.
7. THE Movement_Controller SHALL implement jump behind a single boolean constant `JUMP_ENABLED`, so that WHERE `JUMP_ENABLED` is `false`, Space presses produce no vertical motion, no jump physics run, and no other code changes are required.
8. WHILE the Player_Character is grounded, THE Movement_Controller SHALL walk up steps of up to 0.32 m (kerbs, forecourt edges) and follow drops of up to 0.34 m without becoming airborne. IF the ground drops by more than 0.34 m, THEN THE Movement_Controller SHALL treat the Player_Character as airborne and apply the 20 m/s² downward acceleration until it lands.

### Requirement 5: Third-person follow camera

**User Story:** As a user, I want a camera that follows behind my character, so that I can see the world from the character's point of view like a third-person game.

#### Acceptance Criteria

1. WHILE Explore_Mode is active, THE Follow_Camera SHALL orbit a point 1.55 m above the Player_Character's feet, at a default distance of 4.4 m and a default pitch of 11 degrees, behind the Player_Character.
2. WHILE Explore_Mode is active, THE Follow_Camera SHALL smooth its position toward the target using frame-rate-independent damping with a time constant of 0.05 s (0.16 s vertically, so jumps do not jolt the view), so that the camera position is within 0.05 m of the target position within 0.5 s after the Player_Character stops moving.
3. WHILE Explore_Mode is active, WHEN the user moves the mouse over the world (no drag needed; pointer lock in a browser, cursor recentring in the app), THE Follow_Camera SHALL orbit around the Player_Character and limit pitch to the range of -25 degrees to 72 degrees. After 1.8 s with no mouse input, the camera drifts back behind a moving Player_Character.
4. (Removed: the follow camera keeps a fixed distance and the wheel does nothing, see `attachMouseLook` in `explore/input.ts`.) WHILE Explore_Mode is active, WHEN the user scrolls, THE Follow_Camera SHALL change its distance from the Player_Character and clamp the distance to the range of 2.5 m to 12 m.
5. WHILE Explore_Mode is active, THE Follow_Camera SHALL keep at least 0.45 m above the floor and 0.45 m in front of anything it would otherwise be inside, by casting rays from the orbit point (`clearDistance` in `explore/followCamera.ts`).
6. WHILE Explore_Mode is active, THE Movement_Controller SHALL use the Follow_Camera's yaw, as set by mouse look or the default behind-the-character yaw if the mouse has not moved, to define the forward direction for movement keys.
7. IF mouse look would move the Follow_Camera outside the pitch range of -25 degrees to 72 degrees, THEN THE Follow_Camera SHALL hold the value at the nearest limit and continue to accept further input in the allowed direction.

### Requirement 6: Switch between explore and world view

**User Story:** As a user, I want to switch between my character's camera and the existing world camera at any time, so that I can look around the whole island and then return to playing.

#### Acceptance Criteria

1. WHEN the user presses `C` (or `V`) or activates the on-screen Mode_Toggle, THE Office_Scene SHALL switch from Explore_Mode to World_View, or from World_View to Explore_Mode, and SHALL complete the mode change within 1 frame of the input event. The Office_Scene SHALL process one `C` key press or one Mode_Toggle activation as exactly one switch, and SHALL NOT repeat the switch while the `C` key is held down.
2. WHEN the Office_Scene switches to World_View, THE Office_Scene SHALL enable `OrbitControls` with the same limits and `CameraBounds` clamping as before this feature, place the orbit target on the Player_Character's current position, and fly the camera out to a world view 85 m from the Player_Character and 42 degrees up. Inside the HQ the world view is the Dollhouse.
3. WHEN the Office_Scene switches to Explore_Mode, THE Office_Scene SHALL disable `OrbitControls` and activate the Follow_Camera, flying from the current camera position to the follow position in 1.0 s to 2.0 s, longer for a longer flight (`FLIGHT` in `explore/constants.ts`).
4. IF the user switches mode while a camera transition is in progress, THEN THE Office_Scene SHALL stop the current transition and start a new transition from the current camera position toward the camera of the newly selected mode, timed the same way.
5. WHILE World_View is active, THE Movement_Controller SHALL ignore movement, run and jump keys, and the Player_Character SHALL play the `idle` clip.
6. WHEN the Office_Scene switches to World_View, THE Movement_Controller SHALL clear all held movement, run and jump key states so that the Player_Character does not move after returning to Explore_Mode unless the user presses the keys again.
7. WHEN the Office_Scene loads, THE Office_Scene SHALL start in Explore_Mode.
8. THE Mode_Toggle SHALL show the current mode as the checked one of two icon buttons, with "Walk around (C)" and "World view (C)" as their titles, using Brand_Tokens for its colours, and SHALL update the displayed mode name within 1 frame of a mode switch.
9. IF the user presses `C` while a text input has keyboard focus, THEN THE Office_Scene SHALL ignore the key press and keep the current mode.
10. WHEN the user presses a key that Explore_Mode uses, THE Office_Scene SHALL call `preventDefault` on the key event so that the page does not scroll.

### Requirement 7: Water and obstacle blocking

**User Story:** As a user, I want my character to stay on land, so that it cannot walk into the sea.

#### Acceptance Criteria

1. WHEN a movement step would place the Player_Character at an (x, z) position where the ground height is at or below the Water_Margin, THE Movement_Controller SHALL reject that step and leave the Player_Character at its previous position on that axis.
2. WHEN a movement step is rejected on one axis and the other axis alone yields a valid position, THE Movement_Controller SHALL apply the component of the step along the other axis, so that the Player_Character slides along the shoreline.
3. IF a movement step is rejected on both axes, THEN THE Movement_Controller SHALL leave the Player_Character's horizontal position unchanged for that step.
4. WHEN a movement step would place the Player_Character inside a tower footprint (`nearLot` with margin 0), THE Movement_Controller SHALL reject that step and apply the same sliding rule as criteria 2 and 3.
5. WHILE the Player_Character is airborne, THE Movement_Controller SHALL apply the same water and tower footprint checks to horizontal motion as when grounded.
6. WHEN a movement step would move the Player_Character between two successive positions where the ground slope exceeds 1.0 (ground height change divided by horizontal distance moved), THE Movement_Controller SHALL reject that step, so that cliffs are not climbed.
7. FOR ALL sequences of up to 10,000 movement steps starting at the Spawn_Point, with each step's input direction being any combination of the supported movement inputs, THE Movement_Controller SHALL keep every resulting Player_Character position inside the Walkable_Area (invariant).
8. THE Movement_Controller SHALL expose its position-validity check as a pure function of `(x, z)` that returns a boolean, has no side effects, and does not depend on the React tree, so that the invariant in criterion 7 can be tested without rendering.

### Requirement 8: Input and bridge integration

**User Story:** As a developer, I want explore mode to fit the existing web surface and bridge conventions, so that it works inside the app and in a plain browser.

#### Acceptance Criteria

1. WHEN the Office_Scene mounts, THE Movement_Controller SHALL register listeners on `window` for `keydown` and `keyup` events.
2. WHEN the Office_Scene unmounts, THE Movement_Controller SHALL remove both `window` listeners, so that a key press after unmount produces zero movement and zero calls to the Bridge `send` function.
3. WHEN the window loses focus (`blur` event) while a movement key is held, THE Movement_Controller SHALL treat all keys as released within 100 ms, so that the Player_Character stops moving.
4. WHEN the mode changes between Explore_Mode and World_View, THE Office_Scene SHALL call the Bridge `send` function exactly once with a message of type `office.mode` and a `mode` field of `"explore"` or `"world"` matching the new mode.
5. WHEN the native app sends an `office.setMode` message with a `mode` field of `"explore"` or `"world"`, THE Office_Scene SHALL switch to that mode within 100 ms.
6. IF the native app sends an `office.setMode` message whose `mode` field is missing, is not a string, or is a string other than `"explore"` or `"world"`, THEN THE Office_Scene SHALL ignore the message, keep the current mode, and not call the Bridge `send` function for it.
7. WHILE the Office_Scene runs in a plain browser with no native bridge available, THE Office_Scene SHALL support Explore_Mode and World_View with keyboard input, and THE Bridge `send` function SHALL only log messages without throwing an error.
8. WHEN the `FOCUS_EVENT` ("polly:focus-characters") fires, THE Office_Scene SHALL switch to Explore_Mode if it is not already in Explore_Mode, and SHALL move the Follow_Camera to the Player_Character within 100 ms.
9. THE Office_Scene SHALL pass `pnpm typecheck` with strict TypeScript and zero errors after this feature is added.

### Requirement 9: Existing world and characters stay unchanged

**User Story:** As a user, I want the world to look as it does now, so that only the way I move through it changes.

#### Acceptance Criteria

1. WHEN Explore_Mode is active or inactive, THE Office_Scene SHALL render the terrain, water, sky, roads, buildings, trees and vegetation with the same geometry, positions, materials and colors as in the build immediately before this feature, so that a screenshot taken from the same camera pose in both builds differs by no visible element.
2. THE Office_Scene SHALL leave every file in `web/src/office/world/` unchanged, except for added export statements that the Movement_Controller requires, and those added exports SHALL NOT alter any rendered output.
3. WHEN the Office_Scene renders the Crowd, THE Crowd SHALL render each agent character (standing groups and the walking agent) with the same model, appearance, position, animation and walking route as in the build immediately before this feature, in both Explore_Mode and non-Explore_Mode.
4. WHEN Explore_Mode becomes active, THE Office_Scene SHALL render exactly one Player_Character, and the original plaza position SHALL contain no second copy of that character.
5. WHEN Explore_Mode becomes inactive, THE Office_Scene SHALL remove the Player_Character, or restore it to the original plaza position, so that exactly one copy of it is visible within 1 second.
6. WHILE Explore_Mode is active on the reference Mac for this project, THE Office_Scene SHALL sustain an average of at least 30 frames per second, measured over a 60-second period, with the full Crowd and the whole island visible, and SHALL NOT fall below 20 frames per second in any 1-second interval.
7. IF Office_Scene is running in a plain browser outside the macOS app, THEN THE Office_Scene SHALL render the world and Crowd as described in criteria 1 and 3 without throwing an uncaught error.

### Requirement 10: Replace the sidebar with a branded navigation

(Removed, except criteria 3, 11 and 12: the window has no navigation bar. The page fills the window and the sections are in the Go menu. See `apps/macos/Polly/App/RootView.swift`.)

**User Story:** As a user, I want a professional but slightly playful navigation that matches the Polly world, so that the app feels like one product instead of a default macOS sidebar.

#### Acceptance Criteria

1. THE App_Shell SHALL replace the `NavigationSplitView` sidebar `List` with the Navigation_Bar, and THE App_Shell SHALL NOT display the default sidebar `List` at any time.
2. THE Navigation_Bar SHALL list exactly five items in this order: Office, Companion, Canvas, Mini Apps, and Agents & Harnesses, each with one icon and one visible title.
3. WHEN the user selects a section, THE App_Shell SHALL show the matching view in the content area within 200 ms, using the same view types as before (`OfficeView`, `CompanionView`, `CanvasView`, `MiniAppsView`, `AgentsView`). The `OfficeView` stays alive, hidden, under the other pages, so the 3D world never reloads; it pauses rendering while hidden.
4. WHILE an item is selected, THE Navigation_Bar SHALL show that item with a Brand_Tokens accent fill, a distinct icon colour, a filled background shape, and bold title text, so that the selection is identifiable without relying on colour alone. WHILE no other item is selected, THE Navigation_Bar SHALL show exactly one selected item.
5. WHEN the pointer enters or leaves a Navigation_Bar item that is not selected, THE Navigation_Bar SHALL transition that item's hover state over a duration of 0.05 s to 0.2 s.
6. WHEN the user selects an item, THE Navigation_Bar SHALL animate the selection indicator from the previous item to the new item with a spring animation whose duration is between 0.1 s and 0.4 s.
7. WHERE the system setting "Reduce Motion" is on, THE Navigation_Bar SHALL apply the hover and selection state changes with 0 s animation duration, in the same frame as the triggering event.
8. THE Navigation_Bar SHALL show the Polly wordmark (the existing `Wordmark` asset) above all items, and THE Navigation_Bar SHALL keep the wordmark fully visible without clipping at the minimum supported window width.
9. WHEN the user moves keyboard focus into the Navigation_Bar, THE Navigation_Bar SHALL allow the Up Arrow and Down Arrow keys to move focus between items, show a visible focus indicator on the focused item, and select the focused item when Return or Space is pressed.
10. THE Navigation_Bar SHALL expose each item's title as its VoiceOver label, and SHALL expose the selected accessibility trait on the selected item only.
11. WHEN the user presses Command-1, Command-2, Command-3, Command-4, or Command-5, THE App_Shell SHALL select Office, Agents, Companion, Canvas or Mini Apps respectively (the `NavItem` order), from the Go menu, regardless of what has focus.
12. IF the user presses a Command-1 to Command-5 shortcut for the item that is already selected, THEN THE Navigation_Bar SHALL keep the current selection and content view unchanged and SHALL NOT replay the selection animation.

### Requirement 11: Brand-consistent visual design

**User Story:** As a user, I want the app chrome to use the Polly colours and a friendly feel, so that it matches the 3D world.

#### Acceptance Criteria

1. THE App_Shell SHALL take every brand colour in Swift code from `Brand` in `Brand.swift`, and every web colour from `--polly-*` variables or `brand.ts`, with zero hard-coded brand hex values (Pink, Yellow, White, Blue, Purple) in any other file.
2. THE App_Shell SHALL use Purple (`Brand.purple`) as the primary accent for selected state, primary buttons and focus indication, and gives each section an accent colour for its icon tile: Office purple, Agents blue, Companion lime, Canvas yellow, Mini Apps blue (`NavItem.accent`). Pink is no longer a brand colour.
3. THE App_Shell SHALL render page titles in Anton and other text in Urbanist, both bundled (`PageScaffold.swift`, `BrandFonts.swift`).
4. WHILE the macOS appearance is Light or Dark, THE App_Shell SHALL render all text and icons with a contrast ratio of at least 4.5:1 for body text and at least 3:1 for icons and large text (18 pt or larger, or 14 pt or larger bold), measured against their immediate background.
5. WHEN the user switches the macOS appearance between Light and Dark while the app is running, THE App_Shell SHALL update all of its views to the new appearance within 1 second, without requiring a restart.
6. WHERE `CompanionView`, `CanvasView`, `MiniAppsView` or `AgentsView` uses default `Form` or `List` styling, THE App_Shell SHALL display a header containing an Anton title and an Urbanist subtitle, on the page's soft gradient (`PollyPage` in `PageScaffold.swift`).
7. THE App_Shell SHALL keep every control and text element in the window fully visible and operable, with no clipping or overlap, at a window size of 960 pt wide by 620 pt high, and SHALL prevent the user from resizing the window below 960 pt wide or 620 pt high.
8. THE App_Shell SHALL keep `ENABLE_USER_SCRIPT_SANDBOXING` set to NO and the app unsandboxed, with no change to the signing or entitlements settings in `project.yml`.

### Requirement 12: Navigation state and Explore integration in the native shell

**User Story:** As a user, I want the native shell to reflect the explore mode, so that I can switch camera modes without hunting for the on-screen toggle.

#### Acceptance Criteria

1. (Removed: the toolbar holds only the wordmark and the status chip; the mode is switched in the page.) WHILE the Office item is selected, THE App_Shell SHALL display a toolbar control that shows the current mode and offers every mode the Office web view supports as a selectable option.
2. (Removed with the toolbar control.) WHEN the user selects a mode in the toolbar control, THE App_Shell SHALL send an `office.setMode` message containing the selected mode to the Office web view through `WebSurfaces.send(_:to:)` within 100 ms of the selection.
3. WHEN the Office web view sends an `office.mode` message containing a supported mode, THE App_Shell SHALL store it in `AppState` within 100 ms of receiving the message.
4. IF the Office web view sends an `office.mode` message with a missing or unsupported mode value, THEN THE App_Shell SHALL ignore the message and keep `AppState` unchanged.
5. THE App_Shell SHALL keep the last mode in `AppState` and send it to the Office web view in an `office.setMode` message each time the page says `office.ready`.
6. IF no mode has been selected or reported since app launch, THEN THE App_Shell SHALL use the default mode that the Office web view starts in as the value stored in `AppState`.
7. WHILE the Office item is not selected, THE App_Shell SHALL deliver no keyboard movement input to the Office web view.
8. WHILE the Office web view's first navigation has not completed, THE App_Shell SHALL show a loading state (a small spinner on a fixed dark colour, `0x07060C` in `OfficeView.swift`) and fade it out over 0.35 s after the first navigation completes.
9. IF the Office web view's first navigation fails and the fallback to the bundled page also fails, THEN THE App_Shell SHALL replace the loading state with an error state ("The office couldn't load" and a Try again button in `Brand.purple`), and SHALL keep the mode stored in `AppState` unchanged.

### Requirement 13: Theme readiness

**User Story:** As a user, I want new visuals to work with the default theme and the planned Halloween theme, so that the later theme switch does not require redoing them.

#### Acceptance Criteria

1. THE App_Shell and the Mode_Toggle SHALL obtain every colour value from the named brand tokens (`Brand` in Swift, `--polly-*` in CSS, `brand` in TypeScript), with zero colour literals (hex, RGB, or HSL values) in view code.
2. (Removed with the Navigation_Bar; there is no `NavStyle`.) THE App_Shell SHALL define all colours used by the Navigation_Bar (background, item text, selected-item text, selected-item highlight, and divider) in exactly one semantic style type (for example `NavStyle`), so that a Halloween palette replaces the default palette by editing that one type and no other Navigation_Bar view code.
3. WHEN this feature is delivered, THE App_Shell SHALL ship the default theme only and SHALL contain zero theme-switching code (no theme selector, theme-state property, or theme-change handler).
4. IF a brand colour value changes, THEN THE App_Shell SHALL receive the change by editing `Brand`, `--polly-*`, and `brand` in the same change, with each of the three holding an identical value for every brand colour.
5. WHERE the Navigation_Bar or Mode_Toggle is rendered in the default theme, THE App_Shell SHALL render every foreground and background colour pair used for text with a contrast ratio of at least 4.5:1, so that a replacement palette can be checked against the same threshold.

## Open Questions

1. **Halloween theme:** No theme-switching code exists. Should this feature add a theme setting, or only keep the new visuals token-based (current requirement 13)?
2. **Run animation:** There is no run clip. Requirement 3 plays `walk` at up to 2.5x speed. Is that acceptable, or should a run clip be added to the asset pipeline in `web/scripts/characters`?
3. **Navigation layout:** Requirement 10 leaves the layout (floating left rail, top tab bar, or bottom dock) to design. Which direction do you prefer?
4. **Which avatar:** The Player_Character uses the user's existing avatar (`DEFAULT_USER_APPEARANCE`, Business_Male_02). Should the user be able to pick another one in this feature?
