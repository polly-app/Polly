# Implementation Plan: connected-apps

## Overview

Needs `agents-one-real-agent`, `command-center` and `teams-and-floors` finished. Order: read and confirm, client and classify, grants and gate, tools and routes, web, real-key check. Languages: Python (`backend/`) and TypeScript (`web/`). A small Swift change is possible only for opening a URL (task 1 decides).

## Tasks

- [x] 1. Read and confirm design assumptions
  - Read the Composio docs for the installed version: link flow, execute, tool metadata
  - Check the bridge for an open-URL message; if missing, ask the user before adding one
  - Read how team sign-offs hook into `approval_resolvers` and `approval_sources`
  - Write the findings into `design.md`
  - _Requirements: 1.4, 2.2, 3.5_

- [x] 2. Client and classification
  - [x] 2.1 Add `client.py` interface, `fake_client.py` and `POLLY_APPS_FAKE`
    - _Requirements: 6.6_
  - [x] 2.2 Add `composio_client.py`
    - Key from env or settings store; never logged
    - _Requirements: 1.6, 6.1_
  - [x] 2.3 Add `classify.py` with table-driven tests
    - Unknown is always-ask
    - _Requirements: 2.1, 2.2_

- [x] 3. Grants and gate
  - [x] 3.1 Add `grants.py` with atomic `grants.json` and in-memory "once"
    - Agent grant, then team default; write includes read
    - _Requirements: 2.4, 2.5, 2.6, 6.3_
  - [x] 3.2 Add `asks.py` building approvals and `connect:<app>` options
    - Plain wording; always-ask shows the content
    - _Requirements: 3.2, 3.3, 3.4, 3.5_
  - [x] 3.3 Add `gate.py`
    - Check at call time; no caching; waiting call re-checks after an answer or a removal; never times out into allow
    - _Requirements: 3.1, 3.6, 3.8, 3.9, 5.2_
  - [x] 3.4 Hook asks into the approval resolver and sources
    - Additions only
    - _Requirements: 3.7_
  - [x] 3.5 Gate tests with the fake client
    - All paths, remove while waiting, unlink drops grants, restart keeps grants
    - _Requirements: 1.7, 4.3, 6.3_

- [x] 4. Tools and routes
  - [x] 4.1 Add `tools.py` (`app_list`, `app_find_actions`, `app_run`) on the local tool server
    - Caller identity from the session token; output as data; size cap
    - _Requirements: 5.1, 5.3, 5.4_
  - [x] 4.2 Add `connections.py` link flow with polling
    - _Requirements: 1.2, 1.3, 1.5_
  - [x] 4.3 Add routes with `Depends(require_token)` and `app.*`, `grant.*` events
    - Settings route never returns the key
    - _Requirements: 6.1, 6.2_
  - [x] 4.4 Route tests
    - _Requirements: 6.2_

- [x] 5. Web
  - [x] 5.1 Add `appsApi.ts`, `appsStore.ts`, `accessRows.ts`, `askText.ts` with tests
    - _Requirements: 4.1, 4.5, 4.6_
  - [x] 5.2 Add `ConnectedApps.tsx` to `SettingsTab`
    - Link, unlink, key field, states
    - _Requirements: 1.1, 1.2, 1.3, 1.6_
  - [x] 5.3 Show the new asks and the "Connect now" button in Needs you
    - Same keys as other asks
    - _Requirements: 3.5, 3.7_
  - [x] 5.4 Add `AccessScreen.tsx`
    - One tap remove; add grant; team defaults
    - _Requirements: 4.1, 4.2, 4.4_
  - [x] 5.5 Themes, offline state, plain text
    - _Requirements: 6.4, 6.5_

- [ ] 6. Checks
  - [x] 6.1 `cd backend && uv run ruff check . && uv run pytest`
  - [x] 6.2 `cd web && pnpm typecheck && pnpm test`
  - [x] 6.3 `make web-build`
  - [ ] 6.4 Manual with a real key: link one app and see it connected; an agent asks and the ask is answered once, for the project and always; "Connect now" works on an unlinked app; a send always asks; removing access in Access stops the next call at once
    - Read-only part done with the real key (see "Real-key check" in the design); the rest needs the user's own sign-in
    - _Requirements: 1.5, 3.3, 3.4, 3.5, 4.3_
