# Design: Private Intelligence

## Overview

```
Mac app (Swift)                               backend (Python, local only in this mode)
──────────────                                ─────────────────────────────────────────
HotkeyMonitor ── triple Control ──► fill ──►  local/fill.py ─┐
Notch ask box ── typed request ───────────►   local/ask.py  ─┼─► local/runtime.py (assistant model)
ProactiveMonitor ── fact ─────────────────►   suggest.py ────┘          │
                                                                        ▼
EventKit, Contacts, Vision OCR ── nightly ─►  local/memory/ ─── search model
  (native readers)                             build.py · graph.py · search.py
                                               memory.db (SQLite, encrypted, vectors inside)
```

One pipeline: the monitor and the fill read the screen the same way, and the ask box, the fill and suggestions all search the same memory. No second screen reader and no second store.

## What exists today (reused)

| Piece | File | Change |
| --- | --- | --- |
| Key tap, Control + Fn, Esc, secure-input poll | `Features/Companion/Hotkey/HotkeyMonitor.swift`, `PollyCompanionCore/HotkeyState.swift`, `web/src/overlay/hotkey/hotkeyState.ts` | Triple Control emits `fill` while the mode is on |
| Front-app watch, settle, re-read, deny list, secure fields | `Proactive/ProactiveMonitor.swift` | None; its facts go to the local path in this mode |
| Suggestion gate, cards, Apply, scout call | `companion/suggest.py` (`brain_source`, `fake_source`, `SCOUT_GAP`) | A third source, `local_source` |
| App adapters | `companion/adapters/` | Also name the field kind for the fill |
| Typing with risk, Allow card, log | `companion/computer.py` (`Computer.act`), `risk.py`, `RiskGuard.swift` | None; fill and ask type through it |
| AX snapshot, focused field | `Context/AXSnapshot.swift`, `ContextReader.swift` | Adds the text around the field |
| Notch overlay, click-through | `OverlayPanel.swift`, `web/src/overlay/notch/` | Takes keys while the ask box is open |
| Settings, consent, delete data | `CompanionSettings.swift`, `companion/store.py`, `companion/models.py`, `web/src/office/settings/companion.ts` | New group, own consent, delete covers `local/` |

### Triple Control today

`HotkeyState.tapFlags` already counts three Control taps (each at most `tapMaxMs` 300 ms, within `tapWindowMs` 1000 ms) and toggles hands-free when `HotkeyConfig.handsFree` is on. The fill needs a tighter window (600 ms for all three). Design:

- `HotkeyConfig` gains `privateMode: Bool`.
- With `privateMode` on, the third tap within 600 ms emits a new output `fill` and never touches hands-free (D2). There is no voice in the mode, so hands-free has nothing to do there.
- With it off, behaviour is unchanged.
- New cases go into `PollyTests/Fixtures/hotkey_cases.json` first; Swift and TypeScript both run them.

## Backend: `companion/local/`

| File | Job |
| --- | --- |
| `models.json` | Manifest: id, kind (`assistant`, `search`), repository and pinned revision, licence, minimum RAM, files with size and SHA-256 |
| `manifest.py` | Reads the manifest, picks the recommended assistant model for the Mac's RAM |
| `download.py` | Installs the runtime packages if missing (`uv sync --extra local --inexact`), checks free space, resumable download per file (HTTP range, `.part` size is the resume point) into `models/<id>/`, SHA-256 check, atomic rename, progress events |
| `runtime.py` | `Runtime` interface: `generate(prompt, max_tokens, schema?)`, `embed(texts)`. `MlxRuntime` (lazy import of `mlx_lm`), `FakeRuntime` under `POLLY_LOCAL_FAKE=1` |
| `state.py` | The mode's state: off, setting up, on, needs repair; the status line's one reason |
| `fill.py` | Builds the fill prompt from the field, its surroundings, the adapter's kind, the profile and search; returns only the field's text |
| `ask.py` | Builds the ask prompt; parses the answer into text or `computer.act` actions |
| `memory/store.py` | Opens the encrypted `memory.db` (key from the Mac app over the native socket, held only in memory) |
| `memory/readers/` | One file per backend-read source: `mail.py`, `messages.py`, `notes.py`, `contacts.py`, `folders.py`, all through `snapshot.py` (SQLite backup into memory, column check, fail closed); app-read items (Calendar, screenshot text) arrive over the native socket |
| `memory/skip.py` | Skips one-time codes, password resets, card numbers |
| `memory/build.py` | The nightly build: chunk, embed, extract, link, profile; cursors per source |
| `memory/graph.py` | Entity merge (email, phone, normalised name), edges, facts |
| `memory/search.py` | Vector search plus one-hop graph expansion, cut to a token budget |
| `routes.py` | `/companion/local/*`, all behind `require_companion_on` |
| `wiring.py` | Installs the routes and the build scheduler |

