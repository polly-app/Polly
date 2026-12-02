"""The proactive cards' model call on the local model (requirement 12). The monitor, the gate, the
rate limits, the card kinds and Apply are `companion/suggest.py`'s, unchanged; only the source of
the answer differs. The prompt gets what the memory knows about the item.

With the stand-in runtime the answer is the same rule-based one the companion's own stand-in
gives (`suggest.fake_source`), so the suggestion tests behave the same on the local path."""

from __future__ import annotations

from typing import Any

from . import prompts
from .runtime import FakeRuntime, RuntimeError_


async def local_source(req: Any) -> str:
    from .. import suggest as suggest_mod
    from . import service

    svc = service
    if svc is None or not svc.is_on:
        return ""
    rt = svc.ensure_runtime()
    if isinstance(rt, FakeRuntime) and "suggest" not in rt.scripts:
        return await suggest_mod.fake_source(req)
    memory, style, _ = await svc.memory_for(req.text[:1500], budget=700)
    prompt = req.prompt + prompts.memory_note(memory)
    if style and req.kind == "draft_reply":
        prompt += f"\n\nHow the user writes (for the draft):\n{style}"
    try:
        return await rt.generate("suggest", req.system, prompt, max_tokens=400)
    except RuntimeError_:
        return ""
