"""The `polly-games` tool as an MCP server on stdio, one process per game session.

    POLLY_BACKEND_URL=http://127.0.0.1:8765 POLLY_TOKEN=... POLLY_GAME_ID=0123456789abcdef \\
        python -m polly_backend.games.mcp_server

It has one tool, `chess_move(move, remark?)`, and forwards each call to
`POST /games/chess/{gameId}/move` with the game id the backend put in its environment, so a
session only ever moves in its own game. Standard library only, newline-delimited JSON-RPC
(initialize, ping, tools/list, tools/call)."""

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

from polly_backend.games.tools import SERVER_NAME, tools_list

PROTOCOL_VERSION = "2025-06-18"
CALL_TIMEOUT = 30


class Backend:
    def __init__(self, url: str, token: str, game_id: str) -> None:
        self.url = url.rstrip("/")
        self.token = token
        self.game_id = game_id

    def move(self, args: dict) -> tuple[bool, str]:
        """(ok, text the agent reads)."""
        body = {"move": str(args.get("move", ""))[:16]}
        if isinstance(args.get("remark"), str):
            body["remark"] = args["remark"][:1000]
        req = urllib.request.Request(
            f"{self.url}/games/chess/{urllib.parse.quote(self.game_id, safe='')}/move",
            method="POST",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=CALL_TIMEOUT) as res:
                data = json.loads(res.read() or b"null")
                ok = True
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                data = json.loads(raw)
            except ValueError:
                data = {"detail": raw.decode(errors="replace")}
            ok = False
        if isinstance(data, dict):
            text = data.get("result") if ok else data.get("detail")
            if isinstance(text, str):
                return ok, text
        return ok, json.dumps(data)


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
        return ok({"tools": tools_list()})
    if method == "tools/call":
        name, args = params.get("name"), params.get("arguments") or {}
        if not isinstance(name, str) or not isinstance(args, dict):
            return fail(-32602, "tools/call needs a name and an arguments object")
        if name != "chess_move":
            text = f"There is no game tool called {name!r}."
            return ok({"content": [{"type": "text", "text": text}], "isError": True})
        try:
            good, text = backend.move(args)
        except (OSError, ValueError) as e:
            good, text = False, f"Polly backend not reachable: {e}"
        return ok({"content": [{"type": "text", "text": text}], "isError": not good})
    return fail(-32601, f"unknown method {method!r}")


def main() -> None:
    backend = Backend(
        os.environ.get("POLLY_BACKEND_URL", "http://127.0.0.1:8765"),
        os.environ.get("POLLY_TOKEN", ""),
        os.environ.get("POLLY_GAME_ID", ""),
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
