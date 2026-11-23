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
- Cards: white with a soft, short shadow (`--pf-card-shadow`). No glossy highlights, no inner shading, no tilt.
- The tablet is **borderless** (the owner asked for it on 2026-11-19): no hairline edges or row dividers on its parts. `hub.css` sets `--pf-line` to transparent on the screen; cards and buttons stand off the page with soft shadows, wells and fields are fills, and lists separate rows with spacing and a rounded hover. Focus rings stay. Two edges are kept, drawn with `--hub-edge` (ink at 10%) so the borderless rule does not hide them: the sidebar's right edge (the owner asked for it the same day) and the agent setup panel's grouped lists (harness, folder, session), which read as one hairline card each with rows split by hairlines.
- Buttons: one solid accent button for the main action (`.pf-btn`); everything else is a white button with a hairline edge (`.pf-btn-soft`) or a quiet text button. No bounce or scale on hover: a fill change only.
- **No status dots or pulsing dots**, anywhere (the owner dislikes them). State is a word in a tinted badge (`.hub-state`), or plain text. `.pf-dot` renders nothing.
- No "Online" style status pills. Show status only when something is wrong (the Mac toolbar's `StatusChip` is empty while the backend runs).
- Harnesses show with their own official logos (`agents/HarnessLogo.tsx`, files in `public/logos/harness/` from Lobe Icons 1.104.0), only where a harness is chosen: the setup panel and Settings > Agent harnesses. App-tile marks (Codex, Kiro, Gemini CLI) are drawn as they are; glyph marks sit on a small white tile, and the one-colour ones (OpenCode, Goose, Hermes Agent) take the text colour.
- People and agents show as **sticker portraits** (`hub/Face.tsx`): a head-and-shoulders cut-out of their Rocketbox avatar (`public/models/characters/portraits/*.webp`, made by `scripts/characters/portraits.mjs` from Rocketbox's own preview renders), with a white sticker edge and a soft shadow, popping out of the top of a soft round tile. Polly the companion stays a parrot.

## Agent chat

- `hub/chat/AgentChat.tsx`, after AionUi, t3code and KiroCrew. One centred reading column (46rem): your messages right in a quiet bubble; replies as full-width Markdown; steps (tools, thoughts, file writes, from the backend's ACP stream) as dense one-line rows grouped between messages, open while running and folded to "Worked through N steps" when done; permission asks and questions inline; a live "Working for 1m 05s" line; a quiet note when a message gets no reply.
- Below the column: the plan strip ("Plan 2/5", from ACP plan updates) and one composer whose Send turns into Stop. In demo mode (no backend) only plain messages show.
- A new chat (no messages yet) puts the agent's sticker portrait, a greeting with a grey line under it, the composer and three suggestion cards (icon, the ask, an "Ask" strip) together in the middle, over the same warm wash as Home; once the conversation starts the composer moves to the bottom and the wash softens. Each of the agent's turns (and an ask with nothing before it) opens with its face and name. The header keeps who, Setup, Go to (teleports you to the agent with the map's teleport; the tablet closes on arrival), Computer and Close; Clear shows only once there is something to clear; Talk sits in the composer beside a dark send button.
- Next to the agent's name, its setup: one quiet button with a sliders icon reading "Setup" (or the agent's folder, when one was chosen). An agent's face, card, name tag and chat header never say which harness it runs on (the owner asked for it on 2026-11-19): the harness is a setting, chosen here and later at onboarding. The button opens a panel: the installed harnesses (switching asks first: a new session, the chat stays; the rest are a link to Settings > Agent harnesses) and every setting the harness offers over ACP (`configOptions`: model, reasoning (`thought_level`), mode, and others, in the harness's own groups). Polly lists no models itself. Choices are kept per agent and put back on every new session.
- While the agent works and no step is running yet, one calm line: a soft accent mark and "Thinking" (or the running step's title), never your own message. Files the agent writes show in its folder, not as chat rows; hidden files (a harness's own config) are never reported. Reply actions are icons (Copy) under the text, on hover.
- The composer is a card with a soft shadow, an accent glow on focus, no ring; its key hints show only while it has focus. System writing suggestions are off (`writingsuggestions`, and Writing Tools and inline predictions are off in the Mac app's web views).
- The header has Clear (first, before Computer and Talk). It asks first in a small popover; clearing stops any running turn, cancels its asks, ends the agent's session and empties the saved conversation (`DELETE /agents/{id}/messages`, event `agent.cleared`). The agent starts fresh with the next message; its folder and files stay.

## Map

- A big canvas (the island, or one floor's real plan drawn from its layout: walls, hatched core, furniture, desks, window mullions, everyone where they are) and a sidebar.
- The canvas is a map window (`map/MapViewport.tsx`): drag to pan, scroll or double-click to zoom, and glass controls top right (compass, zoom, fit, show me). A scale bar sits bottom left; the legend is a quiet button bottom right that opens the key. Pins keep their size at any zoom.
- The island reads as a real map: water by depth, a surf line, tree canopy with shade, roads with kerbs and centre lines, towers with roofs. A department's tower takes its accent and is named; every tower has a tooltip and a click goes to its entrance. The HQ carries a card: people, floors, and who needs you (in warn text, no dot).
- The header has the Island / Floor plan switch, a breadcrumb, floor up and down, and "Go to this floor".
- Sidebar: a summary strip (people, working, need you, floors), the floor directory (click shows a plan, a second click or Enter goes there; the selected row says so), and People with search and state filters. Hovering a person lights up their face on the plan.

## Settings

- A connections page, after slice-ai's Integrations page: filter pills (All, Connected, Apps, Services) and a search; a card per connection grouped under "Apps your agents use" (Gmail, Notion, Slack, Linear, Drive, linked through Composio) and "Services Polly runs on" (Voice, Computers, App sign-ins). A card has the real logo on a white tile, the name and who it signs in with, one action (quiet, solid on hover) or a state pill, a two-line blurb, and a footer on how careful it is.
- A card opens a side panel over the main column (Esc closes it): connection state and actions, what agents can do there (reads, once you allow it, asks every time), who can use it, or the service's setup form. Sharing the office and the keys follow in an "Office" group.
- Logos live in `web/public/logos/` and are listed in `settings/connections.ts`; an app without one shows its glyph or first letter.

## Spaces

- A space is an interactive page an agent builds and keeps for you (`office/spaces/`, `.kiro/specs/spaces/`): one per agent, and one shared per team or department. Writing, tables, charts, and things to use (filters, sliders, checklists, calculators). Asked for a change, the agent edits the same page.
- Agents write HTML on the space kit (`spaces/kit/`), which gives it the tablet's look (the page grey, white cards with a soft shadow, ink text, purple for the first series and controls) and draws `data-chart` charts as SVG. Kit colours come from `brand.ts` plus the status colours; no pink.
- It runs in a sandboxed frame with no network (`SpaceFrame.tsx`); the only thing it can do outside is save its own state.
- The space page over the tablet's screen: back, the keeper's face (or a lettered tile for a team or studio), the title, "Ava's space · Version 7 · Updated 2h ago · On Floor 1, screen 2", Close (Esc); the page; at the foot, "Ask Ava to change this space". A space not made yet shows three ideas to ask for.
- Where it opens: a Space button in the chat header, a card in the chat where the agent made or changed it, a Space button on each team, and the Spaces section (shared spaces, people's spaces, and the office's screens with a choice for each).

## Space screens (in the world)

- Two big screens on every HQ office floor (one on a free-standing accent wall beside each desk pod, a credenza under it) and one on every studio floor (on the review wall's twin, across the floor; the studio's own wall is not changed). Ids `L{level}-S1`, `L{level}-S2`; data in `FloorLayout.spaceScreens`. A studio's one is called its "second screen".
- What a screen shows: the user's choice, else the team's space on a team floor, else the studio's space on a studio floor, else the space of the first agent at the desks beside it, else nothing.
- From afar a picture in the page's light colours: the keeper, the title, the summary, up to four highlights, when it changed. A screen with nothing shows the dark empty picture ("No space on this screen", "Walk up and press F to choose one."). Up close, on the floor the player is on, the live page (`spaces/screens/`).
- F in front of a screen opens its space with a "Show on floor 1, screen 2" choice, or the choice itself when the screen shows nothing. The hint: "F Open <title>" or "F Choose a space for this screen". A studio's own wall keeps its F.

## Title screen

- The office opens on a title screen (`office/intro/`) over a short looping film drawn live by the real scene: a push in on the HQ skyline, the player crossing the plaza to the doors, walking into the lobby, stepping off the lift on the top floor, and seated in the CEO's chair. Hard jump cuts between moving shots (three black frames hide each cut's placement and floor switch); a dip to black only where the loop restarts. Floors warm ahead of their cut; a shot holds while the next floor gets ready.
- The app icon (`web/public/brand/app-icon.png`, rendered from the Mac app's AppIcon) sits above the copy, low on the left over a dark scrim; one white **Enter office** button (Enter or Space). Name tags are hidden while the menu is up.
- After Enter a loading bar takes the button's place. It follows the real work: files (`useProgress`), the player's character, and compiling the scene's materials (`IntroWarmup`). Then the menu fades and the camera flies down to the player as before.
- While the intro is up its key guard (registered first, in `main.tsx`) keeps keys from the world, and the world's UI is hidden. `?skipIntro` skips it (development).

## Tablet

- A 3D iPad (`office/hub/device/`) with the screen kept as DOM so text stays sharp.
- Screen layout (2026-11-19, after the owner's Orbix, Asphalt and Nolito references): a soft canvas with two floating cards, the sidebar and the main page (`hub/shell.css`). The sidebar has the Polly logo and a fold button; a search (`/` focuses it; it filters the staff, Enter opens the first match); an OFFICE label over the sections as plain icons and names (the selected one is a soft grey row in dark ink; Needs you has its count; number keys 1 to 8 show only on hover; Settings is 9); a rule, then a foldable STAFF list (who needs you and who is working first, a face and name each and their state when not idle, one click to their chat, "See all" past six); and at the bottom Settings and the office card (an accent wash: "Polly HQ today", working out of everyone and who needs you, the data source when it is not live, a progress bar, then Review or Map beside a dark Chief button). Folded, the sidebar is an icon rail (68 px) with the names in an accent tip on hover; the choice is remembered on the device, and a narrow window is always folded. The main card has a slim header (the section's icon tile, an 18 px title, one line of context, Close Esc).
- Home is the first section and where the tablet opens: a centred greeting ("Good afternoon" over a grey "What should the office work on?") on a warm wash with a fine dot field in the lower corners; a "N requests are waiting" pill when anything does; one composer that sends to whoever you pick (the Chief by default) and opens their chat; and under it, on a frosted tray, the staff as cards. People is a grid of the same cards: face, name, what they are on, then tags (state and role tinted, folder grey; never the harness).
- No hands. It holds still once raised and fills the window 16 px from the edges, below the Mac toolbar (`--hud-top`).
- Beside someone (office/talk, the talk layout): the tablet stands upright at the right (3:4, at most 52% of the window, at least 560 px or 62%), only the person's chat on it with End (Esc) in the header and no Go to; the world on the left is not blurred, and the person's face is held in the middle of that free part, with a name card (name, state, what they are on) low on the left. Under 600 px wide the header's buttons drop to icons.
- Keys: Tab opens and closes, E and Esc work, focus moves into the screen, `prefers-reduced-motion` is respected.

## HUD

- Clean and minimal: the world is the picture. Two places only:
  - **Bottom centre, the dock**: Tablet (the one filled button, with its count and Tab), Staff, Map (M), You / character (P), then the camera toggle (walk / world view, C) and the keys panel (H). Panels opened from the dock sit just above it, one at a time.
  - **Bottom left, the minimap**: a round window on the island drawing, north up, centred on the player; a click or M opens the full map.
- Hints (look around, talk to someone, sit at your desk, department plots) are short, centred, and fade. The talk hint is "E · face · Talk to <name> | state".
- While a talk or the desk is staged, the dock and minimap step back and floating name tags go quiet. At the desk a bar takes the dock's place: "At your desk", Call someone in (the one filled button; a list of the staff above it, the Chief first, then by floor), Tablet, Stand up (Esc).
- Nothing sits under the Mac app's see-through toolbar: anchor top-placed UI at `var(--hud-top)` (62 px in the app, 14 px in a browser; `?native` previews it).
- Keys in use include Tab (tablet), E (enter or act), Esc, F (at a wall screen: full screen, or its space), C (camera), G (go to who needs you), H (keys), M (map), P (character), X (mute), B (build a department). Search `onShortcut(` and `code === "Key` in `web/src` before taking a key.

## Mac app chrome

- The toolbar is see-through over the office: the wordmark on the left, no section tabs (the office is the app; the other sections are in the Go menu, ⌘1 to ⌘5), and on the right only a status button when the backend is starting, offline or failing.
- The office's native loading screen is dark with a small spinner, so it fades straight into the title screen.

## Themes

- `default` is the one to design for. A `data-theme="halloween"` night style exists, but Halloween is on hold. Keep it from breaking; do not polish it unless asked.

## How to explore new looks

- Try bigger new styles on a stand-alone page in `design-lab/` with several variants side by side before changing the app, unless the owner asks for the change directly.
- The owner shares numbered inspiration images and expects variants built from them.
- Avoid "AI slop": no gradients on text, sparkles, decorative glows, or toy-like shapes.

## Companion

The notch companion's own surfaces (`web/src/overlay/`, the notch shape and the cards it shows) are an exception to the professional look above. They follow a sticker-and-dither look: the owner asked for it on 2026-11-24, for this feature only (spec `.kiro/specs/notch-companion/`, decision D14). The app's own screens do not change.

- The notch shape is flat `--polly-notch` (`#000000`, the `notch` token in `Brand.swift`, `base.css` and `brand.ts`), so it meets the hardware notch. Panels are flat Ink (`--polly-ink`). Text is white, in the system font, 13 to 14 px, 600 for titles. Radii 14 to 16 px. One accent, purple. No gradients, no glows, no pink, no status dots: state is one word (Listening, Thinking, Speaking, Looking).
- Dither is used on the parrot sprite, the voice-level bar, the grow and fold of the shape (a 4x4 Bayer dissolve of the edge) and empty-state art. Never on text or on guide strokes. One helper, `overlay/notch/dither.ts`, and the sprite is made by `web/scripts/companion/parrot.mjs`.
- The shape grows out of the notch with a spring and folds back. `prefers-reduced-motion` gets a fade. Idle, the page draws only the flat notch shape and runs no frame loop.
- CSS uses `--cp-*` aliases of the `--polly-*` and `--pf-*` tokens. No hex outside the three token files.
- Owner confirmation of D14: asked for on 2026-11-24 (spec). The owner should confirm this paragraph when M2's Mac check is done.