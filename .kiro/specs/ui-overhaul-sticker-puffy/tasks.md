# Implementation Plan

- [x] 0. Foundation
  - [x] 0.1 New palette in `brand.ts`, `base.css`, `Brand.swift`, AccentColor; pink uses swapped
  - [x] 0.2 Bundle Anton and Urbanist in `web/public/fonts/` with `@font-face`
  - [x] 0.3 Retune `office/ui/puffy.css` to the new palette
- [x] A. macOS chrome
  - [x] A.1 Register the bundled fonts in the app
  - [x] A.2 Restyle TabPill, PageScaffold, cards, buttons, lists, menus (Removed: TabPill; the window has no tabs, see `RootView.swift`)
  - [x] A.3 Restyle Agents, Mini apps, Companion pages; `make build`
- [x] B. Tablet screens
  - [x] B.1 Tablet sections in a sidebar, and the header
  - [x] B.2 People, Needs you, Chief chat, Settings, slot tabs, HUD tablet button
- [x] C. In-world panels
  - [x] C.1 HUD, staff panel, agent chat screen
  - [x] C.2 Teams view, desk tablet screens, perf overlay, overlay and canvas surfaces
- [x] D. 3D iPad
  - [x] D.1 iPad body and glass; DOM screen pinned to it (Removed: hands, tried and dropped)
  - [x] D.2 Raise/lower motion, camera look-down, reduced motion (Removed: idle sway; it holds still)
- [x] E. Final pass: one combined build, screenshots, commit
