# Implementation Plan: Character Explore Mode and UI Revamp

## Overview

The plan has two phases. Tasks 1 to 9 build the web explore mode in `web/src/office/explore/`: a pure core first (constants, walkable, movement, input, mode, follow camera), then the React pieces and `OfficeScene` wiring. Tasks 10 to 12 build the native shell: `NavRail`, `NavStyle`, `AppState`, `WebSurface` and `OfficeView` changes, then final checks. Implementation languages are TypeScript (web) and Swift (macOS), as in the design.

Test files are listed per task, one file each, so tasks can run in parallel. Property tests use `fast-check` with `vitest` (added in task 1.1) and carry the comment `// Feature: character-explore-and-ui-revamp, Property N: <text>`.

Nothing under `web/src/office/world/` or `Crowd.tsx` changes, and `apps/macos/project.yml` is untouched. Run `make project` after adding Swift files.

## Tasks

- [-] 1. Set up test tooling and constants
  - [x] 1.1 Add Vitest and fast-check
    - Add `vitest` (a release compatible with Vite 8) and `fast-check` as `devDependencies` in `web/package.json`, and a `"test": "vitest --run"` script
    - (Not built) Add a `make web-test` target to the root `Makefile` (tabs for indentation) that runs `pnpm test` in `web`
    - Configure Vitest for the Node environment, scoped to `web/src/**/*.test.ts`
    - _Requirements: 8.9_
  - [x] 1.2 Create `web/src/office/explore/constants.ts`
    - Export `WALK_SPEED`, `RUN_SPEED`, `CLIP_SPEED`, `MAX_PLAYBACK_RATE`, `TURN_RATE`, `MAX_DT`, `SUBSTEP`, `WATER_MARGIN`, `TOWER_MARGIN`, `MAX_SLOPE`, `MAX_GROUND_SNAP`
    - Export `JUMP_ENABLED`, `JUMP_SPEED`, `GRAVITY`, `AIR_CONTROL`, and the `CAM` limits (angles in radians)
    - _Requirements: 2.9, 3.1, 3.2, 4.1, 4.2, 4.7, 5.1, 5.3, 5.4, 7.1_

- [x] 2. Implement the walkable area
  - [x] 2.1 Create `explore/walkable.ts`
    - Implement `insideTowerFootprint(x, z, margin?)` using the inverse of `lotPoint` on the oriented `w x d` rectangle (circle for round towers), `isWalkable(x, z)` and `findSpawn()` as in the design
    - Use only existing exports of `world/island.ts` and `world/city.ts`; add none to `world/`
    - _Requirements: 1.1, 1.2, 1.3, 7.1, 7.4, 7.8, 9.2_
  - [ ]* 2.2 Write property test for the tower footprint test
    - File: `explore/walkable.footprint.test.ts`
    - **Property 12: The tower footprint test matches the oriented rectangle**
    - **Validates: Requirements 7.4**
  - [ ]* 2.3 Write unit tests for spawn
    - File: `explore/walkable.spawn.test.ts`
    - Spawn is walkable, 2 to 10 m from the HQ rectangle edge, height within `PLAZA_HEIGHT ± 0.5`, heading within 5 degrees of the HQ centre
    - _Requirements: 1.1, 1.2, 1.3_

