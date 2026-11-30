# Design: Spaces

## Overview

A space is an HTML document an owner keeps (up to 12 per owner, one of them main), kept by the backend (`backend/src/polly_backend/spaces/`) and written by agents through a `polly-spaces` tool server, like memory. The web shows it in a sandboxed frame (`web/src/office/spaces/`): full size in the tablet, and on the floors' space screens (picture from afar, live up close). Nothing here knows what a page contains beyond the few facts the backend reads out of it (title, summary, highlights).

```
agent ──polly-spaces (stdio MCP)──> POST /space-tools/{name} ──> SpaceService ──> spaces/<id>/
                                                                   │  publish space.updated
tablet / screens <── GET /spaces, /spaces/{id}, /space-screens <───┘  over /ws
        │ Polly.state.set (postMessage) ──> PUT /spaces/{id}/state
```

## Why HTML, and why these limits

The agents are coding agents: an HTML page with inline script is what they write best, and it covers writing, tables, charts and things to use without a block library of our own. Edits are exact find-and-replace on that page, the way the agents already edit files, so a change touches only what it changes and the page keeps improving.

The frame runs scripts with an opaque origin (`sandbox="allow-scripts"`, as the Games editor's `sandboxFrame.ts`), and a content security policy blocks the network: a space cannot call the backend, read the token or load anything. It can still loop forever (same process in WKWebView); that is the agent's bug to fix, and screens mount the live page only when large in view.

## Backend: `spaces/`

| File | Job |
| --- | --- |
| `models.py` | `SpaceMeta` (id, kind `agent` or `group`, ownerId, main, title, summary, highlights, version, createdAt, updatedAt, updatedBy, size, history), `Space` (meta + html + state), `Highlight`, `SpaceChange`, `Edit`, `SpacePatch`, `ScreenChoice`, limits (with `SPACES_PER_OWNER = 12`) |
| `extract.py` | title (first `h1`), summary (first `p`), highlights (`data-stat`), from the HTML with `html.parser`; script and style skipped |
| `store.py` | `spaces/<id>/space.json`, `index.html`, `state.json`, `versions/v<n>.html` (last 20); `spaces/screens.json` (choices for the HQ's named floors dropped); atomic writes, ids checked |
| `service.py` | list, get, an owner's spaces and its main one, write (new ids `<owner id>-<6 hex>`), edit, rename, make main, set state, remove (the newest other space becomes main), remove an owner's, prune, screens; publishes events |
| `tools.py` | the tool list (`space_list`, `space_read`, `space_write`, `space_edit`) and `call(svc, record, name, args)`: `mine` is the caller's id, `team` its `team_id` (a team or a department); `page` picks a space by id, `new: true` makes another |
| `mcp_server.py` | `polly-spaces`, a copy of memory's forwarding server |
| `routes.py` | `GET /spaces`, `GET /spaces/{id}`, `PATCH /spaces/{id}` (title, or `main: true`), `PUT /spaces/{id}/state`, `DELETE /spaces/{id}`, `GET /space-screens`, `PUT /space-screens/{key}`, `GET/POST /space-tools` |
| `wiring.py` | routes, tool server for every session, auto-approve its calls, the preamble part, removal with the agent and with a department, spaces of owners gone pruned at start |

Events: `space.updated {space: meta}`, `space.state {id}`, `space.removed {id}`, `space.screens {screens}`.

Screen choices: `screens.json` maps a screen key to a space id, or `""` for "nothing". A key not in the map is Automatic. `PUT /space-screens/{key} {spaceId: string | null}` (null for Automatic).

The preamble part (every session) says what a space is for, the tools, how to write it (body content, offline, kit classes, `data-chart`, `data-stat`, `Polly.state`), that an owner may keep several (a new one only when the user asks for something separate, `page` for one that is not main), to read before editing and to edit rather than rewrite, and, for an agent on a team or in a department, that `space: "team"` is the shared one.

The practice agent: "space", "dashboard", "tracker" or "report" in a message makes its space (`space_write`, a small page with stats, a chart and a checklist) or, when it has one, changes it (`space_edit` of the "Last asked" line and the `Asked` stat).

## Web: `office/spaces/`

| File | Job |
| --- | --- |
| `types.ts` | `SpaceMeta`, `Space`, `ScreenChoices` |
| `byOwner.ts` | pure: an owner's spaces (main first) and its main space |
| `spacesStore.ts` | metas and screen choices from `/spaces` and `/space-screens` (through `hubStore.request`, so the demo answers too), documents loaded by version, events, debounced state saves |
| `spaceDoc.ts` | pure: the frame's `srcdoc` (policy, charset, kit CSS with the brand tokens as variables, kit script, the state as escaped JSON, the body) |
| `kit/spaceKit.css`, `kit/spaceKit.js`, `kit/brandFonts.css`, `kit/boards.css` | the space kit, the brand fonts (Anton, Urbanist) as data, and the meeting boards' templates (loaded as raw text) |
| `frameMessages.ts` | pure: reads a `polly.space.state` message from one frame |
| `SpaceFrame.tsx` | the sandboxed frame and its message listener |
| `spaceUi.ts` | which space page is open, and from which screen |
| `SpacePage.tsx` | the page over the tablet (portal into `.hub-screen`, like the profile) |
| `SpacesTab.tsx` | the Spaces section: cards, then the office's screens (Removed from the sidebar; nothing opens it) |
| `SpacePicker.tsx` | `ScreenChoice` (the button that says what a screen shows) and `PickerPanel`: Automatic / Nothing / any space by owner, with a search |
| `owners.ts` | pure: who owns a space (name, face, kind word) and who to ask for a change |
| `chatCards.ts` | pure: space changes placed among the chat's blocks |
| `screens/screenChoice.ts` | pure: what a screen shows (the order in requirement 5.1) |
| `screens/spaceCard.ts` | the picture of a screen's space on a 1024 x 576 canvas |
| `screens/emptyScreen.ts`, `screens/EmptyScreenLive.tsx` | the sticker empty screen: its still, and the same drawing live up close |
| `screens/useScreens.ts` | the office's screens with what each shows |
| `screens/SpaceScreens.tsx` | a floor's screens: one mesh each with its own picture, live page up close, the walk-up check |
| `screens/spaceScreenUi.ts`, `screens/SpaceScreenHint.tsx` | the walk-up state, F, and the hint |

### The frame

`srcdoc`, `sandbox="allow-scripts"`. Policy: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:`. The state goes in as `JSON.stringify` with `<` written `\u003c`, so `</script>` in a value cannot end the script. Agent HTML goes in `<body>` as written: a full document inside it still parses (the second `html`, `head` and `body` tags are dropped by the parser), with the kit's styles first so the page's own win.

The kit script runs before the body, renders every `[data-chart]` once the document is parsed, and sends `{type: "polly.space.state", state}` to the parent on `Polly.state.set` (no more than 64 KB). The parent accepts it only from that frame's window and saves it, debounced.

Screens use the same document with `data-surface="screen"` on `html`: no scrollbars, no focus rings, and the kit skips nothing else, so a page looks the same on the wall.

### What a screen shows

`screenSpace(key, choices, context, spaces)`:
1. `choices[key]` when set (`""` for nothing, or a space that exists).
2. A team's floor (HQ, or a team floor in a studio's tower): the team's main space, when it exists.
3. (Removed: a studio floor shows nothing more by itself; `automatic` in `screenChoice.ts` stops there.) Studio floor: the department's space, when it exists.
4. HQ office floor: the main space of the first agent, in desk order, at the desks beside the screen that has one.
5. Nothing.

Context: HQ from `deskStore` (agent to desk id) and `teamOnFloor`; studios from the tower plan's seats (`useTowerPlan`) and the floor's team. Desks 1 to 4 belong to `S1`, 5 to 8 to `S2`.

### Pictures and cost

A screen's picture: the space page's own light colours (page `#f7f7f9`, white tiles with a soft shadow, ink text), so walking up swaps it for the live page without a flash; the owner (face for an agent, a lettered tile for a team or department) and its name, the title, the summary, up to four highlight tiles, "Updated 2h ago", "Space · version 7". Nothing: the sticker empty screen (`emptyScreen.ts`, drawn on 1600 x 900 and scaled in): a sky with drifting pixel clouds, "THIS SCREEN IS READY FOR A SPACE" in Anton, three steps ("Ask in chat", "They build it", "It shows here") and four sticker cards of what a space can be; no walk-up hints. Up close the same drawing runs live at about 30 frames a second (`EmptyScreenLive.tsx`). 1024 x 576 per screen, redrawn only when its key changes (owner, title, version, the minute bucket of the age). One mesh per screen, the screens' shared unlit material type (`MeshBasicMaterial` with a map, not tone mapped), so no new program.

Measured (headless Chrome, `renderStats`, the same nine HQ floor 1 views and four Media Studio floor 1 views before and after): HQ floor 1 has one more interior mesh (105 to 106), draw calls within one of before in every view (each screen now culls on its own, so a view with one screen in it can draw one fewer), programs unchanged (145). The Media Studio's numbers are the same as before in all four views (its one screen was one mesh before too). Textures: 1024 x 576 per screen in place of one shared 1600 x 900 per theme.

Live up close: `ScreenHtml` with the frame at 1280 x 720, only on the shown floor, only while the screen is large in view; while the page loads it shows the page's light ground. The walk-up check is a 5 Hz timer on the shown floor: in front of the screen (more than 0.4 m out), within 4.4 m and on its floor.

F at a screen (`spaceScreenKey`, asked by the tablet's key listener after the Buildings layer, so a studio's own wall keeps its F): the space with the screen's choice button (`ScreenChoice`: the screen's name and what it shows) in its header, or the picker (`PickerPanel`) when the screen shows nothing. A studio's screen is called "second screen" ("Floor 1, second screen"), as its first is the studio's own. The page finds the tablet's screen after the commit that mounts it, so opening the tablet and a space at once still puts the page inside the tablet's styles.

### Tablet

- Chat header: a Space button (a page icon and "Space") after Profile.
- Chat cards: this agent's changes (`history`, by `by`) to its own spaces and its team's, one per turn and space: placed after the last block at or before the change's time; in the demo (no times) the newest change goes at the end.
- Teams: a "Team space" section in the team's details panel (`TeamDetails` in `teams/TeamsView.tsx`): the team's spaces (Main marked when there are several) and "Ask the team" or "Ask for another".
- (Removed: `HUB_TABS` in `hub/hubUi.ts` no longer lists Spaces.) Spaces section: a ninth tab between Teams and Marketplace (digits 1 to 9; Settings moves to 9).
- Space page: header (back, owner face or tile, title with a Main tag when the owner has several, "Ava · Version 7 · Updated 2h ago · On Floor 1, screen 2", a menu with Rename, Make it the main space, Ask for a new space and Delete space…, Close), tabs for the owner's spaces with "New space", the frame filling the rest, the ask line at the foot. Opened from a screen: that screen's choice button in the header.

## Testing

- Backend (`tests/test_spaces.py`): extraction; write then edit then read through the tool route; an edit that matches twice or not at all changes nothing; limits; `team` refused without a team, allowed in a team and a department, never another agent's; history and versions; state round trip and size limit; screen choices; the space goes with its agent; the preamble names the tools.
- Web: `spaceDoc` (policy, escaped state, kit present, body as written), `frameMessages` (source, shape, size), `screenChoice` (every rule in order), `chatCards` (placement, one per turn, demo), `owners`.

## Not verified here

Headless Chrome on Windows only. The Mac app's WKWebView (its handling of sandboxed `srcdoc` frames inside the 3D view's DOM layer) and a real Mac display are not checked.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

