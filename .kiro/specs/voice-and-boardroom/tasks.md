# Implementation Plan: voice-and-boardroom

## Overview

Needs `multiplayer-presence` finished. Order: spike and confirm, tokens, hearing logic, session, UI, screen share, Mac app, checks. Languages: TypeScript (`server/`, `web/`), Swift (`apps/macos`).

## Tasks

- [ ] 1. Spike and confirm
  - [ ] 1.1 Spike: does `getDisplayMedia` work in our WKWebView (bundle and dev URL)? Record the result
    - _Requirements: 8.3_
  - [ ] 1.2 Pick the boardroom; record its rect, level and display pose
    - _Requirements: 4.1_
  - [ ] 1.3 Check the LiveKit client and server SDK APIs and the Build plan limits
  - [ ] 1.4 Find the Info.plist source of truth and a free mute key
  - Write all findings into `design.md`

- [ ] 2. Tokens (server)
  - [ ] 2.1 Shared protocol: `lk-ticket`, `screen-claim`, `screen-release`, `screen`
    - _Requirements: 1.3, 7.1_
  - [ ] 2.2 `OfficeRoom`: ticket issue and redeem, share lock
    - _Requirements: 1.3, 7.1, 7.4, 7.6_
  - [ ] 2.3 `/livekit/token` route with `livekit-server-sdk`, `main` and `screen` kinds
    - _Requirements: 1.2, 1.4, 1.5_
  - [ ] 2.4 `server/.dev.vars.example`, `.gitignore` entry, secret names in `tech.md`
    - _Requirements: 1.1, 1.6, 1.7_
  - [ ] 2.5 Pool-workers tests
    - _Requirements: 10.2_

- [ ] 3. Hearing logic
  - [ ] 3.1 `voice/hearing.ts` with tests: range, dead band, gain, boardroom, spaces
    - _Requirements: 2.1, 2.2, 2.4, 2.5, 4.2, 4.3, 10.1_
  - [ ] 3.2 Connect and idle-disconnect rules with tests
    - _Requirements: 3.1, 3.2, 3.3_

- [ ] 4. LiveKit session
  - [ ] 4.1 `voice/lkSession.ts`: connect, subscribe set, `setVolume`, reconnect
    - _Requirements: 2.3, 2.6, 3.1, 3.2_
  - [ ] 4.2 Mic publish, muted at start; camera publish with simulcast
    - _Requirements: 5.4, 6.1, 6.3_
  - [ ] 4.3 `voiceRoomStore.ts`: status, mute, talking, share holder
    - _Requirements: 5.1, 5.3_
  - [ ] 4.4 Agent-voice mute and restore, with tests
    - _Requirements: 9.1, 9.2, 9.3_

- [ ] 5. Checkpoint: two browsers on `wrangler dev` hear each other fade in and out

- [ ] 6. UI in the scene
  - [ ] 6.1 `MicControls.tsx` in the HUD, mute key
    - _Requirements: 5.1, 5.2_
  - [ ] 6.2 `TalkingRing.tsx` and the muted mark
    - _Requirements: 5.2, 5.3_
  - [ ] 6.3 `CameraBubble.tsx`, cap of 8, detail tiers
    - _Requirements: 6.2, 6.4, 6.5_
  - [ ] 6.4 Boardroom sign
    - _Requirements: 4.4_
  - [ ] 6.5 Check both themes
    - _Requirements: 6.5_

- [ ] 7. Screen share
  - [ ] 7.1 Claim and release flow in the client
    - _Requirements: 7.1, 7.4, 7.6_
  - [ ] 7.2 Path A (web), or path B (native) per the spike
    - _Requirements: 7.2, 8.4, 8.5_
  - [ ] 7.3 `BoardroomScreen.tsx`: `VideoTexture` on the display
    - _Requirements: 7.2, 7.3_
  - [ ] 7.4 Theater view and full-screen DOM video
    - _Requirements: 7.5_

- [ ] 8. Mac app
  - [ ] 8.1 `WebSurface.swift` camera grant; `NSCameraUsageDescription`; camera entitlement
    - _Requirements: 8.1, 8.2, 8.6_
  - [ ] 8.2 Path B only: `ScreenShareController.swift`, LiveKit Swift package in `project.yml`, bridge messages, `make project`
    - _Requirements: 8.4, 8.5_

- [ ] 9. Final checks
  - `cd web && pnpm typecheck && pnpm test`, `cd server && pnpm test`, `make build`
  - Manual: three people meet in the boardroom with voice, cameras and one shared screen
  - Manual: two people pass in the lobby and hear each other fade in and out
  - _Requirements: Done when_
