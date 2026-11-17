"""The app tools as an MCP server on stdio, one process per agent.

    POLLY_BACKEND_URL=http://127.0.0.1:8765 POLLY_TOKEN=... POLLY_APPS_SESSION=... \\
        python -m polly_backend.apps.mcp_server

An ACP agent is given this command in `mcpServers` when its session starts. The server knows
nothing itself: it forwards each call to the backend's `/app-tools` routes. Who is calling is
decided by the session token the backend made for this agent, not by anything the agent says.

`app_run` can wait for the user for a long time, so calls run on their own threads: the server
keeps answering pings, and a `notifications/cancelled` (the agent's turn was stopped) withdraws
the ask at once. Newline-delimited JSON-RPC, standard library only."""

import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

PROTOCOL_VERSION = "2025-06-18"
SERVER_NAME = "polly-apps"
# How long a closing server waits for its calls to withdraw their asks.
EXIT_GRACE_SECONDS = 30.0


class Backend:
    def __init__(self, url: str, token: str, session: str) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.session = session

    def _request(self, method: str, path: str, body: dict | None = None, timeout: float = 60) -> tuple[int, object]:
        req = urllib.request.Request(
            self.url + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return res.status, json.loads(res.read() or b"null")
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, {"detail": raw.decode(errors="replace")}

    def tools(self) -> list[dict]:
        status, data = self._request("GET", "/app-tools")
        if status != 200 or not isinstance(data, list):
            raise RuntimeError(f"backend answered {status}")
        return data

    def start(self, name: str, args: dict) -> dict:
        return self._answer(
            *self._request("POST", "/app-tools/" + urllib.parse.quote(name, safe=""), {"session": self.session, "args": args})
        )

    def wait(self, call_id: str) -> dict:
        path = f"/app-tools/calls/{urllib.parse.quote(call_id, safe='')}/wait"
        return self._answer(*self._request("POST", path, {"session": self.session}))

    def cancel(self, call_id: str) -> None:
        path = f"/app-tools/calls/{urllib.parse.quote(call_id, safe='')}/cancel"
        try:
            self._request("POST", path, {"session": self.session}, timeout=10)
        except (OSError, ValueError):
            pass

    @staticmethod
    def _answer(status: int, data: object) -> dict:
        if status == 200 and isinstance(data, dict):
            return data
        detail = data.get("detail") if isinstance(data, dict) else data
        return {"ok": False, "text": detail if isinstance(detail, str) else json.dumps(detail)}


class Calls:
    """The tool calls in progress, so a cancel notice can reach the right one."""

    def __init__(self, backend: Backend) -> None:
        self.backend = backend
        self.lock = threading.Lock()
        # request id -> the backend's call id (None until the backend has answered once).
        self.open: dict[object, str | None] = {}
        self.cancelled: set[object] = set()

    def run(self, request_id: object, name: str, args: dict) -> tuple[bool, str]:
        """Runs one tool call to its end. Returns (ok, text)."""
        with self.lock:
            self.open[request_id] = None
        try:
            answer = self.backend.start(name, args)
            while "pending" in answer:
                call_id = str(answer["pending"])
                with self.lock:
                    self.open[request_id] = call_id
                    gone = request_id in self.cancelled
                if gone:
                    self.backend.cancel(call_id)
                    return False, "Cancelled."
                answer = self.backend.wait(call_id)
            return bool(answer.get("ok")), str(answer.get("text", ""))
        except (OSError, ValueError) as e:
            return False, f"Polly backend not reachable: {e}"
        finally:
            with self.lock:
                self.open.pop(request_id, None)
                self.cancelled.discard(request_id)

    def cancel(self, request_id: object) -> None:
        with self.lock:
            if request_id not in self.open:
                return
            self.cancelled.add(request_id)
            call_id = self.open[request_id]
        if call_id:
            self.backend.cancel(call_id)

    def cancel_all(self) -> None:
        with self.lock:
            ids = list(self.open)
        for request_id in ids:
            self.cancel(request_id)


def handle(backend: Backend, calls: Calls, msg: dict) -> dict | None:
    """The reply to one JSON-RPC message, or None for a notification. A `tools/call` blocks
    until the call is over, so `main` runs it on a thread."""
    method, msg_id = msg.get("method"), msg.get("id")
    params = msg.get("params") or {}
    if msg_id is None:
        if method == "notifications/cancelled" and isinstance(params, dict):
            calls.cancel(params.get("requestId"))
        return None

    def ok(result: dict) -> dict:
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    def fail(code: int, text: str) -> dict:
        return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": text}}

    if method == "initialize":
        return ok(
            {
                "protocolVersion": params.get("protocolVersion") or PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": SERVER_NAME, "version": "0.1.0"},
            }
        )
    if method == "ping":
        return ok({})
    if method == "tools/list":
        try:
            return ok({"tools": backend.tools()})
        except (OSError, RuntimeError, ValueError) as e:
            return fail(-32603, f"Polly backend not reachable: {e}")
    if method == "tools/call":
        name, args = params.get("name"), params.get("arguments") or {}
        if not isinstance(name, str) or not isinstance(args, dict):
            return fail(-32602, "tools/call needs a name and an arguments object")
        good, text = calls.run(msg_id, name, args)
        return ok({"content": [{"type": "text", "text": text}], "isError": not good})
    return fail(-32601, f"unknown method {method!r}")


def main() -> None:
    backend = Backend(
        os.environ.get("POLLY_BACKEND_URL", "http://127.0.0.1:8765"),
        os.environ.get("POLLY_TOKEN", ""),
        os.environ.get("POLLY_APPS_SESSION", ""),
    )
    calls = Calls(backend)
    out = threading.Lock()
    workers: list[threading.Thread] = []

    def reply(value: dict | None) -> None:
        if value is not None:
            with out:
                sys.stdout.write(json.dumps(value) + "\n")
                sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            reply({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}})
            continue
        if not isinstance(msg, dict):
            continue
        if msg.get("method") == "tools/call" and msg.get("id") is not None:
            worker = threading.Thread(target=lambda m=msg: reply(handle(backend, calls, m)), daemon=True)
            workers.append(worker)
            worker.start()
        else:
            reply(handle(backend, calls, msg))
    # The agent went away: nothing is waiting for these answers any more. Each call withdraws
    # its ask as soon as the backend has named it, so give them a moment to do that.
    calls.cancel_all()
    deadline = time.monotonic() + EXIT_GRACE_SECONDS
    for worker in workers:
        worker.join(max(0.0, deadline - time.monotonic()))


if __name__ == "__main__":
    main()