- [x] 3. Implement the movement core
  - [x] 3.1 Create `explore/movement.ts`
    - Implement `PlayerState`, `MoveInput`, `World`, `realWorld`, `moveDirection`, `stepPlayer` (dt clamp, camera-relative direction, turning, sub-stepped collision with slide, slope limit, ground snap, jump, air control, landing) and `animationFor`
    - _Requirements: 1.4, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.7, 4.8, 7.1, 7.2, 7.3, 7.5, 7.6_
  - [ ]* 3.2 Write property test for the walkable invariant
    - File: `explore/movement.walkable.test.ts`
    - **Property 1: The player never leaves the Walkable_Area**
    - **Validates: Requirements 1.4, 4.8, 7.1, 7.4, 7.5, 7.7**
  - [ ]* 3.3 Write property test for direction and speed
    - File: `explore/movement.direction.test.ts`
    - **Property 2: Movement follows the camera and has constant speed**
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.8, 2.9, 3.1, 3.4, 5.6**
  - [ ]* 3.4 Write property test for frame-rate independence
    - File: `explore/movement.framerate.test.ts`
    - **Property 3: Distance is independent of frame rate and clamped delta**
    - **Validates: Requirements 2.10, 2.11**
  - [ ]* 3.5 Write property test for turning
    - File: `explore/movement.turn.test.ts`
    - **Property 4: Turning is fast and never overshoots**
    - **Validates: Requirements 2.7**
  - [ ]* 3.6 Write property test for animation
    - File: `explore/movement.animation.test.ts`
    - **Property 6: Animation follows motion state**
    - **Validates: Requirements 2.9, 3.2, 3.3, 4.4, 4.5**
  - [ ]* 3.7 Write property test for jump height and landing
    - File: `explore/movement.jump.test.ts`
    - **Property 7: A jump rises 0.8 m and lands exactly**
    - Include an example test that `JUMP_ENABLED = false` gives no vertical motion (mock the constant)
    - **Validates: Requirements 4.1, 4.3, 4.7**
  - [ ]* 3.8 Write property test for air control
    - File: `explore/movement.aircontrol.test.ts`
    - **Property 8: Air control stays within 30 percent**
    - **Validates: Requirements 4.2**
  - [ ]* 3.9 Write property test for sliding
    - File: `explore/movement.slide.test.ts`
    - **Property 10: Blocked steps slide or stop**
    - **Validates: Requirements 7.2, 7.3**
  - [ ]* 3.10 Write property test for slope limit
    - File: `explore/movement.slope.test.ts`
    - **Property 11: Steep ground cannot be climbed**
    - **Validates: Requirements 7.6**

- [x] 4. Implement input tracking
  - [x] 4.1 Create `explore/input.ts`
    - Implement `InputTracker` (held `code` set, `enabled`, `keyDown`, `keyUp`, `blur`, `reset`, `snapshot`, `takeJump`), the `exploreInput` singleton and `attachWindowKeys(win, tracker, mode)`
    - `attachWindowKeys` registers `keydown`, `keyup`, `blur` and `visibilitychange`, skips editable targets, handles `C` once per press (no repeat), calls `preventDefault` for Explore keys, and returns a detach function
    - Import `ModeStore` as a type only
    - _Requirements: 2.6, 2.12, 3.6, 4.6, 6.1, 6.5, 6.6, 6.9, 6.10, 8.1, 8.2, 8.3_
  - [ ]* 4.2 Write property test for the input tracker
    - File: `explore/input.model.test.ts`
    - **Property 5: The input tracker matches a reference model**
    - **Validates: Requirements 2.6, 2.12, 3.6, 6.5, 6.6, 6.10, 8.3**
  - [ ]* 4.3 Write property test for jump queuing
    - File: `explore/input.jump.test.ts`
    - **Property 9: Jump presses in the air are never queued**
    - **Validates: Requirements 4.6**
  - [ ]* 4.4 Write unit tests for `attachWindowKeys`
    - File: `explore/input.attach.test.ts`
    - Listeners register and are removed; a key after detach changes nothing and sends nothing; `C` is ignored for input, textarea, select and contentEditable targets; a held `C` toggles once
    - _Requirements: 6.1, 6.9, 8.1, 8.2_

