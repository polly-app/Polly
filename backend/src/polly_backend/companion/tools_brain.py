"""`ask_brain`: the voice's way to the hidden brain (registry module, see `registry.py`).
Non-blocking in the Live session (`live.NON_BLOCKING`): the voice keeps talking while it runs.

Everything with content goes here. When the brain showed a lesson or drew a guide during the run,
the result carries their step lines for the voice to say, and the page is told to start them now
(`companion.explain.speak`, `companion.guide.speak`), so the picture follows the voice."""

import logging
from typing import Any

from . import brain, guide, lesson, tools_guide
from .registry import ToolSpec

log = logging.getLogger("polly.companion.brain")

STEPS_NOTE = (
    "Say the answer, then each line in 'steps' in order, as written, with a short pause between "
    "them. The picture moves on as you speak."
)


async def _push(message: dict[str, Any]) -> None:
    for sink in list(guide.sinks):
        try:
            await sink(message)
        except Exception:
            log.debug("a speak message could not be sent", exc_info=True)


async def ask_brain(args: dict) -> dict:
    current = brain.current
    if current is None:
        return {"status": "failed", "error": "The brain is not available."}
    task = args.get("task")
    if not isinstance(task, str):
        return {"status": "failed", "error": "ask_brain needs a task."}
    result = await current.ask(task)
    if result.get("status") != "done":
        return result
    run = getattr(current, "run_no", None)
    shown = lesson.lessons.shown
    if shown is not None and lesson.lessons.run_no == run:
        # The lead-in's length in words: the page starts step 1 after it.
        lead = len(str(result.get("answer") or "").split())
        await _push({"type": "companion.explain.speak", "id": shown["id"], "lead": lead})
        return {**result, "steps": shown["says"], "note": STEPS_NOTE}
    if tools_guide.shown_in_run[0] == run:
        await _push({"type": "companion.guide.speak"})
    return result


TOOLS = [
    ToolSpec(
        name="ask_brain",
        description=(
            "Hand the user's request to Polly's brain: any question, explanation, anything about "
            "their screen or a task on the Mac. It looks, thinks, draws lessons and guides, and "
            "acts. It runs in the background; progress shows on screen. Read out its answer."
        ),
        schema={
            "type": "object",
            "properties": {"task": {"type": "string", "description": "What the user wants, close to their own words."}},
            "required": ["task"],
        },
        handler=ask_brain,
        target="live",
    )
]
