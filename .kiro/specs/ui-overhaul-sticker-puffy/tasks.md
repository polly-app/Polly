# Implementation Plan

- [x] 0. Foundation
  - [x] 0.1 New palette in `brand.ts`, `base.css`, `Brand.swift`, AccentColor; pink uses swapped
  - [x] 0.2 Bundle Anton and Urbanist in `web/public/fonts/` with `@font-face`
  - [x] 0.3 Retune `office/ui/puffy.css` to the new palette
- [ ] A. macOS chrome
  - [ ] A.1 Register the bundled fonts in the app
  - [ ] A.2 Restyle TabPill, PageScaffold, cards, buttons, lists, menus
  - [ ] A.3 Restyle Agents, Mini apps, Companion pages; `make build`
- [ ] B. Tablet screens
  - [ ] B.1 Tablet tab bar and header as puffy pills
  - [ ] B.2 People, Needs you, Chief chat, Settings, slot tabs, HUD tablet button
- [ ] C. In-world panels
  - [ ] C.1 HUD, staff panel, agent chat screen
  - [ ] C.2 Teams view, desk tablet screens, perf overlay, overlay and canvas surfaces
- [ ] D. 3D iPad
  - [ ] D.1 iPad body, glass and hands; DOM screen pinned to it
  - [ ] D.2 Raise/lower motion, idle sway, camera look-down, reduced motion
- [ ] E. Final pass: one combined build, screenshots, commit
