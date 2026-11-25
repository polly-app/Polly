"""How agents answer the user: in simple or technical words, short or detailed, and whether the
chat shows the steps and thinking under each reply.

One setting for the whole office, like the harness. The words and length are told to every agent:
in the first prompt of each session (ACP has no system prompt), and once more in the next message
when the user changes them mid-session. Steps and thinking only change what the chat shows.

Stored in the user's app-support `settings.json`, next to the harness setup.
"""

import hashlib
from collections.abc import Callable
from typing import Literal

from fastapi import APIRouter, Depends

from . import profile
from .agents.models import AgentRecord, Wire

Words = Literal["simple", "technical"]
Length = Literal["short", "balanced", "detailed"]
_SLOT = "answers"


class AnswerStyle(Wire):
    words: Words = "simple"
    length: Length = "balanced"
    # What the chat shows under a reply once it is done (live steps always show).
    steps: bool = True
    thinking: bool = True


class AnswerStyleUpdate(Wire):
    words: Words | None = None
    length: Length | None = None
    steps: bool | None = None
    thinking: bool | None = None


def _settings():
    # Imported late: the `chief` package imports the agent manager, which imports this module.
    from .chief import settings_store

    return settings_store


def style() -> AnswerStyle:
    stored = _settings()._read().get(_SLOT, {})
    try:
        return AnswerStyle.model_validate(stored if isinstance(stored, dict) else {})
    except ValueError:
        return AnswerStyle()


def update(body: AnswerStyleUpdate) -> AnswerStyle:
    current = style().model_dump()
    current.update(body.model_dump(exclude_none=True))
    fresh = AnswerStyle.model_validate(current)
    whole = _settings()._read()
    whole[_SLOT] = fresh.model_dump(by_alias=True)
    _settings()._write(whole)
    return fresh


_WORDS: dict[str, str] = {
    "simple": (
        "Write for someone who is not technical: say what happened and what they need to do, in "
        "everyday words. Leave out tool and function names, file paths, commands, codes and ids "
        "unless they must type or click them, or ask for them."
    ),
    "technical": (
        "The user is technical: file paths, commands, code, ids and tool names are welcome, and "
        "you can include the details that matter."
    ),
}
_LENGTH: dict[str, str] = {
    "short": "Keep replies short: a few sentences, the answer first. Offer more only when it helps.",
    "balanced": (
        "Make replies as long as the answer needs and no longer: the answer first, then only the "
        "details that help."
    ),
    "detailed": (
        "Give full replies: the answer first, then how you got there, the steps you took and "
        "anything the user should check."
    ),
}


def instructions(current: AnswerStyle | None = None) -> str:
    """What every agent is told about answering, and about the user (their profile), as a block
    of the session's first prompt."""
    s = current or style()
    text = "\n".join(
        [
            "How to answer the user (their choice, for every agent):",
            f"- {_WORDS[s.words]}",
            f"- {_LENGTH[s.length]}",
            "- Reply in the language the user writes in.",
        ]
    )
    about = profile.instructions()
    return f"{about}\n\n{text}" if about else text


def stamp(current: AnswerStyle | None = None) -> str:
    """Changes when what agents are told changes (steps and thinking are the chat's alone)."""
    return hashlib.sha256(instructions(current).encode()).hexdigest()[:12]


def changed_note(current: AnswerStyle | None = None) -> str:
    """Put before the next message of a session that started under other choices."""
    return (
        "The user changed their profile or how agents answer. From now on:\n"
        f"{instructions(current)}\n\nThe user says:\n\n"
    )


def preamble_part(_: AgentRecord) -> str:
    return instructions()


def build_router(require_token: Callable[..., None]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/settings/answers", response_model_by_alias=True)
    def get_style() -> AnswerStyle:
        return style()

    @router.put("/settings/answers", response_model_by_alias=True)
    def put_style(body: AnswerStyleUpdate) -> AnswerStyle:
        return update(body)

    return router
