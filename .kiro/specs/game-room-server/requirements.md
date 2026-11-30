# Requirements Document

## Introduction

Part 2 of the Game Room. The rules of the four games (chess, darts, bowling, draw & guess) as pure shared code, the wire messages, the office room's game host on the Worker, and the phone pad page with its pairing. `game-room-floor` builds the floor; `game-room-play` builds what people see and do in the office.

All four games are turn-based or event-based: one move, throw, roll, stroke batch or guess at a time. Nothing runs 60 times a second.

**Out of scope:** the 3D view, the HUD, the agent's backend session (all in `game-room-play`).

**Terms.**
- Station: `chess1`, `chess2`, `darts`, `bowling`, `draw`.
- Game host: the part of the office room that keeps each station's lobby, game and timers (`server/src/games.ts`, like `meeting.ts`).
- View: the public state of a station sent to clients; for draw & guess each person gets their own copy.
- Phone pad: one page (`web/pad.html`) a phone opens from a QR, in one of three modes: darts, bowling, draw.

## Requirements

### 1. Shared rules (pure, `web/src/shared/net/games/`)

1. Each game SHALL be a pure module of state, actions, a reducer and a view function, used unchanged by the Worker and the web office (and by solo chess in the web office).
2. Pure means: no DOM, no Workers types, no Three.js; `lib: ES2022`.
3. Code that two engines must replay to the same result (the bowling roll) SHALL use only `+ - * /`, comparisons and `Math.sqrt`. No `sin`, `cos`, `atan2`, `hypot`, `exp`, `log`, `pow` in it.
4. Random parts SHALL come from a seeded integer generator in the module, the seed chosen by the server.
5. Every client message SHALL have a guard that returns a clamped copy or `null`.

### 2. Chess

1. Legal moves, check, checkmate, stalemate, threefold repetition, the 50-move rule and insufficient material SHALL come from chess.js (BSD-2).
2. Moves SHALL be sent in UCI (`e2e4`, `e7e8q`); the view SHALL carry the FEN, the SAN move list, the last move and the result.
3. Draw offer, accept, decline and resign SHALL be supported.
4. An optional clock of 10 minutes each SHALL be set at start; running out loses (or draws when the other side cannot mate).
5. A seat SHALL be a person or an agent. An agent seat SHALL belong to the person who seated it (its owner), and only the owner's page may send the agent's moves and remarks.
6. An agent's move that came from the fallback (a random legal move) SHALL be marked in the move list.
7. When an agent is away on real work, the owner's page SHALL be able to pause its turn with a short line, and the clock SHALL not run for it.

### 3. Darts (301)

1. 1 to 4 players, three darts a turn, from 301 down; reaching exactly 0 wins; going below 0 is a bust and the turn scores nothing; no double needed.
2. A throw SHALL be sent as an aim point on the board (metres from the bull), a power and a wobble. The server SHALL work out where the dart lands from those and a seeded spread, score it, and send the result to everyone.
3. Board geometry SHALL be regulation (bull 6.35 mm, outer bull 15.9 mm, treble ring 99 to 107 mm, double ring 162 to 170 mm, 20 at the top, the standard order).
4. A pure helper SHALL turn phone motion samples (tilt and a forward flick) and a mouse pull-and-push into aim, power and wobble.

### 4. Bowling

1. 1 to 6 players, standard ten-pin scoring: 10 frames, two rolls, three in the 10th after a strike or spare. A 5-frame quick game SHALL be an option.
2. A throw SHALL be four numbers: where you stand, aim, speed, curve.
3. The roll SHALL be a deterministic simulation of the ball and ten pins as discs on the lane (ball against pins, pin against pin, the gutter), with a pin hit hard enough tipping over. The same input SHALL give the same result on every engine.
4. The server SHALL run the roll, stamp it with the pins standing before it and the result, and send it once; clients replay it.
5. A pure helper SHALL read a swipe (a list of points with times) into stand, aim, speed and curve, the same code for a phone and a mouse. A very short swipe SHALL give `null`.
6. Straight, fast and curved swipes SHALL roll visibly differently (a test checks the paths differ).

