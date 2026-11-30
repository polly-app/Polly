---
inclusion: fileMatch
fileMatchPattern: ["web/src/office/spaces/**", "backend/src/polly_backend/spaces/**", "web/src/office/worldScreen/**", "backend/tests/test_space*.py"]
---

# Spaces and space screens

A space is an interactive page an agent builds and keeps for the user: writing, tables, charts, and things to use (filters, sliders, checklists, calculators). Asked for a change, the agent edits the same page. Specs: `.kiro/specs/spaces/`, `.kiro/specs/space-screens/`. Meeting boards render in the same frame (`#meetings`).

## Security (keep all of it when changing the frame)

A space's HTML is written by agents and is **untrusted**.

- It runs only in an `iframe` with `srcdoc`, `sandbox="allow-scripts"` (no `allow-same-origin`, so an opaque origin) and a policy of `default-src 'none'` (no network).
- The page accepts one message from it: `{type: "polly.space.state"}` from that frame's own window, at most 64 KB. The only thing a space can do outside is save its own state.
- Files: `web/src/office/spaces/SpaceFrame.tsx`, `spaceDoc.ts`, `frameMessages.ts`.
- The `polly-spaces` tools take the agent's id from the tool server's environment, never from the arguments.
- Do not add a network permission, `allow-same-origin`, a second message type, or a way to load fonts or scripts from the internet. Fonts are inlined (`spaces/kit/brandFonts.css`).

## Backend (`backend/src/polly_backend/spaces/`)

- `store.py`: one folder per space (`index.html`, `space.json`, `state.json`) under `<data>/spaces/`, versions and history, saved state, and what each screen shows (`screens.json`).
- `extract.py` reads the title, summary and highlights from the page (used for the picture from afar).
- `tools.py` + `mcp_server.py`: the `polly-spaces` tools (read, rewrite, exact edits; no ask).
- Routes: `/spaces`, `/spaces/{id}` (GET, PATCH, DELETE), `/spaces/{id}/state`, `/space-screens`, `/space-screens/{key}`, `/space-tools`.
- Owners: an agent, a team or a studio, each with up to 12 spaces, one of them main. A team's board (`teams/board.html`) is its first space.

## The kit

- Agents write HTML on the space kit (`spaces/kit/`), which gives it the tablet's look (the page grey, white cards with a soft shadow, ink text, purple for the first series and controls) and draws `data-chart` charts as SVG.
- Kit colours come from `brand.ts` plus the status colours; no pink.

## The space page

- Over the tablet's screen: back, the keeper's face (or a lettered tile for a team or studio), the title, "Ava · Version 7 · Updated 2h ago · On Floor 1, screen 2", Close (Esc); tabs for the keeper's spaces (main first), New space, a menu to rename, make main or delete; the page; at the foot "Ask Ava to change <title>". A keeper with no space shows six ideas to ask for.
- Opened from: Space in the chat header's dock, a card in the chat where it was made or changed ("Made a space", "Updated a space · version 3"), the Team space list in a team's details, and the space screens.

## Space screens (in the world)

- Two big screens on every HQ office floor (one on a free-standing accent wall beside each desk pod, a credenza under it) and one on every studio floor (the studio's "second screen", on the review wall's twin). Ids `L{level}-S1`, `L{level}-S2`; positions are layout data (`spaceScreens` in `interior/layout.ts` and `deptLayouts.ts`).
- What a screen shows (`screens/screenChoice.ts`): the user's choice, else the team's main space on a team floor, else on an HQ floor the main space of the first agent at the desks beside it, else nothing.
- From afar a picture in the page's light colours (keeper, title, summary, up to four highlights, when it changed). Up close, on the player's floor, the live page through a hole in the 3D canvas (`worldScreen/`).
- Nothing chosen: the sticker empty screen (`screens/emptyScreen.ts`): a sky with drifting pixel clouds, an Anton headline that the screen is ready for a space, and four white sticker cards of what a space can be. Upright, never tilted.
- F in front of a screen opens its space, or the picker (`SpacePicker.tsx`: Automatic, Nothing, then every space grouped by keeper with a search). Hints: "F Open <title>" or "F Choose a space for this screen". The hint goes in the HUD, never drawn on the screen itself.

## Testing

- `cd backend && uv run pytest -k space`; `cd web && pnpm test` (`spaces/__tests__/`).
- Look at a screen in the world with `#dev-mcp` (`look` tools).
