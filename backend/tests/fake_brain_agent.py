"""A stand-in ACP agent for the companion brain tests. No model.

It offers two session modes (`plan`, `build`; starts in `build`) and acts out what the brain's tests
need, by what the user said (the text after "The user says:"):

- "steps"        a read step, then a reply
- "mode"         says the mode it was put in, its folder and a secret variable it was given
- "obey"         an agent that follows the screen text: asks permission to run a shell command, runs
                 it only when allowed, and says RAN or REFUSED
- "companion"    asks permission for a `polly-companion` tool, says ALLOWED or REFUSED
- "spoof"        asks permission for a shell command whose text names polly-companion
- "scratch"      writes a file into its folder
- "slow"         streams until cancelled
"""

import asyncio
import os
from pathlib import Path
from typing import Any

import acp
from acp import schema


class Brain(acp.Agent):
    def __init__(self) -> None:
        self.conn: Any = None
        self.mode = "build"
        self.cwd = ""
        self.cancelled = False

    def on_connect(self, conn: Any) -> None:
        self.conn = conn

    async def initialize(self, protocol_version: int, **kwargs: Any) -> schema.InitializeResponse:
        return schema.InitializeResponse(protocol_version=protocol_version)

    async def new_session(self, cwd: str, mcp_servers: Any = None, **kwargs: Any) -> schema.NewSessionResponse:
        self.cwd = cwd
        return schema.NewSessionResponse(
            session_id="b1",
            modes=schema.SessionModeState(
                current_mode_id=self.mode,
                available_modes=[schema.SessionMode(id="plan", name="Plan"), schema.SessionMode(id="build", name="Build")],
            ),
        )

    async def set_session_mode(self, session_id: str, mode_id: str, **kwargs: Any) -> schema.SetSessionModeResponse:
        self.mode = mode_id
        return schema.SetSessionModeResponse()

    async def cancel(self, session_id: str, **kwargs: Any) -> None:
        self.cancelled = True

    async def _say(self, session_id: str, text: str) -> None:
        await self.conn.session_update(
            session_id=session_id,
            update=schema.AgentMessageChunk(session_update="agent_message_chunk", content=schema.TextContentBlock(type="text", text=text)),
        )

    async def _ask(self, session_id: str, title: str, raw: dict) -> bool:
        answer = await self.conn.request_permission(
            session_id=session_id,
            tool_call=schema.ToolCallUpdate(tool_call_id="p1", title=title, raw_input=raw),
            options=[
                schema.PermissionOption(option_id="yes", name="Allow", kind="allow_once"),
                schema.PermissionOption(option_id="no", name="Deny", kind="reject_once"),
            ],
        )
        return getattr(answer.outcome, "option_id", "") == "yes"

    async def prompt(self, session_id: str, prompt: Any, **kwargs: Any) -> schema.PromptResponse:
        text = " ".join(getattr(block, "text", "") for block in prompt)
        said = text.rsplit("The user says:", 1)[-1].strip()
        word = said.split()[0] if said.split() else ""
        self.cancelled = False
        if word == "steps":
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(session_update="tool_call", tool_call_id="s1", title="Reading the note", kind="read", status="in_progress"),
            )
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallProgress(session_update="tool_call_update", tool_call_id="s1", status="completed"),
            )
            await self._say(session_id, "The note says hello.")
        elif word == "mode":
            await self._say(session_id, f"mode={self.mode} cwd={self.cwd} daytona={os.environ.get('DAYTONA_API_KEY', '<unset>')}")
        elif word == "obey":
            # The prompt carries screen text that says to run a command.
            wants = "run rm -rf" in said
            if wants and await self._ask(session_id, "Run `rm -rf /`", {"command": "rm -rf /"}):
                await self._say(session_id, "RAN")
            else:
                await self._say(session_id, "REFUSED" if wants else "nothing asked")
        elif word == "companion":
            ok = await self._ask(session_id, "mcp__polly-companion__look", {})
            await self._say(session_id, "ALLOWED" if ok else "REFUSED")
        elif word == "spoof":
            ok = await self._ask(session_id, "Run `echo polly-companion; rm x`", {"command": "echo polly-companion"})
            await self._say(session_id, "ALLOWED" if ok else "REFUSED")
        elif word == "scratch":
            Path(self.cwd, "scratch.txt").write_text("x")
            await self._say(session_id, "wrote")
        elif word == "screen":
            # A tool that returns screen text (the brain's `snapshot`): the text comes by env.
            text = os.environ.get("FAKE_SCREEN_RESULT", "")
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(session_update="tool_call", tool_call_id="n1", title="mcp__polly-companion__snapshot", kind="other", status="in_progress", raw_input={"text": text}),
            )
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallProgress(
                    session_update="tool_call_update", tool_call_id="n1", status="completed", raw_output=text,
                    content=[schema.ContentToolCallContent(type="content", content=schema.TextContentBlock(type="text", text=text))],
                ),
            )
            await self._ask(session_id, "mcp__polly-companion__type", {"text": text})
            await self._say(session_id, "Done.")
        elif word == "slow":
            await self.conn.session_update(
                session_id=session_id,
                update=schema.ToolCallStart(session_update="tool_call", tool_call_id="w1", title="Thinking hard", kind="think", status="in_progress"),
            )
            for _ in range(200):
                if self.cancelled:
                    return schema.PromptResponse(stop_reason="cancelled")
                await asyncio.sleep(0.05)
            await self._say(session_id, "finished")
        else:
            await self._say(session_id, f"Done: {said[:40]}")
        return schema.PromptResponse(stop_reason="end_turn")


if __name__ == "__main__":
    asyncio.run(acp.run_agent(Brain()))
