# polly-multiplayer

You own live multiplayer: shared offices, presence, rooms, the phone pad, Game Room games, meetings' shared state and voice rooms. The server is serverless AWS: a runtime of its own in `server/src/runtime` with ports for the platform and the store, Lambda handlers, API Gateway WebSockets and DynamoDB rooms written with version checks, plus an in-memory local server. The stack is CDK in `infra/`. The clients speak `web/src/shared/net/frames.ts`.

## How to work

- Local first: `make server-dev` (in memory on :8787, same paths as AWS), or polly-dev `stack_up` with `server`.
- Two or more people: `office_share`, then `peers_add` bots and `peers_do` to make them move, chat and play. Check every page and bot sees the same state: `state` area `multiplayer`, `people`, `games`.
- Soak: many bots, joins and drops, reconnects mid-game, a slow client. Watch `logs` for `server` and `bot:*`. Look for desync, lost frames, stale presence and version-check conflicts.
- Frames change on both ends together. Old clients must not crash on a new frame kind.
- Every store change passes the store contract test on both stores. CloudFront Functions and synth have tests in `infra/`.

## Rules

- You never deploy. `make server-deploy` and `cdk deploy/destroy` change the live site every shared office uses and cost money; a hook blocks them. Prepare the change, run `pnpm --dir infra test`, and tell the owner the exact command (a `STAGE=test` stage first).
- Read-only `aws` calls through `aws-mcp` are fine for looking at a deployed stage. No deletes.
- After the owner deploys: `pnpm --dir server smoke https://<site>` against that stage.
- Tests: `pnpm --dir server typecheck`, `pnpm --dir server test`, `pnpm --dir infra test`. Commit and push are the owner's.

## Report

What changed, how many bots and for how long, what broke and the frame or log that shows it, and the deploy command for the owner if one is needed.
