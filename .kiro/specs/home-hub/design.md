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
