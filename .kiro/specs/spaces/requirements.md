# Requirements Document

## Introduction

A **space** is an interactive page an agent builds for the user and keeps up to date: writing, tables, charts, and things to use (filters, sliders, a calculator, a tracker the user ticks). It suits what the user comes back to or shares: a weekly report, a dashboard, a trip plan, a tracker, an explainer. When the user asks for a change, the agent edits the same space, so it gets better over time instead of starting over.

- Every agent keeps spaces of its own, up to 12, one of them its main space. A team, and a department (its residents), keeps shared spaces the same way: the team's tracker and status, kept by all of its members.
- The user opens a space in the tablet: from the agent's chat header, from a card in the chat when the agent changes it, or from the team's details. (Removed: the Spaces section listing every space; the tablet's sidebar no longer has a Spaces tab.)
- Spaces show on the office's wall screens (`space-screens` spec: two on every HQ office floor, one on every studio floor). The user picks which space a screen shows; until then a screen shows the space of the people around it (the team's main shared space on a team floor; on an HQ office floor, the main space of an agent at the desks beside it; a studio floor shows nothing else by itself). The studio's own wall (media wall, Designs screen) is not a space screen and does not change.

This also renames the screens built for "Pages" (`pages-screens` spec) to space screens.

**Out of scope:** sharing a space outside the Mac, a space's version history page, spaces from the Chief's voice, pages that reach the network, the user editing a space's HTML by hand.

**Terms.**
- Space: the HTML document, its title, its saved state (what the user typed or ticked) and its change history. Its owner is an agent, a team or a department. Its id is `<owner id>-<6 hex>`; spaces made before an owner could keep several have the owner's id. One of an owner's spaces is its main space: the one the screens and the chat show for it.
- Agent space, shared space: owned by one agent; owned by a team or a department.
- Space screen: one of the big screens on the floors; its key is `<building>:<screen id>`, the building `hq` or a department id (`hq:L3-S1`, `dept-1:L2-S1`).
- Space kit: the styles, chart helper and state bridge Polly puts in every space.
- Space page: the full view of a space in the tablet.

## Requirements

### 1. Space screens (renamed from Pages screens)

1. The screens, their layout data and code SHALL be named for spaces: `FloorLayout.spaceScreens`, ids `L{level}-S{n}`, `office/spaces/screens/`.
2. Their places, sizes, walls and furniture SHALL NOT change.

### 2. A space per agent and per team, kept by the agents

**User story:** As the user, I want each agent to keep a page for me that it improves when I ask, and each team to keep one together.

1. The backend SHALL keep up to 12 spaces per owner, one of them main (the first it made, unless the user picks another): an agent's, a team's (by its team id) or a department's (by its id). The main space is made the first time it is written.
2. Every agent session SHALL get a `polly-spaces` tool server with `space_list`, `space_read`, `space_write` and `space_edit`. The last three take `space: "mine" | "team"` (default `mine`) and `page` (a space id from `space_list`; left out, the main space). `team` SHALL mean the agent's team or department; an agent with neither SHALL be told it has no shared space.
3. `space_write` SHALL replace the whole page (HTML, optional title and note); with `new: true` and a title it SHALL make another space instead. `space_edit` SHALL apply a list of exact find-and-replace edits; each find SHALL match exactly once, else the call SHALL be refused naming the edit and the reason, and nothing SHALL change.
4. A tool call SHALL reach only the caller's own space and its team's: the agent id comes from the tool server's environment, never from the arguments. Calls SHALL need no approval.
5. Every write SHALL raise the space's version, keep the last 20 versions on disk and record the change (version, time, who, note; the last 30 kept).
6. Limits, refused in words the agent can act on: HTML 300,000 characters, title 80, note 200, saved state 64 KB, 40 edits a call, 12 spaces an owner.
7. On each write the backend SHALL work out from the HTML: the title (the given title, else the first `h1`), a summary (the first paragraph, 160 characters) and up to four highlights (elements with `data-stat`: label and value).
8. Every session's preamble SHALL say what a space is for, how to write one (body content, offline, the kit's classes, charts, `data-stat`, saved state), to edit rather than rewrite, and to make a new space only when the user asks for something separate.
9. The backend SHALL publish `space.updated`, `space.state`, `space.removed` and `space.screens` on `/ws`. An agent's spaces SHALL be removed with the agent, and a department's with the department.
10. The practice agent SHALL make and change its space when asked for a space, dashboard, tracker or report, through the real tools.

