---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/hub/**", "web/src/office/teams/**", "web/src/office/map/**", "web/src/office/settings/**", "web/src/office/marketplace/**", "web/src/office/sharing/**", "web/src/office/onboarding/**", "web/src/office/skills/**", "web/src/office/memory/**", "web/src/office/schedules/**", "web/src/office/vault/**", "web/src/office/apps/**", "web/src/office/harness/**", "web/src/office/agents/**", "web/src/office/talk/**", "backend/src/polly_backend/teams/board.html"]
---

# Tablet screens: chat, teams, map, settings, marketplace

The tablet is where the user runs the office. These rules sit on top of `#design` (tokens, type, parts). Voice and phone call cards: `#agent-voice-and-calls`. Spaces: `#spaces`. Meetings: `#meetings`.

## Tablet

- A 3D iPad (`office/hub/device/`) with the screen kept as DOM so text stays sharp. No hands. It holds still once raised and fills the window 16 px from the edges, below the Mac toolbar (`--hud-top`).
- **Borderless** (the owner asked for it on 2026-11-19): no hairline edges or row dividers on its parts. `hub.css` sets `--pf-line` to transparent; cards and buttons stand off the page with soft shadows, wells and fields are fills, lists separate rows with spacing and a rounded hover. Focus rings stay. Two edges are kept, drawn with `--hub-edge` (ink at 10%): the sidebar's right edge and the agent setup panel's grouped lists.
- Layout (`hub/shell.css`): a soft canvas with two floating cards, the sidebar and the main page.
  - Sidebar: the Polly logo and a fold button; a search (`/` focuses it, Enter opens the first match); an OFFICE label over the sections as plain icons and names (Home, People, Needs you, Chief, Map, Marketplace, Meetings; the selected one a soft grey row; Needs you has its count; number keys show only on hover); a foldable STAFF list (proposed teams first, then people and teams together, who needs you and who is working first; "See all" past six); at the bottom the office card and Settings.
  - The office card is an accent wash: "Polly HQ", a line (requests waiting, how many are at work, or "Everyone is free"), the one thing most worth a look, then Review N or People beside a dark "Ask Chief" button.
  - Folded, the sidebar is a 68 px icon rail with names in an accent tip on hover; remembered on the device; a narrow window is always folded.
  - The main card has a slim header: the section's icon tile, an 18 px title, one line of context, Close (Esc).
- **Home** opens first: a centred greeting ("Good afternoon" over a grey "What should the office work on?") on a warm wash; a "N requests are waiting" pill when anything does; one composer that sends to whoever you pick (the Chief by default); the staff as cards on a frosted tray. **People** is a grid of the same cards: face, name, what they are on, tags (state and role tinted, folder grey; never the harness).
- **Beside someone** (`office/talk/`): the tablet lies landscape at the right (16:10, about three quarters of the window, `min(76cqw, …)` in `device/device.css`) with only that person's chat and End (Esc); the world on the left is not blurred and the person's face is held in the free part, with a name card low on the left. Under 600 px the header buttons drop to icons.
- Keys: Tab opens and closes, E and Esc work, focus moves into the screen, `prefers-reduced-motion` is respected.

## Agent chat

- `hub/chat/AgentChat.tsx`: one centred reading column (46rem). Your messages right in a quiet bubble; replies as full-width Markdown; steps (tools, thoughts, file writes from the ACP stream) as dense one-line rows grouped between messages, open while running and folded to "Worked through N steps" when done; permission asks and questions inline; a live "Working for 1m 05s" line.
- Below the column: the plan strip ("Plan 2/5", from ACP plan updates) and one composer whose Send turns into Stop. The paperclip sits at its left; Talk (T) beside a dark send button.
- A new chat puts the agent's portrait, a greeting, the composer and three suggestion cards together in the middle over Home's warm wash; once the conversation starts the composer moves to the bottom.
- The header lies over the agent's banner (its colour as a pixel pattern): its large face (opens the profile), name, title and state; a frosted dock of Profile, Space, Computer and Setup; then Go to (teleports you to the agent), Clear (only once there is something to clear) and Close.
- **Setup** is one quiet button with a sliders icon ("Setup", or the agent's folder). It opens a panel: the installed harnesses (switching asks first: a new session, the chat stays) and every setting the harness offers over ACP (`configOptions`: model, reasoning, mode, in the harness's own groups). Polly lists no models itself. Choices are kept per agent and put back on every new session.
- Drawn through CopilotKit, headless (`hub/chat/copilot.tsx`, `agui.ts`): a step is an AG-UI tool call named `acp_<kind>`, a card `polly_ui_<type>`, each drawn by a renderer in `hub/chat/render/registry.tsx`. Every component and style is Polly's own (`render/rich.css`); no CopilotKit UI or stylesheet.
- An opened edit shows its diff (file name, +/− counts, removed lines before added ones, no line numbers, folded past 14 lines); a command its `$ command` and the last 14 lines of output; replies are GitHub Markdown with highlighted code and Copy; links open in the browser through `link.open`.
- Cards stand on their own between steps: table (sortable, 12 rows then Show all), chart (bar, line or donut in the space kit's colours), choice and form; an answered ask says "You answered …". Also a team proposal, a phone call and a skill the agent wrote (read, edit, choose who has it, Save or Not now).
- While the agent works and no step runs yet: one calm line, "Thinking" (or the running step's title). Files the agent writes show in its folder, not as chat rows; hidden files are never reported.
- The composer is a card with a soft shadow, an accent glow on focus, no ring. System writing suggestions are off.
- Attachments (`hub/chat/attach.tsx`, shared with team chats and Home): paperclip, paste or drop ("Drop to attach"); a tray uploads at once (up to 10 files, 50 MB each). A message the voice passed on carries a quiet "Said" chip; one from the notch, "From Polly".
- Clear asks first in a small popover; it stops any running turn, cancels its asks, ends the session and empties the saved conversation (`DELETE /agents/{id}/messages`, event `agent.cleared`). The folder and files stay.

## Teams

- A team is a group chat (`office/teams/`) in the sidebar's Staff list (`TeamStaffRow.tsx`): two overlapping faces, the name, the last thing said, then an unread count or a state word (Working, Asks you, Paused, Stuck). A proposed team sits at the top as "New team · N people" with a Review pill.
- The chat (`TeamsView.tsx`): a header with up to three faces, the name, a status line ("5 people · Floor 3") and a details toggle; the goal at the top; posts grouped by author (a Lead tag over the first); @Name tags as chips with a small face; a routine's run and the Lead's report to the Chief as quiet event blocks. A message that tags nobody goes to the Lead.
- Details panel: People (a click opens their own chat), Routine, Team space, Where (Go to floor), Rename and Let the team go (behind a confirm).
- The proposal card (`TeamProposalCard.tsx`): a "Team proposal" label, each member with what they do and their apps (click one to leave it out), the routine, Decline and the accent "Approve team".
- The team board (`backend/.../teams/board.html`), the team's first space: the sticker sky with pixel clouds, Urbanist type, a Progress tile, and four lanes (To do, In progress, In review, Done) of white draggable task cards; a blocked card has a red left edge, a done one is struck through.

## Map

- A big map on the left (the island, or one floor's real plan in any building) and a sidebar on the right. Everything is a destination: the spawn, the plaza, every building's entrance, lobby and floors, the parked scooter, every person. Place ids in `map/mapModel.ts` (`parsePlace`), the directory in `map/directory.ts`, island spots in `map/spots.ts`.
- **Pick, then go.** A click picks; the bar under the map says what it is with one accent Go button ("Go inside", "Go to this floor", "Go to Theo"). A row's Go, a double click or Enter goes at once. Nothing teleports on a single click.
- The map window (`map/MapViewport.tsx`): drag to pan, scroll or double-click to zoom; glass tools top right; a path top left (Island › Polly HQ › Open office); on a plan a floor rail down the left; pins keep their size at any zoom.
- The island reads as a light, quiet street map (`map/islandArt.ts`); floor plans are drawn like an architect's plan. People on a plan are faces; a sign only when something is wrong.
- Sidebar: one search ("Go to a place or person", `/`), Places and People tabs, Quick trips, Buildings, filters (All, Needs you, Stuck, Working, Free, Offline). Keys: up and down move, Left back, Right opens, Enter goes.

## Settings

- Two columns (`hub/SettingsTab.tsx`): on the left every section under a small group label (You: Profile; Agents: Agent harness, How agents answer, Skills, Vault; Connections: Apps, Voice, Phone calls, Computers; Office: Sharing, Seasonal decor, Companion, Keyboard shortcuts), each with its icon and what it is set to now (amber when something needs the user); on the right the chosen section with a header and white panels.
- Apps: "N of M connected", "Who can use what", a card per app (real logo on a white tile) that opens in place. Logos live in `web/public/logos/`, listed in `settings/connections.ts`; an app without one shows its first letters on its brand colour (`apps/appIcons.tsx`).
- Companion lists what macOS must allow (`settings/PermissionList.tsx`), then the brain's model and effort and the companion's switches. Seasonal decor has three picture cards (Everyday, Halloween, Christmas) and "Change with the calendar".

## Marketplace and sharing

- Marketplace (`office/marketplace/`): ready-made agents by Work and Life and by category, with a search; a card opens the hire sheet. "Add from link" takes an agent someone shared.
- A shared agent shows as a pass (`sharing/AgentPass.tsx`): its banner with a lanyard slot, face, name, title, what it does, its apps, and a perforated stub with the link. The share sheet puts the pass on a stage in the agent's colour on the left, and what goes, what stays and the link's controls on the right.

## Office setup

- `office/onboarding/` opens over the title film as one sheet in three columns: a rail of every step with the answer under it and the Chief saying what the step is for; the step with its answers and Continue (Enter); a preview of the office filling in. "Set up later" opens the office at any step. Steps are in `onboarding/plan.ts`.