### Dependencies

`backend/pyproject.toml` gets an optional extra `local`: `mlx-lm` (generation, Gemma 4 support), `mlx-embeddings` (EmbeddingGemma), `sqlcipher3-wheels` (encrypted SQLite with arm64 wheels). No vector extension: embeddings are float16 blobs searched with NumPy in memory, which is fast enough for a personal memory (100k chunks in well under 100 ms). `MlxRuntime` and the store import them lazily; the normal backend and its tests never need them. The app runs the backend with `uv run`, which does not remove packages it did not install, so the extra installed by setup stays.

### Routes

| Route | Does |
| --- | --- |
| `GET /companion/local/status` | Mode state, models (present, verified, size), sources (on, permission), last build, the one problem if any |
| `PUT /companion/local/settings` | Mode on or off, model pick, sources and date ranges, build time |
| `POST /companion/local/consent` | Records the mode's consent and the accepted licence |
| `POST /companion/local/download`, `DELETE` | Starts or resumes both downloads (progress in the status's `download`); pauses them |
| `POST /companion/local/repair` | Re-verifies, downloads what is missing or wrong |
| `POST /companion/local/build`, `DELETE` | Build now (progress in the status's `build`); stops it |
| `POST /companion/local/request` | One typed request |
| `GET /companion/local/memory` | People, projects, facts, with `q=` search |
| `PATCH /companion/local/memory/facts/{id}`, `DELETE …/facts/{id}`, `DELETE …/people/{id}` | Edit, delete, Forget |
| `DELETE /companion/local/memory` | Deletes the memory; the models stay |
| `DELETE /companion/local` | Deletes models and memory |

Progress is in the status, which the page reads every second while a download or build runs (and every 30 s otherwise); the same events are also published on the hub, which passes only the event types it knows. The typed request route is `request`, not `ask`: no companion HTTP route may be named like an approval (`test_no_http_route_can_resolve_an_ask`).

The fill does not use HTTP: the app sends `local.fill {field, around, app, window}` over `/companion/native` and gets `local.fill.draft {text}` back, so screen text never crosses a token route.

### Turning the mode on

- `PUT /companion/local/settings {on: true}` answers 409 `models-missing` unless both models are present and verified.
- With the mode on, `brain.ask` and `warm` refuse, `/companion/live` closes with `private-mode`, and `suggest.py` uses `local_source`. `/companion/settings` says `privateMode`, which the Mac app reads for the hotkey.
- At start and every hour, `state.py` re-verifies model sizes (and SHA-256 on start); a mismatch sets the mode to needs repair and off.

### No network

- A test wraps `socket.socket.connect` and `asyncio` connections; with the mode on, any connect other than `127.0.0.1` fails the test. It runs ask, fill, suggest and a full build on the fakes.
- `download.py` is the only module allowed to connect, only from the download and repair routes.

### Storage and the screen-text rule

- `memory.db` lives in `companion/local/`, removed by `CompanionStore.delete_all` with the rest.
- The key is made by the Mac app (32 random bytes, Keychain item `Polly Private Intelligence`), handed to the backend over the native socket at start, never written to a file or log.
- Hard rule 3 gains exception D1. The existing file-scan test is extended: after ask, fill and suggest runs on the fakes, no file except `memory.db` and the models holds the fixture text, and `memory.db` is not readable without the key.
- Screen text from the ask box, the fill and suggestions stays in memory only (120 s), as today. It never enters the memory; only the sources do.

### The nightly build

- Scheduler: the Mac app reports idle time and power source over the native socket (`IOPSCopyPowerSourcesInfo`, `CGEventSourceSecondsSinceLastEventType`); the backend starts the build after the set time when idle for 10 minutes on power, and pauses on user input or battery. A paused build keeps its cursors and goes on next night.
- Each item first gets a short triage answer (`{"junk", "sensitive", "summary"}`); junk and sensitive items are dropped, backed by the regex checks in `skip.py` (one-time codes, Luhn-valid card numbers).
- Text is budgeted in UTF-8 bytes (a hard bound on tokens): 24 KB per mail, 1,000 characters per chat message, 12 KB per chat window.
- Extraction asks the assistant model for JSON (entities, edges, facts with the chunk id); `build.py` parses and checks it, dropping anything malformed. Source text is wrapped as untrusted data, like screen text today.
- Profiles are rewritten only for entities whose facts changed this night.
- The sender of the user's sent mail is the user: `graph.claim_me` moves that address (and any person made from it earlier) onto "me", and the extraction is told those addresses only to know who "me" is.
- An item read again unchanged (a calendar read in full) is not rebuilt.
- Search also matches a first name when only one person in the memory has it.

## Mac app

| File | Job |
| --- | --- |
| `Features/Companion/Local/LocalFeature.swift` | The mode's feature: key on connect, `local.idle` each minute, the status, hover on the notch, the hotkey's `fill` and the ask hold, `local_read` |
| `Features/Companion/Local/LocalSources.swift` | EventKit reader and Vision OCR of the screenshot folder, answering `local_read` |
| `Features/Companion/Local/LocalKey.swift` | Makes and reads the Keychain key |
| `Features/Companion/Local/IdleWatch.swift` | Idle time and power source for the build |
| `Features/Companion/Local/FillController.swift` | On `fill`: reads the field and its surroundings, asks the backend, shows the preview in the overlay, installs and removes the consuming tap; on Tab checks `FillGuard` and inserts with `AXActions` (the same path as `type`), then logs it over the native socket (`local.fill.applied`) |
| `Features/Companion/Local/FullDiskAccess.swift` | Checks Full Disk Access by trying a known protected path; opens the permission guide |
| `OverlayPanel.swift` | `canBecomeKey` true only while the ask box is open |
| `PollyCompanionCore/FillGuard.swift` | Pure: same app, window and field signature before typing; tested with a shared fixture `fill_guard_cases.json` |

The consuming tap is a second `CGEventTap` at `.defaultTap`, live only while the preview is up, taking Tab, Esc and Control taps; everything else passes. It is removed on close, on app switch and after 60 s.

## Web

| File | Job |
| --- | --- |
| `web/src/office/settings/companionLocal.ts`, `LocalGroup.tsx`, `local.css` | Settings › Private Intelligence (its own section in the tablet's Office group): the numbered setup (models, consent and licences, download, sources, turn on), the everyday panels, the Memory view; the problem line only when something is wrong |
| `web/src/overlay/ask/` | The ask box: opened by the app after a 300 ms hover over the notch (the page gets no hover in a panel that is not key), Enter, Esc, answer in the existing panel |
| `web/src/overlay/fill/` | The fill preview card, drawn at the field's position (the overlay covers the display) |
| `web/src/overlay/hotkey/hotkeyState.ts` | `privateMode` and `fill`, as Swift |

## Milestones

| | What | Done when |
| --- | --- | --- |
| M1 | Runtime and setup: optional MLX group, `runtime.py`, manifest, download with resume and checksum, setup card, Repair, delete; Full Disk Access check | Both models download and load on an 8 GB and a 24 GB Mac; a damaged file shows Repair |
| M2 | Fill with no memory: counter, context read, preview card, consuming tap, accept through `computer.act` | A Mail reply and a Messages message are drafted and accepted; secure and deny-listed fields are refused |
| M3 | Ask at the notch: hover box, key panel, local answers and actions | A typed request opens an app and types into a field with the Allow card |
| M4 | Memory: readers, nightly build, graph, search, encryption | A build over the fixtures gives the expected people, facts and profile; a second build reads only new items |
| M5 | Memory in fill and ask; Memory view with edit, Forget, source links | A reply uses a fact from an earlier email; a forgotten person is gone from answers |
| M6 | Suggestions on the local model and memory; the no-network test for the whole mode | Suggestion tests pass on the local path; the test sees no outbound connection |

M2 and M3 work without the memory, so the fill can be shown early.

## Open questions

- **Speed.** Measured on an M5 with 24 GB and Gemma 4 E2B (`scripts/local_probe.py`): a fill in 0.18 s warm and 2.4 s with the model load, a triage in 0.4 s, the search model's first call 4.4 s (load), a build of 4 made-up items in 20 s. E4B and 26B A4B are not measured yet. The download ran at about 3.7 MB/s one file at a time (3.8 GB in 17 minutes); parallel ranges may help.
- **Long threads.** How much of a thread fits with the search results; older messages may need a summary.
- **Notes format.** Note bodies are gzip-compressed protobuf; the text is read by walking fields 2, 3, 2 without a schema. If a macOS update moves it, Notes fails closed with a reason.
- **Full Disk Access.** A big ask; the setup explains it and the mode works without Mail and Messages.
- **Battery.** A build that cannot finish on power continues the next night, never on battery.

## Testing

- `POLLY_LOCAL_FAKE=1`: `FakeRuntime` gives fixed drafts, fixed extractions and fixed embeddings.
- Fixtures under `backend/tests/fixtures/local/`: a Mail folder, a `chat.db`, a Notes database, a calendar export (as the app would send it), a screenshot-text list. All made-up.
- Pytest: manifest pick, download resume and checksum (local file server stand-in, no real socket), Repair, mode switch rules, skip rules, extraction parser, entity merge, incremental cursors, search budget, Forget, local suggestion path, no network, file scan.
- XCTest and vitest: the triple-Control cases in `hotkey_cases.json`; `FillGuard` cases.
- Opt-in, by hand: `backend/scripts/local_probe.py` with the real smallest model, for speed and draft quality. Never in a test run.
- Not testable here: the real MLX speed, the consuming tap, the key panel and the permissions on a real Mac. Say so in each report.
