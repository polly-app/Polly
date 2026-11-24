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
- Drawn through CopilotKit, headless (`hub/chat/copilot.tsx`, `agui.ts`): the conversation is read as AG-UI messages (a step is a tool call named `acp_<kind>`, a card `polly_ui_<type>`) and each is drawn by a renderer in `hub/chat/render/registry.tsx`; every component and style is Polly's own (`render/rich.css`), no CopilotKit UI or stylesheet. An opened edit shows its diff (file name, +/− counts, removed lines before added ones, no line numbers since harnesses send parts of files, folded past 14 lines); a command its `$ command` and output (the last 14 lines, Show all); a read where it looked; the +/− counts sit in the step's row. Replies are GitHub Markdown (tables, task lists; links open in the browser through the app's `link.open`, code highlighted with a Copy button); images open full size. Cards stand on their own between steps: a table (sortable, 12 rows then Show all), a chart (bar, line or donut in the space kit's colours), a choice (buttons, or ticks and Send) and a form; an answered ask says "You answered …". The harness's own row for a `polly-ui` call is left out (its card says it). The chat is its own chunk, fetched a few seconds after the office starts.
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

## Meeting floor (in the world)

- HQ level 28, "Meeting floor" in the lift, the map's floor stack and the directory (lift mark "Meeting", badge "MT", tablet key M). Warm, light and calm: light oak floor, white plaster, oak slat screens, the deep green accent wall, glass on the facade side, green plants, daylight. The one dark element is the screens' thin black edge.
- Four frameless video walls in the hall, ids `L28-M1` to `L28-M4` ("Screen 1" to "Screen 4"), data in `FloorLayout.meetingScreens`, all 16:9 and topped out just under the ceiling: S1 on the green wall (4.1 m wide, its bottom about 1.2 m up), S2 and S3 face to face on white panels in the side screens and S4 on a free-standing white panel by the glass over a credenza (3.6 m wide each). They reach down past the seated camera discs (`DISC_TOP_SEATED`); the disc of the seat across the table never reaches a screen's top third, and nothing that stands in front of a screen reaches its picture.
- With no meeting all four show one shared picture on the room's paper colour: a compass emblem, "Meeting floor", "No meeting right now". The foyer sign says the same in brass letters on the green wall. While a meeting runs both say it: "Meeting in progress", the title, the host and who is in the hall (redrawn only when that changes).
- A share (spec `meeting-screens`) fills its screen as a video texture, letterboxed on the wall's own black so the bars read as part of the thin edge, mipmapped so small text stays clean from across the hall. Nothing is drawn over it in the world: who shares is said in the HUD. Boards (`meeting-agent`) take the same screens; put a board's key content in its upper two thirds, since discs in line can cover the lower part.

## Meetings

- One meeting per shared office (`office/meeting/`, `.kiro/specs/meetings/`). Whoever starts it hosts; the host invites, lets in, hands over (to someone in the hall) and ends it. State in words everywhere, no dots.
- **Tablet, Meetings (key 0)**, filled through `registerHubSlot("meetings")`: not shared yet, a table drawing, "Meetings need a shared office" and Share this office; no meeting, Start a meeting (a Title row, an Invite grouped list of the people here with check boxes and Everyone, a foot row with Copy office link, the accent "Start and invite N"); a meeting running, a card (an "In progress" badge, the title at 22 px, host, place and how many are here, faces, then Join, Take your seat, Ask to join or Go to the Meeting floor), "In the hall" (seat or Standing, Host tag, Make host for the host), "Invited" (On the way), "Invite more" and End meeting behind a confirm. Grouped lists keep their edge with `--hub-edge`.
- **HUD cards, top right** (340 px, white at 94% with a blur, 16 px radius): "Maya invited you to / Q4 launch review", Meeting floor and how many are in the hall, Not now and Join. The host gets "Priya asks to join" (At the hall doors) with Not now and Let in.
- **Meeting panel, top left** while I am in the meeting, on my way, or hosting: who hosts and how long, the title, the faces of the people in the hall (whoever talks gets a ring in their colour), a line in words, a status strip while walking or sitting down, the seat keys while seated (1 to 4 Screen N, 0 Table, the current one lifted), and Stand up (Esc), Invite or Details, and the host's End (a second click ends it).
- **At a hall doorway**, not invited: a card over the dock, "Meeting in progress", the title and host, and an accent "E Ask to join" (then "Asked Maya to let you in"). The doorways block until the host lets you in.
- **The screens** (spec `meeting-screens`, `meeting/ScreenHud.tsx`), for people present in the meeting:
  - **Hint** over the dock while walking up to a screen or looking at it from a seat: "F Screen 1 | Ada's screen" (or "Nothing on it yet"), the walls' small prompt. At the table, a screen showing something wins over an empty one.
  - **F menu**, a floating card over the dock (360 px, white at 94% with a blur, 16 px radius): the sharer's face or a number tile, "Screen 1" over what it shows, a close button; rows with an 18 px line icon in a small tile, a label and a muted line: Share my screen here (the accent tile; disabled with the reason in words, "Maya is sharing on Screen 1. One share at a time."), Stop sharing (mine), Full view; under a "Host" label, Clear screen (red label; not on the host's own share) and Move to screen with 1 to 4 chips. Footer: arrows choose, Enter select, Esc close. Arrow keys, Enter and Esc work; Enter keeps the user gesture for the capture.
  - **Full view**: a white card under the top edge, 64% of the window high, sized to 16:9, with the sharer's face, "Maya's screen", "Screen 1 · title · Shared by Maya", Stop sharing (mine) and Close (Esc) in its corner; the share letterboxed on a soft grey stage. The room stays visible below it: seated, the camera tilts up so the discs across sit in that band, and the minimap and meeting panel step back. A click on a screen opens it too.
  - **Meeting panel**: "Sharing: Maya on Screen 1" in a soft accent strip while anyone shares. **Tablet**: a Screens group (what each shows) and the host's "Allow two shares at once" switch.
