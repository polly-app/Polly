# The Game Room: four games on the Amenity floor

## Why

The Amenity floor (HQ level 26) is where people go when they're bored, but nothing there says so.
Its two glass meeting rooms do the same job as the Meeting floor (level 28). The one game, table
tennis, stands in the open by the east glass, and a test match between two browsers showed it
isn't fun yet. The ball was hard to see, your own head covered a third of the view, the opponent's
paddle sat flat on their chest, and points scored themselves while nobody played.

The floor becomes the **Game Room**: four simple, popular games to play with friends you invite
to the island, and one game, chess, that you can also play against an agent that has nothing to
do. Table tennis is removed. Two of the friend games use your phone as the controller, each in a
different way (flick and swipe).

| Game | Who plays | Controls | Phone |
|---|---|---|---|
| Chess | 2: a friend, or an idle agent | Mouse or trackpad | No |
| Darts | 2–4 friends | Flick the phone to throw | Yes, mouse fallback |
| Bowling | 2–6 friends | Swipe on the phone | Yes, mouse or trackpad fallback |
| Draw & guess | 2–8 friends in the drawing corner | Draw on the phone or screen, type guesses | Optional, for drawing |

Only chess has agents. Darts, bowling and draw & guess are for people.

## The floor

### Name

The floor is called **Game Room** everywhere a person reads it: the tablet's floor list, the
map, the floor label, the directory and the Settings toggle ("Game Room floor", today "Amenity
floor"). Internal ids (`AMENITY_LEVEL`, `amenity`, the lightmap file names) can stay as they are,
so the rename doesn't spread through the code.

### Layout (Plate_1, 27.2 m across)

Out of the lift, the floor reads as four game areas round a snack bar:

- **Chess room** (the north glass room on the west side, today Meeting room A): two chess tables,
  each with two armchairs, a floor lamp and a side table. It's quiet and glassed in, with room
  to stand and watch.
- **Darts room** (the south glass room, today Meeting room B): the dartboard hangs on the deep
  green feature wall the two rooms share, where the display is now. Next to it is a slim score
  screen, with the throw line (oche) set into the floor 2.37 m from the board. Behind the line
  are bar-height stools and a high table for people waiting.
- **Bowling lane** (the east side, where table tennis is now): one lane running front to back
  along the east glass. Players stand at the front by the window and bowl toward the back of the
  floor. A settee and the ball return are beside the approach. See *Bowling* below for the lane
  itself.
- **Drawing corner** (the middle, today the common lounge): a big free-standing screen, like the
  Meeting floor's S4 panel, with a sofa and armchairs facing it on a rug. The game runs on this
  screen.
- **Snack bar** (the front, today the cafeteria): stays as it is.
- **Game board** by the lift: a wall screen showing what's being played now ("Chess: Adi vs Sam
  · Bowling: 3 playing") and today's bests (most chess wins, bowling high score, best darts
  checkout, top draw & guess score). It shows content only, with no prompts on it.

**Removed:** the table-tennis table and its two watching groups, the meeting tables and chairs
in the two glass rooms, and the two displays on the green wall.

**Kept:** the glass partitions, the green feature wall, the cafeteria and the plants.

### Building notes

- Placements live in `web/src/office/interior/specialLayout.ts` (`amenityFurniture`,
  `amenityFeatures`, `amenityZones`). Its validator (the `need(...)` checks) changes with them:
  no meeting rooms, no game table, plus one check per game area.
- New pieces are code-built like the rest of the kit (`furnitureKit.ts`, sizes in
  `FURNITURE_SIZE`, budgets in `FURNITURE_TRIANGLES`). Repeated small parts (pins, chess pieces,
  darts) are instanced.
- Layout changes mean a lightmap re-bake (`pnpm bake`, `amenity-default.webp` and
  `amenity-halloween.webp`) and new floor contact stamps (`pnpm bake:ao`, `FloorShade`). A test
  fails on a stale bake.
- Design and check in the default theme. All colours come from brand tokens and the palette, so
  the Halloween theme still works without extra dressing.

## Joining a game (all four)

- Each game has a **station**: a chess table, the throw line, the bowling approach, the drawing
  corner. Walking up to one shows a prompt **in the HUD** ("E  Join bowling"). The world screens
  show only the game.
- People who join wait in a small lobby card. With 2 or more, anyone can press **Start**, and
  more people can join until then. Draw & guess is different: entering the corner is joining (see
  below).
- During a game, everyone else on the floor can watch: the 3D view plus the game's own screen.
  People watching can't send input.
- **Esc** leaves after a confirm. In a two-player game, leaving gives the other player the win
  after a short "Sam left" notice. In a group game, the rest play on.
