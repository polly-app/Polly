"""A pass-through tap on one harness's ACP stdio, for the dev tools (tools/dev-mcp, `acp_log`).

With `POLLY_ACP_TAP=<folder>` set, `AcpSession` runs the harness through this module instead of
directly: `python -m polly_backend.agents.acp_tap <folder> <agent id> <harness id> -- <command...>`.
It starts the real command, copies bytes both ways unchanged, and writes each JSON-RPC line it
sees to `<folder>/<agent id>-<harness id>-<time>.jsonl` as
`{"t": epoch seconds, "dir": "in" | "out" | "err", "msg": <parsed line or {"raw": text}>}`.
"in" is Polly to the harness, "out" the harness to Polly, "err" the harness's stderr.

The first line is `{"t", "dir": "start", "pid", "child", "agentId", "harness", "cwd", "command"}`,
so the dev tools can find an agent's harness process. Values under any `env` or `headers` key
are replaced with "[redacted]": `session/new` carries the MCP servers' tokens there.

Never used by the app outside a dev run: nothing sets `POLLY_ACP_TAP` but polly-dev.
"""

import asyncio
import json
import os
import signal
import sys
import time
from pathlib import Path
from typing import Any

REDACT_KEYS = {"env", "headers"}
# A line longer than this is logged clipped (images and big file reads), never passed on clipped.
LOG_LIMIT = 200_000


def redact(value: Any) -> Any:
    """`value` with every `env` and `headers` value replaced, at any depth."""
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            if k in REDACT_KEYS and v:
                if isinstance(v, list):
                    out[k] = [
                        {**e, "value": "[redacted]"} if isinstance(e, dict) and "value" in e else "[redacted]" for e in v
                    ]
                elif isinstance(v, dict):
                    out[k] = {kk: "[redacted]" for kk in v}
                else:
                    out[k] = "[redacted]"
            else:
                out[k] = redact(v)
        return out
    if isinstance(value, list):
        return [redact(v) for v in value]
    return value


def parse_line(line: bytes) -> Any:
    text = line.decode("utf-8", "replace").rstrip("\r\n")
    if len(text) > LOG_LIMIT:
        return {"raw": text[:LOG_LIMIT], "clipped": len(text)}
    try:
        return redact(json.loads(text))
    except ValueError:
        return {"raw": text}


class Tap:
    def __init__(self, path: Path) -> None:
        self.file = path.open("a", encoding="utf-8")

    def write(self, direction: str, msg: Any) -> None:
        self.file.write(json.dumps({"t": round(time.time(), 3), "dir": direction, "msg": msg}) + "\n")
        self.file.flush()


async def pipe(reader: asyncio.StreamReader, write: Any, drain: Any, tap: Tap, direction: str) -> None:
    """Copies `reader` to the writer line by line, logging each line."""
    while True:
        line = await reader.readline()
        if not line:
            break
        write(line)
        if drain is not None:
            await drain()
        if line.strip():
            tap.write(direction, parse_line(line) if direction != "err" else {"raw": line.decode("utf-8", "replace").rstrip()})


async def run(folder: Path, agent_id: str, harness_id: str, command: list[str]) -> int:
    folder.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    tap = Tap(folder / f"{agent_id}-{harness_id}-{stamp}-{os.getpid()}.jsonl")
    proc = await asyncio.create_subprocess_exec(
        *command,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        limit=64 * 1024 * 1024,
    )
    tap.write(
        "start",
        {"pid": os.getpid(), "child": proc.pid, "agentId": agent_id, "harness": harness_id, "cwd": os.getcwd(), "command": command[0]},
    )
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        loop.add_signal_handler(sig, lambda: proc.returncode is None and proc.terminate())

    stdin = asyncio.StreamReader(limit=64 * 1024 * 1024)
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(stdin), sys.stdin)
    out_w, out_proto = await loop.connect_write_pipe(asyncio.streams.FlowControlMixin, sys.stdout)
    stdout = asyncio.StreamWriter(out_w, out_proto, None, loop)

    assert proc.stdin and proc.stdout and proc.stderr
    child_in = proc.stdin

    async def to_child() -> None:
        await pipe(stdin, child_in.write, child_in.drain, tap, "in")
        # Polly closed its end: the harness sees end of input as it would without the tap.
        child_in.close()

    tasks = [
        asyncio.create_task(to_child()),
        asyncio.create_task(pipe(proc.stdout, stdout.write, stdout.drain, tap, "out")),
        asyncio.create_task(pipe(proc.stderr, lambda b: (sys.stderr.buffer.write(b), sys.stderr.buffer.flush()), None, tap, "err")),
    ]
    code = await proc.wait()
    await asyncio.gather(*tasks[1:], return_exceptions=True)
    tasks[0].cancel()
    tap.write("exit", {"code": code})
    return code


def main() -> None:
    args = sys.argv[1:]
    if len(args) < 5 or args[3] != "--":
        print("usage: acp_tap <folder> <agent id> <harness id> -- <command...>", file=sys.stderr)
        sys.exit(2)
    folder, agent_id, harness_id, command = Path(args[0]), args[1], args[2], args[4:]
    code = asyncio.run(run(folder, agent_id, harness_id, command))
    # A harness killed by a signal: exit the way a killed process does, so Polly reads it alike.
    sys.exit(code if code >= 0 else 128 - code)


if __name__ == "__main__":
    main()
