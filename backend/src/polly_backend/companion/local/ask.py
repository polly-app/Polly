"""A typed request from the box under the notch, answered by the local model.

The front app is read the way the companion always reads it (the snapshot op, element ids and
all). The model answers `{say, actions}`. Actions run one by one through `computer.act`, with the
risk table, the Allow card for a new app and the action log, and only while "Let Polly use my Mac"
is on; otherwise the answer is text and says how to turn it on. After actions the screen is read
once more and the model may finish with up to three more (two rounds in all). A conversation keeps
its last few turns in memory for follow-ups; nothing of it is written to disk."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from . import prompts
from .runtime import RuntimeError_

ROUNDS = 2
MAX_ACTIONS = 6
OPS = ("open_app", "click", "type", "press")
HISTORY_TURNS = 4
HISTORY_LIFE = 600.0
USE_OFF = 'To let me act on your Mac, turn on "Let Polly use my Mac" in Settings.'


@dataclass
class Conversation:
    turns: list[tuple[str, str]] = field(default_factory=list)
    at: float = 0.0

    def text(self) -> str:
        if time.monotonic() - self.at > HISTORY_LIFE:
            self.turns.clear()
        return "\n".join(f"User: {u}\nPolly: {p}" for u, p in self.turns[-HISTORY_TURNS:])

    def add(self, user: str, polly: str) -> None:
        self.turns = [*self.turns, (user[:500], polly[:500])][-HISTORY_TURNS:]
        self.at = time.monotonic()


conversation = Conversation()


async def _screen(svc: Any) -> tuple[str, bool]:
    """(screen text with element ids, whether a field is secure)."""
    from .. import computer as computer_mod
    from .. import context, native

    comp = computer_mod.computer
    if svc.companion.settings.computer_use:
        seen = await comp.snapshot()
        if seen.get("status") == "ok":
            return str(seen.get("screen") or ""), comp.focused_secure
        return "", False
    bridge = native.bridge
    if bridge is None:
        return "", False
    reply = await bridge.call("snapshot", context.request_args(svc.companion.settings, "never"))
    ctx = context.parse(reply, svc.companion.settings)
    return ("" if ctx.empty else ctx.text), reply.get("focusedSecure") is True


def _actions(raw: Any) -> list[dict[str, Any]]:
    out = []
    for a in raw if isinstance(raw, list) else []:
        if not isinstance(a, dict) or a.get("op") not in OPS:
            continue
        args = {k: v for k, v in a.items() if k in ("name", "el", "text", "keys") and isinstance(v, str)}
        out.append({"op": a["op"], **args})
    return out[:MAX_ACTIONS]


async def answer(svc: Any, request: str, on_step: Any = None) -> dict[str, Any]:
    """`{say, done: [..], refused?}` or `{error}`."""
    if not svc.is_on:
        return {"error": "off"}
    request = request.strip()[:2000]
    if not request:
        return {"error": "empty"}
    can_act = bool(svc.companion.settings.computer_use)
    from .. import computer as computer_mod

    comp = computer_mod.computer
    if can_act:
        comp.begin_task()
    screen, _secure = await _screen(svc)
    memory, style, _name = await svc.memory_for(request, screen[-1500:], budget=1400)
    rt = svc.ensure_runtime()
    done: list[str] = []
    say = ""
    history = conversation.text()
    for round_no in range(ROUNDS):
        user = prompts.ask(request, screen, memory, style, can_act, history)
        if done:
            user += "\n\nAlready done this turn:\n" + "\n".join(f"- {d}" for d in done) + "\nFinish, or answer with no actions."
        try:
            raw = await rt.generate("ask", prompts.ASK_SYSTEM, user, max_tokens=500)
        except RuntimeError_:
            return {"error": "model-failed"}
        got = prompts.parse_json(raw)
        if not isinstance(got, dict):
            say = raw.strip()[:800]
            break
        say = str(got.get("say") or say)[:800]
        actions = _actions(got.get("actions"))
        if not actions:
            break
        if not can_act:
            say = f"{say}\n\n{USE_OFF}".strip()
            break
        stopped = False
        for a in actions:
            if on_step is not None:
                await on_step(a)
            result = await comp.act(a["op"], {k: v for k, v in a.items() if k != "op"})
            if result.get("status") != "ok":
                done.append(f"{a['op']} failed: {result.get('error', '')}"[:200])
                stopped = result.get("status") in ("refused", "stopped")
                break
            done.append(str(result.get("done") or a["op"])[:200])
        if stopped or round_no == ROUNDS - 1:
            break
        screen, _secure = await _screen(svc)
    conversation.add(request, say)
    return {"say": say.replace("—", ", "), "done": done}


def reset() -> None:
    conversation.turns.clear()
