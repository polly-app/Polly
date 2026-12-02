---
inclusion: fileMatch
fileMatchPattern: ["**/__tests__/**", "**/*.test.ts", "**/*.property.test.ts", "backend/tests/**", "server/test/**", "infra/test/**", "tools/dev-mcp/test/**", "apps/macos/PollyTests/**", "**/fake*.py", "**/fake/**"]
---

# Testing

## Rules

- **Tests never need a real key, socket or network.** Every outside service has a stand-in. `backend/tests/conftest.py` fails a `test_companion_*` test that opens a real socket or sees a real `GEMINI_API_KEY`.
- **Pure logic goes in plain files with tests beside it.** On the web, `*.ts` next to the component, tests in `__tests__/`. In Swift, logic goes in `PollyCompanionCore` (no UI) so XCTest can reach it.
- **One fixture, every language.** Where Swift and Python (or TypeScript) must agree, the cases live once in `apps/macos/PollyTests/Fixtures/*.json` (`hotkey_cases`, `companion_risk`, `companion_grants`, `ax_caps_cases`) and every side runs them. Change the fixture first, then each side.
- **Properties for geometry and rules.** Code with many inputs (culling, LOD, shadows, collision, movement, hearing, mixing, meeting rules) has property-based tests with `fast-check`, named `*.property.test.ts`. Prefer a property ("no visible chunk is ever culled", "a slide never ends inside a wall") over a list of examples when the input space is large.
- **Report what was not run.** If a check needs the Mac app, a real harness or a real key, say so instead of claiming it passed.

## Stand-ins

| Variable | Replaces |
| --- | --- |
| `POLLY_PRACTICE_HARNESS=1` | a real agent CLI (the "Practice agent" acts out turns) |
| `POLLY_VOICE_FAKE=1` | Gemini Live for calls and meetings (`chief/fake_live.py`); also captions' speech to text |
| `POLLY_CAPTIONS_FAKE=1` | captions' speech to text alone |
| `POLLY_COMPANION_FAKE=1` | every outside service of the companion |
| `POLLY_LOCAL_FAKE=1` | Private Intelligence's local models and the user's sources (scripted answers, made-up items) |
| `POLLY_SANDBOX_FAKE=1` | Daytona |
| `POLLY_APPS_FAKE=1` | Composio |
| `POLLY_IMAGES_FAKE=1` | image generation |
| `POLLY_ENGINE_FAKE=1` | HyperFrames and the design exports |
| `POLLY_CALLS_FAKE=1` | ElevenLabs + Twilio (scripted calls; `…0000` no answer, `…1111` busy) |
| `POLLY_SHARE_FAKE=1` | the share-link host |

- Backend tests use a `test-agent` harness (`backend/tests/fake_acp_agent.py`, provider `testai`) set as `POLLY_DEFAULT_HARNESS` and `POLLY_CHIEF_HARNESS`.
- With no backend, the web office runs on demo data (`fake/` folders).
- The server's tests run against the in-memory local server (`server/src/local/`), no AWS.

## Commands

| Where | Command |
| --- | --- |
| web | `cd web && pnpm typecheck && pnpm test` |
| backend | `cd backend && uv run ruff check . && uv run pytest` |
| server | `cd server && pnpm typecheck && pnpm test` |
| infra | `cd infra && pnpm test` (synth and the CloudFront Functions) |
| dev tools | `cd tools/dev-mcp && pnpm typecheck && pnpm test` |
| Swift | XCTest in `PollyTests` (from Xcode, or `xcodebuild test` on the generated project) |
| all of web | `make web-build` (fails on type errors) |

## Beyond unit tests

- 3D look, frame time, real agents over ACP, multiplayer with bots, meetings: drive the running office with the `polly-dev` MCP server (`#dev-mcp`, `#3d-verification`).
- Opt-in probes against real services (for example `backend/scripts/voice_probe.py`) are never part of a test run.
