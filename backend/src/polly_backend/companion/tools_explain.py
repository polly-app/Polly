"""`explain` and `explain_close`: draw an idea as a card over the screen (registry module).

`explain` builds the card on the backend (`explain.py`), one checked line at a time, and sends each
line to the overlay page over the open Live socket (`companion.explain.*`). It returns when the
build is done, with each step's line; the model says them in order and the page shows each step as
that line is spoken."""

import logging
from typing import Any

from . import explain, guide, wiring
from .registry import ToolSpec
from .tools_look import NO_COMPANION

log = logging.getLogger("polly.companion.explain")

SAY = "Say each step's line aloud, in order, one after another. The card shows each step as you speak."
NO_PAGE = "Polly's overlay is not open, so nothing can be drawn."


async def _push(message: dict[str, Any]) -> int:
    sent = 0
    for sink in list(guide.sinks):
        try:
            await sink(message)
            sent += 1
        except Exception:
            log.debug("an explainer line could not be sent", exc_info=True)
    return sent


def _off() -> dict | None:
    svc = wiring.service
    return None if svc is not None and svc.is_on else {"status": "failed", "error": NO_COMPANION}


async def run(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    topic = " ".join(str(args.get("topic", "")).split())[:300]
    if not topic:
        return {"status": "failed", "error": "Say what to explain."}
    direction = args.get("direction") if args.get("direction") in explain.DIRECTIONS else None
    kind = "2d" if args.get("kind") == "2d" else "3d"
    if getattr(wiring.service, "fake", False) and explain.explainer.source is explain.gemini_source:
        explain.explainer.source = explain.fake_source
    if not guide.sinks:
        return {"status": "failed", "error": NO_PAGE}
    result = await explain.explainer.build(topic, direction, kind, _push)
    if result["status"] == "ok":
        result["note"] = SAY + (" Tell the user the explainer was cut short." if result["cut"] else "")
    return result


async def close(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    await _push({"type": "companion.explain.close"})
    explain.explainer.reset()
    return {"status": "ok"}


TOOLS = [
    ToolSpec(
        name="explain",
        description=(
            "Draw an explainer card over the user's screen: a 3D model that builds part by part, or "
            "a 2D infographic (chart, table, timeline, flow). Use it for 'explain X', 'show me how', "
            "'draw it in 3D', 'show it as a bar chart'. For 'a different view' call it again with "
            "the same topic and a direction; the old card stays until the new one is ready. "
            "The tool returns each step's line: say them in order."
        ),
        schema={
            "type": "object",
            "properties": {
                "topic": {"type": "string", "description": "What to explain, with any detail the user gave."},
                "kind": {"type": "string", "enum": ["3d", "2d"]},
                "direction": {"type": "string", "enum": list(explain.DIRECTIONS)},
            },
            "required": ["topic"],
        },
        handler=run,
        target="live",
    ),
    ToolSpec(
        name="explain_close",
        description="Close the explainer card on the user's screen.",
        schema={"type": "object", "properties": {}},
        handler=close,
        target="live",
    ),
]