- [x] 5. Implement mode state and bridge wiring
  - [x] 5.1 Create `explore/mode.ts`
    - Implement `Mode`, `Availability`, `parseSetMode`, `createModeStore` (`get`, `subscribe`, `set`, `toggle`, `setAvailability`), the `modeStore` singleton wired to bridge `send` and `exploreInput`, `useMode()` and `wireBridge`
    - Start in `explore`; `set` sends exactly one `office.mode` per real change; `failed` forces `world`; `wireBridge` sends `office.ready` after subscribing
    - _Requirements: 1.5, 6.1, 6.5, 6.6, 6.7, 8.4, 8.5, 8.6, 8.7_
  - [ ]* 5.2 Write property test for mode changes
    - File: `explore/mode.changes.test.ts`
    - **Property 17: Mode changes send exactly one message and toggling is an involution**
    - Include an example test for the initial mode and for `setAvailability("failed")`
    - **Validates: Requirements 1.5, 6.1, 6.7, 8.4**
  - [ ]* 5.3 Write property test for setMode parsing
    - File: `explore/mode.parse.test.ts`
    - **Property 18: Only well-formed setMode messages are accepted**
    - **Validates: Requirements 8.5, 8.6**

- [x] 6. Implement the follow camera maths
  - [x] 6.1 Create `explore/followCamera.ts`
    - Implement `Rig`, `defaultRig`, `dragRig`, `zoomRig`, `followPose`, `damp` and `clampCameraPosition` (floor clearance 1.0 m, tower push-out with 0.5 m clearance)
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_
  - [ ]* 6.2 Write property test for the default pose
    - File: `explore/followCamera.pose.test.ts`
    - **Property 13: The default follow pose is 5 m behind and 2.2 m above**
    - **Validates: Requirements 5.1**
  - [ ]* 6.3 Write property test for damping
    - File: `explore/followCamera.damp.test.ts`
    - **Property 14: Camera damping converges and composes**
    - **Validates: Requirements 5.2**
  - [ ]* 6.4 Write property test for rig limits
    - File: `explore/followCamera.rig.test.ts`
    - **Property 15: The rig stays inside its limits and keeps accepting input**
    - **Validates: Requirements 5.3, 5.4, 5.7**
  - [ ]* 6.5 Write property test for camera clamping
    - File: `explore/followCamera.clamp.test.ts`
    - **Property 16: The follow camera stays above ground and outside towers**
    - **Validates: Requirements 5.5**

- [x] 7. Checkpoint - Core logic complete
  - Run `pnpm typecheck` and `pnpm test` in `web`. Ensure all tests pass, ask the user if questions arise.

- [x] 8. Integrate explore mode into the Office scene
  - [x] 8.1 Add the `playback` prop to `characters/Character.tsx` (built as the `motion` prop)
    - Optional `playback?: { current: { rate: number; paused: boolean } }`, read each frame to set `rig.mixer.timeScale` (0 when paused)
    - Keep the existing 0.35 s cross-fade and all other behaviour unchanged
    - _Requirements: 3.2, 3.5, 4.4, 4.5, 9.3_
  - [x] 8.2 Create `explore/Explorer.tsx` and `ExploreBoundary`
    - Render one `Character` for `characterStore.get().user` with no `position` or `rotationY` props; write the group transform imperatively
    - Single `useFrame`: read input (zero input in World_View), `stepPlayer`, update `playback` and the clip name, then run the camera (transition up to 0.6 s with smoothstep, then damped follow with `clampCameraPosition`)
    - Add pointer drag and wheel listeners on `gl.domElement` (active only in Explore), the `FOCUS_EVENT` handler, `setAvailability("ready")` on mount and `"loading"` on unmount
    - `ExploreBoundary` logs one `console.error` and sets availability to `failed`
    - _Requirements: 1.1, 1.4, 1.5, 2.7, 2.8, 3.5, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 6.3, 6.4, 6.5, 8.8, 9.4, 9.5_
  - [x] 8.3 Create `explore/ModeToggle.tsx` and `explore/explore.css` (built as `ViewToggle` in `explore/Hud.tsx` and `hud.css`)
    - Fixed bottom-centre button showing the mode name and a `C` chip; calls `modeStore.toggle()` then `blur()`; `tabIndex={-1}`, `aria-label="Switch camera mode"`; hidden when availability is `failed`
    - Colours only from `var(--polly-*)`, no colour literals
    - _Requirements: 6.1, 6.8, 13.1, 13.5_
  - [x] 8.4 Wire explore mode into `OfficeScene.tsx`
    - Mount `Explorer` inside `Suspense` and `ExploreBoundary`; mount `OrbitControls` only when not (`explore` and `ready`), with `target` from the player position and all existing props and `CameraBounds` unchanged
    - Render `ModeToggle`; in a `useEffect`, call `attachWindowKeys(window, exploreInput, modeStore)` and `wireBridge(modeStore, subscribe, send)` and return both detach functions
    - Do not mount `Crowd`, `CameraFocus` or `AvatarPanel`
    - _Requirements: 1.5, 6.1, 6.2, 6.3, 6.7, 8.1, 8.2, 8.4, 8.5, 8.7, 8.8, 8.9, 9.1, 9.3, 9.7_

