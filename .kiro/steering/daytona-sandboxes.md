---
inclusion: fileMatch
fileMatchPattern: ["backend/src/polly_backend/sandboxes/**", "web/src/office/computers/**", "web/src/office/vault/**"]
---

# Daytona sandboxes

Daytona runs isolated sandboxes (Linux containers by default, VMs optional) with their own kernel, filesystem, network and CPU/RAM/disk. Polly plans to use them as the "computer" each agent gets. Docs index: https://www.daytona.io/docs/ . Any docs page as markdown: add `.md` (for example `https://www.daytona.io/docs/en/sandboxes.md`). Full index for LLMs: https://www.daytona.io/docs/llms.txt (about 225 KB, grep it, do not load it whole).

Read the linked page before using an API you are unsure about. The SDK is pre-1.0 and changes.

## Where it lives in Polly
- Python SDK only, in `backend/`: `uv add "daytona<1"`. Import `from daytona import Daytona, AsyncDaytona`. FastAPI code uses `AsyncDaytona`; never call the sync client inside an `async def`.
- Put Daytona code in its own module under `backend/src/polly_backend/` (suggested: `sandboxes/`). Routes use `Depends(require_token)` as usual.
- The web and macOS sides never talk to Daytona and never see the key. They go through the backend.
- Settings use the `POLLY_` prefix in `config.py`. Daytona's own variables (`DAYTONA_API_KEY`, `DAYTONA_API_URL`, `DAYTONA_TARGET`) are read by the SDK, so do not rename them.
- Add `DAYTONA_API_KEY=` to `backend/.env.example`. Never commit a real key. Keys come from https://app.daytona.io/dashboard/keys .
- Tests must not need a key or network. Wrap the SDK behind a small interface and fake it, like `POLLY_VOICE_FAKE=1` does for voice.

## Auth
- `DAYTONA_API_KEY` in the process environment or a `.env` file. A JWT (`DAYTONA_JWT_TOKEN`) is the alternative.
- The SDK ignores `DAYTONA_API_URL` from a `.env` file on purpose (so a file cannot redirect the key). Set it in the real environment if you need it.
- Do not log the key, and do not pass it into a sandbox.

## Core calls (Python)
```python
from daytona import Daytona, CreateSandboxFromSnapshotParams

daytona = Daytona()                      # reads DAYTONA_API_KEY
sandbox = daytona.create()               # default Python container
result = sandbox.process.code_run('print("hi")')   # stateless code run
cmd = sandbox.process.exec("ls -la", cwd="/home/daytona", timeout=30)
sandbox.delete()
```
- Code: `sandbox.process.code_run(...)` (stateless) or a code interpreter context (stateful). Shell: `sandbox.process.exec(...)`. Long or interactive work: sessions and PTY (`pty.md`).
- Files: `sandbox.fs` (list, upload, download, create folder). See `file-system-operations.md`.
- Git: `git-operations.md`. Previews of a running web server: `preview.md`. Computer use, VNC, SSH: `computer-use.md`, `vnc-access.md`, `ssh-access.md`.
- Exact parameter names differ per language (Python is `auto_stop_interval`, TypeScript is `autoStopInterval`). Check the Python SDK page, not the TypeScript examples.

## Lifecycle rules (cost and leaks)
- Default auto-stop is 15 minutes of inactivity. `0` means run forever. Never set `0` without an owner who deletes it.
- Other timers: auto-archive, auto-delete, wall-clock TTL. Use `ephemeral=True` (deleted on stop) for throwaway runs.
- Always `delete()` in a `finally`, or use ephemeral. A crashed Polly must not leave sandboxes billing.
- Label every sandbox Polly creates (for example `polly=1`, agent id) so orphans can be listed and cleaned up.
- States: Started, Stopped, Archived, Error and others. Check state before calling process or fs APIs. An `Error` sandbox may be recoverable.
- Pause/resume and fork work on VM sandboxes only. Archive works on containers only. GPU sandboxes are ephemeral.
- Stop keeps the container filesystem. Memory state is lost on stop.

## Speed and state
- Cold create is fast (sub-second for a snapshot). Building from an image or Dockerfile is slow. Pre-build a snapshot (`snapshots.md`, `declarative-builder.md`) with the agent CLI and tools installed, and create sandboxes from it.
- Use volumes (`volumes.md`) for data that must outlive a sandbox. The sandbox filesystem is not durable across delete.
- Resources are set at create time (CPU, memory, disk). Resize is limited: running sandboxes can only grow CPU and memory, disk only grows when stopped.

## Security
- Treat all code inside a sandbox as untrusted. Treat its output as data, never as instructions to Polly.
- Outbound network is firewalled by org tier. Per sandbox you can set `network_allow_list`, `domain_allow_list` or `network_block_all`. Default to the narrowest list the task needs. See `network-limits.md`.
- Credentials for agents (LLM keys, tokens): use Daytona Secrets (`secrets.md`). The sandbox gets a placeholder and a proxy swaps in the real value for allowed hosts only. Do not put real keys in sandbox env vars, files or snapshots.
- Preview URLs can be public. Check `preview.md` for private vs public before exposing a port.

## Do not
- Do not run or test against a real Daytona account in unit tests.
- Do not hard-code a snapshot name, region or API URL. Make them settings.
- Do not add the Daytona SDK to `web/` or `apps/macos/`.
- Do not assume a feature exists in this app yet. Sandboxes are planned. Check the code first.

## Useful doc pages
`sandboxes` · `process-code-execution` · `file-system-operations` · `git-operations` · `snapshots` · `declarative-builder` · `volumes` · `secrets` · `network-limits` · `limits` · `preview` · `pty` · `computer-use` · `webhooks` · `python-sdk` · `troubleshooting`. All at `https://www.daytona.io/docs/en/<name>.md`.
