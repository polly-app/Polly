# Design: Spaces

## Overview

A space is one HTML document per owner, kept by the backend (`backend/src/polly_backend/spaces/`) and written by agents through a `polly-spaces` tool server, like memory. The web shows it in a sandboxed frame (`web/src/office/spaces/`): full size in the tablet, and on the floors' space screens (picture from afar, live up close). Nothing here knows what a page contains beyond the few facts the backend reads out of it (title, summary, highlights).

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
| `models.py` | `SpaceMeta` (id, kind `agent` or `group`, ownerId, title, summary, highlights, version, createdAt, updatedAt, updatedBy, size, history), `Space` (meta + html + state), `Highlight`, `SpaceChange`, `Edit`, limits |
| `extract.py` | title (first `h1`), summary (first `p`), highlights (`data-stat`), from the HTML with `html.parser`; script and style skipped |
| `store.py` | `spaces/<id>/space.json`, `index.html`, `state.json`, `versions/v<n>.html` (last 20); `spaces/screens.json`; atomic writes, ids checked |
| `service.py` | list, get, write, edit, set state, remove, screens; publishes events |
| `tools.py` | the tool list and `call(svc, record, name, args)`: `mine` is the caller's id, `team` its `team_id` (a team or a department) |
| `mcp_server.py` | `polly-spaces`, a copy of memory's forwarding server |
| `routes.py` | `GET /spaces`, `GET /spaces/{id}`, `PUT /spaces/{id}/state`, `DELETE /spaces/{id}`, `GET /space-screens`, `PUT /space-screens/{key}`, `GET/POST /space-tools` |
| `wiring.py` | routes, tool server for every session, auto-approve its calls, the preamble part, removal with the agent |

Events: `space.updated {space: meta}`, `space.state {id}`, `space.removed {id}`, `space.screens {screens}`.

Screen choices: `screens.json` maps a screen key to a space id, or `""` for "nothing". A key not in the map is Automatic. `PUT /space-screens/{key} {spaceId: string | null}` (null for Automatic).

The preamble part (every session) says what a space is for, the tools, how to write it (body content, offline, kit classes, `data-chart`, `data-stat`, `Polly.state`), to read before editing and to edit rather than rewrite, and, for an agent on a team or in a department, that `space: "team"` is the shared one.

The practice agent: "space", "dashboard", "tracker" or "report" in a message makes its space (`space_write`, a small page with stats, a chart and a checklist) or, when it has one, changes it (`space_edit` of the date line and a stat).

## Web: `office/spaces/`

| File | Job |
| --- | --- |
| `types.ts` | `SpaceMeta`, `Space`, `ScreenChoices` |
| `spacesStore.ts` | metas and screen choices from `/spaces` and `/space-screens` (through `hubStore.request`, so the demo answers too), documents loaded by version, events, debounced state saves |
| `spaceDoc.ts` | pure: the frame's `srcdoc` (policy, charset, kit CSS with the brand tokens as variables, kit script, the state as escaped JSON, the body) |
| `kit/spaceKit.css`, `kit/spaceKit.js` | the space kit (loaded as raw text) |
| `frameMessages.ts` | pure: reads a `polly.space.state` message from one frame |
| `SpaceFrame.tsx` | the sandboxed frame and its message listener |
| `spaceUi.ts` | which space page is open, and from which screen |
| `SpacePage.tsx` | the page over the tablet (portal into `.hub-screen`, like the profile) |
| `SpacesTab.tsx` | the Spaces section: cards, then the office's screens |
| `ScreenChoice.tsx` | Automatic / a space / Nothing for one screen |
| `owners.ts` | pure: who owns a space (name, face, kind word) and who to ask for a change |
| `chatCards.ts` | pure: space changes placed among the chat's blocks |
| `screens/screenChoice.ts` | pure: what a screen shows (the order in requirement 5.1) |
| `screens/spaceCard.ts` | the picture of a screen's space on a 1024 x 576 canvas |
| `screens/SpaceScreens.tsx` | a floor's screens: one mesh each with its own picture, live page up close, the walk-up check |
| `screens/spaceScreenUi.ts`, `ScreenHint.tsx` | the walk-up state, F, and the hint |

### The frame

`srcdoc`, `sandbox="allow-scripts"`. Policy: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:`. The state goes in as `JSON.stringify` with `<` written `\u003c`, so `</script>` in a value cannot end the script. Agent HTML goes in `<body>` as written: a full document inside it still parses (the second `html`, `head` and `body` tags are dropped by the parser), with the kit's styles first so the page's own win.

The kit script runs before the body, renders every `[data-chart]` once the document is parsed, and sends `{type: "polly.space.state", state}` to the parent on `Polly.state.set` (no more than 64 KB). The parent accepts it only from that frame's window and saves it, debounced.

Screens use the same document with `data-surface="screen"` on `html`: no scrollbars, no focus rings, and the kit skips nothing else, so a page looks the same on the wall.

### What a screen shows

`screenSpace(key, choices, context, spaces)`:
1. `choices[key]` when set (`""` for nothing, or a space that exists).
2. HQ office floor with a team: the team's space, when it exists.
3. Studio floor: the department's space, when it exists.
4. The first agent, in desk order, at the desks beside the screen whose space exists.
5. Nothing.

Context: HQ from `deskStore` (agent to desk id) and `teamOnFloor`; studios from `residentPlaces` and the department. Desks 1 to 4 belong to `S1`, 5 to 8 to `S2`; a studio's one screen takes all its residents.

### Pictures and cost

A screen's picture: dark ground as the studio screens; the owner (face for an agent, a lettered tile for a team or department) and its name, the title, the summary, up to four highlight tiles, "Updated 2h ago". Nothing: "No space on this screen", "Walk up and press F to choose one". 1024 x 576 per screen, redrawn only when its key changes (owner, title, version, the minute bucket of the age). One mesh per screen (two draw calls a floor where there was one), the screens' shared unlit material type, so no new program.

Live up close: `ScreenHtml` with the frame at 1280 x 720, only on the shown floor, only while the screen is large in view. The walk-up check is a 5 Hz timer on the shown floor.

### Tablet

- Chat header: a Space button (a page icon and "Space") after Profile.
- Chat cards: the owner's changes by this agent (`history`, by `by`), one per turn: placed after the last block at or before the change's time; in the demo (no times) the newest change goes at the end.
- Teams: a Space button in the team card's header.
- Spaces section: a ninth tab between Teams and Marketplace (digits 1 to 9; Settings moves to 9).
- Space page: header (back, owner face or tile, title, "Ava's space · version 7 · updated 2h ago", a Screens button listing where it shows, Close), the frame filling the rest, the ask line at the foot. Opened from a screen: a "Show on this screen" choice in the header.

## Testing

- Backend (`tests/test_spaces.py`): extraction; write then edit then read through the tool route; an edit that matches twice or not at all changes nothing; limits; `team` refused without a team, allowed in a team and a department, never another agent's; history and versions; state round trip and size limit; screen choices; the space goes with its agent; the preamble names the tools.
- Web: `spaceDoc` (policy, escaped state, kit present, body as written), `frameMessages` (source, shape, size), `screenChoice` (every rule in order), `chatCards` (placement, one per turn, demo), `owners`.

## Not verified here

Headless Chrome on Windows only. The Mac app's WKWebView (its handling of sandboxed `srcdoc` frames inside the 3D view's DOM layer) and a real Mac display are not checked.
