"""A tiny ACP agent for checking Polly without an account.

It is a real ACP agent over stdio, driven exactly like Claude Code or any other harness, but
it only acts out a turn: it thinks, plans, streams a reply and, when asked to write or make
something, asks permission and writes a small file into its working folder. Say "slow" for a
long turn (to try the stop button); "script:<name>" plays a scripted turn for the dev tools
(`practice_script.py`). As a UI Studio resident it does its part of a job with the
real studio tools (`practice_studio.py`); asked for a space, a dashboard, a tracker or a report,
it makes or changes its space with the real space tools (`practice_space.py`); in a meeting it
answers asks and puts boards on the screens with the meeting tools (`practice_meeting.py`).
Listed only with `POLLY_PRACTICE_HARNESS=1`.

Run by the backend as `python -m polly_backend.agents.practice_agent`.
"""

import asyncio
import uuid
from pathlib import Path
from typing import Any

import acp
from acp import schema

from . import practice_meeting, practice_script, practice_space, practice_studio


def _text(text: str) -> schema.TextContentBlock:
    return schema.TextContentBlock(type="text", text=text)


class PracticeAgent:
    def __init__(self) -> None:
        self.conn: Any = None
        self.cwd: dict[str, Path] = {}
        self.mcp: dict[str, list[Any]] = {}
        self.cancelled: set[str] = set()
        self.files = 0

    def on_connect(self, conn: Any) -> None:
        self.conn = conn

    async def initialize(self, protocol_version: int, **kwargs: Any) -> schema.InitializeResponse:
        return schema.InitializeResponse(
            protocol_version=acp.PROTOCOL_VERSION,
            # It takes a screen's still in a meeting (meeting-notes).
            agent_capabilities=schema.AgentCapabilities(prompt_capabilities=schema.PromptCapabilities(image=True)),
            agent_info=schema.Implementation(name="polly-practice", title="Practice agent", version="1"),
        )

    async def new_session(self, cwd: str, mcp_servers: list[Any] | None = None, **kwargs: Any) -> schema.NewSessionResponse:
        session_id = uuid.uuid4().hex
        self.cwd[session_id] = Path(cwd)
        self.mcp[session_id] = list(mcp_servers or [])
        return schema.NewSessionResponse(session_id=session_id)

    async def cancel(self, session_id: str, **kwargs: Any) -> None:
        self.cancelled.add(session_id)

    async def _say(self, session_id: str, text: str) -> None:
        for word in text.split(" "):
            if session_id in self.cancelled:
                return
            await self.conn.session_update(
                session_id=session_id, update=schema.AgentMessageChunk(session_update="agent_message_chunk", content=_text(word + " "))
            )
            await asyncio.sleep(0.04)

    async def prompt(self, session_id: str, prompt: list[Any], **kwargs: Any) -> schema.PromptResponse:
        self.cancelled.discard(session_id)
        asked = " ".join(getattr(b, "text", "") for b in prompt).strip()
        # The backend's preamble ends with "The user says:"; the practice agent answers what follows.
        said = asked.rsplit("The user says:", 1)[-1].strip()
        low = said.lower()
        update = self.conn.session_update

        if practice_script.wants_script(said):
            # The dev tools' scripted turn (practice_script.py): plays exactly the steps it names.
            return await self._script(session_id, said)

        await update(
            session_id=session_id,
            update=schema.AgentThoughtChunk(session_update="agent_thought_chunk", content=_text("Reading the request.")),
        )
        await asyncio.sleep(0.2)

        meeting = practice_meeting.meeting_server(self.mcp.get(session_id, []))
        if meeting is not None:
            # A meeting session: it answers the last ask, putting boards up with the meeting tools.

            async def speak(text: str) -> None:
                await self._say(session_id, text)

            try:
                images = sum(1 for b in prompt if getattr(b, "type", "") == "image")
                await practice_meeting.act(meeting, asked, speak, images)
            except Exception as e:  # noqa: BLE001 - a practice run reports and goes on
                await self._say(session_id, f"The meeting tools did not answer: {e}")
            return schema.PromptResponse(stop_reason="end_turn")

        studio = practice_studio.studio_server(self.mcp.get(session_id, []))
        if studio is not None and ("job-" in said or "was sent back" in said):

            async def say(text: str) -> None:
                await self._say(session_id, text)

            try:
                acted = await practice_studio.act(studio, said, say)
            except Exception as e:  # noqa: BLE001 - a practice run reports and goes on
                await self._say(session_id, f"The studio tools did not answer: {e}")
                acted = True
            if acted:
                return schema.PromptResponse(stop_reason="end_turn")

        spaces = practice_space.space_server(self.mcp.get(session_id, []))
        if spaces is not None and practice_space.wants_space(low):
            call_id = uuid.uuid4().hex
            await update(
                session_id=session_id,
                update=schema.ToolCallStart(
                    session_update="tool_call", tool_call_id=call_id, title="Update my space", kind="edit",
                    status="in_progress",
                ),
            )

            async def tell(text: str) -> None:
                await self._say(session_id, text)

            failed = False
            try:
                await practice_space.act(spaces, said, tell)
            except Exception as e:  # noqa: BLE001 - a practice run reports and goes on
                failed = True
                await self._say(session_id, f"The space tools did not answer: {e}")
            await update(
                session_id=session_id,
                update=schema.ToolCallProgress(
                    session_update="tool_call_update", tool_call_id=call_id, status="failed" if failed else "completed"
                ),
            )
            return schema.PromptResponse(stop_reason="end_turn")

        if "slow" in low:
            await self._say(session_id, "This will take a while. Press stop when you have seen enough.")
            for _ in range(300):
                if session_id in self.cancelled:
                    return schema.PromptResponse(stop_reason="cancelled")
                await asyncio.sleep(0.1)
            await self._say(session_id, "That was the whole wait.")
            return schema.PromptResponse(stop_reason="end_turn")

        if any(w in low for w in ("write", "make", "create", "file")):
            self.files += 1
            path = self.cwd[session_id] / f"notes-{self.files}.md"
            steps = ["Ask before writing", f"Write {path.name}", "Report back"]

            async def plan(done: int) -> None:
                entries = [
                    schema.PlanEntry(
                        content=s, priority="medium", status="completed" if i < done else "in_progress" if i == done else "pending"
                    )
                    for i, s in enumerate(steps)
                ]
                await update(session_id=session_id, update=schema.AgentPlanUpdate(session_update="plan", entries=entries))

            await plan(0)
            await self._say(session_id, "I will write that down in a file.")
            call_id = uuid.uuid4().hex
            await update(
                session_id=session_id,
                update=schema.ToolCallStart(
                    session_update="tool_call", tool_call_id=call_id, title=f"Write {path.name}", kind="edit", status="pending",
                    locations=[schema.ToolCallLocation(path=str(path))],
                ),
            )
            answer = await self.conn.request_permission(
                session_id=session_id,
                tool_call=schema.ToolCallUpdate(tool_call_id=call_id, title=f"Write {path.name}", raw_input={"path": str(path), "text": said}),
                options=[
                    schema.PermissionOption(option_id="allow", name="Allow", kind="allow_once"),
                    schema.PermissionOption(option_id="reject", name="Deny", kind="reject_once"),
                ],
            )
            chosen = getattr(answer.outcome, "option_id", None)
            if session_id in self.cancelled or answer.outcome.outcome == "cancelled":
                return schema.PromptResponse(stop_reason="cancelled")
            if chosen != "allow":
                await update(
                    session_id=session_id,
                    update=schema.ToolCallProgress(session_update="tool_call_update", tool_call_id=call_id, status="failed"),
                )
                await self._say(session_id, "Understood. I did not write the file.")
                return schema.PromptResponse(stop_reason="end_turn")
            await plan(1)
            await update(
                session_id=session_id,
                update=schema.ToolCallProgress(session_update="tool_call_update", tool_call_id=call_id, status="in_progress"),
            )
            await asyncio.sleep(0.4)
            path.write_text(f"# Notes\n\n{said}\n", encoding="utf-8")
            await update(
                session_id=session_id,
                update=schema.ToolCallProgress(
                    session_update="tool_call_update", tool_call_id=call_id, status="completed",
                    content=[schema.FileEditToolCallContent(type="diff", path=str(path), new_text=f"# Notes\n\n{said}\n")],
                ),
            )
            await plan(3)
            await self._say(session_id, f"Done. I wrote {path.name} in my folder.")
        else:
            await self._say(session_id, f"I am the practice agent, so I only act things out. You said: {said}")

        if session_id in self.cancelled:
            return schema.PromptResponse(stop_reason="cancelled")
        return schema.PromptResponse(stop_reason="end_turn")

    async def _script(self, session_id: str, said: str) -> schema.PromptResponse:
        try:
            steps = practice_script.load(said)
        except (practice_script.ScriptError, ValueError) as e:
            await self._say(session_id, f"I could not read that script: {e}")
            return schema.PromptResponse(stop_reason="end_turn")

        async def say(text: str) -> None:
            await self._say(session_id, text)

        player = practice_script.Player(
            self.conn,
            session_id,
            self.cwd[session_id],
            self.mcp.get(session_id, []),
            lambda: session_id in self.cancelled,
            say,
        )
        try:
            stop = await player.play(steps)
        except practice_script.ScriptError as e:
            # A `fail` step, or a step that could not run: the prompt fails as a harness error
            # does, with the step's words as the message (so "auth required" reads as signed out).
            raise acp.RequestError(-32603, str(e), {"details": str(e)}) from e
        return schema.PromptResponse(stop_reason=stop)

    async def ext_method(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        return {}

    async def ext_notification(self, method: str, params: dict[str, Any]) -> None:
        return None


def main() -> None:
    asyncio.run(acp.run_agent(PracticeAgent()))


if __name__ == "__main__":
    main()
