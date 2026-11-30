# Design: Game Room play

## Overview

Three parts, built in this order:

| Part | Where | Who builds it |
| --- | --- | --- |
| A. Backend chess session | `backend/src/polly_backend/games/` | can start with the other specs |
| B. Client core | `web/src/office/games/` (store, stations, layer and HUD shells, screens, camera hook, pad QR) | after `game-room-floor` and `game-room-server` |
| C1. Chess and draw & guess | `web/src/office/games/chess/`, `games/draw/`, the agent bridge | after B |
| C2. Darts and bowling | `web/src/office/games/darts/`, `games/bowling/` | after B, beside C1 |

## A. Backend chess session (`games/`)

Same shape as `meetings/` (`routes.py`, `service.py`, `session.py`, `tools.py`, `mcp_server.py`, `wiring.py`), installed from `main.py`.

| Route | Body | Answer |
| --- | --- | --- |
| `POST /games/chess` | `{ agentId }` | `{ gameId }`; 404 unknown or hidden (companion) agent; 409 `{ detail: "busy" }` while the agent is working |
| `POST /games/chess/{gameId}/turn` | `{ fen, san: string[], legalUci: string[], legalSan: string[], side: "w" \| "b" }` | `{ move: uci, remark: string \| null, fallback: bool }`, or `{ away: true, text }` when the agent has real work now |
| `DELETE /games/chess/{gameId}` | | 204; ends the session |
| `POST /games/chess/{gameId}/move` | `{ move, remark? }` | the tool server's callback (token, game id from its env) |
| `GET /games/agents` | | `[{ id, name, idle }]` the staff that can play (no hidden agents) |