- Darts, bowling and draw & guess need a shared office with friends. Chess against an agent also
  works alone.
- Results go to the game board by the lift, kept per shared office for the day.

## Chess

**Opponents:** a friend, or one of your agents that is idle. An agent that is working doesn't
appear in the list ("Busy" if you hover it).

**At the table:**
- Press E at a free chair to sit down. The camera moves above and behind your side of the board.
- Click a piece and then a square, or drag it. The squares it can move to show a soft ring, and
  the last move is tinted.
- Promotion asks which piece. Check, checkmate, stalemate and draws (repetition, 50 moves, not
  enough material) are announced in the HUD.
- The HUD shows the move list (Nf3, e5…), whose turn it is, **Offer draw** and **Resign**.
- There's no clock by default. "10 minutes each" is an option when the game is set up.

**Pieces and board:** a classic Staunton-style set, turned from profiles (lathe geometry), in
cream and walnut on an inlaid board on a low table. Captured pieces stand beside the board.

**Against an agent:**
- Choose "Play an agent" at the table and pick one of the idle agents. It walks over and sits
  down opposite you.
- On its turn, the agent gets the position (FEN, the moves so far and the list of legal moves)
  and answers with a move through a game tool, plus a short remark if it wants. The remark shows
  as a speech bubble over its head ("Taking the knight, I like my bishops here").
- An illegal move is refused, and the agent is asked again with the legal moves listed. If the
  second answer is also wrong, a random legal move is played and marked in the move list.
- The agent's turn waits at most 60 s. It uses the office harness with its model and effort set
  to Auto.
- The game runs in a short session of its own, so the agent's work chat stays clean. If the agent
  gets real work during the game, the work comes first: it says "I've got a task, back in a bit"
  and the game waits, or you can end it.
- In a shared office, the agent lives on its owner's Mac. Only the owner's page talks to the
  owner's backend, the same way the Meeting floor's agent works (`meeting/agentBridge.ts`).

**Rules engine:** chess.js (BSD-2) for legal moves and game end, in the shared module, so the
server and the client agree.

## Darts

**Players:** 2–4 friends, taking turns, with three darts each turn.

**Game:** 301. Each turn takes your score away from 301, and the first to reach exactly 0 wins.
A turn that would go below 0 is a **bust** and scores nothing. No double is needed to finish.

**With the phone:**
- Pair the phone with the QR in the HUD (see *Phone pad*). The phone screen shows a dart and
  your score.
- **Aim:** tilt the phone, and a small aiming cross moves on the board on the big screen.
- **Throw:** flick the phone forward. A soft flick drops the dart low and a hard one sends it
  high. Wobble at release spreads it, so a clean flick lands where you aimed.
- This is the one game that needs the phone's motion sensors. The phone page asks for motion
  permission with a "Tap to start" button, as iOS requires.

**Without a phone:** move the mouse to aim, then press, pull down and push up quickly to throw.
The push speed works like the flick.

**On screen:**
- The 3D board shows darts sticking where they land, with a slight bounce.
- The score screen lists each player's remaining score, this turn's three darts and "Bust".
- After the third dart, the darts are pulled from the board and the next player's name comes up.

**Network:** a throw is a few numbers (aim point, flick strength, wobble). The server checks it's
your turn, works out where the dart lands from those numbers and a seeded random spread, and
sends the result to everyone. Turns mean nothing has to run 60 times a second.

## Bowling

### Controls: swipe

The phone screen shows the ball at the bottom and a small picture of the lane above it.

- **Choose where you stand:** drag the ball left or right before throwing. The bowler on the
  approach moves with it.
- **Throw:** swipe up from the ball.
  - **Direction:** the swipe's angle is the aim. Straight up rolls straight down the lane.
  - **Speed:** how fast your finger is moving when it lifts sets the ball speed. A lazy swipe makes
    a slow ball that drifts more.
  - **Curve:** a swipe that bends curves the ball the same way, and the more it bends, the more
    the ball hooks. It's measured as how far the middle of the swipe sits off the straight line
    from start to end, relative to the swipe's length.
- A very short swipe doesn't count, so the ball is never thrown by accident.
- After the throw, the phone shows a faint trail of your swipe, then your frame's score.
- The phone needs only touch, with no motion permission.

**Without a phone:** the same swipe with the mouse or trackpad on the screen. It's the same
gesture and the same code that reads it.

### Game

- 2–6 friends, in standard ten-pin scoring: 10 frames, two rolls each, three in the 10th after a
  strike or spare.
- **Quick game (5 frames)** is an option at Start.
- The overhead score screen shows the usual sheet: names, frames, strikes (X), spares (/) and
  running totals.

### The lane (make it look good)

