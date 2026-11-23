"""`ask_brain`: the talk layer's way to the hidden brain (registry module, see `registry.py`).
Non-blocking in the Live session (`live.NON_BLOCKING`): the model keeps talking while it runs."""

from . import brain, computer
from .registry import ToolSpec


async def ask_brain(args: dict) -> dict:
    current = brain.current
    if current is None:
        return {"status": "failed", "error": "The brain is not available."}
    task = args.get("task")
    if not isinstance(task, str):
        return {"status": "failed", "error": "ask_brain needs a task."}
    computer.computer.begin_task()  # M10: a new request starts a new task (limits, stop, taint)
    return await current.ask(task)


TOOLS = [
    ToolSpec(
        name="ask_brain",
        description=(
            "Hand a bigger job (research, writing, anything of many steps) to Polly's brain. It runs "
            "in the background; progress shows on screen. You get its short answer when it is done: "
            "read it out."
        ),
        schema={
            "type": "object",
            "properties": {"task": {"type": "string", "description": "What the user wants done."}},
            "required": ["task"],
        },
        handler=ask_brain,
        target="live",
    )
]
