# Spec index

HQ polish round (one spec per parallel session). No code is changed by these files.

| # | Spec | User item |
| --- | --- | --- |
| 1, 10 | hq-plaza-landscaping | spawn area, bushes and benches |
| 2 | hq-tree-replacement | bad trees |
| 3 | hq-entrance-preview-and-load-hitch | door preview, entry stall |
| 4 | hq-reception-desk | blue wall, receptionist computer |
| 5 | hq-interior-finishes-and-ceo-layout | modern finishes, CEO crowding |
| 6 | hq-laptop-model-and-orientation | laptop model and direction |
| 7 | hq-rugs-audit | rugs |
| 8 | hq-glass-cabins-replacement | glass cabins |
| 9 | hq-lift-floor-label-depth | lift floor number |
| 11 | hq-wall-clock-placement | clock hidden |
| 12 | hq-game-room-furniture | game room |

Overlaps: 4 and 5 share palette files; 4 and 6 share the laptop; 8 and 12 both edit `specialLayout.ts`. Run those in order or in separate worktrees.

## Stage 4 to 6 (one spec per parallel session)

| Stage | Spec | Builds on |
| --- | --- | --- |
| 4a | agent-computers (Daytona) | agents-one-real-agent, command-center, teams-and-floors |
| 4b | connected-apps (Composio) | agents-one-real-agent, command-center, teams-and-floors |
| 5 | map-and-teleport | command-center, teams-and-floors |
| 6 | departments-design-studio | teams-and-floors, connected-apps |

Overlaps: 4b and 6 share the grants code. 4a and 4b both add a pane or section to the tablet and both add tools to the local tool server. Run 6 after 4b.

## Multiplayer (Cloudflare Worker in `server/`)

| Spec | What | Builds on |
| --- | --- | --- |
| A. multiplayer-presence | shared office, see each other walk | none |
| B. voice-and-boardroom | LiveKit proximity voice, cameras, boardroom screen share | A |
| C. game-floor | table tennis, phone paddle | A |

Run A first. B and C can then run in parallel. Both edit `officeRoom.ts` and `web/src/shared/net/protocol.ts`, so merge with care.

## Work floors and talking

| Spec | What | Builds on |
| --- | --- | --- |
| work-floors-and-talk | 8 desks a floor, floors 1 and 2 always open, agents stay seated; E to sit down and talk with an agent, the CEO's desk and calling people in | teams-and-floors, command-center |

## Departments

| Spec | What | Builds on |
| --- | --- | --- |
| media-studio | Design Studio becomes Media Studio: posters, video, clips, audio, games on HyperFrames; editors with notes; four screens a floor | departments-design-studio |

## CEO office pass

| Spec | What | Builds on |
| --- | --- | --- |
| ceo-office-pass | faster walk and run, real laptops facing their user, landscape talk view, live agents wall with F full screen, called-in people appear by the chair | work-floors-and-talk |
## Spaces
| Spec | What | Builds on |
| --- | --- | --- |
| space-screens | two space screens on every HQ office floor (one by each desk pod) and a second screen on every studio floor, facing the studio's wall (built as "Pages screens") | work-floors-and-talk, media-studio |
| spaces | an interactive page per agent and per team or department, kept by the agents with the `polly-spaces` tools; opened from the chat, Teams and a Spaces section; shown on the floors' space screens, chosen per screen | space-screens, teams-and-floors, departments-design-studio |

## Meeting floor (plan: `docs/plans/meeting-floor.md`)