The lane should be the best-looking thing on the floor: a small real bowling alley, not a strip
of colour.

- **Size:**
  - About 12 m from the foul line to the head pin, two thirds of a real lane (18.29 m). That keeps
    the ball's roll short and lets it fit on the plate.
  - The lane is regulation width (1.05 m), with a 0.24 m gutter each side.
  - A 4 m approach in front.
  - It runs front to back along the east glass. On Plate_1 (`|x| + |z| ≤ 21.7`), a lane centred
    near x = 11 has about 19 m of length, which fits the approach, lane, pin deck and pit. The
    spec settles the exact spot, and the validator checks it.
- **Lane surface:**
  - Light maple boards (39 narrow strips with fine seams) under a clear glossy finish, so the
    lights and the pins reflect softly down its length.
  - The approach is the same wood, with a slightly matte finish.
- **Markings:**
  - Two rows of small inlaid dots on the approach.
  - A crisp foul line.
  - Seven dark targeting arrows in a V about 4.5 m down the lane.
  - A second row of dots just before the arrows.
- **Gutters and capping:** rounded channels each side in a darker material, with a raised
  capping strip between this lane and the wall.
- **Pins:**
  - Ten white pins in the triangle, each with the real profile (38 cm tall, turned from a
    profile).
  - Gloss white with two red stripes at the neck.
  - Instanced. They stand on a pale pin deck with spot marks.
- **Pit and masking unit:**
  - Behind the pins, a dark pit with a black curtain.
  - Above it, a masking panel across the lane end, lit from below so the pins glow. It carries a
    quiet pattern in brand colours, not a logo wall.
  - Lights under the panel's front edge light the pin deck.
- **Pinsetter:**
  - Between rolls, a sweep bar drops and clears the fallen pins.
  - After the first roll, the standing pins are lifted and set back down.
  - After the second roll, a full rack comes down.
  - Short, smooth motions with no pause in the game.
- **Ball return:** a hooded return beside the approach. The ball rolls back up it a few seconds
  after the roll and settles in the rack.
- **Ball rack:** five balls in a few brand-token colours with finger holes. Each player's ball
  colour comes from the rack.
- **Seating:** a settee and a small table beside the approach for the people waiting.
- **Overhead screen:** the score sheet, hung above the approach facing the players.

### Play feel

- **Ball:** rolls, then hooks late if the swipe had a curve. You can see it spin.
- **Pins:** scatter and knock each other down. Ball against pins and pin against pin are
  simulated as discs on the lane. A pin hit hard enough tips over with a short animated fall.
- **Camera:** sits behind the bowler during the roll and follows the ball partway, then holds on
  the pins until they settle.
- **Callouts:** "Strike", "Spare", "Split" and "Gutter" appear in the HUD, briefly and quietly.

**Network:** a throw is four numbers (where you stood, aim, speed, curve). The roll and the pins
are a deterministic simulation in the shared module. The server checks the turn, stamps the throw
and sends it out, and every screen replays the same roll, so one message covers a whole roll.

## Draw & guess

### The corner is the game

- The drawing corner is a space on the floor, a rect in the shared module like the Meeting hall
  (`MEETING_HALL_RECT`).
- Walking or sitting inside it puts you in the game, and walking out takes you out. You don't
  press a key.
- The game starts when two or more people are in the corner and someone presses Start. Anyone who
  walks in during a round joins at the next round.

### A round

1. **The drawer chooses.** The person whose turn it is gets three words to choose from, which only
   they can see. The others see "Adi is choosing a word…".
2. **Drawing:**
   - 80 seconds to draw. Draw on the phone (pair with the QR) or on a drawing panel that opens on
     the drawer's screen, with mouse or trackpad.
   - Tools: 6 colours, 2 brush sizes, eraser, undo and clear.
3. **Everyone sees it:** the drawing appears stroke by stroke on the corner's big screen and in a
   panel on every player's own screen.
4. **Guessing:**
   - Everyone except the drawer gets a **guess bar** at the bottom of the screen. Type and press
     Enter.
   - A wrong guess shows in the guess feed for everyone ("Sam: house").
   - A near guess (one letter off) shows "close!" only to the person who typed it.
   - A right guess shows "Sam got it" to everyone, and the word itself is never shown. After that,
     Sam's messages are seen only by the drawer and the people who have also guessed it, so nobody
     gives it away.
   - Matching ignores case, spaces and a trailing plural "s".
   - Hints: the word's letter count shows as blanks from the start. One letter is revealed at half
     time and another at three quarters.
5. **The round ends** when everyone has guessed or time runs out. The word is shown with
   everyone's points for the round.

### Points and leaderboard

