"""`guide`, `guide_next` and `guide_clear`: shapes on the user's screen (registry module).

`guide` cleans the shape list (`guide.py`) and sends it to the overlay page over the open Live
socket as `companion.guide`. The page draws it as data. The model speaks each step's line itself;
the page shows each step's shapes while that line is being said.

The brain draws a guide; Polly's voice says its lines only after the brain's run ends, so the page
holds it (`hold`) until `ask_brain` sends `companion.guide.speak`."""

import asyncio
import logging
import secrets
from typing import Any

from . import brain, context, guide, wiring
from .registry import ToolSpec
from .tools_look import NO_COMPANION

log = logging.getLogger("polly.companion.guide")

SAY = "Polly says each step's line when you finish; reply with only a one-line lead-in."
# The brain run the last guide was drawn in (`brain.Brain.run_no`).
shown_in_run = [-1]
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
                "error": "A position needs a picture. Call look first, then use x and y on its picture.",
            }
        data["frame"] = frame
    dropped = data.pop("dropped")
    data["hold"] = True
    if await _push({"type": "companion.guide", "guide": data}) == 0:
        return {"status": "failed", "error": NO_PAGE}
    shown_in_run[0] = brain.current.run_no if brain.current is not None else 0
    return {
        "status": "ok",
        "steps": len(data["steps"]),
        "mode": data["mode"],
        "dropped": dropped,
        "note": SAY + (" The user clicks each target to go on." if data["mode"] == "walk" else ""),
    }


# --- Walkthroughs: one step at a time ----------------------------------------------------------

# How long a step waits for the user before the brain looks again.
STEP_SECONDS = 180.0
STEP_NOTES = {
    "done": "The user did it. Call look to see the screen now, then the next guide_step, or finish.",
    "next": "The user said next. Call look, then the next guide_step, or finish.",
    "said": "The user said something about this step (in 'words'). Answer it: repeat the step, go back, try another way, or stop.",
    "lost": "The target is no longer on screen (a window changed or closed). Call look and carry on from what is there now.",
    "scrolled": "The user scrolled, so a point on the old picture is stale. Call look and point again.",
    "timeout": (
        "Nothing happened for three minutes. Call look: if they did it another way, go on; if the "
        "screen is unchanged, do not repeat the step: end with one short line saying they can ask "
        "to carry on."
    ),
    "cleared": "The user stopped the walkthrough (Esc, or they closed it). Stop here and reply in one short line.",
    "app": (
        "The user switched to another app (maybe to fetch something, like a file to drag in). Call "
        "look: if they are back, carry on from what is on screen; if not, wait with guide_step "
        "wait 'next' and a line saying you will carry on when they are back."
    ),
    "no-page": "Polly's overlay is not open, so nothing can be drawn.",
}


class Steps:
    """The walkthrough step waiting for the user, and how it ended (reported by the page)."""

    def __init__(self) -> None:
        self.waiting: dict[str, asyncio.Future[dict[str, Any]]] = {}

    def expect(self, step_id: str) -> asyncio.Future[dict[str, Any]]:
        for old in self.waiting.values():
            if not old.done():
                old.set_result({"event": "cleared"})
        self.waiting = {}
        future: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self.waiting[step_id] = future
        return future

    def end(self, step_id: str | None, event: str, words: str = "") -> bool:
        """A step ended (`step_id` None: whichever is waiting). True when one was waiting."""
        if event not in STEP_NOTES:
            return False
        ids = [step_id] if step_id else list(self.waiting)
        hit = False
        for sid in ids:
            future = self.waiting.pop(sid, None) if isinstance(sid, str) else None
            if future is not None and not future.done():
                future.set_result({"event": event, "words": words[:300]})
                hit = True
        return hit

    @property
    def active(self) -> bool:
        return any(not f.done() for f in self.waiting.values())


steps = Steps()


