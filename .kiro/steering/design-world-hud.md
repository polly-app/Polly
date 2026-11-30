---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/explore/**", "web/src/office/intro/**", "web/src/office/games/**", "web/src/pad/**", "web/src/office/OfficeScene.tsx", "web/src/office/main.tsx"]
---

# HUD, title screen, Game Room and keys

2D UI drawn over the 3D world. Tokens and parts: `#design`. 3D look: `#3d-art-direction`.

## HUD

- Clean and minimal: the world is the picture. Two places only:
  - **Bottom centre, the dock**: Tablet (the one filled button, with its count and Tab), Map (M), You / character (P), then the camera toggle (walk / world view, C) and the keys panel (H). Panels opened from the dock sit just above it, one at a time. During a voice call its bar sits above the dock.
  - **Bottom left, the minimap**: a round window on the island drawing, north up, centred on the player; a click or M opens the full map.
- Hints (look around, talk to someone, sit at your desk, department plots) are short, centred, and fade. The talk hint is "E · face · Talk to <name> | state".
- **Prompts go in the HUD, never on world screens.** In-world screens show content only; "F Open …" hints are HUD text.
- While a talk or the desk is staged, the dock and minimap step back and name tags go quiet. At the desk a bar takes the dock's place: "At your desk", Call someone in (the one filled button), Tablet, Stand up (Esc).
- Nothing sits under the Mac app's see-through toolbar: anchor top-placed UI at `var(--hud-top)` (62 px in the app, 14 px in a browser; `?native` previews it).

## Keys in use

Tab (tablet), E (enter or act), Esc, T (start or end a voice call), F (at a wall screen: full screen or its space), C (camera), G (go to who needs you), H (keys), M (map), P (character), X (mute), B (build a department).

- Seated at the meeting table: 1 to 4 (that screen), 0 (the table), Esc or E (stand up), Enter (the meeting chat), hold T (talk to the meeting's agent; the tablet's T toggle never fires there, `hubKeys` `inMeetingSeat`). E at a hall doorway asks to join (`meeting/seatKeys.ts`). F at a hall screen opens its menu (`meeting/screenKeys.ts`).
- **Before taking a key**, search `onShortcut(` and `code === "Key` in `web/src`.

## Title screen

- The office opens on a title screen (`office/intro/`) over a short looping film drawn live by the real scene: the helicopter coming in over the sea and landing on the helipad (`intro/heliFilm.ts`), the player crossing the plaza, the lobby, the lift, the CEO's chair. Hard jump cuts (three black frames hide each cut's floor switch); a dip to black only where the loop restarts. Floors warm ahead of their cut.
- The app icon (`web/public/brand/app-icon.png`) above the copy ("Your agents. Your office. You're the boss." and one line), low on the left over a dark scrim; one white **Enter office** button (Enter or Space), "Set up your office" until setup is done.
- After Enter a loading bar takes the button's place and follows the real work: files (`useProgress`), the player's character, compiling materials (`IntroWarmup`). Then the menu fades and the camera flies down to the player.
- While the intro is up its key guard (registered first, in `main.tsx`) keeps keys from the world, and the world's UI is hidden. `?skipIntro` skips it (development).

## Game Room

- HUD (`office/games/`, `games.css`) follows the tablet's look: white cards with soft shadows, the system font, the purple accent, state in words, nothing drawn on the world screens.
- At a station one prompt ("E  Join chess"); then a lobby card (a kicker such as "Chess · Lobby" or "Draw & guess · 3 here", who is in, Start, Leave, "Play on your own, or wait for others to join."); a leave confirm in a game; short callouts; a station's notice ("Sam left"). Chess's lobby adds "Play an agent" with the agents' faces (a working one says "Busy"). Alone, the drawing corner says "Draw & guess needs friends in a shared office". Joining any game frees the cursor.
- "Play with your phone" (`padCard.tsx`) shows a QR of the pad link with the link in words, then "Phone connected" or "Phone disconnected, using the mouse".
- The phone pad (`web/src/pad/`, `pad.css`) is the same professional look on a phone: white cards on the page grey, purple as the one accent, 44 px touch targets, no status dots. Before a game a small looping picture of pressing Start on the Mac; while playing the page fills the screen and never scrolls. Darts aims where the phone points (or by touch) with a flick meter; a big result pops after a throw (Strike, Treble 20).
- The arcade cabinets, pinball, pool, foosball, ping-pong and air hockey are for looks.
