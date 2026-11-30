# Requirements Document

> Superseded by game-room-server and game-room-play. Kept for history; see "Changed from plan" in design.md.

## Introduction

This spec builds on `multiplayer-presence`. Two people play table tennis in the HQ game room, at the existing table-tennis table (`interior/furniture.ts`, placed on the Amenity floor by `interior/specialLayout.ts`). A phone can be the paddle.

It is built as a small game kit, so a second game can be added later. Only table tennis is in scope now.

Each match runs in its own Durable Object (`GameRoom`), started by the office Durable Object. So 60 Hz traffic stays off the office object. The server is in charge of the ball. The physics lives in the shared TypeScript module (`web/src/shared/net/`, from `multiplayer-presence`), so the client runs the same code to predict.

**Terms.**
- Match: one game of table tennis between two players, in one `GameRoom`.
- Player: one of the two people playing. Spectator: anyone else watching.
- Tick: one 60 Hz server physics step.
- Hit: the moment a paddle meets the ball.
- Phone paddle: a phone paired to a player, sending its orientation as that player's input.
- Kit: the shared shape every game follows (rules, physics, inputs, view).

## Requirements

### 1. Starting a match

1. A person SHALL be able to take an end of the table by walking up to it and pressing a key.
2. WHEN both ends are taken, the office object SHALL start a `GameRoom` for the match and send both players its address.
3. A player SHALL be able to leave the match. The other player SHALL win by forfeit, after a short "opponent left" notice.
4. Only one match SHALL run at the table at a time.
5. While playing, the player's avatar SHALL stand at their end and normal walking SHALL be off.

### 2. Physics and server authority

1. The server SHALL simulate the ball at 60 Hz.
2. The server SHALL broadcast match state to players at 20 to 30 Hz.
3. The physics SHALL live in the shared module. The server and client SHALL run the same code.
4. The physics SHALL be deterministic for the same inputs: no `Math.random`, no wall-clock time inside a step.
5. The ball SHALL bounce on the table and the net, and leave play off the floor or out of bounds.

### 3. Netcode

1. A player SHALL predict their own paddle locally with no wait.
2. The opponent's paddle SHALL be smoothed.
3. The ball SHALL be extrapolated on the client and corrected from the server without visible snaps in normal play.
4. The hitter's client SHALL report the hit.
5. The server SHALL sanity-check each hit against timing and reach. A failed check SHALL be refused and the ball SHALL continue on the server's path.
6. With roughly 50 ms of ping, the game SHALL feel responsive: your own paddle never lags, and a hit you see is a hit the server accepts.

### 4. Rules and HUD

1. Games SHALL be played to 11, won by 2.
2. Serve SHALL rotate every 2 points, and every point from 10-10.
3. A serve SHALL bounce once on each side. A ball touching the net on a serve and landing in SHALL be served again.
4. A HUD SHALL show the score, who serves and the ping.
5. At the end, the HUD SHALL show the winner and offer a rematch or leave.

### 5. Controls

1. On a Mac, mouse or trackpad SHALL move the paddle by default.
2. Moving faster SHALL hit harder. The paddle angle SHALL shape where the ball goes.
3. Esc SHALL leave the match after a confirm.

### 6. Phone paddle

1. A player SHALL be able to show a QR code for a phone paddle.
2. The QR SHALL hold a short-lived, single-use pairing link: `https://<worker>.workers.dev/paddle/<code>`. It SHALL expire after about 2 minutes or on first use.
3. The phone page SHALL have a "Tap to connect" button. It SHALL ask for DeviceMotion and DeviceOrientation permission on that tap (iOS only grants it after a tap, and only over HTTPS).
4. The phone SHALL send orientation at about 30 Hz to the `GameRoom` as that player's input.
5. The phone page SHALL have a short calibrate step ("hold it like a paddle, tap").
6. The phone SHALL show the score and whether it is connected.
7. WHEN the phone disconnects, control SHALL go back to the mouse.
8. A phone page SHALL work on iOS Safari and Android Chrome.

### 7. Spectators

1. Anyone in the game room who is not playing SHALL watch the match.
2. Spectators SHALL get updates at a lower rate (about 10 Hz), smoothed.
3. Spectators SHALL NOT be able to send inputs.

### 8. Budget

1. Inputs SHALL be sent at most 30 Hz per player.
2. Nothing SHALL be sent while idle: no input when the paddle is still, no broadcasts when no match is running.
3. The design SHALL show the free Workers plan request cost of one match.
4. A `GameRoom` with no players SHALL end and stop all timers.

### 9. Game kit

1. Table tennis SHALL be written against a small kit interface: state, input, step, rules, encode and decode.
2. The server `GameRoom` SHALL run any game that follows the kit, by id.
3. Adding a second game SHALL need no change to `GameRoom` or the office object besides a registry entry.

### 10. Looks and themes

1. The match SHALL use the existing table model. Paddles and the ball SHALL be new, small models.
2. Everything SHALL work in both themes. Colors SHALL come from brand tokens.
3. The game SHALL stay within the scene's performance budget.

### 11. Tests

1. vitest SHALL cover the physics (bounces, net, out), rules (scoring, serve rotation, deuce, let), hit checks, and prediction and correction.
2. Pool-workers tests SHALL cover `GameRoom`: start, inputs, hit accept and refuse, scoring to 11, forfeit, spectator rate, pairing codes, idle shutdown.
3. Tests SHALL need no account and no network.

### Done when

Two people on different machines finish a game to 11, one of them using a phone as the paddle. It feels responsive with roughly 50 ms of ping.
