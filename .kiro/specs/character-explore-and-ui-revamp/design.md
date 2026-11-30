# Design Document

## Overview

This design adds a walkable third-person character to the Office 3D world and replaces the macOS sidebar with a floating, brand-coloured navigation rail. (As built, the sidebar was replaced and no rail or tab bar remains; see "Changed from plan".)

**Web (`web/src/office`).** A new `explore/` folder holds the feature. A pure movement core (`movement.ts`, `walkable.ts`, `followCamera.ts`, `input.ts`, `mode.ts`) has no React or Three.js dependency, so it can be property-tested. Two thin React pieces sit on top of it: `Explorer` (one `useFrame` that steps the player, then the camera) and `ModeToggle` (a DOM button outside the `Canvas`). `Character.tsx` gets one small optional prop, `playback`. (Built differently: the toggle is `ViewToggle` in the HUD dock, `explore/Hud.tsx` and `hud.css`, and the prop is `motion`.) Nothing under `world/` changes.

**Native (`apps/macos/Polly`).** `NavigationSplitView` is replaced by an `HStack` of a `NavRail` and the content view. (Built differently: `RootView` shows the page edge to edge in a `ZStack`, with no rail or tabs, and the toolbar has no mode picker.) `AppState` gains the selected section and the Office mode. `OfficeView` gains a mode picker in the toolbar, a loading state and an error state. `WebSurface.swift` gains load-state and ready callbacks.

### Decisions

The four open questions were not answered. These defaults apply.

| # | Question | Decision | Rationale |
| --- | --- | --- | --- |
| D1 | Halloween theme | Token-based visuals only. All nav colours live in one `NavStyle` type. No theme state, selector or handler. | No theme code exists. One type to edit later keeps the swap small (Req 13). |
| D2 | Run animation | As built: real clips. The walk plays the `brisk` clip and the run the `sprint` clip, each sped up to match the ground speed (`locomotionFor` in `movement.ts`). | The first plan (the `walk` clip at 2.5x) slid the feet. |
| D3 | Navigation layout | (Removed: a tab bar, `TabPill.swift`, was built and later deleted.) As built: no rail and no tabs. The office gets the whole window; the other sections are in the Go menu (Command-1 to Command-5). | The office takes the whole window. |
| D4 | Avatar | No picker at first. The player uses `characterStore.get().user` (default `Business_Male_02`). Later mounted from the HUD (task 13). | Scope. The store already persists a choice, so a picker can be mounted later with no change here. |

### Findings in the current code that change how the requirements are met

These came from reading the code. Each is handled in the design and listed so the requirements can be corrected.

1. **`Crowd`, `CameraFocus` and `AvatarPanel` are not mounted.** `OfficeScene.tsx` renders only the world. The requirements introduction says `Crowd.tsx` already renders the user avatar. It does not. The design mounts one new player character and leaves `Crowd` unmounted. This is deliberate: every `SLOTS` entry in `Crowd.tsx` (for example `x: -5.2, z: -0.4`) and the user spot `[0, GROUND, 3.2]` lie inside the 34 m x 34 m HQ footprint, so mounting `Crowd` would put people inside the tower. Req 9.3 then holds because the crowd renders exactly as before (not at all). Moving the crowd out of the tower is a separate piece of work.
2. **`nearLot()` is far too large to use as the tower test.** It tests a circle of radius `lot.clear`. For the HQ that is about 34.5 m (`max(radius + 2.5, hypot(plazaW/2, d/2 + front) + 1)`), which covers the whole forecourt and the spawn area. Req 7.4 says "inside a tower footprint (`nearLot` with margin 0)". Following it literally would trap the player. The design tests the oriented `w x d` rectangle (or circle of diameter `w` for round towers) of each lot, using the exported `LOTS` and `lotPoint`. No change to `city.ts` is needed.
3. **`OrbitControls.update()` overrides the camera.** drei calls `update()` every frame, and `update()` re-aims the camera at `target`. Setting `enabled = false` does not stop that. The follow camera therefore cannot coexist with a mounted `OrbitControls`. The design mounts `OrbitControls` only in World_View (or while the player is not ready) and passes `target` from the player's position on mount. `OrbitControls` derives its spherical offset from the current camera position, so the camera does not jump (Req 6.2). One exception: if the camera is closer than `MIN_DISTANCE` (4 m) to the target at the switch, the first update pushes it out by up to 1.5 m, because the follow camera allows 2.5 m.
4. **Req 9.5 wording.** "Remove or restore to the plaza position" is not what Req 6.2 and 6.5 describe (orbit target on the player, player plays `idle`). The design keeps the one player character where it stands, idling, in World_View. Exactly one copy is visible, which is the stated purpose. Suggested edit to 9.5: "exactly one Player_Character is visible".
5. **Req 4.8 is per frame, which depends on frame rate.** At 30 fps a run step is 0.133 m, so a 0.75 slope rises 0.1 m in one frame. The design moves in sub-steps of at most 0.05 m and applies the 0.1 m rule per sub-step. Frame-rate independence (Req 2.10) and the cliff rule (Req 7.6) then hold at every frame rate.
6. **Keys use `KeyboardEvent.code`.** `code` gives W/A/S/D by physical position (on an AZERTY layout, physical W types Z) and does not change when Shift is held. `key` would turn `w` into `W` while running.
7. **Race on first load.** `didFinishNavigation` can fire before React effects have subscribed to the bridge, so a `office.setMode` sent then would be lost. The page therefore posts `office.ready` after it subscribes, and the native side answers with the stored mode.

## Architecture

```mermaid
flowchart LR
  subgraph Native["macOS app (SwiftUI)"]
    Root[RootView]
    Rail[NavRail + NavStyle]
    AppState[(AppState: section, officeMode)]
    OV[OfficeView + toolbar Picker]
    WS[WebSurfaces]
    Cmds[Go menu: Cmd-1..5]
  end
  subgraph Web["Office web surface (WKWebView)"]
    Scene[OfficeScene]
    HUD[ModeToggle]
    Mode[(modeStore)]
    Input[InputTracker]
    Exp[Explorer: useFrame]
    Core[movement / walkable / followCamera]
    Char[Character]
    Orbit[OrbitControls + CameraBounds]
    World[world/*: groundHeight, LOTS]
  end
  Root --> Rail --> AppState
  Cmds --> AppState
  AppState --> OV --> WS
  WS <-->|office.setMode / office.mode / office.ready| Mode
  HUD --> Mode
  Input --> Exp
  Mode --> Exp
  Exp --> Core --> World
  Exp --> Char
  Mode --> Orbit
```

**Frame order.** One `Explorer` `useFrame` runs these steps in order: read input, `stepPlayer`, write the group transform, update the follow camera. A separate component with a different priority would be unsafe: in R3F any positive-priority `useFrame` turns off automatic rendering. `Character`'s own `useFrame` (mixer update) runs at priority 0 after `Explorer`'s because it mounts later.

**Mode state.**

```mermaid
stateDiagram-v2
  [*] --> Explore: scene load (Req 6.7)
  Explore --> World: C / toggle / office.setMode
  World --> Explore: C / toggle / office.setMode / FOCUS_EVENT
  Explore --> World: asset load failure (forced)
  World --> [*]
```

While the player assets are loading, the mode is `explore` but `OrbitControls` stays mounted. When `Explorer` mounts it marks the player ready, `OrbitControls` unmounts and the camera flies to the follow pose in 0.6 s. If the assets fail, the mode becomes `world` and the toggle is hidden.

