"""The practice agent's studio work: when it is a UI Studio resident, it acts out its part of a
job with the real `polly-studio` tools, so the whole design loop runs with no account.

- A lead given a new job writes a short plan and assigns the screen to a product designer.
- A designer given a job (or a part of one) starts a design file, lays out one small screen from
  the brief with `design_from_html`, checks it and puts it up for review.
- A designer given a design sent back makes a small visible change, answers each open comment and
  puts the new version up for review.

It talks to the tool server the backend gave it (newline-delimited JSON-RPC over stdio), like any
harness would. The brief is used only as words on the screen."""

import asyncio
import html
import json
import os
import re
from typing import Any

JOB = re.compile(r"\bjob-[0-9a-f]{8}\b")
ITEM_ID = re.compile(r"item_id (item-[0-9a-f]{8})")
COMMENT = re.compile(r"- comment (comment-[0-9a-f]{8})")
BRIEF = re.compile(r"brief[^«\n]*«([^»]*)»")


class Studio:
    """One `polly-studio` tool server process."""

    def __init__(self, server: Any) -> None:
        self.server = server
        self.proc: asyncio.subprocess.Process | None = None
        self.next_id = 0
        self.tools: set[str] = set()

    async def start(self) -> None:
        env = {**os.environ, **{e.name: e.value for e in (self.server.env or [])}}
        self.proc = await asyncio.create_subprocess_exec(
            self.server.command,
            *(self.server.args or []),
            env=env,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        await self._request("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "practice", "version": "1"}})
        listed = await self._request("tools/list", {})
        self.tools = {t["name"] for t in (listed or {}).get("tools", [])}

    async def _request(self, method: str, params: dict) -> Any:
        assert self.proc and self.proc.stdin and self.proc.stdout
        self.next_id += 1
        mine = self.next_id
        self.proc.stdin.write((json.dumps({"jsonrpc": "2.0", "id": mine, "method": method, "params": params}) + "\n").encode())
        await self.proc.stdin.drain()
        while True:
            line = await asyncio.wait_for(self.proc.stdout.readline(), 360)
            if not line:
                raise RuntimeError("the tool server stopped")
            msg = json.loads(line)
            if msg.get("id") == mine:
                return msg.get("result")

    async def call(self, name: str, args: dict) -> tuple[bool, str]:
        result = await self._request("tools/call", {"name": name, "arguments": args})
        text = "".join(c.get("text", "") for c in (result or {}).get("content", []))
        return not (result or {}).get("isError"), text

    async def close(self) -> None:
        if self.proc and self.proc.returncode is None:
            self.proc.kill()
            await self.proc.wait()


def studio_server(servers: list[Any]) -> Any | None:
    return next((s for s in servers if getattr(s, "name", "") == "polly-studio" and getattr(s, "command", None)), None)


def _screen(title: str, brief: str) -> str:
    return (
        '<div data-name="Screen" style="display:flex;flex-direction:column;gap:16px;padding:72px 24px 32px;'
        'background:#ffffff">'
        f'<div data-name="Title" style="font-size:28px;line-height:34px;font-weight:700;color:#17151f">{html.escape(title)}</div>'
        f'<div data-name="Summary" style="font-size:16px;line-height:24px;color:#4a4759">{html.escape(brief)}</div>'
        '<div data-name="Primary button" style="display:flex;justify-content:center;align-items:center;height:52px;'
        'border-radius:12px;background:#3d5a80;color:#ffffff;font-size:16px;font-weight:600">Get started</div>'
        "</div>"
    )


async def act(server: Any, text: str, say) -> bool:
    """Acts out a studio message with the tools. False when there is nothing for it to do."""
    studio = Studio(server)
    try:
        await studio.start()
        # Only a UI Studio resident: its lead checks designs, its designers start them.
        if "new_design" not in studio.tools and "inspect_design" not in studio.tools:
            return False
        job = JOB.search(text)
        sent_back = "was sent back" in text and "finish_design" in studio.tools
        if sent_back:
            return await _remake(studio, text, say)
        if job and text.startswith("New job") and "assign" in studio.tools and "new_design" not in studio.tools:
            await say("I will plan this and hand the screen to a designer.")
            found = BRIEF.search(text)
            brief = found.group(1) if found else ""
            await studio.call("write_plan", {"job_id": job.group(0), "plan": f"One phone screen for: {brief[:300]}. Clean, light, one primary action."})
            ok, answer = await studio.call("assign", {"job_id": job.group(0), "resident": "Product designer", "part": "the first screen"})
            await say(answer if not ok else "Assigned to a product designer.")
            return True
        if job and "new_design" in studio.tools and not text.startswith("Every part"):
            return await _design(studio, job.group(0), text, say)
        return False
    finally:
        await studio.close()


async def _design(studio: Studio, job_id: str, text: str, say) -> bool:
    found = BRIEF.search(text)
    brief = found.group(1) if found else "A new screen"
    title = (brief.split(",")[0].split(".")[0] or "A new screen")[:40].strip().capitalize()
    await say("Starting a design file.")
    ok, answer = await studio.call("new_design", {"job_id": job_id, "name": title, "frames": ["Home: iPhone 16"]})
    if not ok:
        await say(answer)
        return True
    item = re.search(r"item-[0-9a-f]{8}", answer).group(0)
    frame = re.search(r'frame "Home" (\S+)', answer).group(1)
    await studio.call("set_status", {"item_id": item, "text": "Laying out the home screen"})
    ok, answer = await studio.call("design_from_html", {"item_id": item, "parent_id": frame, "html": _screen(title, brief[:240])})
    if not ok:
        await say(answer)
        return True
    await studio.call("inspect_design", {"item_id": item})
    await studio.call("look", {"item_id": item})
    ok, answer = await studio.call("finish_design", {"item_id": item, "summary": f"A first take on the home screen: {title}."})
    await say(answer)
    return True


async def _remake(studio: Studio, text: str, say) -> bool:
    found = ITEM_ID.search(text)
    if not found:
        return False
    item = found.group(1)
    await studio.call("set_status", {"item_id": item, "text": "Working on your comments"})
    ok, outline = await studio.call("read_design", {"item_id": item})
    title = re.search(r'text "Title" \((\S+)\)', outline) if ok else None
    if title:
        await studio.call("edit_design", {"item_id": item, "ops": [{"op": "update", "id": title.group(1), "set": {"size": 32, "lineHeight": 38}}]})
    for comment_id in COMMENT.findall(text):
        await studio.call("reply_comment", {"comment_id": comment_id, "text": "Done in this version.", "resolve": True})
    ok, answer = await studio.call("finish_design", {"item_id": item, "summary": "Made the title larger and answered the comments."})
    await say(answer)
    return True
