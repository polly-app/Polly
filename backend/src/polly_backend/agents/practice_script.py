"""Scripted turns for the practice agent: the dev tools (tools/dev-mcp, `agent_script`) give it a
list of steps and it plays them over real ACP, so a test can make any agent behaviour on demand:
streamed text and thinking, a plan, tool steps with diffs and output, a permission ask, a real
call to one of the session's MCP tool servers (the Chief handing work on, a question card, a
team message), an error, a hang, or the process dying mid-turn.

A message `script:<name>` plays `$POLLY_PRACTICE_SCRIPTS/<name>.json`; `script:{...}` or
`script:[...]` plays the JSON that follows. A script is `{"steps": [...]}` or the list itself.

Steps (one key each, plus options):
  {"say": "text"}                         streamed reply text
  {"think": "text"}                       a thought
  {"plan": [{"content": "...", "status": "pending|in_progress|completed"}]}
  {"tool": {"title", "kind"?, "status"?: "completed|failed", "output"?, "diff"?: {"path", "old"?, "new"}}}
  {"file": {"path": "name.md", "text": "..."}}    writes a file in the agent's folder, as an edit step
  {"permission": {"title", "options"?: [{"id", "name", "kind"}], "onDeny"?: "stop|continue", "diff"?, "output"?}}
                                          (diff and output are shown once allowed)
  {"mcp": {"server": "polly-chief", "tool": "give_studio_work", "args": {...}, "title"?}}
  {"wait": ms}
  {"fail": "words"}                       the prompt fails with this error
  {"crash": exit code}                    the agent process exits at once
  {"hang": true}                          never answers again until cancelled
  {"stop": "end_turn|max_tokens|max_turn_requests|refusal"}
"""

import asyncio
import json
import os
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from acp import schema

from .practice_studio import Studio

PREFIX = "script:"
STOP_REASONS = {"end_turn", "max_tokens", "max_turn_requests", "refusal", "cancelled"}


class ScriptError(Exception):
    pass


def wants_script(said: str) -> bool:
    return said.lstrip().startswith(PREFIX)


def load(said: str) -> list[dict[str, Any]]:
    """The steps a `script:` message names or carries."""
    body = said.lstrip()[len(PREFIX):].strip()
    if body[:1] in "{[":
        data = json.loads(body)
    else:
        folder = os.environ.get("POLLY_PRACTICE_SCRIPTS", "")
        if not folder:
            raise ScriptError("POLLY_PRACTICE_SCRIPTS is not set, so a script can only be given inline.")
        name = body.split()[0] if body else ""
        if not name or "/" in name or name.startswith("."):
            raise ScriptError(f'"{name}" is not a script name.')
        path = Path(folder) / f"{name}.json"
        if not path.is_file():
            raise ScriptError(f"No script {path}.")
        data = json.loads(path.read_text(encoding="utf-8"))
    steps = data.get("steps") if isinstance(data, dict) else data
    if not isinstance(steps, list) or not all(isinstance(s, dict) for s in steps):
        raise ScriptError("A script is a list of steps, or {\"steps\": [...]}.")
    return steps


def _text(text: str) -> schema.TextContentBlock:
    return schema.TextContentBlock(type="text", text=text)


