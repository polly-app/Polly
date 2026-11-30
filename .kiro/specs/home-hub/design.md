# Design Document

## Layout

```
+--------------------------------------------------------------+
|  [ Jump to anything...  Cmd+K ]                    status dot |
+----------------+---------------------------+-----------------+
| NEEDS YOU (3)  |  AGENT WALL               |  CHAT DOCK      |
| approvals,     |  one card per agent       |  chat with the  |
| questions,     |                           |  selected agent |
| errors         |                           |                 |
+----------------+---------------------------+-----------------+
|  ACTIVITY STRIP                                              |
+--------------------------------------------------------------+
```

## Keyboard map

| Key | Action |
| --- | --- |
| `Option+Space` (tentative) | Open / close Hub |
| `Cmd+K` | Jump / teleport palette |
| `1`-`9` | Select agent on wall |
| `Tab` | Next agent |
| `Enter` | Send message / approve |
| `T` | Teleport to selected agent |
| `Esc` | Close Hub |

## Code layout

- New web surface `hub`: `web/hub.html`, `web/src/hub/main.tsx`, an entry in `vite.config.ts` `rollupOptions.input`.
- Native: a view calling `WebSurfaces.makeWebView(page: "hub", transparent:onMessage:)`, shown full window above the office.
- Zoom: `web/src/office/OfficeScene.tsx` handles bridge messages `hub.open` and `hub.close` with an animated camera target. Teleport reuses the same fly-to code.
- Bridge messages: `hub.open`, `hub.close`, `agent.teleport {id}`, `agent.message {id, text}`.
- Brand colors come from `brand` in `web/src/shared/brand.ts` and `var(--polly-*)` only.

## Backend

All routes use `Depends(require_token)`; the backend stays on `127.0.0.1`.

- `GET /agents`: id, name, dept, harness, state, current task, last output line.
- `/ws` events: `agent.state`, `agent.output`, `agent.needs_input`, `agent.done`.
- `POST /agents/{id}/messages`: send chat.
- `POST /agents/{id}/respond`: answer an approval or question.

The agent list and events are not built yet. Phase 1 uses fake data behind the same shapes.

## Changed from plan (synced 2026-12-01, from code at c85d54e)

This plan was built as the tablet in stage2-command-center. Ticked tasks were built in the form below.

- Separate `hub` web surface (`web/hub.html`, `web/src/hub/main.tsx`, a Vite entry) and a native full-window view -> not built; the Hub is the tablet inside the office page, in `web/src/office/hub/`. `web/src/office/hub/Hub.tsx`
- `Option+Space` -> Tab opens and closes the tablet; Esc closes it. `web/src/office/hub/hubKeys.ts`
- Zoom in `OfficeScene.tsx` on `hub.open` / `hub.close` bridge messages -> `HubCamera.tsx` tips the world camera while the tablet rises (`device/motion.ts`); with reduced motion it fades. No `hub.open`, `hub.close` or `agent.teleport` bridge messages. `web/src/office/hub/HubCamera.tsx`, `web/src/office/hub/device/motion.ts`
- Three-column layout (Needs you, agent wall, chat dock) -> a sidebar with tabs (Home, People, Needs you, Chief, Map, ...) and one screen at a time; an agent's chat opens from People. `web/src/office/hub/Hub.tsx`, `web/src/office/hub/hubUi.ts`
- `Cmd+K` palette -> not built; the sidebar has a "Find someone" search. `web/src/office/hub/ScreenChrome.tsx`
- `1`-`9` select an agent, `Tab` next agent -> number keys switch tabs; Tab closes the tablet. `web/src/office/hub/hubKeys.ts`
- `T` teleports -> T starts a voice call; teleport is map-and-teleport's (the Map tab's "Go to <name>", G for the next who needs you). `web/src/office/map/teleport.ts`, `web/src/office/map/mapKeys.ts`
- Camera fly-to an agent's desk -> the player is moved next to the agent at once, then the tablet closes. `web/src/office/map/teleport.ts`
- Activity strip -> not built. (no file)
- `@name` to switch the chat target -> not built. (no file)
- `/ws` events `agent.state`, `agent.output`, `agent.needs_input`, `agent.done` -> `agent.updated`, `agent.message`, `approval.requested`, `approval.resolved` and others. `backend/src/polly_backend/chief/call/watcher.py`
- `POST /agents/{id}/respond` -> `POST /approvals/{id}`. `backend/src/polly_backend/agents/routes.py`
- Phase 1 fake data -> real agents from the backend; the built-in fake (`hub/fake/`) runs only when no backend answers. `web/src/office/hub/fake/fakeBackend.ts`

