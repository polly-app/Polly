# Requirements Document

## Introduction

Part 3 of the Game Room. What people see and do on level 26: walking up to a station, joining, the lobby, and playing chess (with a friend or an idle agent), darts, bowling and draw & guess, with the 3D pieces that move, the game screens' pictures, the cameras, the HUD and the phone pad QR. Also the backend's chess session for agents. Builds on `game-room-floor` (positions, fixed pieces) and `game-room-server` (rules, messages, pad).

**Out of scope:** agents in darts, bowling or draw & guess; ranked ladders; history past the day; Halloween dressing.

## Requirements

### 1. Joining (all four)

1. Near a station the HUD SHALL show one prompt, "E  Join chess" (or darts, bowling). The world screens SHALL show only the game.
2. Joined people SHALL see a small lobby card (who is in, Start with 2 or more, Leave). More can join until Start.
3. In the drawing corner the lobby card SHALL show by being there; no key.
4. Everyone else on the floor SHALL be able to watch: the 3D view and the game's screen. Watchers cannot send input.
5. In a game, Esc SHALL leave after a confirm ("Leave the game?"). In a lobby, Esc SHALL only free the cursor; the card's Leave leaves.
6. Draw & guess SHALL need a shared office; alone, the corner SHALL say "Draw & guess needs friends in a shared office". Chess against an agent, darts and bowling SHALL also work alone.
7. The game board by the lift SHALL show what is being played now and today's bests (content only, no prompts).

### 2. Chess

1. E at a free chair sits you down; the camera moves above and behind your side of the board.
2. Click a piece then a square, or drag it. Legal squares show a soft ring; the last move is tinted.
3. Promotion asks which piece. Check, checkmate, stalemate and draws are said in the HUD, briefly and quietly.
4. The HUD SHALL show the move list (SAN), whose turn it is, Offer draw and Resign. "10 minutes each" is an option at setup.
5. Pieces: a classic Staunton-style set turned from profiles (lathe geometry; the knight shaped), cream and walnut, instanced or merged; captured pieces stand beside the board. A moved piece glides and lands.
6. "Play an agent" at the table SHALL list your idle agents (a working one is not offered; hovering says "Busy"). The agent SHALL walk over (or appear at the lift and walk) and sit opposite.
7. On its turn the agent gets the position and legal moves and answers through a game tool, with a short remark shown as a speech bubble over its head.
8. An illegal answer is refused and asked again once with the legal moves; a second wrong answer plays a random legal move, marked in the move list.
9. The agent's turn waits at most 60 s, on the office harness with model and effort Auto, in a short session of its own (its work chat stays clean). If the agent gets real work, it says "I've got a task, back in a bit" and the game waits, or you end it.
10. In a shared office the agent's moves go only through its owner's page, the same way the meeting agent works.

### 3. Darts

1. At the oche the camera stands behind the line looking at the board.
2. With a phone pad: pointing the phone aims a small cross on the board, a quick jab throws.
3. Without: move the mouse to aim, press, pull down and push up fast to throw.
4. Darts stick where they land with a slight bounce; the score screen lists each player's remaining score, this turn's three darts and "Bust". After the third dart the darts are pulled and the next name comes up.

### 4. Bowling

1. On the approach the bowler stands where the swipe's ball was dragged.
2. Phone: swipe up on the pad. Without: the same swipe with mouse or trackpad on the screen, read by the same code.
3. The ball rolls, visibly spins, and hooks late with curve; pins scatter, knock each other and tip over with a short fall (the shared sim's frames).
4. The camera sits behind the bowler, follows the ball part way, then holds on the pins until they settle.
5. Pinsetter: a sweep bar drops and clears fallen pins; after the first roll the standing pins are lifted and set back; after the second a full rack comes down. Short and smooth, no pause in the game.
6. The ball comes back up the return a few seconds after the roll and settles in the rack. Each player's ball colour comes from the rack.
7. The overhead score screen shows the sheet: names, frames, X, /, running totals.
8. Callouts "Strike", "Spare", "Split", "Gutter" show briefly and quietly in the HUD.

### 5. Draw & guess

1. The corner's big screen and a panel on each player's screen show the drawing stroke by stroke.
2. The drawer sees three words, picks one, then draws on the phone pad or on a drawing panel with the mouse (6 colours, 2 sizes, eraser, undo, clear).
3. Everyone else gets a guess bar at the bottom: type, Enter. A guess feed shows wrong guesses, "Sam got it", and "close!" only to you.
4. Blanks for the letters from the start; letters appear at half and three-quarter time; a timer in words and a thin bar.
5. A small leaderboard on the screen's side and in the panel's corner (rank, name, points, a mark for who guessed this round). Between rounds and at the end, the full list; the end shows the top three.

### 6. Phone pad pairing

1. In a game that takes a phone, the HUD SHALL offer "Play with your phone" with a QR (the pad link, 2 minutes, single use) and the link in words.
2. When a pad connects the HUD says "Phone connected"; when it drops, "Phone disconnected, using the mouse".

### 7. Look and cost

1. HUD parts follow the professional look (`#design`): white cards with soft shadows, system font, purple accent, state in words, no dots, no pink.
2. Nothing runs per frame for a station with no game and nobody near; game screens redraw only on change.
3. The floor SHALL stay inside the indoor budget with a game running (`?perf`).
4. Keys used: E (join, sit), Esc (leave), Enter (guess bar), and in bowling the arrow keys or A and D to choose where to stand. Check `onShortcut(` and `code === "Key` before taking a key.