| # | Spec | What | Builds on |
| --- | --- | --- | --- |
| 1 | meeting-floor | level 28 Meeting floor: foyer, hall with a table for 12, four screens, coffee point, huddle corner; office levels 29 and up | none |
| 2 | meetings | start, invite, join, seats, seated view, hall voice, camera discs over avatars | 1, multiplayer-presence, voice-and-boardroom |
| 3 | meeting-screens | four live screens, a share lock per screen, F menu, theater and full view | 2 |
| 4 | meeting-agent | the host's agent: brief and context, read-only meeting mode, typed asks, `polly-meeting` tools, board templates | 3, spaces, connected-apps |
| 5 | meeting-agent-voice | hold T to ask out loud; answer spoken as an `agent` track (spike first) | 4 |
| 6 | meeting-notes | captions (spike: the host's backend transcribes each LiveKit mic), notes as a space, action items to tasks, past meetings, show the agent a screen | 4, 5 |

All six are built. Captions run on the host's backend (the spike's choice B, in the spec's design under "Spike findings"); the notes are a space "Meeting notes: <Title>" the host keeps.

## Game Room (level 26, was the Amenity floor)

| # | Spec | What | Builds on |
| --- | --- | --- | --- |
| 1 | game-room-floor | level 26 renamed Game Room: chess room, darts room, a real-looking bowling lane, drawing corner, game board; station data in `interior/gameRoom.ts`; re-bake | none |
| 2 | game-room-server | shared rules (chess on chess.js, darts 301, a deterministic bowling roll, draw & guess), `g-*` messages, the office room's game host, phone pad page and pairing | multiplayer-presence |
| 3 | game-room-play | joining, lobby, the four games in the office (pieces, pins, darts, cameras, HUD, screens), chess against an idle agent (backend `games/`) | 1, 2 |

Run 1 and 2 (and part A of 3) in parallel, then part B of 3, then its parts C1 and C2 in parallel. Table tennis (spec C. game-floor) was removed.

## Notch companion

| Spec | Builds on |
| --- | --- |
| notch-companion (Polly in the notch: Control+Fn voice, harness brain, on-screen guides, computer use, 3D explainers, proactive suggestions; fifteen small milestones M0 to M14, reviewed in review.md and review-answers.md) | agents-one-real-agent, spaces, the Chief's voice |

Progress (2026-11-24): M1 to M13 and the docs part of M14 are built and ticked in `tasks.md`, with reports in `notch-companion/reports/`, all on Windows. M0 (the Mac spike) and the owner's Mac check are open: the Swift has never been compiled or run. The one Mac check list is `notch-companion/reports/M14.md`. Fixes after review: `fix-1`, `fix-2`; `fix-3` is planned.

Each shared file of notch-companion has one owning milestone, named in the spec's tasks.md. Milestones with no "Needs" link between them can run in parallel.

## Private Intelligence

| Spec | What | Builds on |
| --- | --- | --- |
| private-intelligence | a local, private mode of the companion: two downloaded models on MLX, a nightly encrypted memory from chosen sources, Ask at the notch, Fill with triple Control, suggestions on the local model, no network while on | notch-companion |

Run task 1 first. Then 2 and 3 in parallel, then 4, then 5 and 6 in parallel, then 7.

## Voice mode (plan: `docs/plans/voice-mode.md`)

| Spec | What | Builds on |
| --- | --- | --- |
| voice-mode | talk to an agent or the Chief while it works: non-blocking hand-off, `check_work`, `answer` and `stop_work` tools, news when work is done or needs you, long calls (compression, resumption), fast first connect, files during a call, the voice card above the composer and the bar in the office (replaces the pill) | agents-one-real-agent, command-center, home-hub, teams-and-floors |

Run task 1 (the probe) first. Then the backend (2 to 4) and the page (5) can run in parallel.

## AWS move (plan: `docs/plans/aws-move.md`)

| Spec | What | Builds on |
| --- | --- | --- |
| aws-move | move the multiplayer server from the Cloudflare Worker to serverless AWS: CloudFront + S3 for the office, API Gateway HTTP and WebSocket APIs on Lambda, DynamoDB for rooms (version-checked commits), SQS wakes for alarms and game timers, `closing` messages for close codes, S3 `frame-ref` for frames over 32 KB, CDK in `infra/`, spend guards | multiplayer-presence, voice-and-boardroom, meetings, meeting-screens, meeting-agent, meeting-notes, game-room-server |

Run task 1 (the socket probe) first, then 2. Tasks 4 and 5 can run beside 3 once `ports.ts` is fixed. The Worker stays live until the cut-over (task 7).

## Dev tools

| Spec | What | Builds on |
| --- | --- | --- |
| dev-mcp | `polly-dev`, a dev-only MCP tool server (`tools/dev-mcp/`) for the coding agent: start the stack with fakes, drive a headless office page, go places, read state, screenshots, perf against the budgets, drive agents over ACP, multiplayer bots; one page hook `window.__polly` behind `?dev` | agents-one-real-agent, office-performance-and-feel, multiplayer-presence, meetings, meeting-screens, map-and-teleport |

Run task 1 (the headless Chrome probe) first. Then 2 and 3 in parallel, then 4, 6 and 7, then 5.
