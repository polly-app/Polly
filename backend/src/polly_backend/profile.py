"""The owner's profile: their name, what agents call them, what they do, what they want help with,
a line about their work, their time zone, the rules every agent follows, and the character they
walk around as.

Filled in when the office is set up (the title screen's setup sheet). One profile for the office, like the
harness: every agent is told it in the first prompt of each session, and once more after a change
(it is part of `answers.instructions`, so the same stamp covers both).

Stored in the user's app-support `settings.json`, next to the harness setup.
"""

from collections.abc import Callable

from fastapi import APIRouter, Depends
from pydantic import Field, field_validator

from .agents.models import Wire

_SLOT = "profile"
# What the user can choose they want help with (the onboarding's chips). Free text is kept too.
FOCUS_LIMIT = 12


class Profile(Wire):
    name: str = ""
    # What agents call them ("Adi", "Dr. Rao"); the name when empty.
    call_me: str = ""
    # What they do, in their words or a chip's ("Founder", "Engineer").
    work: str = ""
    # What they want help with ("Code", "Design", "Inbox").
    focus: list[str] = Field(default_factory=list)
    # One or two lines about their work or company.
    about: str = ""
    # An IANA time zone, from the page.
    timezone: str = ""
    # Rules every agent follows, in the user's words.
    rules: str = ""
    # The character they walk around as (characters/catalog.ts), kept here so it survives the page.
    avatar: str = ""


class ProfileUpdate(Wire):
    name: str | None = Field(default=None, max_length=60)
    call_me: str | None = Field(default=None, max_length=60)
    work: str | None = Field(default=None, max_length=80)
    focus: list[str] | None = None
    about: str | None = Field(default=None, max_length=600)
    timezone: str | None = Field(default=None, max_length=64)
    rules: str | None = Field(default=None, max_length=2000)
    avatar: str | None = Field(default=None, max_length=64)

    @field_validator("focus")
    @classmethod
    def _focus(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        seen: list[str] = []
        for item in v:
            item = item.strip()[:40]
            if item and item not in seen:
                seen.append(item)
        return seen[:FOCUS_LIMIT]


def _settings():
    # Imported late, as in `answers`: the `chief` package imports the agent manager.
    from .chief import settings_store

    return settings_store


def profile() -> Profile:
    stored = _settings()._read().get(_SLOT, {})
    try:
        return Profile.model_validate(stored if isinstance(stored, dict) else {})
    except ValueError:
        return Profile()


def update(body: ProfileUpdate) -> Profile:
    current = profile().model_dump()
    patch = body.model_dump(exclude_none=True)
    for key, value in patch.items():
        current[key] = value.strip() if isinstance(value, str) else value
    fresh = Profile.model_validate(current)
    whole = _settings()._read()
    whole[_SLOT] = fresh.model_dump(by_alias=True)
    _settings()._write(whole)
    return fresh


def instructions(current: Profile | None = None) -> str:
    """What every agent is told about the user. Empty while the profile is."""
    p = current or profile()
    about: list[str] = []
    call = p.call_me or p.name
    if p.name and call and call != p.name:
        about.append(f"- Their name is {p.name}. Call them {call}.")
    elif call:
        about.append(f"- Their name is {call}. Call them that.")
    if p.work:
        about.append(f"- What they do: {p.work}.")
    if p.focus:
        about.append(f"- What they want help with: {', '.join(p.focus)}.")
    if p.about:
        about.append(f"- About their work: {p.about}")
    if p.timezone:
        about.append(f"- Their time zone: {p.timezone}.")
    lines: list[str] = []
    if about:
        lines += ["About the user (from their profile; every agent knows this):", *about]
    if p.rules:
        if lines:
            lines.append("")
        lines += ["The user's rules for every agent (follow them unless they say otherwise):", p.rules]
    return "\n".join(lines)


def build_router(require_token: Callable[..., None]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/settings/profile", response_model_by_alias=True)
    def get_profile() -> Profile:
        return profile()

    @router.put("/settings/profile", response_model_by_alias=True)
    def put_profile(body: ProfileUpdate) -> Profile:
        return update(body)

    return router
