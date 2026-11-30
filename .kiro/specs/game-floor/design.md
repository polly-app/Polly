# Design Document: game-floor

## Overview

Table tennis at the existing table in the HQ game room. The office Durable Object owns who stands at the table. When both ends are taken, it starts a `GameRoom` Durable Object for the match. Players, spectators and a phone paddle talk to the `GameRoom` directly. The ball runs on the server at 60 Hz, using physics from the shared module that the client also runs to predict.

```
 OfficeRoom DO  --- table ends, match start --->  GameRoom DO (one per match)
      ^                                              ^   ^        ^
      | presence socket                 players (30 Hz in, 30 Hz out)
      |                                              |   spectators (10 Hz out)
 Mac / browser client  ------------------------------+   phone paddle (30 Hz in)
      |
 web/src/shared/net/games/tableTennis  (same physics on both sides)
```

## Confirmed (task 1)

Checked on 2026-11-17, game side only. The office Durable Object items wait for `multiplayer-presence`.

**The table.** `FURNITURE_SIZE.gameTable` in `interior/furniture.ts` is 2.74 x 1.525 m, `h` 0.9125 m (net top: 0.76 m top + 0.1525 m net). `specialLayout.ts` places it at HQ-local (`GAME_X` = 10.1, 0), rot 0, in the `gameRoom` cell (rect x 6.9 to 13.3, z -5 to 5, approach door at (7.9, 0)) on the Amenity floor, level 26. `hq-game-room-furniture` is done and kept the table there (sofa at z -3.6, two armchairs at z 3.55, plants by the glass).

**The table frame** (all game code). Origin on the floor under the table centre, +y up, x along the length, z across. Seat 0 stands at the -x end (the door end), seat 1 at the +x end. The net is x = 0.

- Table frame to HQ-local: x + 10.1, same y and z. HQ-local to world: `localToWorld` (`interior/hqFrame.ts`), y + `floorY(26, HQ.baseY)`.
- Today that is: table centre at world (3.463, 116.964, -9.488); seat 0 end line centre (2.993, -8.201), seat 1 (3.933, -10.775). The table's +x is world (0.343, -0.939), its +z is world (0.939, 0.343) (HQ `ry` 1.2208). Compute these with `localToWorld`; do not hard-code them, the city layout can move the HQ.
- Run-off: 1.83 m from each end line to the room's end walls, so the paddle boxes (to 0.7 m behind) and an avatar standing about 0.6 m behind the end line fit. The boxes reach 1.0 m either side of the centre line; the seating starts 3.5 m out.

**Paddle boxes** (table frame, `paddleMap.ts`). Seat 0: x -2.07 to -1.57, y 0.8 to 1.5, z -1 to 1. Seat 1 mirrored on x. Mouse and phone paddles rest 0.35 m behind the end line (x -1.72 / 1.72) and lunge up to 0.15 m forward with swing speed.

**Player and camera.** `playerControl` in `explore/Explorer.tsx` has `locked` (keyboard and mouse look off), `place { x, z, yaw, cam? }` and `glide`, world coordinates, consumed next frame. That is what the view needs.

**Physics constants.** Drag `k` = rho Cd A / 2m = 1.2 x 0.5 x 1.257e-3 / (2 x 2.7e-3) = 0.14 /m (terminal speed 8.4 m/s). Table restitution 0.88 (a ball dropped from 30.5 cm bounces back about 23 cm, sqrt(23 / 30.5) = 0.87). Net 0.1525 m high, 0.1525 m past each side line. Ball 40 mm. All in `tableTennis/constants.ts`.

**Determinism across engines.** The Mac client runs JavaScriptCore (WKWebView), the Worker runs V8. `+ - * /` and `Math.sqrt` are correctly rounded in both; `sin`, `cos`, `atan2`, `hypot` are not guaranteed to match to the last bit. So `step`, `applyHit` and `checkClaim` use only the first set. Trig is only in input mapping (`paddleMap.ts`), where the server's result is the one that counts.

**DeviceOrientation and DeviceMotion.**

