"""`guide`, `guide_next` and `guide_clear`: shapes on the user's screen (registry module).

`guide` cleans the shape list (`guide.py`) and sends it to the overlay page over the open Live
socket as `companion.guide`. The page draws it as data. The model speaks each step's line itself;
the page shows each step's shapes while that line is being said."""

import logging
from typing import Any

from . import context, guide, wiring
from .registry import ToolSpec
from .tools_look import NO_COMPANION

log = logging.getLogger("polly.companion.guide")

SAY = "Say each step's line aloud, in order, one after another. The shapes appear as you speak."
NO_PAGE = "Polly's overlay is not open, so nothing can be drawn."


async def _push(message: dict[str, Any]) -> int:
    """Sends to every open page. Returns how many took it."""
    sent = 0
    for sink in list(guide.sinks):
        try:
            await sink(message)
            sent += 1
        except Exception:
            log.debug("a guide could not be sent", exc_info=True)
    return sent


def _off() -> dict | None:
    svc = wiring.service
    return None if svc is not None and svc.is_on else {"status": "failed", "error": NO_COMPANION}


async def run(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    try:
        data = guide.clean(args, guide.known_elements(context.last_text()))
    except guide.BadGuide as e:
        return {"status": "failed", "error": str(e)}
    frame = guide.last_frame()
    if guide.uses_image(data):
        if frame is None:
            return {
                "status": "failed",
                "error": "A position needs a picture. Call look or locate first, then use its x and y.",
            }
        data["frame"] = frame
    dropped = data.pop("dropped")
    if await _push({"type": "companion.guide", "guide": data}) == 0:
        return {"status": "failed", "error": NO_PAGE}
    return {
        "status": "ok",
        "steps": len(data["steps"]),
        "mode": data["mode"],
        "dropped": dropped,
        "note": SAY + (" Wait for the user to click each target before the next." if data["mode"] == "walk" else ""),
    }


async def next_step(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    await _push({"type": "companion.guide.next"})
    return {"status": "ok"}


async def clear(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    await _push({"type": "companion.guide.clear"})
    return {"status": "ok"}


_TARGET = {
    "type": "object",
    "description": "{el: 'e12'} from look, or {x, y} from 0 to 1000 (x first) on the last look/locate picture.",
    "properties": {"el": {"type": "string"}, "x": {"type": "number"}, "y": {"type": "number"}},
}

TOOLS = [
    ToolSpec(
        name="guide",
        description=(
            "Show the user where to go on their screen: arrows, rings, boxes and labels over the "
            "app, in steps. Up to 8 steps with 6 shapes each. mode 'walk' waits for the user to "
            "click each target before the next step. Prefer el ids from look; use x and y from "
            "locate when the app has no ids. Each step's 'say' is what you say aloud for it."
        ),
        schema={
            "type": "object",
            "properties": {
                "mode": {"type": "string", "enum": ["show", "walk"]},
                "steps": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "say": {"type": "string"},
                            "shapes": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "kind": {"type": "string", "enum": list(guide.KINDS)},
                                        "at": _TARGET,
                                        "to": _TARGET,
                                        "text": {"type": "string", "description": "Up to 40 characters (label)."},
                                        "n": {"type": "integer", "description": "The number for a badge."},
                                    },
                                    "required": ["kind", "at"],
                                },
                            },
                        },
                        "required": ["say", "shapes"],
                    },
                },
            },
            "required": ["steps"],
        },
        handler=run,
        target="live",
    ),
    ToolSpec(
        name="guide_next",
        description="The user said 'next' (walk mode): go to the next step of the guide on screen.",
        schema={"type": "object", "properties": {}},
        handler=next_step,
        target="live",
    ),
    ToolSpec(
        name="guide_clear",
        description="Take the shapes off the user's screen now.",
        schema={"type": "object", "properties": {}},
        handler=clear,
        target="live",
    ),
]
