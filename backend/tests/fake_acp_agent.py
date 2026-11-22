"""A stand-in ACP agent for tests: no model. On each prompt it uses the MCP server it was
handed in `new_session`, over real stdio, the way a harness would.

- "hire ..."   -> calls `hire_agent`, then says who was hired.
- "remove ID"  -> asks permission for `remove_agent`, and calls it if allowed.

It offers session settings like a real harness: a model and a reasoning level as config options
(the models in two groups), and two session modes.
"""

import asyncio
import json
import os
from typing import Any

import acp
from acp import schema


class Mcp:
    """A tiny MCP stdio client."""

    def __init__(self, server: Any) -> None:
        self.server = server
        self.proc: asyncio.subprocess.Process | None = None
        self.next_id = 1

    async def request(self, method: str, params: dict | None = None) -> Any:
        if self.proc is None:
            env = {**os.environ, **{e.name: e.value for e in self.server.env}}
            self.proc = await asyncio.create_subprocess_exec(
                self.server.command,
                *self.server.args,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                env=env,
            )
            await self.request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}})
        msg_id, self.next_id = self.next_id, self.next_id + 1
        line = json.dumps(
            {"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params or {}}
        )
        self.proc.stdin.write(line.encode() + b"\n")
        await self.proc.stdin.drain()
        return json.loads(await self.proc.stdout.readline())["result"]

    async def call(self, name: str, arguments: dict) -> Any:
        result = await self.request("tools/call", {"name": name, "arguments": arguments})
        text = result["content"][0]["text"]
        return text if result.get("isError") else json.loads(text)


MODELS = {"Fast": [("swift-1", "Swift 1")], "Deep": [("sage-2", "Sage 2"), ("sage-3", "Sage 3")]}
EFFORTS = ["low", "medium", "high"]


class FakeAgent(acp.Agent):
    def __init__(self) -> None:
        self.conn: Any = None
        self.mcp: Mcp | None = None
        self.model = "swift-1"
        self.effort = "medium"
        self.mode = "build"
        self.cwd = ""

    def _options(self) -> list[Any]:
        return [
            schema.SessionConfigOptionSelect(
                id="model",
                name="Model",
                category="model",
                current_value=self.model,
                options=[
                    schema.SessionConfigSelectGroup(
                        group=group.lower(), name=group, options=[schema.SessionConfigSelectOption(value=v, name=n) for v, n in items]
                    )
                    for group, items in MODELS.items()
                ],
            ),
            schema.SessionConfigOptionSelect(
                id="effort",
                name="Reasoning effort",
                category="thought_level",
                current_value=self.effort,
                options=[schema.SessionConfigSelectOption(value=e, name=e.title()) for e in EFFORTS],
            ),
        ]

    async def set_config_option(self, config_id: str, session_id: str, value: Any, **kwargs: Any) -> schema.SetSessionConfigOptionResponse:
        if config_id == "model":
            self.model = value
        elif config_id == "effort":
            self.effort = value
        return schema.SetSessionConfigOptionResponse(config_options=self._options())

    async def set_session_mode(self, session_id: str, mode_id: str, **kwargs: Any) -> schema.SetSessionModeResponse:
        self.mode = mode_id
        return schema.SetSessionModeResponse()

    def on_connect(self, conn: Any) -> None:
        self.conn = conn

    async def initialize(self, protocol_version: int, **kwargs: Any) -> schema.InitializeResponse:
        return schema.InitializeResponse(protocol_version=protocol_version)

    async def new_session(
        self, cwd: str, mcp_servers: Any = None, **kwargs: Any
    ) -> schema.NewSessionResponse:
        self.mcp = Mcp(mcp_servers[0]) if mcp_servers else None
        self.cwd = cwd
        return schema.NewSessionResponse(
            session_id="s1",
            config_options=self._options(),
            modes=schema.SessionModeState(
                current_mode_id=self.mode,
                available_modes=[schema.SessionMode(id="plan", name="Plan"), schema.SessionMode(id="build", name="Build")],
            ),
        )

    async def _say(self, session_id: str, text: str) -> None:
        await self.conn.session_update(
            session_id=session_id,
            update=schema.AgentMessageChunk(
                session_update="agent_message_chunk",
                content=schema.TextContentBlock(type="text", text=text),
            ),
        )

    async def prompt(self, session_id: str, prompt: Any, **kwargs: Any) -> schema.PromptResponse:
        text = " ".join(getattr(block, "text", "") for block in prompt)
        said = text.rsplit("The user says:", 1)[-1].strip()
        if said == "how to answer":
            # What the agent was told about answering, in this prompt: the first line of the block.
            marks = ("- Write for", "- The user is technical", "- Keep replies", "- Make replies", "- Give full")
            told = [line for line in text.splitlines() if line.startswith(marks)]
            await self._say(session_id, " | ".join(told) or "nothing")
        elif said == "refuse":
            return schema.PromptResponse(stop_reason="refusal")
        elif said == "silent":
            return schema.PromptResponse(stop_reason="end_turn")
        elif said == "work":
            # A shell step with no title (its kind and raw input say what it is) and an edit.
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(
                    session_update="tool_call", tool_call_id="w1", title="", kind="execute", status="in_progress", raw_input={"command": ["ls", "-la"]}
                ),
            )
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallProgress(session_update="tool_call_update", tool_call_id="w1", status="completed", raw_output={"output": "a.txt\nb.txt"}),
            )
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(
                    session_update="tool_call",
                    tool_call_id="w2",
                    title="Edit notes.md",
                    kind="edit",
                    status="completed",
                    content=[schema.FileEditToolCallContent(type="diff", path="/tmp/notes.md", old_text="a\nb", new_text="a\nb\nc")],
                ),
            )
            await self.conn.session_update(
                session_id=session_id,
                update=schema.AgentMessageChunk(
                    session_update="agent_message_chunk",
                    content=schema.ResourceContentBlock(type="resource_link", uri="file:///tmp/notes.md", name="notes.md"),
                ),
            )
        elif said.startswith("env "):
            # The value of one variable in the harness's environment, as Polly started it.
            name = said[4:].strip()
            await self._say(session_id, f"{name}={os.environ.get(name, '<unset>')}")
        elif said == "settings":
            await self._say(session_id, f"model={self.model} effort={self.effort}")
        elif said == "where are you":
            # The folder the session was opened in, and the one the process runs in.
            await self._say(session_id, f"In {self.cwd} | {os.getcwd()}")
        elif self.mcp is None:
            await self._say(session_id, f"Done: {said}")
        elif said.startswith("hire"):
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(
                    session_update="tool_call", tool_call_id="t1", title="mcp__polly__hire_agent"
                ),
            )
            result = await self.mcp.call(
                "hire_agent", {"name": "Rhea", "instructions": "You are the researcher."}
            )
            await self._say(
                session_id, f"Hired {result['hired']['name']} ({result['hired']['id']})."
            )
        elif said.startswith("remove"):
            agent_id = said.split()[1]
            answer = await self.conn.request_permission(
                session_id=session_id,
                tool_call=schema.ToolCallUpdate(
                    tool_call_id="t2",
                    title="mcp__polly__remove_agent",
                    raw_input={"agent_id": agent_id},
                ),
                options=[
                    schema.PermissionOption(option_id="yes", name="Allow", kind="allow_once"),
                    schema.PermissionOption(option_id="no", name="Deny", kind="reject_once"),
                ],
            )
            if getattr(answer.outcome, "option_id", "") == "yes":
                await self.mcp.call("remove_agent", {"agent_id": agent_id})
                await self._say(session_id, f"Removed {agent_id}.")
            else:
                await self._say(session_id, "Kept them.")
        else:
            await self._say(
                session_id, "Hello, boss. " + ("instructed" if "Chief of Staff" in text else "")
            )
        return schema.PromptResponse(stop_reason="end_turn")


if __name__ == "__main__":
    asyncio.run(acp.run_agent(FakeAgent()))