- **Guessers:** 100 points for the fastest right guess, down to 20 near the end of the time.
- **Drawer:** 25 points for each person who guesses right. A drawing nobody gets scores nothing.
- **During play:** a small leaderboard on the side of the big screen and in a corner of each
  player's panel (rank, name, points, a mark for who has guessed this round).
- **End of the game:** a game is everyone drawing twice. Between rounds and at the end, the
  screen shows the full list, and the end shows the top three.
- **Game board by the lift:** shows today's top score.

### Words and traffic

- **Words:** a built-in list of about 500 everyday English words (objects, animals, food,
  places, actions), with no agents or network calls. Words already used aren't repeated in the
  same game.
- **Traffic:** only the drawer sends, sending strokes as small point batches about 10 times a
  second. Guesses are short messages. The server keeps the word, checks guesses and scores, so
  the word never reaches a guesser's page before it's revealed.

## Phone pad (shared)

One **phone pad** page serves every game that uses a phone:

- **QR pairing:** the HUD shows a QR with a short-lived, single-use link (`/pad/<code>`, about
  2 minutes or first use), and the phone redeems it for a token for its player's seat.
- **One page, three modes:** darts (motion: tilt to aim, flick), bowling (touch: swipe) and
  draw & guess (touch: drawing canvas). The game you're in picks the mode.
- **Always on the pad:** your name, connected or not, and the game's score line.
- **Phone drops:** control goes back to the mouse with a short HUD note.
- **Works on** iOS Safari and Android Chrome over HTTPS. A phone test on both is part of done.

The table-tennis paddle page and its pairing were removed with table tennis (see below). Their
design still holds up and can be followed: the page asked for motion permission on a "Tap to
start" tap, the pairing code was the match name plus a random part, and the phone's input went to
the game's room and on to its player's Mac.

## Table tennis is removed

Table tennis and everything built only for it are gone:

- the game and its physics, rules, hit checks and codec (`web/src/shared/net/games/`), with the
  real-time game kit (`kit.ts`, `registry.ts`, `StateHistory`, rewind and replay)
- the match protocol and the table messages (`web/src/shared/net/table.ts`)
- the server's `GameRoom` Durable Object and the office's table (`server/src/gameRoom.ts`,
  `server/src/table.ts`), the `/paddle/<code>` and `/api/paddle/redeem` routes and the `Game`
  binding. A `v3` migration in `server/wrangler.jsonc` deletes the `GameRoom` class (and any match
  it stored) on the next deploy
- the client game layer and HUD (`web/src/office/games/`)
- the phone paddle page (`web/paddle.html`, `web/src/paddle/`) and the `uqr` QR library
- the `gameTable` furniture piece, its palette colour and its floor contact stamp. The game
  room's two seating groups stay, round a clear middle

The office socket's channel for features' messages (`extraHandlers` and `sendExtra` in
`multiplayer/session.ts`) stays: the Meeting floor uses it, and the new games can too.

The new games are turn-based or event-based: one move, throw, stroke batch or guess at a time,
with nothing to simulate 60 times a second. They need a **game room** of their own on the server,
a Durable Object per game, much simpler than the old one:

- seats and spectators
- whose turn it is
- checks each move with the game's rules from the shared module
- sends the result to everyone
- keeps the secret parts (the draw & guess word) on the server
- shuts down and stops its timers when nobody is in it

Every game is rules plus a codec in the shared module, so the server and the client use the same
code. The spec designs this room.

## Out of scope

- Agents in darts, bowling or draw & guess.
- Ranked ladders, history beyond the day, or accounts.
- Real-time physics games. Table tennis is gone, and nothing replaces it with another 60 Hz game.
- Voice chat in games beyond what the shared office already has.
- Halloween-specific dressing for the new pieces.

## Done when

- The floor reads as the **Game Room** in the tablet, map and label, with the chess room, darts
  room, bowling lane, drawing corner, snack bar and game board as laid out above. The validator
  passes and the floor is re-baked.
- **Chess:** two friends finish a game on different machines. You finish a game against an idle
  agent that talks a little and never stalls the board.
- **Darts:** three friends finish a game of 301, one throwing with a phone flick and one with the
  mouse.
- **Bowling:** two friends finish a 5-frame game, one swiping on a phone and one on a trackpad.
  Straight, fast and curved swipes visibly roll differently. The lane, pins, pinsetter and ball
  return look and move like a real alley in the default theme.
- **Draw & guess:** four people in the corner play a full game (everyone draws twice), one
  drawing on a phone. Guesses, "close!", hints, points and the leaderboard all work, and the word
  never leaks to a guesser's page.
- The phone pad works on iOS Safari and Android Chrome over HTTPS.
- The floor stays within the scene's performance budget, measured with `?perf`.