**Mode sync with native.**

```mermaid
sequenceDiagram
  participant U as User
  participant TB as Toolbar Picker
  participant AS as AppState
  participant W as modeStore (web)
  U->>TB: choose World view
  TB->>AS: officeMode = world
  TB->>W: office.setMode {mode: world}
  W->>W: setMode (changed)
  W->>AS: office.mode {mode: world}
  AS->>AS: same value, no-op
  Note over W,AS: Press C in the page: W sends office.mode, AS updates the Picker.
  Note over W,AS: Page load: W sends office.ready, AS replies office.setMode if its mode differs.
```

No loop is possible: the web side sends `office.mode` only when the mode actually changes, and the native side sends `office.setMode` only from a user action in the toolbar, never from a state change.

## Components and Interfaces

### Web

New files are under `web/src/office/explore/` unless noted.

| File | Responsibility | Pure |
| --- | --- | --- |
| `constants.ts` | Speeds, jump numbers, camera limits, `JUMP_ENABLED`, `WATER_MARGIN`. | yes |
| `walkable.ts` | `isWalkable(x, z)`, `insideTowerFootprint`, `findSpawn()`. | yes |
| `movement.ts` | `stepPlayer`, `animationFor`, `moveDirection`. | yes |
| `followCamera.ts` | `defaultRig`, `dragRig`, `zoomRig`, `followPose`, `damp`, `clampCameraPosition`. | yes |
| `input.ts` | `InputTracker` class, `exploreInput` singleton, `attachWindowKeys()`. | yes (no DOM types needed except `KeyLike`) |
| `mode.ts` | `Mode`, `parseSetMode`, `modeStore`, `useMode()`, bridge wiring. | yes (bridge injected) |
| `Explorer.tsx` | Mounts the player `Character`, runs the frame loop, owns the camera transition. | no |
| `ModeToggle.tsx`, `explore.css` | HUD button. | no |
| `OfficeScene.tsx` (edit) | Mounts `Explorer` inside `Suspense` and an error boundary; renders `OrbitControls` only when needed; renders `ModeToggle`. | no |
| `characters/Character.tsx` (edit) | New optional prop `playback?: { current: { rate: number; paused: boolean } }`, read each frame to set `rig.mixer.timeScale`. | no |

#### `constants.ts`

```ts
export const WALK_SPEED = 3.3;           // m/s
export const RUN_SPEED = 7.8;
export const ACCELERATION = 15;          // m/s^2
export const DECELERATION = 18;
export const RUN_CLIP_ABOVE = 4.5;       // m/s, run clip takes over (hysteresis down to 4.0)
export const WALK_CLIP_BELOW = 4.0;
export const TURN_RATE_SLOW = 12;        // rad/s
export const TURN_RATE_FAST = 7;
export const MAX_DT = 0.1;               // s, per-frame clamp
export const SUBSTEP = 0.05;             // m, max horizontal travel per collision sub-step
export const WATER_MARGIN = 0.3;         // m above sea level
export const TOWER_MARGIN = 0.4;         // m, added to tower footprints for walkability
export const BODY_RADIUS = 0.3;          // m, movement slides at this radius
export const MAX_SLOPE = 1.0;
export const MAX_STEP = 0.32;            // m, kerbs walked up without a jump
export const MAX_GROUND_SNAP = 0.34;     // m, drops followed without becoming airborne

export const JUMP_ENABLED = true;
export const GRAVITY = 20;               // m/s^2
export const JUMP_HEIGHT = 0.85;         // m
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
export const AIR_CONTROL = 0.35;
export const LANDING_TIME = 0.28;        // s, landing squat
export const SOFT_LANDING = 2.6;         // m/s down, softer landings skip the squat

export const CAM = { lookHeight: 1.55, shoulder: 0, defaultDist: 4.4, defaultPitch: 11°,
  minPitch: -25°, maxPitch: 72°, wallPadding: 0.45, floorClearance: 0.45,
  followTime: 0.05, followTimeVertical: 0.16, lookSpeed: 0.0024 /* rad per px */,
  recentreDelay: 1.8, recentreRate: 1.6 };
export const FLIGHT = { outPitch: 42°, outDist: 85, minTime: 1.0, maxTime: 2.0 };
```

(Degrees are written as radians in the file, `explore/constants.ts`.) The follow camera orbits a point 1.55 m above the feet at 4.4 m and 11 degrees.

#### `walkable.ts`

```ts
export function insideTowerFootprint(x: number, z: number, margin?: number): boolean;
export function isWalkable(x: number, z: number): boolean;
export function findSpawn(): { x: number; z: number; y: number; heading: number };
```

- `insideTowerFootprint` loops over `LOTS`. (As built its default margin is 0; `isWalkable` passes `TOWER_MARGIN`.) For each lot it converts the point to tower-local coordinates with the inverse of `lotPoint` (`lx = c*dx - s*dz`, `lz = s*dx + c*dz`, where `c = cos(lot.ry)`, `s = sin(lot.ry)`, `dx = x - lot.x`, `dz = z - lot.z`). It returns true when `|lx| <= w/2 + margin && |lz| <= d/2 + margin`. For `style === "round"` it tests `hypot(dx, dz) <= w/2 + margin`. Default margin is `TOWER_MARGIN`. Req 7.4's "margin 0" is the requirement-level behaviour; the extra 0.4 m keeps the character's body out of the wall.
- `isWalkable(x, z)` is `groundHeight(x, z) > WATER_MARGIN && !insideTowerFootprint(x, z)`. It is a pure function of `(x, z)` (Req 7.8). Trees and bushes do not block (out of scope).
- `findSpawn` tries local points `(0, d/2 + k)` on the HQ (`LOTS[0]`) for `k` from 8 m to 14 m in 0.5 m steps. The first that is walkable and has `surfaceHeight` within `PLAZA_HEIGHT ± 0.5` wins; if none does, it returns `k = 8` (no throw). `yaw = atan2(x - HQ.x, z - HQ.z)`, so the HQ is behind the character and the city ahead. `spreadSpawn` then moves it to one spot of a ring (centre, 6 at 1.2 m, 8 at 2.1 m), picked once per page.

#### `movement.ts`

```ts
export type PlayerState = {
  x: number; y: number; z: number;
  heading: number;               // radians, Character.rotation.y (model faces +Z at 0)
  vy: number; grounded: boolean;
  vx: number; vz: number;        // take-off velocity, meaningful while airborne
};
export type MoveInput = { forward: number; right: number; run: boolean; jump: boolean }; // as built
export type World = { height(x: number, z: number): number; walkable(x: number, z: number): boolean };
export const realWorld: World; // groundHeight + isWalkable

export type StepResult = {
  state: PlayerState;
  moved: boolean;       // net direction non-zero
  speed: number;        // m/s commanded this frame
};
export function moveDirection(input: MoveInput, camYaw: number): [number, number]; // unit or [0,0]
export function stepPlayer(s: PlayerState, input: MoveInput, camYaw: number, dtRaw: number, world?: World): StepResult;
export function animationFor(r: { moved: boolean; speed: number; grounded: boolean }):
  { clip: "idle" | "walk"; rate: number; paused: boolean };
```

(As built, `stepPlayer(s, input, dt, camYaw, world)` returns `StepEvents` (`jumped`, `landed`, `impact`), speed eases with `ACCELERATION` and `DECELERATION`, and the clip comes from `locomotionFor(state, previous)`: `idle`, `walk` or `run`.)

