---
inclusion: fileMatch
fileMatchPattern: ["server/**", "infra/**", "web/src/shared/net/**", "web/src/office/multiplayer/**", "web/src/office/games/**", "web/src/pad/**"]
---

# Multiplayer server on serverless AWS

`server/` is Polly's one public server: shared offices by invite link, presence, the Game Room, meetings, phone pads and agent share links. Unlike the backend, it is on the internet, so it holds no agent data except an agent package the user chose to share. Live at `https://d2xls5n65cxffj.cloudfront.net`. Spec: `.kiro/specs/aws-move/` (moved from a Cloudflare Worker, deleted on 2026-11-30).

## Rules

- **Serverless and pay per use only:** Lambda, API Gateway, DynamoDB on demand, S3, SQS, CloudFront, Parameter Store. No always-on servers, no timers or polling while a room is idle, batched and change-only traffic, 7-day logs, throttled APIs.
- **Every resource goes with `cdk destroy`**, buckets included.
- **No secrets in the stack, Lambda environment or repo.** LiveKit keys and the site's address are Parameter Store SecureStrings under `/polly/<stage>/`, put by hand. Locally they are in `server/.dev.vars` (git-ignored).
- **Presence and games only.** Never send agent data, transcripts, keys or screen content to the server.
- **The wire protocol is pure** (`web/src/shared/net/`, imported by the server as `@polly/net`; game rules in `shared/net/games/` as `@polly/games`). No DOM, no Node, no AWS in it.
- The invite code (80 random bits) is the only access check for a room. Origins allowed: `polly://app`, the site's own, localhost.

## Shape

- One CloudFront distribution fronts it all:
  - `web/dist` from a private S3 bucket.
  - `/join/*` and `/pad/*` answered at the edge by a CloudFront Function (302) (`infra/functions/join-pad.js`).
  - `/api/*`, `/a/*`, `/livekit/*` → API Gateway HTTP API → the `http` Lambda.
  - `/parties/*` → API Gateway WebSocket API → the `socket` Lambda.
  - `/frames/*` from the data bucket.
- **Rooms keep no memory between events.** Each event loads the room from DynamoDB (one partition per room: `ROOM`, `CONN#<id>`, `K#<key>`), runs, and commits with a version check, retried on a conflict (`server/src/runtime/`).
- Alarms and game ticks are SQS delay messages to the `wake` Lambda.
- Values over the spill size go to S3. A socket frame over 32 KB goes up through `POST /api/frames` and comes back as a `frame-ref`.
- Routes: `POST /api/offices`, `GET /join/<code>` (302 to `office.html?join=`), WebSocket `/parties/office/<code>`, `GET /pad/<code>.<secret>` and `/pad/solo/<relay>.<secret>` (a solo office's pads go through a pad-relay room, `/parties/pad-relay/<id>`), agent share links (`/api/agents`, `GET /a/<id>`, the package in S3 `agents/<id>.json`).
- LiveKit tokens: `POST /livekit/token {code, ticket}`; details in `#livekit-voice`.

## Files

- `server/src/`: `ports.ts` (what rooms and routes need from a platform), `http.ts`, `officeRoom.ts` (one office), `createLimit.ts` (offices per IP), `limits.ts` (per socket), `origin.ts`, `owner.ts` (the owner's key), `voice.ts`, `meeting.ts`, `games.ts` (the five stations), `padRelay.ts`, `sharedAgents.ts`.
- `server/src/runtime/`: `room.ts` (one run: load, handle, commit), `runtime.ts` (events on the ports, retried on a conflict).
- `server/src/aws/`: `handlers.ts` (socket, http, wake Lambdas), `platform.ts` (API Gateway, SQS, S3, Parameter Store), `store.ts` (DynamoDB, spill to S3).
- `server/src/local/`: the whole server in one Node process, the way AWS presents it (`pnpm dev` on `localhost:8787`).
- `infra/`: `bin/polly.ts`, `lib/stack.ts` (one stack per stage), `functions/` (CloudFront Functions), `test/`.
- Web: `office/multiplayer/` (`session.ts`, `interp.ts`, `RemotePeople.tsx`, `InvitePane.tsx`, `config.ts`). The address: `?server=`, the page's own origin when the server serves it, `VITE_POLLY_SERVER_URL`, then localhost:8787 in dev or `DEPLOYED_SERVER` in builds.

## Game Room and phone pad

- Game Room, HQ level 26: chess (with a person or one of the user's agents), darts, bowling, draw & guess. Darts and bowling start with one player (a solo office runs its host locally, `games/localHost.ts`); draw & guess needs two.
- A phone can be the pad: `web/src/pad/` (a fourth Vite entry, served by the server to phone browsers, never loaded in the app). The pad protocol is in `shared/net/gameRoom.ts`.
- An agent's chess move comes from the host's backend (`games/`, its own ACP session with only `polly-games`), never from the server.

## Deploy and check

- `make server-deploy` (`STAGE=test` for a throwaway stage, `RESERVED=0` for a small account, `BUDGET_EMAIL=` for budget alerts). Needs AWS credentials and `cdk bootstrap` once.
- `cd server && pnpm smoke <site>` checks a deployed stage. `cd infra && pnpm destroy` removes everything.
- Tests: `cd server && pnpm test` runs against the in-memory local server (no AWS account or network); `cd infra && pnpm test` checks synth and the CloudFront Functions.
- Multi-person checks with bots: `#dev-mcp` peers.
- Ask before deploying: a deploy changes the live site everyone's shared offices use.
