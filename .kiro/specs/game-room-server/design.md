# Design: Game Room server, rules and phone pad

## Overview

```
web/src/shared/net/games/      pure rules, imported by server/ (through @polly/net) and web/
  rand.ts                      seeded integer PRNG (xorshift32 / mulberry32 with Math.imul)
  chess/rules.ts               chess.js wrapper: state, apply, view
  darts/board.ts darts/rules.ts darts/flick.ts
  bowling/lane.ts bowling/sim.ts bowling/score.ts bowling/rules.ts bowling/swipe.ts
  draw/corner.ts draw/words.ts draw/match.ts draw/rules.ts
  index.ts                     namespaced: export * as chess from "./chess/rules" ...
web/src/shared/net/gameRoom.ts messages, views, guards (exported from shared/net/index.ts)
server/src/games.ts            OfficeGames: the game host, owned by OfficeRoom
server/src/officeRoom.ts       wires it in; pad sockets
server/src/index.ts            GET /pad/<code> -> 302 /pad.html?p=<code>
web/pad.html web/src/pad/      the phone pad page (own Vite entry)
```

Why inside the office room and not a Durable Object per game (the plan's first idea): presence (who is on level 26, who is in the corner), names and the office socket are already there, as with the meeting. One socket per person, no second ticket, no new class or migration. The games add only change-driven messages, and timers run only while a game is live. `wrangler.jsonc` keeps `v3` as is; nothing is added.

`chess.js` goes in `web/package.json` dependencies (pin the exact 1.x version). The shared file imports it; `server/` resolves it from `web/node_modules` (the shared file's folder), so also add it to `server/package.json` so a fresh `server` install works alone, and check `pnpm typecheck` and `wrangler deploy --dry-run` in `server/`.

## Shared rules

Each game module exports:

```ts
export type State;            // whole state, server-side (may hold secrets)
export type Action;           // what a seat does
export function init(seats: Seat[], opts: Opts, seed: number, now: number): State;
export function apply(s: State, by: SeatIndex, a: Action, now: number): { s: State; events: GameEvent[] } | null; // null: refused
export function tick?(s: State, now: number): { s: State; events: GameEvent[] } | null; // deadlines
export function nextDeadline?(s: State): number | null;
export function view(s: State, forSeat: SeatIndex | null): GameView;
```

### Chess (`chess/rules.ts`)

- State: `{ fen, uci: string[], san: string[], fallback: number[] /* indexes of fallback moves */, result: null | { winner: "w" | "b" | null; why: "mate" | "stalemate" | "repetition" | "fifty" | "material" | "resign" | "time" | "agreed" | "left" }, drawOffer: "w" | "b" | null, clock: null | { w: number; b: number; turnStart: number }, away: null | { side: "w" | "b"; text: string } }`.
- Action: `{ k: "move"; uci: string; fallback?: boolean; remark?: string } | { k: "draw-offer" } | { k: "draw-accept" } | { k: "draw-decline" } | { k: "resign" } | { k: "away"; text: string | null }`.
- The chess.js instance is rebuilt from the FEN plus the move list for repetition checks (load the start and replay `uci`, cached per state object).
- `legal(s)`: `{ uci: string[]; san: string[] }`, used by the agent bridge.
- View: everything (chess has no secrets) plus `turn`, `check`, `last: [from, to] | null`, `legalFor?` not needed (clients compute with chess.js).

### Darts (`darts/board.ts`, `rules.ts`, `flick.ts`)

- `scoreAt(x, y)`: metres from the bull, +y up. Returns `{ points, mult: 0 | 1 | 2 | 3, seg: number /* 1..20, 25 bull */, label: "T20" | "D16" | "25" | "BULL" | "5" | "MISS" }`. Uses `Math.atan2` (only the server scores; clients show the result).
- `land(aim, power, wobble, rng)`: power 0..1 where 0.62 is a clean throw: below drops the dart (up to 0.12 m low at 0.2), above sends it high (up to 0.10 m at 1.0); wobble 0..1 adds a seeded normal spread (sigma 0.006 + 0.05 * wobble). Clamp the aim to a 0.25 m radius.
- State: `{ players: number; scores: number[]; turn: number; darts: { at: [number, number]; label: string; points: number }[]; turnStartScore: number; bust: boolean; winner: number | null; best: number | null /* checkout */ }`.
- Action: `{ k: "throw"; aim: [number, number]; power: number; wobble: number }`. The server rolls the spread with its seed, so `apply` takes the rng from the state (`seed` advanced in state).
- After the third dart (or a bust, or a win) the turn moves on; event `{ k: "dart", seat, at, label, points, bust, next }`.
- `flick.ts`:
  - `tiltToAim(beta, gamma, calib)`: degrees to metres on the board (±20° = ±0.2 m), with a calibration taken at "Tap to start".
  - `readFlick(samples: { t: number; ax: number; ay: number; az: number; beta: number; gamma: number }[])`: finds a forward flick (acceleration peak along the phone's forward axis over 12 m/s^2 within 250 ms), returns `{ power, wobble } | null`. Power from the peak (0..1), wobble from the sideways and twist motion at release.
  - `readPullPush(points: { t: number; x: number; y: number }[])`: the mouse fallback (press, pull down at least 30 px, push up fast); push speed 0.4 to 3 px/ms maps to power 0..1; sideways drift is wobble.

### Bowling (`bowling/lane.ts`, `sim.ts`, `score.ts`, `rules.ts`, `swipe.ts`)

- `lane.ts` (in main already): `LANE = { length: 12, width: 1.05, gutter: 0.24, approach: 4, pinSpacing: 0.3048, pinHeight: 0.38, pinRadius: 0.0605, ballRadius: 0.109 }` and `PIN_SPOTS` (ten [x, y] in lane frame: x across, centre 0, y down the lane from the foul line, head pin at `length`).
- Input: `{ stand: number /* -0.45..0.45 m across the approach */, aim: number /* -0.12..0.12 rad off straight, as a slope dx/dy, not an angle */, speed: number /* 4..11 m/s */, curve: number /* -1..1 */ }`.
- `simulate(input, standing: number /* 10-bit mask */, seed: number)`: fixed step 1/240 s up to 8 s; the ball rolls down the lane, its hook grows after about 60% of the length (curve times a friction model), into the gutter if it crosses the lane edge (it then rolls in the gutter and hits nothing). Discs: ball radius, pins as discs of `pinRadius`; elastic-ish impulses with restitution 0.6 between ball and pin and 0.5 pin to pin; pins slide and slow with friction; a pin hit with impulse over a threshold or pushed off its spot over 0.05 m is down. Only `+ - * /`, `Math.sqrt`, `Math.abs`, `Math.min`, `Math.max`. Output: `{ frames: Float32Array /* ball x, y, spin + each pin x, y, tilt every 1/60 s */, fps: 60, pins: 10, downMask, standingAfter, gutter: boolean }`. A test asserts the source has no banned `Math.` calls (read the file text).
- `score.ts`: standard ten-pin from a roll list, any frame count; `sheet(rolls, frames)` gives per-frame marks (`X`, `/`, `-`, digits) and running totals.
- Rules state: `{ frames: 5 | 10; players: number; rolls: number[][]; turn: number; ball: 1 | 2 | 3; standing: number; seed; done: boolean }`. Action `{ k: "throw"; input }`. Event `{ k: "roll"; seat; input; seed; standingBefore; downMask; standingAfter; callout: "Strike" | "Spare" | "Split" | "Gutter" | null; reset: "full" | "standing" }`.
- `swipe.ts`: `readSwipe(points: { t: number; x: number; y: number }[], box: { w: number; h: number })`: under 18% of the box height or 120 ms gives `null`; aim from start to end direction; speed from the last 60 ms of finger speed (mapped to 4..11 m/s); curve from the middle point's distance off the start-end line over the length (sign by side, clamped -1..1). `stand` is set separately by dragging the ball.

### Draw & guess (`draw/*`)

- `corner.ts` (in main already): `DRAW_CORNER_RECT` (HQ-local) and `inDrawCorner(s: Pick<PeerState, "p" | "sp">)` using `hqLocal` from `../meeting` (HQ level 26).
- `words.ts`: about 500 everyday nouns and verbs, lower case, ASCII, one to two words.
- `match.ts`: `norm(s)` (lower case, drop spaces and punctuation, drop one trailing "s"), `isRight(guess, word)`, `isClose(guess, word)` (Levenshtein distance 1 after `norm`).
- State: `{ players: string[] /* person ids in order */; scores: Record<string, number>; round: number; rounds: number /* players * 2 */; drawer: string; choices: string[] | null; word: string | null; phase: "choosing" | "drawing" | "reveal" | "over"; deadline: number; startedAt: number; revealed: number[] /* letter indexes */; got: Record<string, number> /* id -> points this round */; used: string[]; seed }`.
- Points: right guess `max(20, round(100 - 80 * elapsed / 80 s))`; drawer 25 per right guess.
- View for one id: `{ phase, drawer, round, rounds, scores, blanks: string /* "_ _ a _ _" */, word: only to the drawer or in reveal/over, choices: only to the drawer while choosing, got: ids, deadline }`.
- Strokes: `Stroke = { c: number /* 0..5, -1 eraser */; w: 0 | 1; p: number[] /* flat x, y in 0..1000 ints */ }`; `{ k: "clear" }`, `{ k: "undo" }`. The server keeps the round's strokes in memory (not storage) so a late joiner or reload gets the drawing (`g-strokes-all`).

## Messages (`web/src/shared/net/gameRoom.ts`)

```ts
export const STATIONS = ["chess1", "chess2", "darts", "bowling", "draw"] as const;
export type Station = (typeof STATIONS)[number];
export const GAME_LEVEL = { id: "hq", level: 26 } as const;

export type Seat =
  | { kind: "person"; id: string; name: string }
  | { kind: "agent"; owner: string; agentId: string; name: string; look: string };

export type StationView = {
  st: Station;
  phase: "idle" | "lobby" | "playing" | "over";
  seats: Seat[];              // lobby or players, in turn order (chess: [white, black])
  game: ChessView | DartsView | BowlingView | DrawView | null;
  notice: string | null;      // "Sam left", shown briefly
  pads: string[];             // person ids with a phone pad connected
  opts: { clock?: boolean; frames?: 5 | 10 };
};

// client -> server
export type GameClientMessage =
  | { t: "g-join"; st: Station; seat?: 0 | 1 }
  | { t: "g-leave"; st: Station }
  | { t: "g-start"; st: Station; opts?: { clock?: boolean; frames?: 5 | 10 } }
  | { t: "g-agent"; st: "chess1" | "chess2"; agentId: string; name: string; look: string } // seat my agent opposite me
  | { t: "g-act"; st: Station; a: GameAction; asAgent?: boolean }          // the game's own Action
  | { t: "g-aim"; st: "darts" | "bowling"; v: [number, number] }           // live aim cross / stand, <= 10 a second
  | { t: "g-pad-code" };

// server -> client
export type GameServerMessage =
  | { t: "g-view"; v: StationView }                      // on every change, per person for draw
  | { t: "g-event"; st: Station; ev: GameEvent }          // dart, roll, guess, got, close, strokes, say, callout
  | { t: "g-strokes-all"; strokes: Stroke[] }             // the drawing so far, on join or reload
  | { t: "g-aim"; st: Station; who: string; v: [number, number] }
  | { t: "g-board"; b: GameBoard }
  | { t: "g-pad-code"; code: string; exp: number };       // code = "<officeCode>.<secret>"

export type GameBoard = {
  day: string;                                           // UTC yyyy-mm-dd
  now: { st: Station; line: string }[];                  // "Chess: Adi vs Sam", "Bowling: 3 playing"
  bests: { chessWins: { name: string; n: number } | null; bowlingHigh: { name: string; n: number } | null; dartsCheckout: { name: string; n: number } | null; drawTop: { name: string; n: number } | null };
};

// the phone pad (its own socket to the same office room)
export type PadClientMessage = { t: "pad-hello"; secret: string } | { t: "pad-resume"; token: string } | GameClientMessage /* g-act and g-aim only */;
export type PadServerMessage =
  | { t: "pad-ok"; token: string; name: string }
  | { t: "pad-view"; mode: "idle" | "darts" | "bowling" | "draw"; line: string; myTurn: boolean; ownerHere: boolean }
  | { t: "pad-bye"; why: "expired" | "used" | "owner-left" };
```

Guards: `parseGameClientMessage(raw)`, `parsePadClientMessage(raw)`, `parseGameServerMessage(raw)`, `parsePadServerMessage(raw)`, each returning a clamped copy or `null`. Bumping `PROTOCOL_VERSION` is not needed: old clients never send these.

Game events (`GameEvent`) are the union of each game's events plus `{ k: "say"; seat; text }` (an agent's remark, at most 140 characters), `{ k: "guess"; who; name; text }`, `{ k: "close" }`, `{ k: "got"; who; name }`, `{ k: "strokes"; s: Stroke[] }`, `{ k: "clear" }`, `{ k: "undo" }`.

## The game host (`server/src/games.ts`)

```ts
export class OfficeGames {
  constructor(hooks: {
    storage: DurableObjectStorage;
    people: () => { id: string; name: string; s: PeerState | null }[];
    sendTo: (id: string, msg: GameServerMessage) => void;
    broadcast: (msg: GameServerMessage) => void;
    padSend: (owner: string, msg: PadServerMessage) => void;
    now: () => number;
  });
  load(now): Promise<void>;
  welcome(id): void;                 // sends every station's view, the board, strokes if drawing
  onMessage(id, name, s, msg, now): void;
  moved(now): void;                  // draw corner membership (2 s dwell), "left the floor" checks
  gone(id, now): void;               // left the office: leave notices, agent seats of theirs
  padState(owner, connected): void;
}
```

- Joining checks `GAME_LEVEL` from the person's last state. Leaving the floor (not on 26 for 10 s) leaves the lobby, not a running game (a game is left with `g-leave` or by leaving the office).
- Chess `g-agent`: only when the sender sits in one seat and the other is free; the agent seat's owner is the sender. A `g-act` with `asAgent` is accepted only from the owner and only on the agent's turn. If the owner leaves, the agent's games end.
- A leave in a two-seat game: `notice = "<name> left"`, phase `over` with the other side winning, the notice cleared after 4 s, then the station goes back to `idle`.
- Timers: one `setTimeout` for the earliest deadline over all stations (draw phases, chess clocks, notices, the 2 s corner dwell), cleared when there is none.
- Storage: `game:<station>` holds `{ phase, seats, opts, state }` after each change; `games:board` the day's board. Load on start; a stale day resets the board.
- Darts and bowling `g-aim` are passed on to everyone (not stored), at most 10 a second per person.
- Pad codes: `secret` 16 random bytes hex, kept in memory with owner id and expiry (2 min, single use). On `pad-hello` the room makes a `token` (16 bytes), stores `pad:<token> = owner` and sets the pad socket's state `{ pad: true; owner; token }` (survives hibernation). `pad-resume` checks storage. Tokens are deleted when the owner leaves the office.

### `officeRoom.ts` changes

- `ConnState` gains `{ pad: true; owner: string; token: string; last: number }`. Pad sockets are never in `people()`, never get presence messages, and are skipped by `sendAll` and `sendFeature` (check `present()` stays false for them).
- In `onMessage`: before `hello` handling, an un-joined socket may send `pad-hello` or `pad-resume`. A pad socket's messages go through `parsePadClientMessage` and on to `games.onMessage` as its owner. Pad sockets count toward `MAX_SOCKETS`; the ghost alarm treats them like people (silent 6 s closes).
- Game messages from joined people: `parseGameClientMessage` before the meeting's parser.
- `welcome`, `moved`, `gone` call the games host as they call the meeting.

### `index.ts`

`GET /pad/<code>` (code `<officeCode>.<hex>`, both parts checked for shape): 302 to `/pad.html?p=<code>`. Add `/pad/*` to `run_worker_first` in `wrangler.jsonc`.

## Phone pad page (`web/pad.html`, `web/src/pad/`)

- Own Vite entry (`vite.config.ts` input `pad`), built with `base: "./"`, served by the Worker from `web/dist`. Never loaded in the Mac app.
- Reads `p`, connects with `PartySocket` to `/parties/office/<officeCode>` on its own origin (the Worker), sends `pad-hello`, keeps the token in `sessionStorage` and uses `pad-resume` on reconnect. Pings like the office page.
- Screen: owner name, Connected / Reconnecting in words (no dots), score line, then the mode:
  - **Darts**: "Tap to start" asks `DeviceMotionEvent.requestPermission()` (iOS) and calibrates; then a dart picture, live aim sent with `g-aim` (10 Hz), flick read with `readFlick` and sent as `g-act` throw.
  - **Bowling**: the ball at the bottom over a small lane picture; drag the ball sideways to stand (`g-aim` with `[stand, 0]`), swipe up read with `readSwipe` and sent as `g-act` throw; a faint trail of the swipe, then the frame score.
  - **Draw**: a square canvas (0..1000 space), 6 colours, 2 brush sizes, eraser, undo, clear; strokes batched every 100 ms under 2 KB, only when `myTurn` in draw.
  - **Idle**: "Join a game in the Game Room".
- QR making stays on the office page (`game-room-play`), with the `uqr` package (MIT).
- Style: system font, white cards on the page grey, purple accent from `brand.ts` / `base.css`, 44 px touch targets, `touch-action: none` on play areas, no zoom on double tap.

## Free plan budget

| Thing | Requests (incoming messages / 20) | Row writes |
| --- | --- | --- |
| Chess game of 80 moves | about 4 | about 80 |
| Darts game of 301, 3 players | about 2 (plus aim, 10 a second while aiming: about 30 a minute) | about 60 |
| Bowling 5 frames, 3 players | under 1 (plus stand drags) | about 30 |
| Draw & guess, 4 players, 8 rounds | about 50 (strokes, 10 a second while drawing) | about 40 (no strokes) |

No alarm is added; one timeout runs only while a game needs it.

## Tests

- `web/src/shared/net/games/__tests__/`: chess end conditions and fallback marks; darts scoring at known points, bust, checkout; bowling sim determinism (same input twice gives the same frames), banned-math scan, strike on a pocket hit, gutter on a wide aim, straight vs curved paths differ; score sheets (perfect game 300, all spares, the 10th frame); swipe reader (short is null, curve sign); draw matching, close, hints, points, view never has the word for a guesser.
- `server/test/games.test.ts`: join, start, moves, out-of-turn dropped, leave gives the win, agent seat owner rule, draw word never in a guesser's messages (scan every frame sent to them), the corner dwell, timers cleared when idle, pad pairing (single use, expiry, resume, owner-left), board per day.
