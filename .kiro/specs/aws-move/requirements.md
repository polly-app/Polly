# Requirements Document

## Introduction

From `docs/plans/aws-move.md` (2026-11-30). Polly's only Cloudflare piece is the multiplayer Worker in `server/` (`wrangler.jsonc`), live at `https://polly.pollyos.workers.dev`. This spec replaces all of it with serverless AWS services: no server to run, nothing billed while nobody uses it. LiveKit Cloud (voice media) is not Cloudflare and stays.

What the Worker does today: serves the built web office (`web/dist`, about 1.1 GB, mostly models); `POST /api/offices` with a per-IP limit (`CreateLimit`, 20 an hour); `/join/<code>`, `/pad/<code>`, `/pad/solo/<code>` redirects; `POST /livekit/token` (single-use tickets held by the office); shared agents (`/api/agents`, `/a/<id>`, `SharedAgent`, packages up to 1 MB); office rooms over WebSocket (`OfficeRoom`: presence, owner, new link, meeting, five game stations, phone pads, the 5 s ghost alarm); and the solo pad relay (`PadRelay`).

Out of scope: moving LiveKit, moving the local backend, a custom domain, new multiplayer features. Links made before the cut-over stop working; that is accepted.

Builds on `multiplayer-presence`, `voice-and-boardroom`, `meetings`, `meeting-screens`, `meeting-agent`, `meeting-notes`, `game-room-server`.

**Terms.**
- Room: one office (`OFFICE#<code>`) or one solo pad relay (`RELAY#<id>`).
- Room item: the room's own DynamoDB item (`sk = ROOM`) with a `version`.
- Connection item: one socket's state (`sk = CONN#<connId>`).
- Wake: a delayed SQS message that runs room timers.
- Port: an interface the room logic calls (`Store`, `Sender`, `Clock`, `Waker`), with an AWS and a local version.
- Test stage: a second, throwaway deployment of the same stack.

## Requirements

### 1. One AWS stack, defined in code

**User story:** As the owner, I want the whole server as one stack, so I can make it and remove it with one command.

1. The stack SHALL be AWS CDK in TypeScript in a new `infra/` folder.
2. One `cdk deploy` SHALL create or update everything, upload `web/dist` to S3 and invalidate CloudFront.
3. One `cdk destroy` SHALL remove everything, buckets included.
4. The stack SHALL take a stage name, so a test stage and the real one can live side by side.
5. Every service used SHALL be on the AWS credit list and billed by use only: CloudFront, S3, API Gateway (HTTP and WebSocket), Lambda, DynamoDB on-demand, SQS, Systems Manager Parameter Store (standard), CloudWatch Logs, Budgets.
6. `make server-deploy` SHALL run the CDK deploy after `web-build`.

### 2. One public address

1. One CloudFront distribution SHALL serve everything, on its free `*.cloudfront.net` certificate.
2. The default path SHALL serve `web/dist` from a private S3 bucket (origin access control).
3. `/api/*`, `/a/*` and `/livekit/*` SHALL go to an API Gateway HTTP API and the `http` Lambda.
4. `/parties/*` SHALL go to an API Gateway WebSocket API and the `socket` Lambda, if step 1 of the order of work (requirement 13) shows this works from a browser and from `polly://app`. Otherwise clients SHALL connect to the API Gateway `wss://` address, and `config.ts` SHALL hold a separate socket address.
5. `/join/*` and `/pad/*` SHALL be answered by a CloudFront Function: the same shape check as `index.ts`, then the same 302. No Lambda.
6. Page names SHALL be kept in redirects (no `/office.html` to `/office`), as `html_handling: "none"` does today.

### 3. Office creation and its limit

1. `POST /api/offices` SHALL make a new code, mark the office created and answer `{ code, link }` as today.
2. It SHALL allow 20 creations an hour per client IP, counted with an atomic DynamoDB counter (`LIMIT#<ip>` / `HOUR#<n>`, TTL 2 h).
3. The client IP SHALL be the first address in `X-Forwarded-For`, in place of `CF-Connecting-IP`.
4. Joining SHALL never create an office.

### 4. Rooms without a long-lived object

**User story:** As a player, I want shared offices to behave as they do now, so the move is invisible.

1. Room state SHALL live in DynamoDB (layout in `design.md`), read at the start of a message and written at the end. Nothing SHALL be kept in Lambda memory that is needed for correctness.
2. Changes to the room (join, owner, new link, meeting, games, pads, screen holder) SHALL write the room item with a `version` condition and retry on conflict, up to 5 times. After 5, the sender SHALL get an `error` message and the change SHALL NOT apply.
3. Movement (`state`) SHALL write only the sender's connection item, so it never conflicts.
4. Each `state` SHALL be sent at once to the room's other connections as a one-entry `batch`, stamped with the send time. Clients SHALL drop a state older than the one they hold.
5. The list of a room's connections MAY be cached per Lambda for at most 1 s. A `GoneException` on send SHALL delete that connection and act as a leave.
6. A `ping` SHALL update the connection's `last` and answer `pong`, and nothing else.
7. The rules and validation in `@polly/net` and `@polly/games` SHALL NOT change.