- [x] 9. Checkpoint - Web explore mode complete
  - Run `make web-build` and `pnpm test`. Ensure all tests pass, ask the user if questions arise.

- [-] 10. Implement the native navigation and Office integration
  - [x] 10.1 Create `App/Navigation/NavItem.swift` and `Features/Office/OfficeMode.swift`
    - `NavItem` enum (office, companion, canvas, miniApps, agents) with `title`, `systemImage` (same symbols as `SidebarItem`) and `shortcutIndex`; confirm with a project-wide search that `SidebarItem` has no other users, then remove it
    - `OfficeMode` enum (`explore`, `world`) with `title`
    - _Requirements: 10.2, 10.3, 10.11, 12.1_
  - [ ] 10.2 Create `App/Navigation/NavStyle.swift`
    - The single type holding nav colours and fonts, using only `Brand` tokens and system colours; accent assignment (Office blue, Companion pink, Canvas yellow, Mini Apps blue, Agents & Harnesses pink); rounded title fonts
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 13.1, 13.2, 13.3, 13.5_
  - [x] 10.3 Edit `App/AppState.swift`
    - Add `section: NavItem = .office`, `officeMode: OfficeMode = .explore` and `select(_:)` that ignores the current item and uses a 0.3 s spring, or no animation when `NSWorkspace.shared.accessibilityDisplayShouldReduceMotion` is true
    - _Requirements: 10.6, 10.7, 10.12, 12.3, 12.5, 12.6_
  - [ ] 10.4 (Removed: no rail; a tab bar, `TabPill.swift`, was built and later deleted) Create `App/Navigation/NavRail.swift`
    - 188 pt rail with the `Wordmark` on top, divider and five items (accent chip, rounded title); selection indicator via `matchedGeometryEffect`, bold white title on purple when selected; hover transition 0.12 s (none with Reduce Motion)
    - Focus handling with `@FocusState`, Up/Down arrows, Return and Space to select, visible focus ring; VoiceOver label and `isSelected` trait on the selected item only
    - _Requirements: 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 11.2, 11.3_
  - [x] 10.5 Create `App/Navigation/PageHeader.swift` and apply it to the four Form pages (built as `PollyPage` in `PageScaffold.swift`)
    - Rounded title and subtitle on `NavStyle` background; wrap the existing content in `CompanionView`, `CanvasView`, `MiniAppsView` and `AgentsView` with the header, `.scrollContentBackground(.hidden)` and the shared background
    - _Requirements: 11.3, 11.6_
  - [x] 10.6 Edit `App/RootView.swift` and `App/PollyApp.swift`
    - Replace `NavigationSplitView` with `HStack { NavRail; NavigationStack { content } }`, `switch app.section` over the five existing view types, `.tint(Brand.purple)` (built as a `ZStack` with no rail; `OfficeView` stays alive underneath)
    - Add the Go menu with Command-1 to Command-5, and set the minimum window size to 960 x 620 (`.windowResizability(.contentMinSize)` and a minimum frame)
    - _Requirements: 10.1, 10.3, 10.11, 10.12, 11.7, 11.8, 12.7_
  - [x] 10.7 Edit `Web/WebSurface.swift`
    - Add `WebLoadState`, an `onLoadState` callback (`.loaded` in `didFinish`; `.failed` after the single fallback fails, and in `didFail`) and an `onCreate` callback on `WebSurfaceView`, both defaulting to no-ops so `CanvasView` and the overlay are unchanged
    - _Requirements: 12.8, 12.9_
  - [x] 10.8 Edit `Features/Office/OfficeView.swift`
    - Handle `office.mode` (ignore invalid values) and `office.ready` (reply with `office.setMode` for `app.officeMode`); keep `office.agentSelected` as is
    - (Not built: there is no toolbar `Picker`) Add the segmented toolbar `Picker` that writes `app.officeMode` and sends `office.setMode` through `WebSurfaces.send(_:to:)`, then returns first responder to the web view
    - Add the loading overlay (a spinner on `0x07060C`, fading over 0.35 s after load) and the error overlay with Try again that leaves the stored mode unchanged
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.8, 12.9_

