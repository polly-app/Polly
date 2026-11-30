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

DRAW_FAILED = "Polly couldn't draw this one."
BUSY_NOTE = (
    "Say in one short sentence that you are still on the last request and will answer it first; "
    "they can press Esc twice to stop it and ask again."
)
FAILED_NOTE = "Tell the user in one short, plain sentence what went wrong (from 'error'), and what they can do."
EMPTY_NOTE = "The brain came back with no answer. Tell the user in one short sentence and ask them to try again."
LESSON_NOTE = "A lesson is on screen and Polly is narrating it. Say nothing about it now."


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
    run = getattr(current, "run_no", None)
    shown = lesson.lessons.shown
    showed_lesson = shown is not None and lesson.lessons.run_no == run
    # The window never left "drawing" (the brain stopped before show_lesson), or the last drawing
    # failed and was not fixed: the page says so instead of waiting for ever.
    if lesson.lessons.begun_run == run and (not showed_lesson or not lesson.lessons.last_ok):
        await _push({"type": "companion.explain.error", "id": shown["id"] if showed_lesson else "pending", "message": DRAW_FAILED})
        showed_lesson = False
    if result.get("status") == "busy":
        return {**result, "note": BUSY_NOTE}
    if result.get("status") == "failed":
        return {**result, "note": FAILED_NOTE}
    if result.get("status") != "done":
        return result
    if showed_lesson:
        # The lesson window narrates itself, one step at a time, lead-in first (so the steps
        # follow Polly's voice exactly, and the user can mute, skip or go back). The voice takes
        # this result in silence.
        lead = " ".join(str(result.get("answer") or "").split())[:300]
        await _push({"type": "companion.explain.speak", "id": shown["id"], "lead": lead})
        return {"status": "done", "answer": lead, "note": LESSON_NOTE, "scheduling": "SILENT"}
    if tools_guide.shown_in_run[0] == run:
        await _push({"type": "companion.guide.speak"})
        return result
    if not str(result.get("answer") or "").strip():
        # Nothing to say would be silence: the voice says the brain came back empty.
        return {**result, "note": EMPTY_NOTE}
    return result


TOOLS = [
    ToolSpec(
        name="ask_brain",
        description=(
            "Hand the user's request to Polly's brain: any question, explanation, anything about "
            "their screen, a task on the Mac, or work for their office of AI agents (report a bug, "
            "get someone on it, tell the Chief). It looks, thinks, draws lessons and guides, acts, "
            "and hands work to the office. It runs in the background; progress shows on screen. "
            "Read out its answer."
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