- **The meeting agent** (spec `meeting-agent`): the host's agent sits in the agent's seat (the head of the table) as its own character, no disc, with a white tag "Ava, agent | Ready" whose state words turn the accent while it works ("Thinking", "Putting up a timeline"); it turns toward whoever asked for a few seconds. The meeting panel has three tabs, People, Chat and Screens, and an accent-soft "Agent in this meeting" strip with its face and state. Chat: faces and names, times, the agent's answers in a soft accent bubble with an Agent tag, an ask's @Name as an accent mention with "Queued" or "Answering" under it, one box ("Message everyone, or @Ava to ask"; Tab completes the name; Enter in the meeting opens it). Tablet, for the host: Agent (the free seat, "Bring an agent" and a picker of their agents; or the agent with Remove, Who can ask as Everyone / Only me, and the "Let the agent make changes" switch), Brief (Title, Goal, Agenda as a numbered list), Context (one row per attachment with a tinted kind icon and Remove; Add context opens Spaces, Memory, Files and folders, Apps), Suggested context. In a browser the Agent group says "Agents need the Polly app". Guests see the agent and Suggest context.
- **Boards** (the space kit's `boards.css`): 16:9 pages in the tablet's light look, type scaling with the frame's width (about 19 px at 1280 px), a head of accent kicker, title and one line, then one template: KPI tiles with a coloured edge and delta chips over chart panels; a timeline of step cards on one line (done ticked, the current step ringed in the accent with "Now"); numbered takeaway cards (the first tinted); action items and compare tables (the pick column tinted with an accent top edge); decision rows with Decided / Open badges; an agenda with the current item ringed. From afar a board shows as the space card (its kind, title, summary, numbers, "Ava, agent", "Screen N"); up close its live page. Key content stays in the upper two thirds.
- **Agent voice** (spec `meeting-agent-voice`), brand purple throughout, state in words, nothing pulses:
  - **Hold-T hint**, a pill over the dock above the screens' hint while seated with an agent in: "T Hold to ask Ava | Let go when you're done"; holding, the pill fills purple with a white key, "Ava is listening | Let go when you're done" (the last 10 s count down, "8 s left"); someone else holding, their face and "Theo is talking to Ava" in purple; "Ava is speaking | Hold to cut in"; "Ava is thinking" or "Ava: Putting up a timeline | Hold to ask again"; with no voice, a crossed-out mic and "Agent voice needs a Gemini key in the host's Settings | Type @Ava in the chat"; under Only me, "Only Maya can ask Ava in this meeting". The key shows only when it does something.
  - **The agent's tag**: "Listening to Theo" with a purple ring (every page works it out from the floor, so it shows at once), "Speaking" fills the tag purple with white type, "Thinking" and the session's words in the accent. It turns to the holder while they hold.
  - **The holder**: their disc rim (or, with no camera, a steady ring at their feet) and their face's ring in the People tab hold purple.
  - **Meeting panel**: the agent's line takes the same states ("Listening to you" for the holder, filled purple while speaking) and a "Hold to talk" button with a mic glyph, the T key's twin, filled purple while held.
  - **Chat**: a spoken question reads "Theo to Ava" with a quiet "Spoken" chip; the agent's spoken lines carry "Agent" and "Spoken". A spoken line that repeats the written answer above it is left out.
- **Notes** (spec `meeting-notes`), state in words, nothing pulses:
  - **"Transcript on"**, a soft grey line in the meeting panel under the agent's strip while the agent is in: a lines glyph in the accent, "Transcript on" over "Captions go to Maya's notes" (the host's: "Captions go to your record" or "Live captions on for everyone"), and a white "Stop my captions" button ("Resume" with "your captions are off"). While the meeting waits for its notes the line turns accent-soft: "Meeting ended", "Ava is writing the notes". The host gets a fourth tab, Transcript (name, time, the line); four tabs fit on one row.
  - **Live captions**, when the host turns them on: the last two lines in HUD-white rounded cards above the dock's hints, the speaker's name in their person colour, the older line smaller and fainter; gone while the notes are written.
  - **Tablet**: a Transcript group (whether it is on and why not, in words; the host's "Live captions for everyone" switch; everyone's "Captions from my mic" switch).
  - **The end**: for everyone present, a card at the top centre ("Meeting ended · Title", "Ava is writing the notes", "You can walk away. The notes open here when they're ready.", a thin accent bar for the 60 s, Hide); then a sheet over the world (720 px, page-grey, 16 px radius, a light scrim, Esc or the corner X folds it to a card top right): the notes as a meeting summary, and a white foot with a muted line, Close, the host's Open in Spaces, and the accent Download Markdown.
  - **The summary** (NotesView, also the notes space's own page): an accent "MEETING NOTES" kicker with a short rule, the title at 24 px, a line (when, how long, how many people, "Written by Ava"); the summary in a lead card with an accent left rule and a faint accent wash; three number tiles (Decisions, Action items, People); decisions ticked in status green; action items numbered, each with an accent-soft owner chip and a calendar glyph with the due date ("No date"); who came as name chips with initials. Section labels are small caps-style muted 11 px.
  - **Make a task** (the host's, per action item, one at a time): the row opens a grey well, "Send to" with the host's agents as face chips (the picked one ringed in the accent), "Otto gets this in their chat" over the exact message, Cancel and the accent "Send to Otto". Sent, the row shows a green "Task for Otto".
  - **Past meetings**, under the meeting in the tablet's Meetings section (the host's own records): rows with a date tile (accent month, big day), the title, "when · how long · who came", "N action items" and an accent "Notes" tag, a chevron. A record: "‹ Past meetings", segmented tabs Notes, Transcript, Chat, Boards, Brief with counts, the summary with Download and Open in Spaces, timed lines for transcript and chat, the boards as their pages, and Delete record behind a confirm.
  - **Show the agent this screen**: an eye-glyph row in the host's F menu on a share (greyed with the reason when the agent's harness takes text only); the chat says it as a quiet centred line with an eye glyph, "Maya showed the agent screen 1".
- **Camera discs** (on the Meeting floor only; the bubble elsewhere): a 0.7 m disc a small gap over the head, a thick light rim and coin edge, the name along the inside of the bottom edge on a soft dark band, the rim in the person's colour while they talk. Person colours (`meeting/personColour.ts`) are brand blue, the status green, an amber, a teal and brand yellow; no pink. Brand purple is the meeting agent's own colour, never a person's.

## Title screen

- The office opens on a title screen (`office/intro/`) over a short looping film drawn live by the real scene: a push in on the HQ skyline, the player crossing the plaza to the doors, walking into the lobby, stepping off the lift on the top floor, and seated in the CEO's chair. Hard jump cuts between moving shots (three black frames hide each cut's placement and floor switch); a dip to black only where the loop restarts. Floors warm ahead of their cut; a shot holds while the next floor gets ready.
- The app icon (`web/public/brand/app-icon.png`, rendered from the Mac app's AppIcon) sits above the copy, low on the left over a dark scrim; one white **Enter office** button (Enter or Space). Name tags are hidden while the menu is up.
- After Enter a loading bar takes the button's place. It follows the real work: files (`useProgress`), the player's character, and compiling the scene's materials (`IntroWarmup`). Then the menu fades and the camera flies down to the player as before.
- While the intro is up its key guard (registered first, in `main.tsx`) keeps keys from the world, and the world's UI is hidden. `?skipIntro` skips it (development).

## Tablet

- A 3D iPad (`office/hub/device/`) with the screen kept as DOM so text stays sharp.
- Screen layout (2026-11-19, after the owner's Orbix, Asphalt and Nolito references): a soft canvas with two floating cards, the sidebar and the main page (`hub/shell.css`). The sidebar has the Polly logo and a fold button; a search (`/` focuses it; it filters the staff, Enter opens the first match); an OFFICE label over the sections as plain icons and names (the selected one is a soft grey row in dark ink; Needs you has its count; number keys 1 to 8 show only on hover; Settings is 9, Meetings 0); a rule, then a foldable STAFF list (who needs you and who is working first, a face and name each and their state when not idle, one click to their chat, "See all" past six); and at the bottom Settings and the office card (an accent wash: "Polly HQ today", working out of everyone and who needs you, the data source when it is not live, a progress bar, then Review or Map beside a dark Chief button). Folded, the sidebar is an icon rail (68 px) with the names in an accent tip on hover; the choice is remembered on the device, and a narrow window is always folded. The main card has a slim header (the section's icon tile, an 18 px title, one line of context, Close Esc).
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
- Keys in use include Tab (tablet), E (enter or act), Esc, F (at a wall screen: full screen, or its space), C (camera), G (go to who needs you), H (keys), M (map), P (character), X (mute), B (build a department). Seated at the meeting table: 1 to 4 (that screen), 0 (the table), Esc or E (stand up), Enter (the meeting chat), hold T (talk to the meeting's agent; the tablet's T toggle never fires there, `hubKeys` `inMeetingSeat`); E at a hall doorway asks to join (`meeting/seatKeys.ts`, on the window ahead of the tablet, only while it is closed). F at a hall screen opens its menu, and the menu and full view take Esc, arrows, Enter and 1 to 4 first (`meeting/screenKeys.ts`, asked by seatKeys). Search `onShortcut(` and `code === "Key` in `web/src` before taking a key.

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