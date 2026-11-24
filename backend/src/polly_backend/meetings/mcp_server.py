"""The meeting tools as an MCP server on stdio, one process per meeting session.

    POLLY_BACKEND_URL=http://127.0.0.1:8765 POLLY_TOKEN=... POLLY_MEETING_ID=0123456789abcdef POLLY_AGENT_ID=agent-1 \\
        python -m polly_backend.meetings.mcp_server

A meeting session is given this command in `mcpServers` when it starts. It knows nothing itself:
it asks the backend for the tool list and forwards each call to `POST /meeting-tools/{name}` with
the meeting and agent ids the backend put in its environment, so a session only ever reaches its
own meeting, whatever its arguments say. Standard library only, newline-delimited
JSON-RPC (initialize, ping, tools/list, tools/call)."""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

SERVER_NAME = "polly-meeting"
PROTOCOL_VERSION = "2025-06-18"
CALL_TIMEOUT = 30


class Backend:
    def __init__(self, url: str, token: str, meeting_id: str, agent_id: str) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.meeting_id = meeting_id
        self.agent_id = agent_id

    def _request(self, method: str, path: str, body: dict | None = None) -> tuple[int, object]:
        req = urllib.request.Request(
            self.url + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=CALL_TIMEOUT) as res:
                return res.status, json.loads(res.read() or b"null")
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, {"detail": raw.decode(errors="replace")}

    def tools(self) -> list[dict]:
        status, data = self._request(
            "GET", "/meeting-tools?meetingId=" + urllib.parse.quote(self.meeting_id)
        )
        if status != 200 or not isinstance(data, list):
            raise RuntimeError(f"backend answered {status}")
        return data

    def call(self, name: str, args: dict) -> tuple[bool, list[dict]]:
        """(ok, MCP content). A refused call comes back as text the agent can read and act on."""
        status, data = self._request(
            "POST",
            "/meeting-tools/" + urllib.parse.quote(name, safe=""),
            {"meetingId": self.meeting_id, "agentId": self.agent_id, "args": args},
        )
        if status == 200 and isinstance(data, dict) and isinstance(data.get("result"), dict):
            return True, [{"type": "text", "text": json.dumps(data["result"], indent=2)}]
        detail = data.get("detail") if isinstance(data, dict) else data
        text = detail if isinstance(detail, str) else json.dumps(detail)
        return False, [{"type": "text", "text": text}]


def handle(backend: Backend, msg: dict) -> dict | None:
    """The reply to one JSON-RPC message, or None for a notification."""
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
            good, content = backend.call(name, args)
        except (OSError, ValueError) as e:
            good, content = False, [{"type": "text", "text": f"Polly backend not reachable: {e}"}]
        return ok({"content": content, "isError": not good})
    return fail(-32601, f"unknown method {method!r}")


def main() -> None:
    backend = Backend(
        os.environ.get("POLLY_BACKEND_URL", "http://127.0.0.1:8765"),
        os.environ.get("POLLY_TOKEN", ""),
        os.environ.get("POLLY_MEETING_ID", ""),
        os.environ.get("POLLY_AGENT_ID", ""),
    )
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            reply: dict | None = {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32700, "message": "parse error"},
            }
        else:
            reply = handle(backend, msg) if isinstance(msg, dict) else None
        if reply is not None:
            sys.stdout.write(json.dumps(reply) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