Algorithm of `stepPlayer`:

1. `dt = min(dtRaw, MAX_DT)` (Req 2.11).
2. **Direction.** Camera forward is `f = (sin yaw, cos yaw)` in `(x, z)`. Camera right is `r = (-f.z, f.x)`. The wanted direction is `f * moveZ + r * moveX`, normalised, or zero. Opposing keys have already cancelled in `moveX`/`moveZ` (see `input.ts`). Diagonals are normalised, so diagonal speed equals axis speed (Req 2.5).
3. **Heading.** If the direction is non-zero, rotate `heading` toward `atan2(dx, dz)` along the shortest arc by at most `TURN_RATE * dt`, never overshooting (Req 2.7). The character turns even when blocked.
4. **Speed.** `RUN_SPEED` if `input.run` and moving, else `WALK_SPEED` if moving, else 0.
5. **Grounded.** Distance this frame `D = speed * dt`. Split into `n = ceil(D / SUBSTEP)` equal sub-steps. For each sub-step compute the candidate `(nx, nz)`, then:
   - If `valid(from, to)` for the full step, take it.
   - Otherwise try the X-only and Z-only components. If exactly one is valid, take it (slide, Req 7.2). If both are valid, take the one with the larger component. If neither is valid, stay (Req 7.3).
   - `valid(from, to) = world.walkable(to) && |h(to) - h(from)| / dist <= MAX_SLOPE` (Req 7.6).
   - After the move, `g = world.height(x, z)`. If `|g - y| <= MAX_GROUND_SNAP`, set `y = g`. If `g < y - MAX_GROUND_SNAP`, the character is airborne with `vy = 0` and take-off velocity equal to the current velocity (Req 4.8). A rise above the snap cannot occur because the slope limit bounds a sub-step rise by `SUBSTEP * MAX_SLOPE = 0.05`.
6. **Jump.** If `JUMP_ENABLED && input.jump && grounded` at the start of the frame, set `vy = JUMP_SPEED`, `grounded = false`, take-off velocity = `direction * speed`. `input.jump` is ignored when airborne and never queued (Req 4.6, handled in `InputTracker.takeJump`).
7. **Airborne.** Horizontal velocity is `takeoff + inputDir * AIR_CONTROL * ref`, with `ref = |takeoff|` if non-zero, else `WALK_SPEED` (Req 4.2). Horizontal motion uses the same sub-step loop with only the `walkable` check (no slope check, Req 7.5). Vertical motion uses the exact constant-acceleration update `y += vy*dt - 0.5*GRAVITY*dt*dt; vy -= GRAVITY*dt`. After each frame, if `vy <= 0 && y <= g`, or `y < g` while rising (terrain wall), then `y = g`, `vy = 0`, `grounded = true` in the same frame (Req 4.3).

`animationFor`:

| State | clip | rate | paused |
| --- | --- | --- | --- |
| not grounded | `walk` | last rate | true |
| moved, running | `walk` | `min(RUN_SPEED / 0.98, 2.5)` | false |
| moved, walking | `walk` | `WALK_SPEED / 0.98` | false |
| not moved | `idle` | 1 | false |

When airborne from idle the clip stays `idle` and is paused, which looks the same as before the jump. `Explorer` keeps the last non-airborne clip and rate when `paused` is true.

#### `input.ts`

```ts
export type KeyLike = { code: string; repeat?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };
export class InputTracker {
  enabled: boolean;                 // false in World_View
  keyDown(e: KeyLike): boolean;     // true when the key is one Explore uses (caller calls preventDefault)
  keyUp(e: KeyLike): void;
  blur(): void;                     // clears held keys and any pending jump
  reset(): void;                    // same as blur; called on switch to World_View
  snapshot(): Omit<MoveInput, "jump">;
  takeJump(): boolean;              // returns and clears the pending jump flag
}
export const exploreInput: InputTracker;
export function attachWindowKeys(win: Window, tracker: InputTracker, mode: ModeStore): () => void;
```

