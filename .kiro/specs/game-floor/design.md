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

## To confirm (task 1)

- The table: `interior/furniture.ts` (the `gameTable` item, 2.74 x 1.525 m, top at 0.76 m, `h` is the net top) and its pose in `interior/specialLayout.ts` (`GAME_X`, the `gameRoom` cell on the Amenity floor, level 26). Note the world transform for that floor.
- How to lock the player and camera: `explore/Explorer.tsx` `playerControl.place` and `locked`, `explore/followCamera.ts`, `explore/interiorCamera.ts`.
- Whether `hq-game-room-furniture` has changed the room since; the table must stay where the match expects it.
- A small QR library that works in the page with no network (for example `uqr`).
- How iOS Safari and Android Chrome expose `DeviceOrientationEvent.requestPermission` and `DeviceMotionEvent` today.
- PartyServer support for a second party class (`GameRoom`) and its URL (`/parties/game/<name>`).
- How to test the phone in dev, since iOS needs HTTPS: a `cloudflared` quick tunnel to `wrangler dev`, or a preview deploy.

## Game kit (`web/src/shared/net/games/kit.ts`)

Pure TypeScript, as the rest of `shared/net`. A game is one object:

```ts
type GameDef<State, Input, Claim, Event> = {
  id: string;                       // "table-tennis"
  seats: number;                    // 2
  tickHz: number;                   // 60
  sendHz: { players: number; spectators: number };   // 30, 10
  init(seed: number): State;
  step(s: State, inputs: readonly (Input | null)[]): { s: State; events: Event[] };
  checkClaim(history: StateHistory<State>, seat: number, c: Claim): { ok: true; s: State } | { ok: false; why: string };
  encode(s: State): unknown;        // compact JSON for the wire
  decode(x: unknown): State | null;
  validInput(x: unknown): Input | null;
  validClaim(x: unknown): Claim | null;
};
```

`registry.ts` maps id to `GameDef`. The server `GameRoom` only knows this interface. A second game is a new folder plus one registry line.

`StateHistory` keeps the last 300 ms of states by tick, so a claim can be checked at the tick it happened.

## Table tennis (`web/src/shared/net/games/tableTennis/`)

| File | Contents |
| --- | --- |
| `constants.ts` | Table 2.74 x 1.525 m, top 0.76 m, net 0.1525 m; ball radius 0.02 m; gravity 9.81; drag `k` about 0.14 /m; table restitution 0.88; reach tolerance 0.12 m |
| `physics.ts` | Fixed step `1/60` s. Ball: quadratic drag, gravity, bounce on the table top (restitution, some friction), net hit (stop or roll over), out when below the table top outside its rect, or on the floor. Swept test per step so a fast ball cannot pass through the net or a paddle |
| `rules.ts` | Score to 11 win by 2; serve changes every 2 points and every point from 10-10; serve must bounce on each side; net let on a serve; rally rules: one bounce on the receiver's side before the return; double bounce, wrong side, or out loses the point |
| `hit.ts` | Outgoing ball from incoming ball, paddle normal and paddle velocity: reflection with loss plus paddle speed. Light aim help (tunable, default small) so a fair swing lands on the table |
| `paddleMap.ts` | Mouse to paddle and phone to paddle mappings, shared so the server can turn phone input into a paddle pose |
| `codec.ts`, `index.ts` | Wire encoding and the `GameDef` |

No randomness inside a step. The serve's first toss uses the match seed.

Spin is left out of v1. The paddle angle sets direction. Spin can come later inside `hit.ts` and `physics.ts` only.

### Paddle

A paddle is a disc (radius 0.08 m) with a pose: position and facing normal. Its space is a box at the player's end: about 1.0 m either side of the centre line, 0.8 to 1.5 m high, and 0.2 to 0.7 m behind the end line.

- **Mouse.** Cursor x and y map to lateral and height in that box. Movement speed gives paddle velocity (smoothed over 3 samples). Paddle face tilts with horizontal motion, so a sideways swipe angles the ball.
- **Phone.** After calibration, the phone's rotation relative to the calibrated pose maps to paddle yaw and pitch (the face). Turning left and right also moves the paddle sideways. Swing speed comes from `DeviceMotion` `rotationRate`. The same `paddleMap.ts` runs on the server.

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

1. Its tick is no older than 250 ms and no more than 2 ticks ahead.
2. At that tick, the ball is on the hitter's side, moving toward them, and not already hit by them this turn.
3. The ball at that tick is within paddle radius + ball radius + 0.12 m of the claimed pose.
4. The claimed pose is reachable from the seat's last inputs at the paddle's top speed (no teleporting paddle).
5. The claimed velocity is within the paddle's speed cap.

For a phone seat, the time window in rule 1 grows by that phone's measured one-way delay.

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
| Physics: drag, table bounce, net, out, swept contact | vitest + fast-check |
| Rules: to 11, win by 2, serve rotation, 10-10, let, double bounce | vitest |
| `checkClaim`: each rule accepts and refuses | vitest |
| `predict.ts`: blend vs snap, rollback on refuse | vitest |
| `paddleMap.ts`: mouse and phone mapping, calibration | vitest |
| `GameRoom`: start, tokens, loop rates, accepted and refused hits, grace, forfeit, rematch, pairing expiry and single use, idle shutdown | pool-workers |
| A full simulated match between two scripted bots, server only | pool-workers |

No test needs an account, a phone or network.