### 5. Closing with a reason

1. Before the server closes a socket it SHALL send `{ t: "closing", code }` with today's code (`CLOSE.*`, pad `4010`), then call `deleteConnection`.
2. `session.ts`, `games/padRelay.ts` and `pad/socket.ts` SHALL read the code from `closing` and act as they act on that close code today.
3. A resume SHALL take over the old connection with no `left`, as today.

### 6. Timers

1. While a room has connections, a wake SHALL run every 5 s: the silent socket sweep (`SILENT_MS`, `RELAY_SILENT_MS`), the hello timeout, the meeting's 60 s grace and floor timeout.
2. A room with no connections SHALL have no wake queued after the next one.
3. Game timers (`games.ts` `schedule`) SHALL queue a wake for the earliest deadline (SQS delay, up to 15 min; longer waits re-queue).
4. A wake whose deadline was replaced SHALL do nothing. A wake run twice SHALL do no harm.
5. Only one 5 s wake per room SHALL be pending at a time (a `wakeAt` on the room item).

### 7. Big frames

1. API Gateway caps a frame at 32 KB. A message from a client over 32 KB (meeting boards and notes up to `HOST_FRAME_MAX`, 256 KB) SHALL go up through a presigned S3 PUT from `POST /api/frames`, then `{ t: "frame-ref", key }` on the socket.
2. Only the senders allowed big frames today (the meeting's host) SHALL get a presigned URL.
3. An outgoing message over 32 KB SHALL go out as a `frame-ref` the client fetches through CloudFront.
4. Frame objects SHALL expire after 1 day (S3 lifecycle).
5. Draw & guess strokes for late joiners SHALL be one S3 object per round, sent as a `frame-ref`.

### 8. Connect checks and limits

1. `$connect` SHALL check the kind (`office` or `relay`), the canonical code, the Origin (`polly://app`, `PUBLIC_ORIGIN`, localhost) and, for an office, that it was created. It SHALL refuse with 403 or 404.
2. `origin.ts` SHALL read the public address from `PUBLIC_ORIGIN`.
3. Per-socket limits (`limits.ts`: token bucket, big-frame counts) SHALL live on the connection item, written with `last`.
4. Logs SHALL show only `codeHint(code)`, never a full code.

### 9. Voice tokens

1. `lk-ticket` SHALL make a `TICKET#<t>` item with a 60 s TTL, tied to the connection.
2. `POST /livekit/token` SHALL redeem it once (conditional delete) and only while that connection is open, then mint the token as `voice.ts` does today.
3. `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` SHALL be Parameter Store SecureStrings, read once per Lambda start. A missing key SHALL answer 503 `no-voice`.

### 10. Shared agents

1. `/api/agents` and `/a/<id>` SHALL keep their routes and answers.
2. The package SHALL be `agents/<id>.json` in the `polly-data` bucket; the key hash and times SHALL be an `AGENT#<id>` / `META` item.
3. The 1 MB package limit SHALL stay.

### 11. Spend guards

1. Budgets alerts SHALL fire at $5 and $20 of actual spend.
2. API Gateway stage throttling SHALL be 200 requests a second, burst 400.
3. Each Lambda SHALL have reserved concurrency 50.
4. CloudWatch Logs SHALL keep 7 days.
5. An idle month SHALL cost under $0.10 beyond credits; a month of light testing under $1.

### 12. Local runs and tests

1. `pnpm -C server dev` SHALL run `server/src/local/dev.ts` on `localhost:8787` with the same paths, the same 32 KB cap and the same `closing` message as API Gateway.
2. The suites in `server/test/` SHALL run against the local adapters, with no AWS account or network.
3. `make server-dev` SHALL run the local server.
4. `partyserver`, `wrangler`, `@cloudflare/vitest-plugin`, `@cloudflare/workers-types`, `wrangler.jsonc` and `src/env.d.ts` SHALL be removed at the end.

### 13. Order and cut-over

1. The work SHALL start with a throwaway stack that proves the socket path through CloudFront (echo, a 32 KB frame, `closing`, `deleteConnection`) from a browser and from `polly://app`.
2. The Worker SHALL stay deployed and in use until the test stage passes every check in task 7.
3. The cut-over SHALL change every place that names the old host: `config.ts` (`DEPLOYED_SERVER`), `sharing/host.py` (`DEFAULT_URL`), the example link in `sharing/service.py`, `AddFromLink.tsx`, `AgentPass.tsx`, and the tests `sharing.test.ts`, `multiplayer.client.test.ts`, `net.protocol.test.ts`, `test_sharing.py`, `ShareLinkTests.swift`.
4. Only after the cut-over is checked SHALL the Worker be deleted on Cloudflare.

### 14. Docs

1. The `cloudflare-worker` steering doc SHALL be replaced by an `aws-server` doc (manual inclusion) with the same shape: what is built, patterns, what changed, budget, testing, do-nots.
2. `tech.md`, `structure.md`, `product.md` and `livekit-voice.md` SHALL name AWS in place of Cloudflare.
3. The tech hard rule on the free Workers plan SHALL become a rule on pay-per-use AWS services with the guards in requirement 11.
