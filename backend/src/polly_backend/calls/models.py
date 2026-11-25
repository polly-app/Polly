"""Phone calls as data: the brief an agent writes, a call and what came of it, and the setup.

A call goes: `needs_setup` (calling is not set up yet) or `waiting` (for the user to approve),
then `ringing`, `live`, `wrapping` (the call is over, the result is being read), and ends `done`,
`failed` or `cancelled`. Field names are camelCase on the wire."""

import re
from typing import Literal

from pydantic import Field

from ..agents.models import Wire, new_id, now

CallStatus = Literal[
    "needs_setup", "waiting", "ringing", "live", "wrapping", "done", "failed", "cancelled"
]
# Before the call starts: the user can still change the brief, approve or cancel.
OPEN = ("needs_setup", "waiting")
# The call is on its way or on: the poller follows it.
ACTIVE = ("ringing", "live", "wrapping")
ENDED = ("done", "failed", "cancelled")

Outcome = Literal["done", "partly", "not_done", "unknown"]

# Languages the voice model speaks well (ElevenLabs Flash v2.5), by the code ElevenLabs takes.
LANGUAGES: dict[str, str] = {
    "en": "English",
    "hi": "Hindi",
    "ta": "Tamil",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "pt": "Portuguese",
    "it": "Italian",
    "ja": "Japanese",
    "ar": "Arabic",
}

E164 = re.compile(r"^\+[1-9]\d{6,14}$")


class CallError(Exception):
    """Something about a call or the setup the user or agent can fix, said in plain words."""


def clean_number(raw: str, home: str = "") -> str:
    """`raw` as an E.164 number (+919876543210). A number without a country code takes the one
    of `home` (the user's own number) when it is a 10-digit Indian or North American number."""
    text = (raw or "").strip()
    digits = re.sub(r"[^\d+]", "", text)
    if digits.startswith("00"):
        digits = "+" + digits[2:]
    if not digits.startswith("+"):
        bare = digits.lstrip("0")
        if len(bare) == 10 and home.startswith("+91"):
            digits = "+91" + bare
        elif len(bare) == 10 and home.startswith("+1"):
            digits = "+1" + bare
        else:
            raise CallError(
                f'"{text}" needs its country code, like +91 98765 43210 or +1 415 555 0100.'
            )
    if not E164.match(digits):
        raise CallError(f'"{text}" is not a phone number Polly can dial.')
    return digits


class Brief(Wire):
    """What the voice agent knows about one call, and nothing else."""

    to: str = Field(max_length=40)
    # Who is called ("Paradise, Banjara Hills"; "Dr. Mehta's clinic").
    callee: str = Field(min_length=1, max_length=120)
    # What the call is for, as the outcome wanted.
    goal: str = Field(min_length=1, max_length=600)
    # Facts the voice agent may use: names, dates, party size, a booking reference.
    details: str = Field(default="", max_length=1200)
    # What it may accept instead.
    flexibility: str = Field(default="", max_length=600)
    # What it must not agree to.
    never_agree_to: str = Field(default="", max_length=600)
    # What it may tell them about the user.
    may_share: str = Field(default="", max_length=600)
    # Things to find out on the call.
    questions: list[str] = Field(default_factory=list, max_length=8)
    # The language to speak (`LANGUAGES`); "" for the setup's.
    language: str = Field(default="", max_length=8)
    # The first thing said when they pick up; "" for Polly's own.
    opening: str = Field(default="", max_length=300)
    # Whether it may give the user's own number as the number to call back.
    share_callback: bool = False


class BriefEdit(Wire):
    """The user's changes to a brief before approving it."""

    to: str | None = Field(default=None, max_length=40)
    callee: str | None = Field(default=None, min_length=1, max_length=120)
    goal: str | None = Field(default=None, min_length=1, max_length=600)
    details: str | None = Field(default=None, max_length=1200)
    flexibility: str | None = Field(default=None, max_length=600)
    never_agree_to: str | None = Field(default=None, max_length=600)
    may_share: str | None = Field(default=None, max_length=600)
    questions: list[str] | None = Field(default=None, max_length=8)
    language: str | None = Field(default=None, max_length=8)
    opening: str | None = Field(default=None, max_length=300)
    share_callback: bool | None = None


class Line(Wire):
    """One turn of the call: the voice agent's or the other side's."""

    role: Literal["agent", "them"]
    text: str
    # Seconds into the call.
    at: int = 0


class Result(Wire):
    outcome: Outcome = "unknown"
    # A few sentences on what happened.
    summary: str = ""
    # What was agreed: a date, a time, the name it is under.
    agreed: str = ""
    # A booking or confirmation reference, when one was given.
    reference: str = ""
    # Anything the user still has to do.
    follow_up: str = ""
    # Answers to the brief's questions.
    answers: str = ""


class Call(Wire):
    id: str = Field(default_factory=lambda: new_id("call"))
    # The agent that asked for the call; "" for a test call from Settings.
    agent_id: str = ""
    agent_name: str = ""
    brief: Brief
    status: CallStatus = "waiting"
    created_at: float = Field(default_factory=now)
    started_at: float = 0.0
    # When they picked up (the first line), for the timer.
    answered_at: float = 0.0
    ended_at: float = 0.0
    # The number it calls from.
    from_number: str = ""
    conversation_id: str = ""
    call_sid: str = ""
    transcript: list[Line] = Field(default_factory=list)
    result: Result | None = None
    duration: int = 0
    # Why it failed, or how it ended early, in words.
    error: str = ""
    # Who ended it early: "you" (End call), "takeover" (you took the call).
    ended_by: str = ""
    test: bool = False
    # The chat step that shows the card, and the ask in Needs you while it waits.
    activity_id: str = ""
    ask_id: str = ""


class SetupView(Wire):
    """What the page sees of the setup. Never a key or token."""

    # "elevenlabs", or "fake" for the stand-in (no calls leave the Mac).
    source: str = "elevenlabs"
    has_key: bool = False
    twilio_sid: str = ""
    has_twilio_token: bool = False
    from_number: str = ""
    my_number: str = ""
    voice_id: str = ""
    voice_name: str = ""
    language: str = "en"
    caller_name: str = ""
    # Every piece is there: a key, a number imported to ElevenLabs, and Polly's voice agent.
    ready: bool = False
    number_ready: bool = False
    agent_ready: bool = False
    # What went wrong last time Polly set it up, in words; "" when nothing did.
    problem: str = ""
    languages: dict[str, str] = Field(default_factory=lambda: dict(LANGUAGES))


class SetupUpdate(Wire):
    """Omitted: keep it. Empty string: forget it (a key, a token, a number)."""

    elevenlabs_key: str | None = Field(default=None, max_length=400)
    twilio_sid: str | None = Field(default=None, max_length=80)
    twilio_token: str | None = Field(default=None, max_length=200)
    from_number: str | None = Field(default=None, max_length=40)
    my_number: str | None = Field(default=None, max_length=40)
    voice_id: str | None = Field(default=None, max_length=80)
    voice_name: str | None = Field(default=None, max_length=80)
    language: str | None = Field(default=None, max_length=8)
    caller_name: str | None = Field(default=None, max_length=60)


class Voice(Wire):
    id: str
    name: str
    # "American, female, young": the labels ElevenLabs gives, in a line.
    about: str = ""
    preview: str = ""


class Approve(Wire):
    brief: BriefEdit | None = None


class TestCall(Wire):
    # Empty: the user's own number from the setup.
    to: str = ""