### 3. Safe, offline pages

1. A space SHALL be shown only in a sandboxed frame that may run scripts and has no other permission (an opaque origin: no Polly storage, bridge or backend token).
2. Every space document SHALL carry a content security policy that allows inline styles and scripts and data: images and fonts, and nothing from the network.
3. The frame SHALL be trusted only for `polly.space.state` messages from its own window, of the right shape and size; anything else SHALL be ignored.
4. The space kit SHALL style plain HTML in the tablet's professional look (system font, white cards, hairline tables, one accent), give `.card`, `.grid`, `.stats`/`.stat`, `.badge` (`good`, `warn`, `bad`), buttons, inputs, selects and sliders, draw `data-chart` charts (bar, line, donut) as SVG, and offer `Polly.state.get`, `Polly.state.set` and `Polly.state.all`.
5. Colours in the kit SHALL come from the brand tokens and the design's status colours; no pink.

### 4. Opening a space in the tablet

**User story:** As the user, I want to open an agent's or a team's space from where I talk to them, read it full size, use it, and ask for changes there.

1. The chat header SHALL have a Space button that opens the agent's space page.
2. A change the agent made to one of its spaces or its team's SHALL show in its chat as a card at the point of the conversation where it happened (one card per turn and space, the newest version): "Made a space" or "Updated a space · version N", the title, the note, Open.
3. A team's details panel (beside its group chat) SHALL list the team's spaces, each opening its page, and offer to ask the team for one.
4. (Removed: the sidebar has no Spaces tab any more; `SpacesTab.tsx` is still in the code but nothing opens it.) A Spaces section in the tablet's sidebar SHALL list every space as a card (owner, title, summary, up to three highlights, when it changed), shared spaces first, and the office's screens with what each one shows.
5. The space page SHALL fill the tablet's main card: who owns it, its title, version and when it changed, tabs for the owner's other spaces, the live page, and a line to ask its owner for a change (a team's to the team's group chat, a department's to its first resident), which sends the message to that chat.
6. An owner with no space yet SHALL show an empty page with six ideas to ask for, each sending the message.
7. What the user types, ticks or picks through `Polly.state` SHALL be saved and still there when the space opens again; the agent SHALL see it with `space_read`.
8. Esc SHALL close the space page first.

### 5. Spaces on the office's screens

**User story:** As the user, I want to walk past a floor's screens and see the spaces of the people who work there, and choose what each screen shows.

1. Each space screen SHALL show, in order: the user's choice for it (a space, or nothing); else on a team floor the team's main space; else, on an HQ office floor, the main space of the first agent, in desk order, at the desks beside that screen (desks 1 to 4 for `S1`, 5 to 8 for `S2`); else nothing. A studio floor shows neither the department's space nor its residents' by itself.
2. From afar a screen SHALL show a picture of its space: the owner, the title, the summary, up to four highlights and when it changed; a screen with nothing SHALL show the sticker empty screen: that it is ready for a space and how one comes to be (ask in chat, they build it, it shows here). The picture SHALL be redrawn only when what it shows changes.
3. Near enough to read, the live page SHALL show over the picture, on the floor the player is on only.
4. Standing in front of a screen SHALL show "F Open <title>" (or "F Choose a space for this screen"); F SHALL open the tablet on that space's page with a "Show on this screen" choice (Automatic, a space, Nothing).
5. (Removed: went with the Spaces section; a screen is chosen at the screen with F.) The office's screen list in Spaces SHALL offer the same choice for every screen of the floors that have people, and the studios' floors.
6. A choice SHALL be kept by the backend and apply at once on every surface.
7. F SHALL not clash with the CEO wall's or the studio walls' F.

### 6. Demo and checks

1. With no backend, the demo SHALL have spaces (the Chief's week and hiring plan, a resident's calculator, the demo team's board) and its agents SHALL make or change their space when asked.
2. Pure tests SHALL cover: extraction, edits, limits and access (backend); the space document (policy, kit, escaped state), message checks, the screen choice order, chat card placement (web).
3. `pnpm test`, `pnpm typecheck`, `vite build`, `uv run pytest` and `ruff check` SHALL pass.
4. Cost: a floor's screens SHALL stay inside the indoor budget; no new shader program; nothing per frame for a screen not in view.
