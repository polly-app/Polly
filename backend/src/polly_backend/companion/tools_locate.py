"""`locate`: where is this thing on the screen picture (registry module, see `registry.py`).

For an app whose accessibility tree is thin. Takes a fresh picture of the window through the app's
`snapshot` op, asks the vision model for a box, and returns `{x, y}` (0 to 1000, x first). The model
then passes it to `guide`. The picture is not sent to the voice session; it goes only to the
vision call and is dropped."""

import logging
from typing import Any

from . import context, guide, locate, native, wiring
from .registry import ToolSpec
from .tools_look import EMPTY, NO_COMPANION

log = logging.getLogger("polly.companion.locate")
NOT_FOUND = "Polly could not find that on the screen. Ask the user to describe it differently."


async def _call(op: str, args: dict[str, Any]) -> dict[str, Any]:
    return await native.run_op(op, args)


async def run(args: dict) -> dict:
    svc = wiring.service
    if svc is None or not svc.is_on:
        return {"status": "failed", "error": NO_COMPANION}
    description = " ".join(str(args.get("description") or "").split())[:200]
    if not description:
        return {"status": "failed", "error": "Say what to find, for example 'the Save button'."}
    scope = args.get("scope") if args.get("scope") in ("window", "screen") else "window"
    ctx = await context.read_context(_call, svc.settings, image="always", scope=scope)
    if ctx.empty:
        return {"status": "empty", "error": EMPTY.get(ctx.reason, "Polly could not read the screen.")}
    if not ctx.image or not ctx.frame:
        return {"status": "failed", "error": "No picture of the screen was possible, so nothing can be located."}
    model = locate.vision or (locate.fake_vision if getattr(svc, "fake", False) else locate.gemini_vision)
    try:
        text = await model(ctx.image, ctx.image_mime, description)
    except Exception as error:  # noqa: BLE001
        log.warning("locate failed: %s", type(error).__name__)
        return {"status": "failed", "error": f"Polly could not look for it: {str(error)[:160] or type(error).__name__}"}
    found = locate.pick(text)
    if found is None:
        guide.forget_frame()
        return {"status": "not_found", "error": NOT_FOUND}
    target, label = found
    guide.remember_frame(ctx.frame, "locate")
    return {"status": "ok", "x": target["x"], "y": target["y"], "label": label, "app": ctx.app, "frame": ctx.frame}


TOOLS = [
    ToolSpec(
        name="locate",
        description=(
            "Find an element on the user's screen by looking at a picture of it. Use it in apps "
            "where look shows few buttons (music, 3D, video, games). Returns {x, y}, 0 to 1000 "
            "with x first, which you can pass to guide as a target."
        ),
        schema={
            "type": "object",
            "properties": {
                "description": {"type": "string", "description": "What to find, for example 'the mixer button'."},
                "scope": {"type": "string", "enum": ["window", "screen"]},
            },
            "required": ["description"],
        },
        handler=run,
        target="live",
    )
]