- One space per owner -> up to 12 per owner, one of them main; new ids are `<owner id>-<6 hex>`. `backend/src/polly_backend/spaces/models.py`, `service.py`.
- Tools `space_read`, `space_write`, `space_edit` -> also `space_list`, with `page` (a space by id) and `new: true` on `space_write`. `backend/src/polly_backend/spaces/tools.py`.
- Routes -> also `PATCH /spaces/{id}` to rename or make main. `backend/src/polly_backend/spaces/routes.py`.
- An agent's space removed with the agent -> all its spaces, and a department's with the department; owners gone are pruned at start. `backend/src/polly_backend/spaces/wiring.py`.
- Practice agent edits "the date line and a stat" -> the "Last asked" line and the `Asked` stat. `backend/src/polly_backend/agents/practice_space.py`.
- Web files: `ScreenChoice.tsx` -> `SpacePicker.tsx`; `ScreenHint.tsx` -> `screens/SpaceScreenHint.tsx`; added `byOwner.ts`, `screens/emptyScreen.ts`, `screens/EmptyScreenLive.tsx`, `screens/useScreens.ts`, `kit/brandFonts.css`, `kit/boards.css`. `web/src/office/spaces/`.
- Screen order: a studio floor showed the department's space, then its residents' -> it shows only a team's main space by itself; HQ desks fall back to each agent's main space. `web/src/office/spaces/screens/screenChoice.ts`.
- Empty screen: dark "No space on this screen" -> the sticker empty screen, live up close. `web/src/office/spaces/screens/emptyScreen.ts`, `EmptyScreenLive.tsx`, `SpaceScreens.tsx`.
- Chat cards "Made its space" / "Updated its space", one per turn -> "Made a space" / "Updated a space · version N", one per turn and space, including the team's spaces. `web/src/office/spaces/SpaceChatCard.tsx`, `chatCards.ts`, `hub/chat/AgentChat.tsx`.
- Teams: a Space button on the team card -> a "Team space" section in the team's details panel. `web/src/office/teams/TeamsView.tsx`.
- Spaces section as a ninth sidebar tab -> removed from the sidebar (`HUB_TABS`); `SpacesTab.tsx` is unused. `web/src/office/hub/hubUi.ts`.
- Space page: header "Ava's space · ..." and a "Show on floor 1, screen 2" choice -> "Ava · ...", the screen's choice button, tabs for the owner's spaces, New space, and a menu to rename, make main or delete. `web/src/office/spaces/SpacePage.tsx`.
- Empty page: three ideas -> six; a team's ask goes to the team's group chat, not its Lead's. `web/src/office/spaces/SpacePage.tsx`.
- Demo spaces: the Chief's week, each studio's space, a resident's calculator -> the Chief's week and hiring plan, Mira's calculator, the demo team's board. `web/src/office/spaces/fake/fakeSpaces.ts`.
