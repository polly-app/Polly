"""The `polly-companion` tools as an MCP server on stdio, for the hidden brain only.

    POLLY_BACKEND_URL=http://127.0.0.1:8765 POLLY_TOKEN=... POLLY_AGENT_ID=agent-1 \\
        python -m polly_backend.companion.mcp_server

It lists the registry's `target == "brain"` tools and forwards each call to
`POST /companion/brain-tools/{name}` with the agent id from its environment. The id is never a tool
argument: one in the arguments is dropped here and again by the backend. Newline-delimited JSON-RPC
(initialize, ping, tools/list, tools/call), standard library plus the registry."""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

from . import registry

SERVER_NAME = "polly-companion"
PROTOCOL_VERSION = "2025-06-18"
CALL_TIMEOUT = 120
ID_KEYS = ("agentId", "agent_id")


class Backend:
    def __init__(self, url: str, token: str, agent_id: str) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.agent_id = agent_id

    def call(self, name: str, args: dict) -> tuple[bool, list[dict]]:
        """(ok, MCP content). A refused call comes back as text the agent can read."""
        clean = {k: v for k, v in args.items() if k not in ID_KEYS}
        req = urllib.request.Request(
            self.url + "/companion/brain-tools/" + urllib.parse.quote(name, safe=""),
            method="POST",
            data=json.dumps({"agentId": self.agent_id, "args": clean}).encode(),
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=CALL_TIMEOUT) as res:
                data = json.loads(res.read() or b"null")
            return True, content(data.get("result"))
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                detail = json.loads(raw).get("detail", raw.decode(errors="replace"))
            except (ValueError, AttributeError):
                detail = raw.decode(errors="replace")
            return False, [{"type": "text", "text": detail if isinstance(detail, str) else json.dumps(detail)}]


def content(result: object) -> list[dict]:
    """A tool's result as MCP content: its JSON as text, and its picture (`image`, base64, with
    `image_mime`) as an image the model sees."""
    if not isinstance(result, dict) or not isinstance(result.get("image"), str):
        return [{"type": "text", "text": json.dumps(result, indent=2)}]
    rest = {k: v for k, v in result.items() if k not in ("image", "image_mime")}
    mime = result.get("image_mime") if result.get("image_mime") in ("image/jpeg", "image/png") else "image/jpeg"
    return [{"type": "text", "text": json.dumps(rest, indent=2)}, {"type": "image", "data": result["image"], "mimeType": mime}]


def tool_list() -> list[dict]:
    return [
        {"name": t.name, "description": t.description, "inputSchema": t.schema}
        for t in registry.tools("brain")
    ]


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
        return ok({"tools": tool_list()})
    if method == "tools/call":
        name, args = params.get("name"), params.get("arguments") or {}
        if not isinstance(name, str) or not isinstance(args, dict):
            return fail(-32602, "tools/call needs a name and an arguments object")
        if name not in {t["name"] for t in tool_list()}:
            return fail(-32602, f"unknown tool {name!r}")
        args = {k: v for k, v in args.items() if k not in ID_KEYS}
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
        os.environ.get("POLLY_AGENT_ID", ""),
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
