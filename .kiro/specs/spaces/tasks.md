# Implementation Plan: spaces

## Overview

Spaces: an interactive page per agent and per team or department, kept by the agents through tools, opened in the tablet and shown on the floors' screens. Python (`backend/`) and TypeScript (`web/`). No Swift changes.

## Tasks

- [x] 1. Rename the Pages screens to space screens
  - [x] 1.1 `spaceScreens`, ids `L{level}-S{n}`, `office/spaces/screens/`, the `space-screens` spec, steering
    - _Requirements: 1.1, 1.2_
- [x] 2. Backend
  - [x] 2.1 `spaces/` models, extraction, store, service, events
    - _Requirements: 2.1, 2.5, 2.6, 2.7, 2.9_
  - [x] 2.2 Tools, tool server, routes, wiring (auto-approve, preamble, removal)
    - _Requirements: 2.2, 2.3, 2.4, 2.8_
  - [x] 2.3 Screen choices
    - _Requirements: 5.6_
  - [x] 2.4 Practice agent makes and changes its space
    - _Requirements: 2.10_
  - [x] 2.5 `tests/test_spaces.py`, `ruff check`
    - _Requirements: 6.2, 6.3_
- [x] 3. Web core
  - [x] 3.1 Types, store, events, demo routes and demo spaces
    - _Requirements: 6.1_
  - [x] 3.2 Space document, kit (styles, charts, state), frame and its messages
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 4.7_
  - [x] 3.3 Tests for the document, messages
    - _Requirements: 6.2_
- [x] 4. Tablet
  - [x] 4.1 Space page (owner, ask line, empty state, Esc)
    - _Requirements: 4.5, 4.6, 4.8_
  - [x] 4.2 Chat header button and chat cards
    - _Requirements: 4.1, 4.2_
  - [x] 4.3 Teams button, Spaces section with the screens list
    - _Requirements: 4.3, 4.4, 5.5_
- [ ] 5. Screens
  - [x] 5.1 What a screen shows (pure, tested)
    - _Requirements: 5.1_
  - [ ] 5.2 Pictures, live page up close, walk-up, F and the hint, the choice on the page
    - _Requirements: 5.2, 5.3, 5.4, 5.7, 6.4_
- [ ] 6. Checks
  - [ ] 6.1 Screenshots: the space page, a chat card, Spaces, Teams; an HQ floor and a studio floor from afar and up close; Halloween
  - [ ] 6.2 Draw calls and programs on a floor
    - _Requirements: 6.4_
  - [ ] 6.3 `pnpm test`, `pnpm typecheck`, `vite build`, `uv run pytest`, `ruff check`
    - _Requirements: 6.3_
  - [ ] 6.4 Steering (`product.md`, `structure.md`, `design.md`, `tech.md`) and the specs index