- The session is a fresh ACP session of the agent (like `meetings/session.py`): office harness, model and effort Auto (leave the agent's own config options unset), cwd an empty `<data>/games/<gameId>/`, only the `polly-games` tool server. Permission asks: allow `polly-games`, refuse everything else without asking.
- The first prompt says who the agent is (`preamble_of`), that this is a friendly chess game with the user, that it plays `side`, and to answer each turn by calling `chess_move` once, with an optional remark of at most 140 characters in its own voice.
- Each turn prompt: the FEN, the SAN moves so far, the legal moves (SAN), "Call chess_move with one of these."
- `chess_move(move, remark?)` accepts SAN or UCI; the service maps SAN to UCI with the two aligned lists. Not in the list: one re-ask listing the legal moves; still wrong (or no call within the time left of 60 s): a random legal move, `fallback: true`.
- Away: when the agent's main runtime is working (a real turn running), the turn answers `{ away: true, text: "I've got a task, back in a bit" }` at once; the page shows it and asks again every 10 s.
- The session ends on `DELETE`, after 15 minutes without a turn, and on shutdown. Nothing goes to the agent's transcript.
- Tests (`tests/test_games_chess.py`) use a fake session object; no harness, key or socket.

## B. Client core (`web/src/office/games/`)

| File | Job |
| --- | --- |
| `gameStore.ts` | Views per station, the board, events, my pad code and pad state. Reads `g-*` frames from `extraHandlers`, sends with `sendExtra`. Exposes `useStation(st)`, `useBoard()`, `onGameEvent(st, cb)`, `sendGame(msg)`, `me()` (my presence id, or `"me"` alone). |
| `localHost.ts` | Alone (no shared office): a host in the page for chess, darts and bowling, using the same shared rules and the same message shapes, so the game code does not care. Nothing is stored. A phone pad reaches it through the solo relay (`padRelay.ts`). |
| `stations.ts` | Which station I am near (`gameRoomLayout()` prompt circles) and whether I am in the draw corner, pure; `GameDirector.tsx` asks five times a second while I am on level 26. |
| `GameLayer.tsx` | Mounted with the level 26 interior. Mounts `ChessLayer` (both tables), `DartsLayer`, `BowlingLayer`, `DrawLayer` and `GameScreens`. Each child is cheap with no game. |
| `GameScreens.tsx`, `screenCanvas.ts` | One `CanvasTexture` per game screen (`L26-G1`, `L26-DARTS`, `L26-BOWL`, `L26-DRAW`) on the pose from `gameRoomLayout()`, redrawn only when its painter's input changes. Painters: `paintBoard` (`boardPaint.ts`), `paintDarts` (C2), `paintBowling` (C2), `paintDraw` (C1); the masking unit and arcade pictures in `roomArt.ts`. |
| `GameHud.tsx`, `games.css` | The prompt, lobby card, leave confirm, pad card, callouts, and the active game's HUD (`ChessHud`, `DartsHud`, `BowlingHud`, `DrawHud`). |
| `gameCamera.ts` | `setGameCamera(pose \| null)`: a camera override the follow camera eases to and back from (position, target, fov); used by chess, darts and bowling. Hooked into `explore/` the way the talk and meeting seat cameras are. |
| `seatPlayer.ts` | Sit the player on a `SeatPose` (the chess chairs) with the sit clip, and stand up; reuse the meeting floor's sit code. |
| `padCard.tsx` | "Play with your phone": `g-pad-code` then a QR (`uqr`, MIT) of `<server>/pad/<code>` (alone: `<server>/pad/solo/<code>` from the solo relay) and the link in words; the pad state line. |
| `registry.ts` | The four games' components and painters, imported statically. |

Per-game folder contract (`games/types.ts`, each `games/<game>/index.tsx` exports its parts, `registry.ts` maps them):

```ts
type LayerProps = { st: Station; view: StationView | null; me: string; floor: number };
type HudProps = { st: Station; view: StationView; me: string; send: (a: GameAction) => void };
type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number, view: StationView | null, extra?: unknown) => void;
type GameEntry = { Layer: FC<LayerProps>; Hud: FC<HudProps>; Lobby?: FC<HudProps>; paint?: Painter };
```

B ships these four folders as stubs (render nothing, paint "Coming up") so C1 and C2 only replace their own folders and never touch the core.

Keys: E (join or sit), Esc (leave, with confirm), Enter (focus the guess bar). Register with the existing shortcut helpers, ahead of the world while a game HUD has focus.

## C1. Chess and draw & guess

Chess (`games/chess/`):
- `pieces.ts`: Staunton profiles as `LatheGeometry` (pawn, rook, bishop with a mitre cut, queen with a crown, king with a cross), the knight from an extruded side profile with a bevel; merged per type, `InstancedMesh` per type and colour (cream, walnut from palette entries), clearcoat off, roughness about 0.35. Captured pieces in two rows beside the board.
- Picking: a ray onto the board plane gives the square; click-click or drag; legal targets as soft rings (a ring texture on instanced quads), last move squares tinted. Moves glide (180 ms) with a small hop for the knight.
- Camera: above and behind your side (`gameCamera`), watchers keep their camera.
- HUD: move list in two columns, whose turn, Offer draw / Accept / Decline, Resign, promotion picker, end card ("Checkmate. Sam wins").
- Agent: "Play an agent" lists `GET /games/agents` (alone or in a shared office, from my own backend). Picked: `POST /games/chess`, then `g-agent` (or the local host). On the agent's turn (my page only, as owner): `POST .../turn` with `legal()` from the shared rules, then `g-act { asAgent, a: { k: "move", uci, fallback, remark } }`; `{ away }` sends `g-act { asAgent, a: { k: "away", text } }` and retries every 10 s. End: `DELETE`. The agent's character (its avatar from the roster) appears at the lift lobby, walks to the chair and sits; the remark is a speech bubble over its head (the existing label layer, 6 s). Without a backend (demo data) the agent plays a simple built-in pick (mate, else the best capture, else random) and says so once.

Draw & guess (`games/draw/`):
- `DrawPanel.tsx`: the panel on each player's screen (the drawing, blanks, timer, the small leaderboard); the drawer's tools (6 colours, 2 sizes, eraser, undo, clear); the guess bar and feed; round reveal and the end's top three.
- Strokes are drawn from the shared `Stroke` format on a 2D canvas, the same painter for the panel, the screen and the pad (put the shared part in `shared/net/games/draw/paint.ts` only if it is pure; else copy).
- `paintDraw`: the corner screen: the drawing big, blanks, timer bar, leaderboard on the side.
- (Not built) Sitting on the corner's sofa or armchairs is optional (E at a seat).

## C2. Darts and bowling

Darts (`games/darts/`):
- Camera behind the oche at eye height looking at the board.
- Aim cross on the board (a small ring decal), from the pad's `g-aim` or the mouse; others see the thrower's cross from `g-aim`.
- Mouse throw: `readPullPush` on pointer events over the canvas while it is my turn.
- Dart model: barrel, shaft, flight (merged, instanced, up to 3 on the board); flight from the oche to the landing point in about 250 ms on an arc, a 2-frame bounce on landing; pulled after the third dart (fade and lift).
- `paintDartsScore`: players with remaining scores, this turn's three darts, "Bust", the next name.

Bowling (`games/bowling/`):
- Pins: one instanced mesh of ten lathe pins (real profile, gloss white, two red neck stripes via a small texture or vertex colours), placed from the sim frames (x, y and tilt), standing on the floor's pin deck; `gameRoomLayout().bowling` maps lane frame to HQ-local.
- Ball: a sphere with finger holes, the player's rack colour, rolled from the frames with visible spin (rotate by distance over radius plus the hook spin).
- Replay: `simulate` from the shared module on the `roll` event (or play the server's result frames if C2 keeps the sim server-side only; the shared sim is deterministic, so run it locally from the event's input and seed, and snap to the event's `standingAfter` at the end).
- Pinsetter: a sweep bar and a pin lift (two simple boxes in the dark of the masking unit), keyframed: sweep down 0.4 s, clear 0.6 s, lift standing pins 0.5 s, set down 0.5 s, or a full rack drop; total under 2.5 s.
- Ball return: the ball moves up the return's channel 3 s after the roll and settles on the rack.
- Camera: behind the bowler, follows the ball to about 60% of the lane, then holds on the pins until the sim settles plus 0.6 s.
- Swipe without a phone: pointer events on the canvas while it is my turn, a faint trail, `readSwipe`; drag on the ball's start point first to set stand.
- `paintBowlingSheet`: the standard sheet for 2 to 6 players, current frame tinted.
- Callouts from the roll event: "Strike", "Spare", "Split", "Gutter".

## Budget

Pieces with no game: static, no `useFrame`. With a game: one `useFrame` per running animation, gone when it settles. Chess pieces: 12 instanced meshes. Pins: 1. Darts: 1. Canvas textures redraw on change only. Measure with `?perf` on level 26 during a bowling roll.

## Tests

- `web/src/office/games/__tests__/core.test.ts` and each game's own `__tests__/` folder: station proximity, store reducer for `g-view` and events, local host chess flow, chess picking math, bowling lane frame mapping, the camera follow plan, painters draw without throwing on a mock canvas (or a node canvas stub), pad card link shape.
- Backend: `tests/test_games_chess.py` (fallback after two wrong answers, SAN to UCI, away, timeout, hidden agent 404, busy 409).
- By hand: two headless browsers on `wrangler dev` play each game to the end; a phone-sized headless browser plays the pad.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- Darts and bowling need a shared office -> every station but draw & guess plays alone: the page's host runs chess, darts and bowling (`web/src/office/games/localHost.ts`, `web/src/office/games/prompt.ts`); alone, the corner says "Draw & guess needs friends in a shared office" (`web/src/office/games/GameHud.tsx`).
- The pad needs a shared office -> alone, a phone pad works through a solo relay: `PadRelay` Durable Object (`server/src/padRelay.ts`, migration `v5` in `server/wrangler.jsonc`), `GET /pad/solo/<code>` to `/pad.html?s=<code>` (`server/src/index.ts`), the page's side in `web/src/office/games/padRelay.ts`.
- Esc leaves after a confirm -> in a game yes; in a lobby Esc only frees the cursor and the card's Leave leaves (`web/src/office/games/gameKeys.ts`).
- "Use your phone" -> the button reads "Play with your phone" (`web/src/office/games/padCard.tsx`).
- Darts on the pad: tilt aims -> where the phone points aims, a jab throws (`web/src/pad/Darts.tsx`, `web/src/pad/motion.ts`).
- Keys E, Esc, Enter -> also the arrow keys or A and D to choose where to stand in bowling (`web/src/office/games/bowling/BowlingHud.tsx`).
- `stations.ts` on its own 5 Hz timer -> pure; `GameDirector.tsx` asks five times a second and also sits and stands the chess player (`web/src/office/games/GameDirector.tsx`).
- Per-game contract of `XLayer`, `XHud`, `paintX` -> `GameEntry { Layer, Hud, Lobby?, paint? }` with a `floor` prop on layers; painters `paintDarts`, `paintBowling` (`web/src/office/games/types.ts`, `web/src/office/games/registry.ts`).
- More core files than planned: `gameKeys.ts`, `cursor.ts`, `prompt.ts`, `sound.ts`, `boardPaint.ts`, `roomArt.ts` (masking unit and arcade pictures) (`web/src/office/games/`).
- Demo agent pick "captures first, else random" -> mate, else the best capture, else random, said once (`web/src/office/games/chess/agentBridge.ts`).
- Sitting in the drawing corner (E at a seat) -> not built; `seatPlayer.ts` sits only the chess player (`web/src/office/games/seatPlayer.ts`, `web/src/office/games/draw/index.tsx`).
- Tests all in `web/src/office/games/__tests__/` -> `core.test.ts` there plus a `__tests__/` folder per game (`web/src/office/games/*/__tests__/`).