### 5. Draw & guess

1. Being in the drawing corner (`DRAW_CORNER_RECT` on level 26, for at least 2 s) SHALL be joining; walking out SHALL be leaving.
2. With 2 or more in the corner anyone there SHALL be able to press Start. People who come in during a round join at the next round.
3. The drawer SHALL get three words only they see, pick one (15 s, else the first), then draw for 80 s.
4. Only the drawer SHALL send strokes, in small batches (about 10 a second). Strokes go to everyone else in the game.
5. Guesses: matching SHALL ignore case, spaces and a trailing "s". A wrong guess SHALL show to everyone. One letter off SHALL say "close" only to the guesser. A right guess SHALL say "<name> got it" to everyone; after that the guesser's lines SHALL go only to the drawer and others who got it.
6. Hints: the letter count as blanks from the start, one letter at half time, another at three quarters.
7. The round SHALL end when everyone has guessed or time runs out, showing the word and the round's points.
8. Points: a right guess 100 for the fastest down to 20 near the end; the drawer 25 for each right guess. A game is everyone drawing twice.
9. The word SHALL never reach a guesser's page before it is revealed.
10. A built-in list of about 500 everyday English words SHALL be used; no word repeats in one game.

### 6. The game host on the office room

1. Each station SHALL have seats, spectators (everyone else), whose turn it is, and a phase: idle, lobby, playing, over.
2. `E Join` adds you to a station's lobby; anyone in it can Start, chess with both seats filled (two people, or a person and an agent), darts and bowling with one or more; more can join until then. Chess has two seats. Draw & guess joins by place and starts with 2 or more in the corner.
3. Joining SHALL need you on HQ level 26 (draw & guess: in the corner).
4. Leaving a two-player game SHALL give the other player the win after a short "<name> left" notice. In a group game the rest play on; with one left the game ends.
5. Every move SHALL be checked with the shared rules; a wrong move or a move out of turn SHALL be dropped.
6. The host SHALL keep the secret parts (the draw word and choices) on the server.
7. Timers SHALL run only while a game needs them (draw rounds, chess clocks, notices); with no game live, no timer runs and the room can hibernate.
8. Each station's game SHALL be kept in storage on each change (except stroke batches), so a hibernation wake keeps it.
9. Today's results SHALL be kept per office for the day (UTC): most chess wins, bowling high score, best darts checkout, top draw & guess score, and what is being played now, sent as one board message on change.
10. Traffic: client game messages count under the existing per-socket limits; stroke batches SHALL fit in 2 KB.

### 7. Phone pad

1. A joined person SHALL be able to ask for a pad code; the room SHALL answer with a single-use secret valid for 2 minutes.
2. The QR link SHALL be `<worker>/pad/<code>`; the Worker SHALL send it to `/pad.html?p=<code>`.
3. The phone SHALL redeem the secret on the office socket and get a pad token for reconnects. A pad socket SHALL not count as a person and SHALL act only for its owner.
4. The pad page SHALL show the owner's name, connected or not, and the game's score line, and switch mode by the game the owner is in: darts (point the phone to aim, a quick jab toward the board to throw; motion permission asked with a "Turn on motion" button; without motion, touch: press where you aim, pull down, flick up), bowling (drag the ball to stand, swipe up to throw; faint trail afterwards; touch only), draw (a canvas with 6 colours, 2 sizes, eraser, undo, clear while the owner draws; otherwise the drawing live and a guess box).
5. When the phone drops, the owner's page SHALL be told, so control goes back to the mouse.
6. The pad page SHALL work on iOS Safari and Android Chrome over HTTPS.
7. The pad SHALL follow the app's professional look (system font, neutral surfaces, purple accent, no pink).