- Held keys are a `Set<string>` of `code` values. `moveZ = (KeyW|ArrowUp ? 1 : 0) - (KeyS|ArrowDown ? 1 : 0)`. `moveX = (KeyD|ArrowRight ? 1 : 0) - (KeyA|ArrowLeft ? 1 : 0)`. `run` is `ShiftLeft|ShiftRight`.
- When `enabled` is false, `keyDown` ignores movement, run and jump keys and returns false. `keyUp` always updates the set, so a key released in World_View does not stick.
- `Space` sets `pendingJump` only when `!e.repeat`. `Explorer` calls `takeJump()` every frame while in Explore mode, even when airborne, so a press during flight is discarded.
- `attachWindowKeys` registers `keydown`, `keyup` and `blur` on `win`, plus `visibilitychange` on the document. It returns a detach function that removes all of them (Req 8.1, 8.2). The keydown handler does this, in order: skip if the target is an `input`, `textarea`, `select` or `contentEditable` element (Req 6.9); if `code === "KeyC"` with no Ctrl/Meta/Alt and not `repeat`, call `mode.toggle()` and `preventDefault`; otherwise call `tracker.keyDown(e)` and `preventDefault` when it returns true (Req 6.10).
- `OfficeScene` calls `attachWindowKeys` from a `useEffect`, so listeners come and go with the scene (also under `StrictMode`'s double mount).

#### `mode.ts`

```ts
export type Mode = "explore" | "world";
export type Availability = "loading" | "ready" | "failed";
export function parseSetMode(msg: unknown): Mode | null;   // null for anything but {mode: "explore"|"world"}
export interface ModeStore {
  get(): { mode: Mode; availability: Availability };
  subscribe(l: () => void): () => void;
  set(next: Mode): boolean;          // false = no change (same mode, or explore while failed)
  toggle(): void;
  setAvailability(a: Availability): void;  // "failed" forces mode = "world"
}
export function createModeStore(deps: { send(m: BridgeMessage): void; onEnterWorld(): void }): ModeStore;
export const modeStore: ModeStore;  // wired to bridge `send` and `exploreInput.reset`
export function useMode(): ReturnType<ModeStore["get"]>;
export function wireBridge(store: ModeStore, subscribe: typeof import("../../shared/bridge").subscribe, send: typeof import("../../shared/bridge").send): () => void;
```

- `set(next)` returns false and does nothing when `next === mode`, or when `next === "explore"` and availability is `failed`. Otherwise it updates the state, calls `exploreInput.reset()` and sets `exploreInput.enabled = false` when entering `world` (Req 6.6), sets `enabled = true` when entering `explore`, notifies subscribers, and calls `send({ type: "office.mode", mode: next })` exactly once (Req 8.4).
- `wireBridge` subscribes to `office.setMode` messages, runs `parseSetMode`, and calls `set` for valid ones. Invalid ones are dropped with no send (Req 8.6). It then sends `{ type: "office.ready", mode }`. `OfficeScene` calls it in a `useEffect`.
- `FOCUS_EVENT` ("polly:focus-characters") handling lives in `Explorer`: `modeStore.set("explore")`, reset the follow rig to defaults and snap the camera to the follow pose (Req 8.8).

#### `followCamera.ts`

(Built differently: `Rig` is `{ yaw, pitch, dist }`, mouse look is `lookRig`, there is no `zoomRig`, and the camera keeps clear of walls by ray casts, `clearSpan` and `clearDistance`. Mouse look comes from hovering the world, `attachMouseLook` in `input.ts`, not from a drag.)

```ts
export type Rig = { yaw: number; pitch: number; distance: number };  // yaw = horizontal heading of the view direction
export const defaultRig: (playerHeading: number) => Rig;   // yaw = heading, so the camera is behind the character
export function dragRig(r: Rig, dxPx: number, dyPx: number): Rig;  // yaw -= dx * 0.005; pitch += dy * 0.005; clamp pitch
export function zoomRig(r: Rig, wheelDelta: number): Rig;          // distance *= exp(delta * 0.001); clamp
export function followPose(p: {x,y,z}, r: Rig): { position: Vec3; focus: Vec3 };
export function damp(current: number, target: number, dt: number, tau: number): number; // current + (target - current) * (1 - exp(-dt / tau))
export function clampCameraPosition(pos: Vector3): void;  // floor and towers
```

- `focus = player + (0, 1.5, 0)`. `position = focus + distance * (-sin(yaw) cos(pitch), sin(pitch), -cos(yaw) cos(pitch))`. At the default rig the camera sits 5 m behind and 2.2 m above the feet.
- The drag signs follow `OrbitControls`: dragging right turns the view so the world follows the pointer, dragging down raises the camera. Sign convention is checked by hand in the app.
- The clamps hold the value at the limit and keep accepting input in the allowed direction, because each call clamps the new value only (Req 5.7).
- `clampCameraPosition` calls `pushOutOfTowers(pos, 0.5)` then enforces `pos.y >= max(groundHeight(x, z), 0) + 1.0` (Req 5.5). The clearance is 0.5 rather than the world camera's 3 so that a camera 5 m behind a player standing at the HQ entrance (radius about 21 m) is not shoved out past 29 m. `pushOutOfTowers` uses each lot's bounding circle, which is larger than the footprint, so near the HQ the camera can sit a little further out than 5 m. That is accepted.
- `damp` is frame-rate independent: `damp` applied over `dt1` then `dt2` equals one application over `dt1 + dt2`. With `tau = 0.1` the lag behind a running player (4 m/s) is about 0.4 m and falls below 0.05 m within 0.25 s of stopping.

#### `Explorer.tsx`

- (As built the prop is `motion`, and the camera flights take 1.0 s to 2.0 s, see `FLIGHT`.) Reads `characterStore.get().user` and renders `<Character appearance={user} action={clip} groupRef={group} playback={playback} />` with no `position` or `rotationY` props. This matters: Character passes `position` and `rotation-y` straight to its `<group>`, and `Explorer` writes the transform imperatively every frame. Omitting both props means a React re-render (when `clip` flips between `idle` and `walk`) cannot reset the transform.
- On mount: `findSpawn()`, set the initial `PlayerState` (`vy = 0`, `grounded = true`), set `modeStore.setAvailability("ready")`, build `defaultRig`. On unmount: `setAvailability("loading")`.
- `useFrame((state, rawDt) => ...)` does, in order:
  1. If mode is `explore`: `input = {...tracker.snapshot(), jump: tracker.takeJump()}`. Otherwise use zero input.
  2. `r = stepPlayer(player, input, rig.yaw, rawDt)`; write `group.position` and `group.rotation.y`.
  3. `animationFor(r)`; update `playback.current`; call `setClip` only if the clip name changed.
  4. If mode is `explore` and the player is ready: run the camera (below).
- **Camera.** Three internal states: `following`, `transition` and `idle`. On entering Explore (or on first ready), record the current camera position and quaternion, set `t = 0` and enter `transition`. While in transition, `t += dt / 0.6`, `k = smoothstep(t)`, `camera.position = lerp(from, targetPos, k)` and `camera.quaternion = slerp(fromQuat, targetQuat, k)` where the target is recomputed each frame from the moving player. At `t >= 1` the damped state is set equal to the target and the state becomes `following`. In `following`, `pos` and `focus` are damped with `tau = 0.1`, then `clampCameraPosition(pos)` is applied, then `camera.position.copy(pos); camera.lookAt(focus)`. A mode switch during a transition simply starts the next one from wherever the camera is. A switch to World_View needs no flight: `OrbitControls` mounts with the camera where it is.
- **Pointer input.** In a `useEffect` on `gl.domElement`: `pointerdown` (primary button) starts a drag with pointer capture, `pointermove` calls `dragRig`, `pointerup` and `pointercancel` end it, and `wheel` calls `zoomRig` with `preventDefault`. These listeners ignore events unless the mode is `explore`.
- **Errors.** `OfficeScene` wraps `Explorer` in `<Suspense fallback={null}><ExploreBoundary>…</ExploreBoundary></Suspense>`. `ExploreBoundary` is a small class component. On `componentDidCatch` it logs one `console.error("[explore] failed to load player assets", error)` and calls `modeStore.setAvailability("failed")` (Req 1.5).

#### `OfficeScene.tsx` changes

- `IslandWorld` renders `OrbitControls` only when `!(mode === "explore" && availability === "ready")`. It computes `target` once per mode change from the player's position (`player + (0, 1.5, 0)`) with `useMemo`. All existing props (limits, damping, `zoomToCursor`) are unchanged, and `CameraBounds` is unchanged because it already returns when `controls.current` is null.
- The wrapper `div` mounts `<ModeToggle />` after the `Canvas`.
- A `useEffect` calls `attachWindowKeys(window, exploreInput, modeStore)` and `wireBridge(modeStore, subscribe, send)`; both return detach functions.

#### `ModeToggle.tsx`

(Removed: built as `ViewToggle` in the HUD dock, `explore/Hud.tsx`: two icon radio buttons titled "Walk around (C)" and "World view (C)". `V` also switches.)

A `<button>` fixed at the bottom centre. It shows the current mode name ("Explore" or "World view") and a `C` key chip. It calls `modeStore.toggle()` on click, then `blur()`, so a later Space press does not activate the button instead of jumping. It has `tabIndex={-1}` and `aria-label="Switch camera mode"`. Colours come only from `var(--polly-*)`: purple background with white text (contrast 6.7:1), and a white chip with purple text. It is not rendered when availability is `failed`.

### Native

New files under `apps/macos/Polly`. All are picked up by XcodeGen; run `make project` after adding them.

| File | Responsibility |
| --- | --- |
| `App/Navigation/NavItem.swift` | `NavItem` enum (renamed from `SidebarItem`): title, SF Symbol, accent slot, shortcut index. |
| `App/Navigation/NavStyle.swift` | (Not built.) The only place nav colours and fonts are defined. |
| `App/Navigation/NavRail.swift` | (Not built.) The rail view, keyboard focus, hover, selection indicator. |
| `App/Navigation/PageHeader.swift` | (Built differently: `PollyPage` in `App/Navigation/PageScaffold.swift`.) Rounded title + subtitle header for the Form-based pages. |
| `Features/Office/OfficeMode.swift` | `OfficeMode` enum and message parsing. |
| `App/RootView.swift` (edit) | `HStack { NavRail; content }`, no `NavigationSplitView`. |
| `App/AppState.swift` (edit) | `section`, `officeMode`, `select(_:)`. |
| `App/PollyApp.swift` (edit) | `.commands { CommandMenu("Go") { ... } }`, `.windowResizability(.contentMinSize)`. |
| `Web/WebSurface.swift` (edit) | Load-state and creation callbacks. |
| `Features/Office/OfficeView.swift` (edit) | Toolbar picker, message handling, loading/error overlay, focus hand-off. |
| `Companion`, `Canvas`, `MiniApps`, `Agents` views (edit) | Insert `PageHeader` above the existing content and apply the shared background. |

`SidebarItem` is only used in `RootView.swift` as far as the file list shows; confirm with a project-wide search while implementing.

#### `NavItem` and `AppState`

```swift
enum NavItem: String, CaseIterable, Identifiable {
    case office, agents, companion, canvas, miniApps   // as built
    var id: String { rawValue }
    var title: String        // "Office", "Agents", "Companion", "Canvas", "Mini Apps"
    var systemImage: String  // unchanged from SidebarItem
    var shortcutIndex: Int   // 1...5, from allCases order
}

@MainActor @Observable final class AppState {
    // existing: backend, companion, miniApps
    var section: NavItem = .office
    var officeMode: OfficeMode = .explore        // Req 12.6: the mode the page starts in
    func select(_ item: NavItem) {
        guard item != section else { return }    // Req 10.12: no change, no animation
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        withAnimation(reduce ? nil : .spring(duration: 0.3, bounce: 0.2)) { section = item }
    }
}
```

`select` reads Reduce Motion from `NSWorkspace` because the Go menu commands have no SwiftUI environment. The rail's hover animation reads `@Environment(\.accessibilityReduceMotion)`.

#### `NavStyle`

(Not built. Section accents live on `NavItem.accent`: Office purple, Agents blue, Companion lime, Canvas yellow, Mini Apps blue.)

The single type that Req 13.2 asks for. A later Halloween palette edits this file only.

```swift
enum NavStyle {
    static let railBackground: AnyShapeStyle      // .regularMaterial
    static let canvasBackground: Color            // window background behind the rail and page headers
    static let itemText: Color                    // .primary
    static let selectedItemText: Color            // Brand.white  (on purple: 6.7:1)
    static let selectedHighlight: Color           // Brand.purple
    static let hoverHighlight: Color              // Brand.purple.opacity(0.12)
    static let focusRing: Color                   // Brand.purple
    static let divider: Color                     // Color.primary.opacity(0.12)
    static func chipFill(_ accent: Accent) -> Color     // Brand.pink / .yellow / .blue
    static func chipGlyph(_ accent: Accent) -> Color    // see table
    static func accent(for item: NavItem) -> Accent
    static let titleFont: Font                    // .system(.callout, design: .rounded, weight: .semibold)
    static let pageTitleFont: Font                // .system(.title2, design: .rounded, weight: .bold)
    static let pageSubtitleFont: Font             // .system(.subheadline, design: .rounded)
    enum Accent { case pink, yellow, blue }
}
```

Accent assignment (Req 11.2): Office blue, Companion pink, Canvas yellow, Mini Apps blue, Agents & Harnesses pink. Purple is reserved for selection, focus and primary controls.

Glyph colours, picked by contrast against the chip fill (WCAG relative luminance, computed from the brand hex values):

| Chip | Fill luminance | White glyph | Black glyph | Chosen |
| --- | --- | --- | --- | --- |
| Pink `#f01b79` | 0.207 | 4.1:1 | 5.1:1 | `Color.black` |
| Yellow `#feeb30` | 0.80 | 1.2:1 | 17:1 | `Color.black` |
| Blue `#4da7e2` | 0.347 | 2.7:1 | 7.9:1 | `Color.black` |

White on the blue chip would miss the 3:1 icon threshold, so all three use black glyphs. `Color.black` is a system colour, not a colour literal. Unselected item titles use `.primary`, which adapts to Light and Dark. Selected titles are white on purple. Chips are the same colour in both appearances, and their glyph contrast is computed against the chip, so the 3:1 icon rule holds in both. Req 13.5's 4.5:1 text rule is met by `.primary` on the material and by white on purple (6.7:1).

#### `NavRail`

(Not built.)

- Layout: `VStack(spacing: 6)`. Top: `Image("Wordmark")`, `scaledToFit`, max width 120 pt, `accessibilityLabel("Polly")`. Then a 1 pt divider (`NavStyle.divider`). Then five `NavRailItem`s. Rail width 188 pt, padding 12 pt, corner radius 22 pt, soft shadow.
- `NavRailItem`: an `HStack` with a 28 pt rounded-square chip (`systemImage`, accent fill) and the title in `NavStyle.titleFont`, `lineLimit(1)`. At 188 pt the available title width is about 120 pt, enough for "Agents & Harnesses" at callout size; this is checked in a manual pass at 900 x 600.
- Selected: a `RoundedRectangle` filled with `NavStyle.selectedHighlight` behind the item, shared between items with `matchedGeometryEffect(id: "selection", in: namespace)`. The title is bold and white. The animation comes from `AppState.select`'s `withAnimation` (spring, 0.3 s; Req 10.6).
- Hover: `.onHover` sets a local flag; fill transitions with `.animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: hovering)` (Req 10.5, 10.7).
- Keyboard (Req 10.9): each item is `.focusable()` with `@FocusState<NavItem?>`. `.onKeyPress(.upArrow)` and `.onKeyPress(.downArrow)` move focus to the previous or next item (no wrap). `.onKeyPress(.return)` and `.onKeyPress(.space)` call `app.select(item)`. A focused item draws a 2 pt `NavStyle.focusRing` outline.
- Accessibility (Req 10.10): `.accessibilityElement(children: .ignore)`, `.accessibilityLabel(item.title)`, `.accessibilityAddTraits(selected ? .isSelected : [])`, `.accessibilityAddTraits(.isButton)`.

#### Go menu (Req 10.11)

In `PollyApp`: `.commands { CommandMenu("Go") { ForEach(NavItem.allCases) { item in Button(item.title) { state.select(item) }.keyboardShortcut(KeyEquivalent(Character("\(item.shortcutIndex)")), modifiers: .command) } } }`. A menu command works whatever has focus, including the web view. `state` is `appDelegate.state`. A repeat of the current item is a no-op in `select`.

#### `RootView`

(Built differently: a `ZStack` with the `OfficeView` always alive underneath, hidden and not hit-testable while another section shows, and the other page on top. The toolbar holds the wordmark and `StatusChip`. The minimum window is 960 x 620.)

```swift
HStack(spacing: 0) {
    NavRail().padding(12)
    NavigationStack { content }          // NavigationStack only to host toolbar + title
}
.background(NavStyle.canvasBackground)
.tint(Brand.purple)
```

`content` is a `switch app.section` over the same five view types as before, so exactly one view exists at a time (Req 10.3). Switching away destroys `OfficeView` and its web view. That is the existing behaviour. It also guarantees no keyboard input reaches the Office page while another section shows (Req 12.7), and it is why Req 12.5 re-sends the mode on return. The `NavigationStack` is there so `.navigationTitle` and `.toolbar` keep working without the split view; verify the title and toolbar appear at build time.

#### `WebSurface.swift` changes

```swift
enum WebLoadState { case loading, loaded, failed }
static func makeWebView(page:, transparent: = false,
                        onLoadState: ((WebLoadState) -> Void)? = nil,
                        onMessage:) -> WKWebView
```

The coordinator reports `.loaded` in `didFinish`. It reports `.failed` in `didFailProvisionalNavigation` when the one fallback has already been used (the `guard` that exits early today), and in `didFail`. `WebSurfaceView` gets matching `onLoadState` and `onCreate: (WKWebView) -> Void` parameters, defaulting to no-ops, so `CanvasView` and the overlay are untouched.

#### `OfficeView`

(Built differently: no toolbar `Picker`. `office.ready` is always answered with `office.setMode` for `app.officeMode`. The loading state is a small spinner on `0x07060C` that fades over 0.35 s; the error says "The office couldn't load" with a Try again button.)

- State: `@State webView: WKWebView?`, `@State load: WebLoadState = .loading`.
- Message handler: `office.mode` → `OfficeMode(rawValue: body["mode"] as? String ?? "")`; if non-nil, set `app.officeMode`; otherwise ignore (Req 12.4). `office.ready` → send `office.setMode` with `app.officeMode`; the page ignores it when the mode is already equal. `office.agentSelected` handling is unchanged.
- Toolbar: `ToolbarItem { Picker("Camera", selection: modeBinding) { ForEach(OfficeMode.allCases) { Text($0.title).tag($0) } }.pickerStyle(.segmented) }`. `modeBinding.set` writes `app.officeMode` and calls `WebSurfaces.send(["type": "office.setMode", "mode": mode.rawValue], to: webView)` (Req 12.2). After a selection, `onCreate`'s web view is made first responder again so WASD keeps working.
- Overlay: `load == .loading` shows a purple `ProgressView` on `NavStyle.canvasBackground`; it fades out in 0.15 s after `.loaded` (Req 12.8). `load == .failed` shows an error state (SF Symbol, "The Office view could not load", a Retry button) and the toolbar stays enabled with the stored mode unchanged (Req 12.9).

#### `OfficeMode`

```swift
enum OfficeMode: String, CaseIterable, Identifiable {
    case explore, world
    var id: String { rawValue }
    var title: String { self == .explore ? "Explore" : "World" }   // as built, plus systemImage
}
```

#### Page headers (Req 11.6)

(Built differently: `PollyPage(item:)` in `PageScaffold.swift` gives each page an Anton title and an Urbanist subtitle from `NavItem.subtitle`, on the page's gradient.)

`PageHeader(title:subtitle:)` renders a rounded title and subtitle on `NavStyle.canvasBackground`. Each of the four Form-based pages wraps its `Form` as `VStack(spacing: 0) { PageHeader(...); Form { ... }.scrollContentBackground(.hidden) }.background(NavStyle.canvasBackground)`. Titles and subtitles: Companion ("Companion", "Your screen-aware helper"), Canvas ("Canvas", "Video workspace"), Mini Apps ("Mini Apps", "Small tools that run alongside Polly"), Agents & Harnesses ("Agents & Harnesses", "Backend status and installed agent CLIs"). Wording can change without touching the design.

## Data Models

### Web

```ts
type Vec2 = [number, number];
type PlayerState = { x: number; y: number; z: number; heading: number; vy: number; grounded: boolean; vx: number; vz: number };
type MoveInput  = { moveX: -1 | 0 | 1; moveZ: -1 | 0 | 1; run: boolean; jump: boolean };
type Rig        = { yaw: number; pitch: number; distance: number };
type Mode       = "explore" | "world";
type Availability = "loading" | "ready" | "failed";
type Playback   = { rate: number; paused: boolean };   // mutable ref shared with Character
```

Invariants the code maintains:

- `PlayerState.grounded === true` implies `vy === 0`.
- After every `stepPlayer`, if `grounded` then `isWalkable(x, z)` holds and `|y - height(x, z)| <= 0.1` after the final snap.
- `Rig.pitch` is in `[5°, 70°]` and `Rig.distance` in `[2.5, 12]` after every `dragRig` and `zoomRig`.
- `mode === "world"` whenever `availability === "failed"`.
- Held-key state is empty whenever `enabled` flips to false.

### Bridge messages

Existing convention: `{ type: string, ... }`.

| Direction | Message | Fields | When |
| --- | --- | --- | --- |
| web → native | `office.mode` | `mode: "explore" \| "world"` | Once per actual mode change (Req 8.4). |
| web → native | `office.ready` | none | Once after the page subscribes to the bridge (decision 7). |
| native → web | `office.setMode` | `mode: "explore" \| "world"` | User picks a mode in the toolbar; reply to `office.ready`. Invalid or missing `mode` is ignored (Req 8.6). |
| web → native | `office.agentSelected` | `agentId` | Existing, unchanged. |

### Native

```swift
enum OfficeMode: String, CaseIterable, Identifiable { case explore, world }
enum NavItem: String, CaseIterable, Identifiable { case office, companion, canvas, miniApps, agents }
enum WebLoadState { case loading, loaded, failed }
// AppState: var section: NavItem = .office; var officeMode: OfficeMode = .explore
```

Brand tokens: no brand value is added or changed, so `Brand.swift`, `base.css` and `brand.ts` stay as they are. `ModeToggle` reads `--polly-purple` and `--polly-white`. `NavStyle` reads `Brand.*`. No hex literal is added anywhere.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These tests apply to the pure web core (`movement`, `walkable`, `followCamera`, `input`, `mode`). It does not apply to the SwiftUI shell, the R3F components or the HUD; those use example tests and manual checks (see Testing Strategy).

Reflection: the per-direction criteria 2.1 to 2.4 and 3.1 collapse into one direction-and-speed property. 1.4, 4.8, 7.1, 7.5 and 7.7 are all facets of one walk invariant. 2.12, 3.6, 6.5, 6.6, 6.10 and 8.3 are all behaviours of `InputTracker`, so they share one model-based property. 5.3, 5.4 and 5.7 share one rig-clamp property. 3.2 to 3.3 and 4.4 to 4.5 share one `animationFor` property.

### Property 1: The player never leaves the Walkable_Area

For any sequence of up to 10,000 frames starting at the spawn point, where each frame has any combination of movement keys, run flag, jump press, camera yaw and a delta time in `[1/240, 0.5]`, every resulting position `(x, z)` satisfies `isWalkable(x, z)`, and every grounded state has `y` equal to `groundHeight(x, z)` within 0.1 m.

**Validates: Requirements 1.4, 4.8, 7.1, 7.4, 7.5, 7.7**

### Property 2: Movement follows the camera and has constant speed

For any camera yaw, any non-empty net key combination and any run flag, on open flat ground a step of duration `dt <= 0.1` moves the player by `dt * speed` (`WALK_SPEED` or `RUN_SPEED`) along the unit direction `f * moveZ + r * moveX` (normalised), where `f` is the camera's horizontal forward vector and `r` its right vector. With a zero net direction (including all-opposing keys), the player's `x` and `z` are unchanged.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.8, 2.9, 3.1, 3.4, 5.6**

### Property 3: Distance is independent of frame rate and clamped delta

For any yaw, key combination and run flag on open ground, covering one second of time with frames of 1/30 s, 1/60 s or 1/120 s gives total distances equal within 2 percent. For any `dt >= 0.1`, `stepPlayer` with `dt` produces the same result as with `dt = 0.1`.

**Validates: Requirements 2.10, 2.11**

### Property 4: Turning is fast and never overshoots

For any current heading, any non-zero movement direction and any `dt` in `(0, 0.1]`, one step turns the heading toward the direction's heading along the shortest arc by exactly `min(TURN_RATE * dt, remaining angle)`. The angle between heading and target never increases and never changes sign.

**Validates: Requirements 2.7**

### Property 5: The input tracker matches a reference model

For any sequence of `keyDown`, `keyUp`, `blur`, `reset` and enable/disable events over the Explore key codes, the tracker's `snapshot()` equals the reference model: `moveZ = (W or Up held) - (S or Down held)`, `moveX = (D or Right held) - (A or Left held)`, `run = Shift held`. After `blur()` or `reset()` the snapshot is all zero and no pending jump exists, and key-up events for keys pressed before the blur do not change it. While disabled, `keyDown` returns false for every code and the snapshot stays zero. While enabled, `keyDown` returns true exactly for the codes in the Explore key set (movement, arrows, Shift, Space).

**Validates: Requirements 2.6, 2.12, 3.6, 6.5, 6.6, 6.10, 8.3**

### Property 6: Animation follows motion state

For any movement state, `animationFor` returns: `idle`, rate 1, not paused when not moved and grounded; `walk` with rate `min(speed / 0.98, 2.5)` and not paused when moved and grounded (so walking gives `WALK_SPEED / 0.98` and running gives 2.5); and `paused = true` whenever the player is not grounded. Switching the run flag changes only the rate.

**Validates: Requirements 2.9, 3.2, 3.3, 4.4, 4.5**

### Property 7: A jump rises 0.8 m and lands exactly

For any frame time `dt` in `[1/120, 1/30]` on flat ground with `JUMP_ENABLED = true`, a jump pressed while grounded reaches a maximum height within `[0.75, 0.85]` m above take-off, and the first frame in which `y <= ground` with `vy <= 0` leaves `y = ground`, `vy = 0` and `grounded = true`.

**Validates: Requirements 4.1, 4.3**

### Property 8: Air control stays within 30 percent

For any take-off velocity and any sequence of in-air input, the horizontal velocity at every airborne frame differs from the take-off velocity by at most `0.3 * |takeoff|` (or `0.3 * WALK_SPEED` when the take-off speed is 0).

**Validates: Requirements 4.2**

### Property 9: Jump presses in the air are never queued

For any interleaving of Space presses and frames, with `takeJump()` consumed once per frame, the number of jumps performed equals the number of presses that arrived while the player was grounded at the time of that frame's consumption. No jump happens on the first grounded frame after landing because of an earlier press.

**Validates: Requirements 4.6**

### Property 10: Blocked steps slide or stop

For any synthetic world with a walkable half-plane (a straight shoreline at any angle), any grounded position inside it and any step: if the full step is not walkable and exactly one of the X-only and Z-only components is walkable, the result equals applying that component; if neither is, the position is unchanged; if the full step is walkable, the result equals the full step.

**Validates: Requirements 7.2, 7.3**

### Property 11: Steep ground cannot be climbed

For any synthetic world with a constant slope `s > 1.0` in a region and any grounded step with a non-zero distance into that region, the horizontal position does not enter the region while grounded. For `s <= 1.0` the same step is accepted.

**Validates: Requirements 7.6**

### Property 12: The tower footprint test matches the oriented rectangle

For any lot in `LOTS` and any tower-local point `(lx, lz)`, `insideTowerFootprint(lotPoint(lot, lx, lz), 0)` is true exactly when `|lx| <= w/2` and `|lz| <= d/2` (or `hypot(lx, lz) <= w/2` for round towers), ignoring a tolerance of 1e-6 at the boundary.

**Validates: Requirements 7.4**

### Property 13: The default follow pose is 5 m behind and 2.2 m above

For any player position and heading, `followPose(player, defaultRig(heading))` places the camera at horizontal distance 5 m behind the player (opposite the heading) and 2.2 m above the player's feet, with the focus 1.5 m above the feet, each within 1e-6.

**Validates: Requirements 5.1**

### Property 14: Camera damping converges and composes

For any current value, target and `dt1, dt2 > 0`, `damp(damp(c, t, dt1, tau), t, dt2, tau)` equals `damp(c, t, dt1 + dt2, tau)` within 1e-9. For any initial error of at most 1 m and any split of 0.5 s into frames of 1/240 s to 0.1 s, the remaining error is below 0.05 m.

**Validates: Requirements 5.2**

### Property 15: The rig stays inside its limits and keeps accepting input

For any sequence of drag and zoom inputs of any size, `pitch` stays in `[5°, 70°]` and `distance` in `[2.5, 12]` after every step, and `yaw` changes only on drag steps with non-zero `dx`. After the rig is saturated at a limit, an input in the opposite direction moves the value off the limit.

**Validates: Requirements 5.3, 5.4, 5.7**

### Property 16: The follow camera stays above ground and outside towers

For any camera position, after `clampCameraPosition` the height is at least `max(groundHeight(x, z), 0) + 1.0`, and no tower with `p.y <= baseY + height + 10` has the position inside its bounding circle plus the 0.5 m clearance.

**Validates: Requirements 5.5**

### Property 17: Mode changes send exactly one message and toggling is an involution

For any sequence of `set(mode)`, `toggle()`, valid `office.setMode` messages and availability changes, the number of `office.mode` messages sent equals the number of operations that changed the mode, each message carries the new mode, and operations that do not change it (same mode, or `explore` while failed) send none. Two consecutive `toggle()` calls from any state with availability `ready` restore the original mode.

**Validates: Requirements 6.1, 8.4**

### Property 18: Only well-formed setMode messages are accepted

For any JSON value `m` (objects, arrays, strings, numbers, null, objects with a missing or non-string `mode` or an unknown string), `parseSetMode(m)` returns `"explore"` or `"world"` exactly when `m` is an object whose `mode` is one of those two strings, and `null` otherwise. The store state and the number of sent messages are unchanged for `null` results.

**Validates: Requirements 8.5, 8.6**

## Error Handling

| Situation | Handling |
| --- | --- |
| Avatar or clip GLB fails to load | `ExploreBoundary` logs one `console.error`, availability becomes `failed`, mode becomes `world`, the toggle is hidden, `OrbitControls` stays mounted. The world keeps rendering (Req 1.5). |
| `findSpawn()` finds no candidate | Throws during `Explorer` mount. The boundary treats it like an asset failure. A unit test makes this a build-time failure instead. |
| Frame stall, tab resume | `dt` is clamped to 0.1 s in `stepPlayer`, and `Character` already clamps the mixer. |
| Window blur, `visibilitychange` | `InputTracker.blur()` clears held keys and the pending jump. |
| Key pressed in a text field | Handler returns before touching the tracker or the mode (Req 6.9). |
| `office.setMode` with bad payload | `parseSetMode` returns null; nothing changes, nothing is sent (Req 8.6). |
| `office.mode` with bad payload (native side) | `OfficeMode(rawValue:)` returns nil; `AppState` is unchanged (Req 12.4). |
| Dev server not running | Existing fallback to the bundle in `WebSurfaces.Coordinator`. |
| Bundle load fails after fallback | Coordinator reports `.failed`; `OfficeView` shows the error state with Retry (Req 12.9). Mode in `AppState` is untouched. |
| Page loads before React subscribes | The page sends `office.ready` after subscribing and native replies with the stored mode. |
| Plain browser, no native bridge | `bridge.send` only logs. Keyboard and the HUD still work (Req 8.7). |
| Player stands where the ground becomes lower by more than 0.1 m | The player becomes airborne and falls (Req 4.8). |

## Testing Strategy

### Approach

- **Web core: property-based plus example tests.** There is no test runner in `web/` today. Add `vitest` and `fast-check` as `devDependencies`, a `"test": "vitest --run"` script, and a root `make web-test` target. Pick a Vitest release that supports the Vite version in use (Vite 8) when installing. The tests run in Node with no DOM; the core modules were designed for that (`isWalkable`, `stepPlayer`, `InputTracker` and `createModeStore` take their dependencies as arguments). `world/island.ts` and `world/city.ts` import `three` for `Vector3` and geometry classes, which work in Node, and `getTerrain()` is lazy, so the tests do not build the terrain mesh.
- **Libraries.** `fast-check` for properties. Do not write a generator framework by hand.
- **Configuration.** Each property is one `fc.assert(fc.property(...), { numRuns: 100 })` or more. Property 1 uses sequences of up to 10,000 frames; it runs 100 sequences with a biased size, plus one maximum-length sequence, and may take tens of seconds. Every test has a comment in the form `// Feature: character-explore-and-ui-revamp, Property N: <property text>`.
- **Synthetic worlds.** Properties 2, 3, 7, 8, 9, 10 and 11 call `stepPlayer(..., world)` with small `World` objects (flat ground, a half-plane shoreline, a constant slope). Property 1 uses `realWorld`.
- **Example tests (Vitest).** Spawn: walkable, 2 to 10 m from the HQ rectangle, height within `PLAZA_HEIGHT ± 0.5`, heading within 5 degrees of the HQ centre (Req 1.1 to 1.3). Initial mode is `explore` (Req 6.7). `JUMP_ENABLED = false` gives no vertical motion (Req 4.7). `attachWindowKeys` registers and removes `keydown`, `keyup` and `blur`, and a key after detach changes nothing and sends nothing (Req 8.1, 8.2). `C` is ignored when the target is an input, textarea, select or contentEditable element (Req 6.9). `setAvailability("failed")` forces `world` (Req 1.5). Contrast ratios for every foreground and background pair in `NavStyle` and the HUD are computed from the brand hex values and checked against 4.5:1 (text) and 3:1 (glyphs) (Req 11.4, 13.5).
- **Static checks (shell script, run in CI or by hand).** The five brand hex values appear only in `Brand.swift`, `base.css` and `brand.ts`, and the three files agree (Req 11.1, 13.4). No `#rrggbb`, `rgb(` or `hsl(` in the new files (Req 13.1). `git diff` shows no change under `web/src/office/world/`, none in `Crowd.tsx`, and none in `apps/macos/project.yml` (Req 9.1 to 9.3, 11.8). `pnpm typecheck` and `make web-build` pass (Req 8.9).
- **Native.** The SwiftUI shell is UI, so property tests do not apply. The project has no Swift test target, and adding one means editing `project.yml`, which is out of scope here. Verification is `make build` plus a manual pass: all five sections at 900 x 600 in Light and Dark; hover, selection spring, Reduce Motion on and off; Up/Down/Return/Space inside the rail; VoiceOver labels and the selected trait; Cmd-1 to Cmd-5 with the web view focused, and a repeat of the current section; toolbar picker both ways and `C` in the page updating the picker; leaving and returning to Office keeps the mode; loading and error states (block the bundle to force the error). If a Swift test target is added later, the first tests would cover `NavItem.allCases` order, `shortcutIndex`, `AppState.select` on the current item, and `OfficeMode(rawValue:)` with bad input.
- **Manual in the app.** Walk, run and jump on the plaza; walk into the sea and along the shore; walk into the HQ wall and along it; drag, scroll and `C`; frame rate with the whole island visible (Req 9.6); the camera flight on `C`, including pressing `C` twice quickly (Req 6.3, 6.4); the `polly:focus-characters` event from the browser console; the page in a plain browser at `localhost:5173`.

### Why these choices

Movement and camera maths take numbers in and give numbers out, with many edge cases (angles, sub-steps, slopes, shorelines) that random inputs cover better than a handful of examples. The input tracker is a small state machine, so a model-based property catches stuck keys. The native shell and the R3F components are rendering and wiring code, where snapshot or manual checks are the right tool.

## Changed from plan (synced 2026-12-01, from code at c85d54e)
- Speeds 1.4 / 4.0 m/s, instant -> 3.3 / 7.8 m/s with acceleration 15 and deceleration 18 m/s². `web/src/office/explore/constants.ts`.
- Run as the `walk` clip at 2.5x -> real clips: `brisk` for the walk, `sprint` for the run, chosen by `locomotionFor`. `web/src/office/explore/movement.ts`, `web/public/models/characters/anims/`.
- Turn rate 540 °/s -> 12 rad/s slow, 7 rad/s at a run. `web/src/office/explore/constants.ts`.
- Jump 0.8 m under 18 m/s², 30% air control, walk clip paused -> 0.85 m under 20 m/s², 35% air control, a procedural jump pose and landing squat. `web/src/office/explore/constants.ts`, `web/src/office/characters/Character.tsx`.
- Ground snap 0.1 m -> steps up to 0.32 m, drops up to 0.34 m. `web/src/office/explore/constants.ts`.
- Spawn 2 to 10 m out, facing the HQ -> 8 to 14 m out from the front edge, facing away, spread over a ring. `web/src/office/explore/walkable.ts`.
- Follow camera 5 m / 2.2 m, drag to orbit, scroll to zoom -> 4.4 m at 11°, mouse look by hovering, pitch -25° to 72°, no zoom, ray-cast wall clearance. `web/src/office/explore/constants.ts`, `web/src/office/explore/input.ts`, `web/src/office/explore/followCamera.ts`.
- Mode switch: 0.6 s flight in, no flight out -> flights of 1.0 to 2.0 s both ways, out to 85 m at 42°. `C` or `V` switches. `web/src/office/explore/constants.ts`, `web/src/office/explore/input.ts`.
- `ModeToggle.tsx` and `explore.css` -> `ViewToggle` in the HUD dock. `web/src/office/explore/Hud.tsx`, `web/src/office/explore/hud.css`.
- `Character` prop `playback` -> `motion`. `web/src/office/characters/Character.tsx`.
- `office.ready` carries a mode -> it carries none; native always replies with `office.setMode`. `web/src/office/explore/mode.ts`, `apps/macos/Polly/Features/Office/OfficeView.swift`.
- Nav rail with `NavStyle` -> no rail and no tabs; the Go menu holds Command-1 to Command-5 in the order Office, Agents, Companion, Canvas, Mini Apps. `apps/macos/Polly/App/RootView.swift`, `apps/macos/Polly/App/Navigation/NavItem.swift`, `apps/macos/Polly/App/PollyApp.swift`.
- Only one section view exists at a time -> `OfficeView` stays alive under the other pages. `apps/macos/Polly/App/RootView.swift`.
- `PageHeader` with rounded system type -> `PollyPage` with Anton and Urbanist. `apps/macos/Polly/App/Navigation/PageScaffold.swift`.
- Accents pink, yellow, blue -> `NavItem.accent` purple, blue, lime, yellow, blue. `apps/macos/Polly/App/Navigation/NavItem.swift`.
- Toolbar mode picker -> none; the toolbar holds the wordmark and the status chip. `apps/macos/Polly/App/RootView.swift`.
- `OfficeMode.world` title "World view" -> "World". `apps/macos/Polly/Features/Office/OfficeMode.swift`.
- Loading state on brand tokens, error with Retry -> spinner on `0x07060C`, "The office couldn't load" with Try again. `apps/macos/Polly/Features/Office/OfficeView.swift`.
- Minimum window 900 x 600 -> 960 x 620. `apps/macos/Polly/App/PollyApp.swift`.
- `scripts/check-brand.sh`, `make check` and `make web-test` -> not built (no such script or targets). `Makefile`.