async def step(args: dict) -> dict:
    """One step of a walkthrough: draw it on the screen as it is now, have Polly say it, and wait
    until the user does it (or says something, or the target goes, or they stop)."""
    if (off := _off()) is not None:
        return off
    wait = args.get("wait") if args.get("wait") in ("click", "next", "none") else "click"
    raw = {"mode": "walk" if wait == "click" else "show", "steps": [{"say": args.get("say"), "shapes": args.get("shapes")}]}
    try:
        data = guide.clean(raw, guide.known_elements(context.last_text()))
    except guide.BadGuide as e:
        return {"status": "failed", "error": str(e)}
    frame = guide.last_frame()
    if guide.uses_image(data):
        if frame is None:
            return {"status": "failed", "error": "A position needs a picture. Call look first, then use x and y on its picture."}
        data["frame"] = frame
    data.pop("dropped")
    step_id = "gs_" + secrets.token_hex(4)
    data["stepId"] = step_id
    data["narrate"] = True
    waiting = steps.expect(step_id) if wait != "none" else None
    if await _push({"type": "companion.guide", "guide": data}) == 0:
        steps.end(step_id, "no-page")
        return {"status": "failed", "error": NO_PAGE}
    if waiting is None:
        return {"status": "shown", "note": "It is on screen and Polly says it. Finish, or call guide_step again."}
    try:
        async with asyncio.timeout(STEP_SECONDS):
            got = await waiting
    except TimeoutError:
        steps.end(step_id, "timeout")
        got = {"event": "timeout", "words": ""}
    out: dict[str, Any] = {"status": got["event"], "note": STEP_NOTES.get(got["event"], "")}
    if got.get("words"):
        out["words"] = got["words"]
    return out


async def next_step(args: dict) -> dict:
    """From the voice: the user said "next" (or something else about the step, in `words`)."""
    if (off := _off()) is not None:
        return off
    words = " ".join(str(args.get("words") or "").split())[:300]
    if steps.active:
        steps.end(None, "said" if words and words.lower().strip(" .!") not in ("next", "done", "ok", "okay") else "next", words)
        return {"status": "ok", "note": "Passed to the brain; it will answer on screen. Say nothing."}
    await _push({"type": "companion.guide.next"})
    return {"status": "ok"}


async def clear(args: dict) -> dict:
    if (off := _off()) is not None:
        return off
    steps.end(None, "cleared")
    await _push({"type": "companion.guide.clear"})
    return {"status": "ok"}


_TARGET = {
    "type": "object",
    "description": "{el: 'e12'} or {el: 'm3'} from look (preferred), or {x, y} in pixels on the last look picture (or close-up).",
    "properties": {"el": {"type": "string"}, "x": {"type": "number"}, "y": {"type": "number"}},
}

_SHAPES = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": list(guide.KINDS)},
            "at": None,
            "to": None,
            "text": {"type": "string", "description": "Up to 40 characters (label)."},
            "n": {"type": "integer", "description": "The number for a badge."},
        },
        "required": ["kind", "at"],
    },
}

TOOLS = [
    ToolSpec(
        name="guide",
        description=(
            "Show the user where to go on their screen: arrows, rings, boxes and labels over the "
            "app, in steps. Up to 8 steps with 6 shapes each. mode 'walk' waits for the user to "
            "click each target before the next step. Prefer el ids from look; use x and y in pixels on "
            "look's picture when the app has no ids. Each step's 'say' is what Polly says aloud for "
            "it. To walk the user through doing something across screens, use guide_step instead."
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
        target="brain",
    ),
    ToolSpec(
        name="guide_step",
        description=(
            "Walk the user through doing something themselves, one step at a time. Draws this one "
            "step over the app as it is on screen now (a ring or arrow on what to click, a short "
            "label), Polly says 'say', and then it waits (wait 'click', the default) until the user "
            "clicks the target, or says something, or the target goes away, or they stop. Then "
            "call look and the next guide_step on the new screen. wait 'next' waits for them to "
            "say they are done (for a step that is not a click: typing, dragging, listening); "
            "'none' does not wait."
        ),
        schema={
            "type": "object",
            "properties": {
                "say": {"type": "string", "description": "One short spoken sentence: what to do now."},
                "shapes": None,
                "wait": {"type": "string", "enum": ["click", "next", "none"]},
            },
            "required": ["say", "shapes"],
        },
        handler=step,
        target="brain",
    ),
    ToolSpec(
        name="guide_next",
        description=(
            "While Polly is guiding the user on screen: pass on what they say about it ('next', "
            "'done', 'go back', 'I can't find it', 'say that again') in words."
        ),
        schema={"type": "object", "properties": {"words": {"type": "string", "description": "What the user said, close to their words."}}},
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


_SHAPES["items"]["properties"]["at"] = _TARGET  # type: ignore[index]
_SHAPES["items"]["properties"]["to"] = _TARGET  # type: ignore[index]
next(t for t in TOOLS if t.name == "guide_step").schema["properties"]["shapes"] = _SHAPES