- [ ] 11. Static checks and verification
  - [ ] 11.1 Add `scripts/check-brand.sh` and a `make check` target
    - Fail if a brand hex appears outside `Brand.swift`, `base.css` and `brand.ts`, if the three files disagree, or if a hex, `rgb(` or `hsl(` literal appears in the new Swift and web files
    - Fail if `git diff` touches `web/src/office/world/`, `Crowd.tsx` or `apps/macos/project.yml`
    - _Requirements: 9.1, 9.2, 9.3, 11.1, 11.8, 13.1, 13.4_
  - [ ]* 11.2 Write a contrast unit test
    - File: `web/src/office/explore/contrast.test.ts`
    - Compute WCAG contrast from the brand hex values for every `NavStyle` and `ModeToggle` pair: at least 4.5:1 for text and 3:1 for chip glyphs
    - _Requirements: 11.4, 13.5_

- [x] 12. Final checkpoint - Everything builds
  - Run `make web-build`, `pnpm test`, `make check` and `make build` (the last regenerates the project). (`make check` was not built.) Ensure all tests pass, ask the user if questions arise.

- [x] 13. Mount the character picker (follow-up to D4)
  - `Hud.tsx`: a "Character" button in the HUD dock (current avatar's face, `P`) toggles `AvatarPanel`; opening it calls `releaseMouse(true)` so the cursor can pick
  - `AvatarPanel.tsx`: controlled (`onClose`), avatars grouped Business and Casual, Esc closes, "Reshuffle agents" kept; restyled in the HUD glass (`panel.css`)
  - `Explorer.tsx`: `PlayerCharacter` loads a newly picked avatar behind its own Suspense boundary and keeps the last loaded one on screen, so the Explorer never suspends and the player is not sent back to the spawn

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- Tasks 1 to 9 deliver the web explore mode and are usable in a browser at `localhost:5173` before any native work starts.
- The design's finding 1 (`Crowd` is not mounted) and finding 4 (Req 9.5 wording) differ from the requirements text. Tasks follow the design.
- The native shell has no Swift test target. It is verified with `make build` and the manual pass listed in the design's Testing Strategy.
- Each property task references its property number from the design.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "4.1", "6.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.1", "4.2", "4.3", "5.1", "6.2", "6.3", "6.4", "6.5"] },
    { "id": 3, "tasks": ["3.2", "3.3", "3.4", "3.5", "3.6", "3.7", "3.8", "3.9", "3.10", "4.4", "5.2", "5.3", "8.1"] },
    { "id": 4, "tasks": ["8.2", "8.3"] },
    { "id": 5, "tasks": ["8.4"] },
    { "id": 6, "tasks": ["10.1", "10.2", "10.7"] },
    { "id": 7, "tasks": ["10.3", "10.5"] },
    { "id": 8, "tasks": ["10.4", "10.8"] },
    { "id": 9, "tasks": ["10.6"] },
    { "id": 10, "tasks": ["11.1", "11.2"] }
  ]
}
```
