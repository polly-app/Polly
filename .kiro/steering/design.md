# Polly: UI design

Polly is a serious work app that happens to be a 3D world. The 2D UI (tablet, panels, HUD, Mac app chrome) uses a **professional** look: neutral surfaces, hairline edges, system type, one accent used sparingly. The owner asked for it on 2026-11-19, replacing the earlier **Sticker + Puffy** style (2026-11-17, `design-lab/DIRECTION.md`), which read as a children's app. The `--pf-*` token names and `.pf-*` classes were kept, so every screen follows the tokens. 3D art direction is separate: `#3d-art-direction`.

## Palette

| Token | Value | Use |
| --- | --- | --- |
| accent | `#5b4bff` (brand purple) | the one filled button per surface, selection, focus rings, counts |
| ink | `#17151f` | text |
| muted | `#6c6979` | secondary text, icons |
| card | `#ffffff` | cards, inputs, the selected tab |
| card-2 | `#f4f4f6` | wells, hover fills, the tablet sidebar |
| page | `#f7f7f9` | the tablet's page (`--pf-sky`) |
| line | ink at 9% | hairline edges and dividers |

- Brand colours (`brand.ts`, `base.css`, `Brand.swift`, kept in sync, see tech hard rule 2) stay as they are; the UI uses purple as the accent and the others only in illustrations (the map) and the 3D world.
- Status colours: good `#16a34a`, warn `#d97706`, bad `#dc2626` (in `puffy.css`).
- **No pink**, anywhere.

## Type

- UI and headlines: the system font (SF Pro on the Mac), via `--pf-font` and `--pf-display`. Weights 400 to 700; 600 for labels and titles, 700 only for page titles.
- Sizes: page title 26 px, section titles 15 to 18 px, body 13 to 14 px, small labels 11 to 12 px.
- Anton and Urbanist stay bundled for in-world signs (3D textures) only. Do not load fonts from the internet.
- No serif or italic type.

## Shapes and parts

- Radii: 8 px (buttons, inputs, tabs), 12 px (cards), 14 to 16 px (floating panels). Pills only for counts and keycaps.
- Cards: white with a hairline edge and a soft, short shadow (`--pf-card-shadow`). No glossy highlights, no inner shading, no tilt.
- Buttons: one solid accent button for the main action (`.pf-btn`); everything else is a white button with a hairline edge (`.pf-btn-soft`) or a quiet text button. No bounce or scale on hover: a fill change only.
- **No status dots or pulsing dots**, anywhere (the owner dislikes them). State is a word in a tinted badge (`.hub-state`), or plain text. `.pf-dot` renders nothing.
- No "Online" style status pills. Show status only when something is wrong (the Mac toolbar's `StatusChip` is empty while the backend runs).
- People and agents show as **sticker portraits** (`hub/Face.tsx`): a head-and-shoulders cut-out of their Rocketbox avatar (`public/models/characters/portraits/*.webp`, made by `scripts/characters/portraits.mjs` from Rocketbox's own preview renders), with a white sticker edge and a soft shadow, popping out of the top of a soft round tile. Polly the companion stays a parrot.

## Agent chat

- `hub/chat/AgentChat.tsx`, after AionUi, t3code and KiroCrew. One centred reading column (46rem): your messages right in a quiet bubble; replies as full-width Markdown; steps (tools, thoughts, file writes, from the backend's ACP stream) as dense one-line rows grouped between messages, open while running and folded to "Worked through N steps" when done; permission asks and questions inline; a live "Working for 1m 05s" line; a quiet note when a message gets no reply.
- Below the column: the plan strip ("Plan 2/5", from ACP plan updates) and one composer whose Send turns into Stop. In demo mode (no backend) only plain messages show.

## Map

- A big canvas (the island, or one floor's real plan drawn from its layout: walls, core, furniture, desks, everyone where they are) and a sidebar: the floor directory (click to show a plan, again to go there) and "Find someone".

## Title screen

- The office opens on a title screen (`office/intro/`) over a short looping film drawn live by the real scene: a push in on the HQ skyline, the player crossing the plaza to the doors, walking into the lobby, stepping off the lift on the top floor, and seated in the CEO's chair. Hard jump cuts between moving shots (three black frames hide each cut's placement and floor switch); a dip to black only where the loop restarts. Floors warm ahead of their cut; a shot holds while the next floor gets ready.
- The app icon (`web/public/brand/app-icon.png`, rendered from the Mac app's AppIcon) sits above the copy, low on the left over a dark scrim; one white **Enter office** button (Enter or Space). Name tags are hidden while the menu is up.
- After Enter a loading bar takes the button's place. It follows the real work: files (`useProgress`), the player's character, and compiling the scene's materials (`IntroWarmup`). Then the menu fades and the camera flies down to the player as before.
- While the intro is up its key guard (registered first, in `main.tsx`) keeps keys from the world, and the world's UI is hidden. `?skipIntro` skips it (development).

## Tablet

- A 3D iPad (`office/hub/device/`) with the screen kept as DOM so text stays sharp.
- Screen layout: a sidebar of sections (icon, name, count, number key 1 to 6) and a main column with the page title, one line of context and Close (Esc). People is one list, a row per person.
- No hands. It holds still once raised and fills the window 16 px from the edges, below the Mac toolbar (`--hud-top`).
- Keys: Tab opens and closes, E and Esc work, focus moves into the screen, `prefers-reduced-motion` is respected.

## HUD

- Clean and minimal: the world is the picture. Two places only:
  - **Bottom centre, the dock**: Tablet (the one filled button, with its count and Tab), Staff, Map (M), You / character (P), then the camera toggle (walk / world view, C) and the keys panel (H). Panels opened from the dock sit just above it, one at a time.
  - **Bottom left, the minimap**: a round window on the island drawing, north up, centred on the player; a click or M opens the full map.
- Hints (look around, desk tablet, department plots) are short, centred, and fade.
- Nothing sits under the Mac app's see-through toolbar: anchor top-placed UI at `var(--hud-top)` (62 px in the app, 14 px in a browser; `?native` previews it).
- Keys in use include Tab (tablet), E (enter or act), Esc, F (full screen), C (camera), G (go to who needs you), H (keys), M (map), P (character), X (mute), B (build a department). Search `onShortcut(` and `code === "Key` in `web/src` before taking a key.

## Mac app chrome

- The toolbar is see-through over the office: the wordmark, a compact glass segmented control for the sections (selected segment is a white capsule; ⌘1 to ⌘5), and on the right only a status button when the backend is starting, offline or failing.
- The office's native loading screen is dark with a small spinner, so it fades straight into the title screen.

## Themes

- `default` is the one to design for. A `data-theme="halloween"` night style exists, but Halloween is on hold. Keep it from breaking; do not polish it unless asked.

## How to explore new looks

- Try bigger new styles on a stand-alone page in `design-lab/` with several variants side by side before changing the app, unless the owner asks for the change directly.
- The owner shares numbered inspiration images and expects variants built from them.
- Avoid "AI slop": no gradients on text, sparkles, decorative glows, or toy-like shapes.
