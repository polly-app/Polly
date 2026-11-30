# Implementation Plan: multiplayer-presence

## Overview

Order: confirm, shared module, server, client logic, drawing, tablet, wiring, checks. Languages: TypeScript (`server/`, `web/`). Swift only if ATS needs a Debug exception. No backend changes.

## Tasks

- [x] 1. Read the code and docs, confirm design assumptions
  - Check every item in the design "To confirm" list
  - Read PartyServer, Durable Object hibernation, static assets and free plan limits on the live docs
  - Read `explore/Explorer.tsx`, `explore/movement.ts`, `interior/interiorStore.ts`, `interior/towerVisit.ts`
  - Read `characters/Crowd.tsx`, `detailTier.ts`, `LabelLayer.tsx`, `appearance.ts`
  - Pick the tablet spot for the Invite pane
  - Write the findings into `design.md`
  - _Requirements: 2.3, 2.9, 4.4, 4.9, 5.1_

- [x] 2. Shared module `web/src/shared/net/`
  - [x] 2.1 `protocol.ts`: message types, `PROTOCOL_VERSION`, `Space`, `PeerState`, `Peer`
    - _Requirements: 2.1, 6.1, 6.3_
  - [x] 2.2 `validate.ts` with tests: one guard per message, clamps, catalog-id looks
    - _Requirements: 4.7, 4.8, 7.1_
  - [x] 2.3 `codes.ts` with tests: alphabet, format, `parseCode` for codes and links
    - _Requirements: 1.3, 1.4_

- [x] 3. Server project `server/`
  - [x] 3.1 `package.json`, `wrangler.jsonc` (DO binding, sqlite migration, assets, `run_worker_first`), `tsconfig.json` alias, `vitest.config.ts`
    - _Requirements: 5.6, 6.2_
  - [x] 3.2 `origin.ts` and `index.ts` routes: `POST /api/offices`, `/join/<code>` redirect, `/parties/*`, assets, CORS
    - _Requirements: 1.1, 1.2, 5.1_
  - [x] 3.3 `limits.ts` with tests: size limit, token bucket, close rules
    - _Requirements: 4.5, 4.6_
  - [x] 3.4 `officeRoom.ts`: created flag, hello timeout, join, cap 16, welcome snapshot, joined, resume, state, batch flush, leave
    - _Requirements: 1.6, 1.7, 3.1, 3.2, 3.3, 3.5, 4.3, 4.4_
  - [x] 3.5 Ghost removal: ping auto-response, 5 s alarm while occupied
    - _Requirements: 3.4_
  - [x] 3.6 Create-route limit per IP
    - _Requirements: 4.9_
  - [x] 3.7 Pool-workers tests for the room and routes
    - _Requirements: 7.2, 7.3_

- [x] 4. Checkpoint: server tests pass, `wrangler dev` runs, two `wscat` sockets see each other

- [x] 5. Client logic `web/src/office/multiplayer/`
  - [x] 5.1 `config.ts` with its defaults (no `.env.development` / `.env.production`: the root `.gitignore` ignores `.env.*`)
    - _Requirements: 5.2_
  - [x] 5.2 `session.ts`: partysocket, hello, resume token, status, guards
    - _Requirements: 3.5, 3.6_
  - [x] 5.3 The presence store, in `session.ts` (no tests of its own)
    - _Requirements: 3.1, 3.2, 3.3_
  - [x] 5.4 `space.ts` with tests
    - _Requirements: 2.1, 2.2_
  - [x] 5.5 `localState.ts`: on-change send, 10 Hz cap, thresholds; tests on the pure part
    - _Requirements: 4.1, 4.2_
  - [x] 5.6 `interp.ts` with tests (fast-check): 120 ms buffer, clock offset, hold, snap
    - _Requirements: 2.5, 2.6, 7.1_

- [ ] 6. Drawing
  - [x] 6.1 `RemotePeople.tsx`: Character per peer in my space (no fade: they appear and disappear at once)
    - _Requirements: 2.2, 2.3, 3.3_
  - [x] 6.2 Person name tags through `LabelLayer.tsx`
    - _Requirements: 2.4_
  - [ ] 6.3 Peers in the detail-tier budget; run the perf benchmark with 15 fake peers
    - _Requirements: 2.9_
  - [ ] 6.4 Check both themes
    - _Requirements: 2.8_
  - [x] 6.5 Peer dots: `collectPeers`, `OtherMarker` (`.map-peer`), on the island or the HQ floor plan
    - _Requirements: 2.7_

- [x] 7. Tablet
  - [x] 7.1 `InvitePane.tsx`: invite, copy link and code, join by code or link, name, people list, leave, errors
    - _Requirements: 1.1, 1.3, 1.5, 1.8, 1.9, 5.3_
  - [x] 7.2 Browser `?join=<code>` flow
    - _Requirements: 1.2_
  - [x] 7.3 Confirm no agent data is sent (grep the client for what it sends)
    - _Requirements: 1.10_

- [ ] 8. Wiring and docs
  - [x] 8.1 Makefile: `server-dev`, `server-deploy`, `setup` installs `server/`
    - _Requirements: 5.4_
  - [ ] 8.2 ATS exception in `project.yml` only if task 1 found it needed; `make project`
    - _Requirements: 5.1_
  - [x] 8.3 Update `.kiro/steering/tech.md` and `.kiro/steering/structure.md`
    - _Requirements: 5.5_

- [ ] 9. Final checks
  - `cd web && pnpm typecheck && pnpm test`, `cd server && pnpm test`, `make web-build`
  - Manual: two Macs and one browser in one office; walk, change floor, leave; ghosts gone within 5 s
  - _Requirements: Done when_
