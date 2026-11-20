"""The department tools as an MCP server on stdio, one process per agent.

    POLLY_BACKEND_URL=http://127.0.0.1:8765 POLLY_TOKEN=... POLLY_STUDIO_SESSION=... \\
        python -m polly_backend.departments.mcp_server

An ACP agent (a resident, or a team's Lead) is given this command in `mcpServers` when its
session starts. The server knows nothing itself: it forwards to the backend's
`/department-tools` routes. Who is calling is decided by the session secret the backend made for
this agent, not by anything the agent says. Newline-delimited JSON-RPC, standard library only."""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

PROTOCOL_VERSION = "2025-06-18"
SERVER_NAME = "polly-studio"
# Making a few pictures takes a while; a render longer still.
CALL_TIMEOUT = 330


class Backend:
    def __init__(self, url: str, token: str, session: str) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.session = session

    def _post(self, path: str, body: dict, timeout: float = 30) -> tuple[int, object]:
        req = urllib.request.Request(
            self.url + path,
            method="POST",
            data=json.dumps(body).encode(),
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
        status, data = self._post("/department-tools/list", {"session": self.session})
        if status != 200 or not isinstance(data, list):
            raise RuntimeError(f"backend answered {status}")
        return data

    def call(self, name: str, args: dict) -> tuple[bool, str]:
        status, data = self._post(
            "/department-tools/" + urllib.parse.quote(name, safe=""),
            {"session": self.session, "args": args},
            timeout=CALL_TIMEOUT,
        )
        if status == 200 and isinstance(data, dict):
            result = data.get("result")
            # Plain-text answers (the design tools) go through as they are.
            return True, result if isinstance(result, str) else json.dumps(result, indent=2)
        detail = data.get("detail") if isinstance(data, dict) else data
        return False, detail if isinstance(detail, str) else json.dumps(detail)


def handle(backend: Backend, msg: dict) -> dict | None:
    method, msg_id = msg.get("method"), msg.get("id")
    if msg_id is None:
        return None

    def ok(result: dict) -> dict:
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    def fail(code: int, text: str) -> dict:
        return {"jsonrpc": "2.0", "id": msg_id, "error": {"code": code, "message": text}}

    params = msg.get("params") or {}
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
        try:
            good, text = backend.call(name, args)
        except (OSError, ValueError) as e:
            good, text = False, f"Polly backend not reachable: {e}"
        return ok({"content": [{"type": "text", "text": text}], "isError": not good})
    return fail(-32601, f"unknown method {method!r}")


def main() -> None:
    backend = Backend(
        os.environ.get("POLLY_BACKEND_URL", "http://127.0.0.1:8765"),
        os.environ.get("POLLY_TOKEN", ""),
        os.environ.get("POLLY_STUDIO_SESSION", ""),
    )
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            reply: dict | None = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}}
        else:
            reply = handle(backend, msg) if isinstance(msg, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