- Both are secure-context only (HTTPS). The W3C draft (2025) makes that the rule for every browser.
- iOS Safari (13+): `DeviceOrientationEvent.requestPermission()` and `DeviceMotionEvent.requestPermission()` return a promise of `"granted"` or `"denied"`. They must be called from a tap handler, which is why the page has a "Tap to connect" button. A denial sticks until the page is reloaded (or the site's settings are reset).
- Android Chrome: no `requestPermission`; events fire once listened for, over HTTPS. This is from the docs and memory, not a device: check in task 7.5.
- Angles: `alpha`, `beta`, `gamma` in degrees, intrinsic Z-X'-Y'', from the device frame (x right, y to the top of the screen, z out of the screen) to the earth frame (x east, y north, z up). `deviceEulerToQuat` does this; tests check beta 90 = upright phone. `alpha`'s zero is arbitrary (relative) on both platforms. That is fine: only the turn relative to the calibration pose is used (`phoneTurn`).
- `rotationRate` is in degrees per second (MDN). Only its size is used, for swing speed, so the axis naming does not matter. It can be null on hardware without a gyroscope: send `[0, 0, 0]`.
- Gyro yaw drifts over minutes, so the phone page's "recalibrate" button stays.

**Confirmed later (tasks 3 and 7).** PartyServer routes a second class by its binding: binding `Game` (class `GameRoom`) is party `game`, URL `/parties/game/<match>`; `onBeforeConnect` gets `lobby.className` to tell offices from matches. The QR library is `uqr` 0.1.2 (no dependencies, `renderSVG`, works offline in the page).

**Still to confirm:** the phone over HTTPS (task 7.5): a `cloudflared` quick tunnel to `wrangler dev`, or a preview deploy of the Worker; and the free-plan request counting for WebSocket messages (budget below).

## As built (tasks 3 to 8)

What changed from the plan below, and why.

- **Kit.** `GameDef` also has `summary(s)` (winner and score, for the room's `over`) and an optional `phoneInput(seat, x)` (the server maps a phone message to that seat's input), so `gameRoom.ts` never names table tennis. The server imports the kit as `@polly/games` (a second tsconfig path and vitest alias next to `@polly/net`).
- **Table messages** live in `shared/net/table.ts` (exported from `shared/net/index.ts`), not in `protocol.ts`, so the presence protocol stays as it was: `table-take { end }`, `table-leave`; `table { ends, match: { name, game, spectate } | null }` to everyone; `match { name, game, seat, token }` to each player. The office hooks into them in marked `game-floor` blocks: table messages are parsed before presence ones, `welcome` tells a newcomer about the table, a person leaving frees their end (before a match), `/internal/ended` clears the table. The table survives hibernation in storage. **A returning player** (same id after a reload, via the resume token) gets their `match` ticket again; without it a reload lost the match.
- **Taking an end** is checked against the person's last presence state: on `hq:26` and within 2 m of that end's standing spot (`tt.standPoint`, 0.75 m behind the end line). The table's world placement is plain numbers in `games/tableTennis/place.ts` (the Worker cannot import the HQ layout); a web test checks them against `specialLayout`, the HQ lot and `floorY`.
- **Match socket messages** (`table.ts`): client to room `input { seq, pose }`, `pin { seq, q, rate }` (phone), `hit { c }`, `ping { c, rtt }`, `leave`, `rematch`, `pair-req`; room to client `welcome`, `snap { tick, st, s }`, `ev { tick, e, score? }`, `hit-refused`, `pong`, `paddle` (phone relay), `pair { code, ttl }`, `phones`, `away`, `over { winner, score, reason }`, `rematch { votes, until }`, `restart`, `closed`. Close codes 4020 to 4023.
- **Points and the HUD score.** The room holds `point` and `over` events for the grace, and the HUD score comes from those (`ev.score`), not from snapshots, so a point a late claim undoes is never shown. An accepted claim drops held points from after its tick.
- **Leaving.** `leave` (or Esc, then Leave) forfeits at once. A player away (socket closed) pauses the loop and gets `FORFEIT_MS` (10 s) to come back. After a forfeit the room closes in 4 s; after a won match it offers a rematch for 30 s; it shuts down at once when nobody is left. Shutdown reports to the office, closes every socket, deletes its storage and clears every timer.
- **Pairing code**: the match name, a dash, 10 lowercase letters or digits. The QR link uses the client's server address (`serverUrl()`), so in a dev build it points at localhost, which a phone cannot reach: use the deployed Worker or a tunnel.
- **Phone**: the page sends its turn **relative to its own calibration** (`conj(q0) * q`), so the server keeps no calibration state and maps it with identity as the reference. Dark mode on the phone follows `prefers-color-scheme` (the page has no app theme). Wake Lock where it exists.
- **Camera.** The follow camera looks at the player's head, so at the end the body hid the table. `playerControl.view { dist, pitch, ahead }` (a small hook in `explore/Explorer.tsx`) eases the camera up and back and looks 1.3 m past the player while they hold an end. Walking is locked (`playerControl.locked`), the mouse is released for the paddle, and the body glides sideways to stay behind the paddle.
- **Client files** are `office/games/`: `tableStore.ts`, `matchClient.ts` (socket, the HUD view store, per-frame netcode), `predict.ts` (pure), `mouseInput.ts`, `GameLayer.tsx` (E prompt, player hold, ball, paddles, shadow blob), `GameHud.tsx` (score, serve dot, ping, phone QR card, leave confirm, end screen) with `games.css`. The office socket gained two small hooks in `multiplayer/session.ts`: `extraHandlers` (messages presence does not know) and `sendExtra`.
- **Opponent paddle** is drawn 60 ms behind from a per-tick buffer of snapshot poses; spectators draw the ball and both paddles 130 ms behind (10 Hz snapshots). A paddle whose player is away is hidden.
- **Test-only speed.** `/internal/start` takes `speed` (game time runs that many times faster, capped at 20) so the pool-workers bot match to 11 runs in about 8 s. The start request is internal (only the office sends it), so a client cannot set it.

### Verified

- `cd web && pnpm typecheck && pnpm test` (707 tests) and `pnpm build`; `cd server && pnpm typecheck && pnpm test` (30 tests, including table, tokens, snapshot rates, inputs, hit accept and refuse, scoring to 11 and rematch, forfeit and shutdown, away and back, pairing once and expiry, phone relay, and a two-bot match to 11 through real claims).
- By hand against `wrangler dev` (port 8789) with the Vite dev server: two browser tabs took the ends with E and a match started; two Node bots over the real sockets played a whole match to 11 (9–11) with no refused claims while a browser tab watched as a spectator; a browser player against a bot saw the ball, the shadow, the opponent's paddle, the score, the serve dot and ping, the end screen and Leave (table freed, walking and camera back); Halloween theme; the QR card and the phone page's redeem (single use) and its "motion turned down" path.
- **Not verified:** a real phone (needs the deployed HTTPS Worker or a tunnel), two separate machines at about 50 ms ping, the browser player's own hits end to end (the browser pane was hidden, so the page ran as a background tab with throttled frames; the hit path is covered by `predict.test.ts`, which checks the client's claim against the server's `checkClaim`), and the perf benchmark on the game floor.

## Game kit (`web/src/shared/net/games/kit.ts`)

Pure TypeScript, as the rest of `shared/net`: it compiles with `lib: ES2022` and no DOM or Workers types. A game is one object:

```ts
type GameDef<State, Input, Claim, Event> = {
  id: string;                       // "table-tennis"
  seats: number;                    // 2
  tickHz: number;                   // 60
  sendHz: { players: number; spectators: number };   // 30, 10
  historyTicks: number;             // ticks of StateHistory the room keeps for claims
  init(seed: number): State;
  // inputs[seat]: the input that arrived since the last tick, or null (the game keeps the last one)
  step(s: State, inputs: readonly (Input | null)[]): { s: State; events: Event[] };
  checkClaim(history: StateHistory<State, Input>, seat: number, c: Claim, ctx?: { slackMs?: number }):
    | { ok: true; tick: number; s: State; events: Event[] }
    | { ok: false; why: string };
  encode(s: State): unknown;        // compact JSON for the wire
  decode(x: unknown): State | null;
  validInput(x: unknown): Input | null;
  validClaim(x: unknown): Claim | null;
  isOver(s: State): boolean;        // true once decided and past the last point's pause
};
```

`registry.ts` maps id to `GameDef` (`gameById` returns null for unknown ids, `__proto__` included). The server `GameRoom` only knows this interface. A second game is a new folder plus one registry line.

`StateHistory<S, I>` is a ring of the last `historyTicks` states by tick, each with the inputs that took it to the next tick. Pushing an earlier tick rewinds. `replay(def, history, tick, s)` puts `s` at `tick` and re-steps to the newest tick with the recorded inputs, rewriting the history and returning the new state and the replay's events. The room uses it after an accepted claim; a client can use it to roll back.

The room's loop, per tick: `history.setInputs(t, inputs)`, `step`, `history.push(t + 1, s)`. A claim: `checkClaim`, and if accepted `replay(def, history, r.tick, r.s)`, then send `r.events` and the replay's events.

## Table tennis (`web/src/shared/net/games/tableTennis/`)

| File | Contents |
| --- | --- |
| `constants.ts` | Table 2.74 x 1.525 m, top 0.76 m, net 0.1525 m (and its overhang); ball radius 0.02 m; gravity 9.81; drag `k` 0.14 /m; table restitution 0.88; paddle radius 0.08, top speed 12 m/s; reach tolerance 0.12 m; claim window 250 ms, 2 ticks ahead; hold 1 s, pause after a point 1.2 s |
| `types.ts` | `TTState` (tick, seed, phase, ball, two paddles with the tick of their last input, rules), `PaddlePose`, `HitClaim`, `TTEvent`, `PointReason` |
| `physics.ts` | Fixed step `1/60` s. Ball: quadratic drag, gravity, bounce on the table top (restitution, friction, comes to rest), net (stopped, or clips the top and rolls over), floor. Swept per step: up to 4 contacts in a step, earliest first, so a fast ball cannot pass through the table or the net. Out once the centre drops below the table top, or 6 m / 5 m from the centre. `sweptPaddle` finds a paddle contact along a step (paddle motion included) for the client |
| `rules.ts` | Pure reducer: `onHit`, `onBounce`, `onNet`, `onOut` return the rules and an outcome (point with a reason, or let). Score to 11 win by 2; serve changes every 2 points and every point from 10-10; serve must bounce on each side; net let on a serve; one bounce on the receiver's side before the return; double bounce, own side, out, double hit lose the point; a missed toss loses the serve |
| `match.ts` | `init` and `step`: phases hold (ball held in front of the server's paddle) -> toss (seeded toss speed) -> rally -> dead (1.2 s) -> hold or over. Inputs are clamped into the seat's box |
| `hit.ts` | `reflect` (paddle-frame reflection with loss plus paddle velocity), aim help, `applyHit`, `checkClaim` |
| `paddleMap.ts` | Boxes, `clampPose`, mouse to pose, `VelocityTracker` (3 samples), `deviceEulerToQuat`, `phoneTurn`, phone to pose. The server uses the phone half |
| `guards.ts` | `validPose`, `validClaim`, `validPhoneInput`: clamped copies or null |
| `codec.ts`, `index.ts` | Wire encoding (arrays, millimetre rounding, under 260 bytes) and the `GameDef` |

No randomness inside a step. The seed picks the first server and each toss's speed (`seeded(seed, n)`, integer hashing).

**Aim help.** A shot that already lands right (a rally shot on the far half; a serve on the server's half, then the far half) is left alone. A forward shot that would miss is pulled to the nearest arc that lands, keeping the side and depth it was heading for (clamped onto the table) and its speed where it can: the vertical speed is found by bisection through the real step (drag and gravity leave the horizontal heading alone), trying a few speeds, and for a serve a few depths. `AIM_HELP` (default 1) blends toward that arc; values below 1 rarely land, since a blend of a missing velocity and a landing one is not itself a landing arc. About 0.1 ms per hit. A swing away from the opponent gets no help.

Spin is left out of v1. The paddle angle sets direction. Spin can come later inside `hit.ts` and `physics.ts` only.

### Paddle

A paddle is a disc (radius 0.08 m) with a pose: position and facing normal. Its space is a box at the player's end: about 1.0 m either side of the centre line, 0.8 to 1.5 m high, and 0.2 to 0.7 m behind the end line.

- **Mouse.** Cursor x and y map to lateral and height in that box. Movement speed gives paddle velocity (smoothed over 3 samples). Paddle face tilts with horizontal motion, so a sideways swipe angles the ball. A swipe also pushes forward (0.8 x its speed) and lunges the paddle toward the net (up to 0.15 m), so moving faster hits harder and a swipe can meet a tossed ball; without the lunge a fixed-depth paddle never crosses a ball falling in front of it.
- **Phone.** After calibration, the phone's rotation relative to the calibrated pose maps to paddle yaw and pitch (the face). Turning left and right also moves the paddle sideways. Swing speed comes from `DeviceMotion` `rotationRate` (size x 0.45 m arm), along the face, with the same lunge. The same `paddleMap.ts` runs on the server.
- **Serve.** The server holds the ball 0.1 m ahead of the paddles' rest depth, at their paddle's height + 0.12 m and side, for 1 s, then tosses it up (2.3 to 2.8 m/s). Only the server may strike it; if it falls out, the receiver scores.

## Server

### Office object changes (`server/src/officeRoom.ts`)

New shared messages: `table-take { end }`, `table-leave`, broadcast `table { ends, match? }`.

- A person may take an end only when in the game room space and near that end (checked against their last state, a 2 m radius).
- When both ends are taken and no match runs: make a match name (random), tell `GameRoom` `idFromName(name)` to start (`/internal/start { game, seats: [id, id], tokens, seed }`), then send each player `match { name, seat, token }`.
- Spectators in the game room get `table { match: { name, spectate } }`, where `spectate` is a read-only ticket.
- When `GameRoom` reports the end (`/internal/ended`), clear the ends.

### GameRoom (`server/src/gameRoom.ts`)

A PartyServer `Server`, hibernation on when no match is running.

- **Join.** `/parties/game/<name>?t=<token>`. A seat token makes a player, a phone token makes that seat's phone, a spectate ticket makes a spectator. Anything else is refused.
- **Loop.** While both players are connected and the match is live, a 60 Hz loop steps the game. Each step uses the latest input per seat. The loop stops when the match ends or both players are gone; then the object can hibernate.
- **Sends.** Players get `snap { tick, state }` at 30 Hz. Spectators get it at 10 Hz. Events (`hit`, `bounce`, `point`, `serve`) are sent at once, not on the next send.
- **Inputs.** `input { seq, pose }` from a player, or `input { seq, q, rate }` from a phone, turned into a pose with `paddleMap.ts`. Rate limited to 40 per second per socket. A seat with a live phone ignores its Mac input.
- **Phone relay.** A phone's input is also forwarded at once to its player's Mac, so that client can draw its own paddle with one hop of delay, not two.
- **Claims (hits).** `hit { tick, pose, vel }`. Passed to `checkClaim` (below). Accepted: rewind to that tick, apply, re-simulate to now (deterministic), send `hit` to all. Refused: send `hit-refused { why }` to the hitter only.
- **Point grace.** When the ball passes a player with no hit, the point waits a grace time (150 ms plus half that player's ping, at most 250 ms), so a late but fair claim can still land.
- **Ping.** `ping`/`pong` each second gives each side its ping for the HUD.
- **End.** On 11 won by 2, or a forfeit (a player gone for 10 s or leaving), send `over { winner, score }`, report to the office object, offer rematch for 30 s, then shut down.

### Hit check (`hit.ts` `checkClaim`)

A claim is accepted only if all hold:

1. Its tick is no older than 250 ms (15 ticks) and no more than 2 ticks ahead. A claim from ahead is applied at the newest tick held.
2. At that tick the ball is live, and either it is the toss and the hitter is the server, or it is a rally, it is not the hitter's turn already (they were not the last to hit), the ball is on the hitter's half or past their end, and moving toward them.
3. The ball at that tick is within paddle radius + ball radius + 0.12 m of the claimed paddle centre.
4. The claimed paddle centre is inside the seat's box (grown by 0.12 m), and within 12 m/s x (time since the seat's last input + 2/30 s) + 0.12 m of that input's position (no teleporting paddle).
5. The claimed velocity is at most 12 m/s.

For a phone seat, `ctx.slackMs` (the phone's measured one-way delay) widens rule 1. `historyTicks` (34) covers 250 ms plus 250 ms of slack.

Accepted: `{ ok, tick, s, events }`, where `s` is the state at `tick` with the hit applied (`applyHit`) and `events` is `hit` (and a `point` when the hit itself loses it). The room replays from there.

**Point grace in the pure code.** A point puts the match in `dead` for 1.2 s, longer than the grace (at most 250 ms), and `isOver` turns true only after that pause. So a late claim that is accepted rewinds past the point and the replay undoes it. The room delays sending `point` (and `over`) by the grace so clients never see a point that is then undone.

### Pairing (`server/src/pairing.ts`)

- A player sends `pair-req`. `GameRoom` makes a pairing code: the match name plus 10 random characters. It is kept 2 minutes, single use.
- The player's client shows a QR of `https://<worker>.workers.dev/paddle/<code>`.
- The Worker route `/paddle/<code>` redirects to `/paddle.html?c=<code>` (the page is built with `base: "./"`).
- The phone posts the code to `/api/paddle/redeem`. The Worker forwards it to the right `GameRoom` (the match name is in the code), which burns it and returns a phone token. The phone then connects.

## Web client (`web/src/office/games/`)

| File | Job |
| --- | --- |
| `tableStore.ts` | Table ends and match info from the presence socket |
| `TableSpot.tsx` | "Press E to play" prompt near an empty end; take and leave |
| `matchClient.ts` | `GameRoom` socket, clock offset, ping, snapshots, events |
| `predict.ts` (pure) | Ball prediction and correction |
| `GameLayer.tsx` | Mounts the active game's view on the game room floor |
| `tableTennis/TableTennisView.tsx` | Ball, two paddles, avatar placement, camera lock |
| `tableTennis/Paddle.tsx`, `Ball.tsx` | Small models, colors from `brand.ts` |
| `tableTennis/mouseInput.ts` | Pointer to paddle box, velocity, 30 Hz send on change |
| `tableTennis/Hud.tsx` | Score, server, ping, end screen, rematch, QR button |
| `tableTennis/PairQr.tsx` | QR for the pairing link, countdown, "phone connected" |

### Netcode on the client

- **Own paddle.** Drawn from local input every frame. With a phone, drawn from the relayed phone input as it arrives.
- **Opponent paddle.** An interpolation buffer of about 60 ms, reusing the logic of `multiplayer/interp.ts`.
- **Ball.** From the last server snapshot, `predict.ts` runs the shared `step` forward to the estimated server tick now. A new snapshot sets a correction: errors under 15 cm blend out over 100 ms; bigger ones snap. Accepted hit events replace the prediction at once.
- **Hit detection.** The client checks contact in its own prediction, with its own paddle. On contact it shows the hit at once (optimistic), sends `hit`, and continues from the hit. A `hit-refused` rolls back to the server's path.

### Player and camera

On taking an end, the avatar is placed at that end facing the table (`playerControl.place`), walking is locked (`playerControl.locked`), and the camera moves behind and above that end. The avatar slides sideways to follow the paddle's lateral position. Esc asks to leave; leaving frees walking and the camera.

### Phone page (`web/paddle.html`, `web/src/paddle/`)

A new Vite entry (add to `vite.config.ts` `rollupOptions.input`). It runs only in a phone browser, not in the Mac app, so it has no native view.

1. Reads `c` from the URL, redeems it, connects.
2. "Tap to connect" button: calls `DeviceOrientationEvent.requestPermission()` and `DeviceMotionEvent.requestPermission()` where they exist (iOS), then starts listening.
3. Calibrate: "hold it like a paddle, tap". Stores the reference rotation.
4. Sends `{ q, rate }` at up to 30 Hz, only when the change is past a small threshold.
5. Shows connected state, the score and a big "recalibrate" button. Keeps the screen awake with the Wake Lock API where it exists.
6. Styled with `base.css` tokens and the app's fonts. Works in light and dark.

## Budget (free Workers plan)

Assumes 20 incoming WebSocket messages count as 1 request; task 1 confirms.

| Source | Incoming msgs/s |
| --- | --- |
| Player 1 paddle (mouse, while moving) | up to 30 |
| Player 2 paddle (phone) | up to 30 |
| Hits, pings, phone and Mac | about 4 |
| Spectators | 0 (they only receive) |
| Total | about 64, so about 3.2 requests/s |

A 10-minute match is about 1,900 requests. Duration: one object awake about 10 minutes at 128 MB is about 77 GB-s. Both are small next to the daily free limits. Nothing is sent and no loop runs when no match is live.

## Themes and performance

- Paddles, ball, HUD and QR card use `brand.ts` and `var(--polly-*)` only.
- The ball has a small shadow blob on the table, not a real-time shadow, so the floor's shadow cost does not change.
- The view mounts only on the game room floor and only while a match is live or someone stands at the table.

## Security

- Seat, phone and spectate tokens are random and per match. A pairing code is short-lived and single use.
- The server validates every input and claim with the shared guards and caps their rate.
- The server owns the score. A client can only claim a hit, never a point.

## Testing

| What | Tool |
| --- | --- |
| Physics: drag, table bounce, net, out, swept contact, determinism | vitest + fast-check |
| Rules: to 11, win by 2, serve rotation, 10-10, let, double bounce | vitest + fast-check |
| Match flow: hold, toss, missed serve, pause, serve rotation, input clamping, determinism | vitest + fast-check |
| Aim help: fair rally swings and serves land | vitest + fast-check |
| `checkClaim`: each rule accepts and refuses; rewind and replay | vitest |
| Codec and guards: round trip, size, junk never throws | vitest + fast-check |
| A full match between two scripted bots claiming hits through `checkClaim` (pure, no server) | vitest |
| `predict.ts`: blend vs snap, rollback on refuse | vitest |
| `paddleMap.ts`: mouse and phone mapping, calibration | vitest |
| `GameRoom`: start, tokens, loop rates, accepted and refused hits, grace, forfeit, rematch, pairing expiry and single use, idle shutdown | pool-workers |
| A full simulated match between two scripted bots, server only | pool-workers |

No test needs an account, a phone or network.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- The whole table tennis game was built (`9f83b80`) and then removed (`f82ea3e`). Nothing of it is in the code now: no `web/src/shared/net/games/tableTennis/`, `kit.ts`, `registry.ts`, `vec.ts` or `shared/net/table.ts`.
- The `GameRoom` Durable Object per match -> gone. `server/wrangler.jsonc` keeps migration `v2` (adds `GameRoom`) and adds `v3` with `deleted_classes: ["GameRoom"]`. The Worker routes `/parties/game/<match>`, `/paddle/<code>` and `/api/paddle/redeem` are gone from `server/src/index.ts`.
- The office table messages (`table-take`, `table-leave`, `table`, `match`) -> gone from `server/src/officeRoom.ts` and `web/src/shared/net/`.
- The client game layer (`tableStore.ts`, `matchClient.ts`, `predict.ts`, `mouseInput.ts`, the table tennis `GameLayer.tsx` and `GameHud.tsx`) -> gone. `web/src/office/games/` now holds the Game Room client of game-room-play.
- The phone paddle page (`web/paddle.html`, `web/src/paddle/`) and its `paddle` Vite entry -> gone. The phone page is now the pad (`web/pad.html`, `web/src/pad/`) of game-room-server. `uqr` came back for the pad's QR (`web/package.json`).
- The real-time game kit was replaced by turn-based rules in `web/src/shared/net/games/` (chess, darts, bowling, draw & guess), hosted inside the office room by `server/src/games.ts` (game-room-server).
- The table on the Game Room floor is now a downloaded model (`pingPong`, file `table_tennis`) for looks only, in the `sports` zone (`web/src/office/interior/specialLayout.ts`, `web/src/office/interior/modelKit.ts`). No game is played at it.
