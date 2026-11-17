# Implementation Plan

- [ ] 1. Hub shell with fake agents
  - [ ] 1.1 Add `hub` web surface (html, main.tsx, vite entry) with layout and fake agent data
  - [ ] 1.2 Add native tab and full-window view; wire `hub.open` / `hub.close`
  - [ ] 1.3 Add zoom in/out camera animation in `OfficeScene.tsx`; reduced-motion cross-fade
- [ ] 2. Live data
  - [ ] 2.1 Backend `GET /agents` and `/ws` agent events
  - [ ] 2.2 Replace fake data in the wall and activity strip
- [ ] 3. Chat and inbox
  - [ ] 3.1 Chat dock with `POST /agents/{id}/messages`
  - [ ] 3.2 Needs-you list with inline approve/answer and tab badge
- [ ] 4. Teleport
  - [ ] 4.1 `Cmd+K` palette
  - [ ] 4.2 Camera fly-to an agent's desk, reusing the zoom code
- [ ] 5. Later ideas (pick from requirements)