class Player:
    """Plays one script in one session."""

    def __init__(
        self,
        conn: Any,
        session_id: str,
        cwd: Path,
        servers: list[Any],
        cancelled: Callable[[], bool],
        say: Callable[[str], Awaitable[None]],
    ) -> None:
        self.conn = conn
        self.session_id = session_id
        self.cwd = cwd
        self.servers = servers
        self.cancelled = cancelled
        self.say = say
        self.clients: dict[str, Studio] = {}

    async def update(self, update: Any) -> None:
        await self.conn.session_update(session_id=self.session_id, update=update)

    async def _tool_start(self, title: str, kind: str, status: str = "in_progress", path: str | None = None) -> str:
        call_id = uuid.uuid4().hex
        await self.update(
            schema.ToolCallStart(
                session_update="tool_call",
                tool_call_id=call_id,
                title=title,
                kind=kind,
                status=status,
                locations=[schema.ToolCallLocation(path=path)] if path else None,
            )
        )
        return call_id

    async def _tool_end(self, call_id: str, status: str, content: list[Any] | None = None) -> None:
        await self.update(
            schema.ToolCallProgress(session_update="tool_call_update", tool_call_id=call_id, status=status, content=content)
        )

    async def _client(self, name: str) -> Studio:
        if name in self.clients:
            return self.clients[name]
        server = next((s for s in self.servers if getattr(s, "name", "") == name and getattr(s, "command", None)), None)
        if server is None:
            names = ", ".join(getattr(s, "name", "?") for s in self.servers) or "none"
            raise ScriptError(f"This session has no tool server {name}. It has: {names}.")
        client = Studio(server)
        await client.start()
        self.clients[name] = client
        return client

    async def close(self) -> None:
        for c in self.clients.values():
            await c.close()
        self.clients.clear()

    async def play(self, steps: list[dict[str, Any]]) -> str:
        """Plays the steps; returns the stop reason."""
        try:
            for step in steps:
                if self.cancelled():
                    return "cancelled"
                stop = await self.step(step)
                if stop:
                    return stop
            return "end_turn"
        finally:
            await self.close()

    async def step(self, step: dict[str, Any]) -> str | None:
        if "say" in step:
            await self.say(str(step["say"]))
        elif "think" in step:
            await self.update(schema.AgentThoughtChunk(session_update="agent_thought_chunk", content=_text(str(step["think"]))))
        elif "plan" in step:
            entries = [
                schema.PlanEntry(content=str(e.get("content", "")), priority="medium", status=e.get("status", "pending"))
                for e in step["plan"]
            ]
            await self.update(schema.AgentPlanUpdate(session_update="plan", entries=entries))
        elif "tool" in step:
            t = step["tool"]
            diff = t.get("diff")
            call_id = await self._tool_start(str(t.get("title", "A step")), t.get("kind", "other"), path=diff.get("path") if diff else None)
            await asyncio.sleep(float(t.get("ms", 150)) / 1000)
            content: list[Any] = []
            if diff:
                content.append(schema.FileEditToolCallContent(type="diff", path=diff["path"], old_text=diff.get("old"), new_text=diff.get("new", "")))
            if t.get("output"):
                content.append(schema.ContentToolCallContent(type="content", content=_text(str(t["output"]))))
            await self._tool_end(call_id, t.get("status", "completed"), content or None)
        elif "file" in step:
            f = step["file"]
            path = (self.cwd / str(f["path"])).resolve()
            if self.cwd.resolve() not in path.parents:
                raise ScriptError(f"{f['path']} is outside the agent's folder.")
            old = path.read_text(encoding="utf-8") if path.is_file() else None
            call_id = await self._tool_start(f"Write {path.name}", "edit", path=str(path))
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(str(f.get("text", "")), encoding="utf-8")
            await self._tool_end(call_id, "completed", [schema.FileEditToolCallContent(type="diff", path=str(path), old_text=old, new_text=str(f.get("text", "")))])
        elif "permission" in step:
            p = step["permission"]
            options = p.get("options") or [
                {"id": "allow", "name": "Allow", "kind": "allow_once"},
                {"id": "reject", "name": "Deny", "kind": "reject_once"},
            ]
            call_id = await self._tool_start(str(p.get("title", "Do something")), p.get("kind", "edit"), status="pending")
            answer = await self.conn.request_permission(
                session_id=self.session_id,
                tool_call=schema.ToolCallUpdate(tool_call_id=call_id, title=str(p.get("title", "Do something")), raw_input=p.get("input")),
                options=[schema.PermissionOption(option_id=o["id"], name=o["name"], kind=o["kind"]) for o in options],
            )
            if self.cancelled() or answer.outcome.outcome == "cancelled":
                return "cancelled"
            chosen = getattr(answer.outcome, "option_id", None)
            kind = next((o["kind"] for o in options if o["id"] == chosen), "")
            denied = kind.startswith("reject")
            shown: list[Any] = []
            if not denied and p.get("diff"):
                d = p["diff"]
                shown.append(schema.FileEditToolCallContent(type="diff", path=d["path"], old_text=d.get("old"), new_text=d.get("new", "")))
            if not denied and p.get("output"):
                shown.append(schema.ContentToolCallContent(type="content", content=_text(str(p["output"]))))
            await self._tool_end(call_id, "failed" if denied else "completed", shown or None)
            if denied and p.get("onDeny", "stop") == "stop":
                await self.say("Understood, I stopped there.")
                return "end_turn"
        elif "mcp" in step:
            m = step["mcp"]
            title = str(m.get("title") or f"{m['server']}: {m['tool']}")
            call_id = await self._tool_start(title, "other")
            try:
                client = await self._client(str(m["server"]))
                ok, text = await client.call(str(m["tool"]), dict(m.get("args") or {}))
            except ScriptError:
                await self._tool_end(call_id, "failed")
                raise
            await self._tool_end(call_id, "completed" if ok else "failed", [schema.ContentToolCallContent(type="content", content=_text(text[:4000]))])
            if not ok and m.get("required", True):
                raise ScriptError(f"{m['tool']} failed: {text[:500]}")
        elif "wait" in step:
            end = asyncio.get_running_loop().time() + float(step["wait"]) / 1000
            while asyncio.get_running_loop().time() < end:
                if self.cancelled():
                    return "cancelled"
                await asyncio.sleep(0.05)
        elif "fail" in step:
            raise ScriptError(str(step["fail"]))
        elif "crash" in step:
            os._exit(int(step["crash"] or 1))
        elif "hang" in step:
            while not self.cancelled():
                await asyncio.sleep(0.1)
            return "cancelled"
        elif "stop" in step:
            reason = str(step["stop"])
            if reason not in STOP_REASONS:
                raise ScriptError(f'"{reason}" is not a stop reason: {", ".join(sorted(STOP_REASONS))}.')
            return reason
        else:
            raise ScriptError(f"Unknown step {json.dumps(step)[:200]}.")
        return None
