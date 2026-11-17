# Implementation Plan: command-center

## Overview

Needs `agents-one-real-agent` finished. Order: tablet and lists, then the Chief, then voice with settings. Languages: TypeScript (`web/`), Python (`backend/`), Swift (`apps/macos`).

## Tasks

- [ ] 1. Confirm design assumptions
  - Check key clashes, the existing `Tablet.tsx` look, harness MCP support in ACP `session/new`, the Live API surface, and WebKit media capture
  - Update the "To confirm" note in `design.md`
  - _Requirements: 1.1, 4.4, 5.1_

- [ ] 2. Command tablet
  - [ ] 2.1 Add pure helpers with tests
    - `sortPeople.ts`, `asks.ts`, `openKey.ts`
    - _Requirements: 1.1, 1.6, 2.2, 3.1, 3.3_
  - [ ] 2.2 Build `CommandTablet.tsx` and `tabs.ts`
    - Tabs, open and close, reduced motion, empty Map and Teams slots, focus trap
    - _Requirements: 1.1, 1.3, 1.4, 1.5_
  - [ ] 2.3 Build `PeopleTab.tsx`
    - Cards, empty state, open chat or jump to desk
    - _Requirements: 2.1, 2.3, 2.4, 2.5_
  - [ ] 2.4 Build `NeedsYouTab.tsx`
    - Inline keyboard answers, plain words
    - _Requirements: 3.1, 3.2, 3.4, 3.5, 3.6_
  - [ ] 2.5 Add `DeskTablet.tsx` on the user's desk and the count badge
    - Bridge message `needsYou.count`; Swift Dock badge and app-bar badge
    - _Requirements: 1.2, 3.3_

- [ ] 3. Chief of Staff
  - [ ] 3.1 Add the locked agent
    - `chief/seed.py`, `locked` flag in the model, refuse hire and fire dialogs for it
    - _Requirements: 4.1, 4.2_
  - [ ] 3.2 Add the tool server
    - `chief/tools.py` with the four tools; stdio shim if needed; per-session token on `127.0.0.1`
    - _Requirements: 4.4, 4.6, 4.7, 4.8_
  - [ ] 3.3 Add confirm-to-remove
    - `remove_agent` creates an ask; remove only on allow
    - _Requirements: 4.5_
  - [ ] 3.4 Write `chief/prompt.md` and hook it into the Chief session
    - _Requirements: 4.3, 4.4_
  - [ ] 3.5 Build `ChiefTab.tsx`
    - _Requirements: 4.3, 4.8_
  - [ ] 3.6 Backend tests for tools and locked agent
    - _Requirements: 4.1, 4.5_
  - [ ] 3.7 Checkpoint: `uv run ruff check .`, backend tests, `make web-build`

- [ ] 4. Settings and key storage
  - [ ] 4.1 Add `KeychainStore.swift` and the settings row
    - Masked field, save, remove
    - _Requirements: 6.1, 6.2, 6.3_
  - [ ] 4.2 Add `PUT` and `DELETE /settings/gemini-key` and `GET /settings/voice`
    - Memory only; never echo; never log
    - Native pushes the key after the ready line and on change
    - _Requirements: 6.2, 6.4_

- [ ] 5. Voice
  - [ ] 5.1 Implement `voice/speakable.py` with tests
    - _Requirements: 5.4_
  - [ ] 5.2 Implement `voice/session.py` and `WS /ws/voice`
    - Interpreter instruction, `send_to_agent`, `show_on_screen`, barge in, target message
    - _Requirements: 5.1, 5.3, 5.4, 5.5, 5.7_
  - [ ] 5.3 Add a fake Live session and relay tests
    - _Requirements: 5.3, 5.7, 5.9_
  - [ ] 5.4 Add Swift mic support
    - `NSMicrophoneUsageDescription` in `project.yml`, WebKit capture callback, `voice.permission` message; run `make project`
    - _Requirements: 5.10_
  - [ ] 5.5 Build web voice
    - `micWorklet.ts`, `player.ts`, `VoiceController.ts`, `voiceTarget.ts` with tests, `VoiceBar.tsx`, keys
    - _Requirements: 5.2, 5.5, 5.6, 5.8, 5.9_
  - [ ] 5.6 Add the confirm rule for asks by voice
    - _Requirements: 5.11_

- [ ] 6. Checkpoint
  - `make web-build`, backend lint and tests, `make build`
  - Manual: keyboard-only pass, both themes, plain browser, no key, mic denied, Chief hires an agent, Chief asks before removing, voice with the Chief and with a desk agent, long reply stays on screen
  - _Requirements: 1.4, 5.8, 5.10, 7.1_
