"""Calling's setup: the user's ElevenLabs key and Twilio number, the voice, and what Polly made
in their ElevenLabs account (the imported number, the voice agent).

Keys and tokens live in the macOS Keychain (memory in the stand-in); everything else in
`calls/setup.json` in Polly's data folder. Nothing secret is ever sent back to the page.
`POLLY_CALLS_FAKE=1` runs on the stand-in phone: no call leaves the Mac."""

import contextlib
import json
import os
from pathlib import Path
from typing import Protocol

from pydantic import Field

from ..agents.models import Wire
from .models import LANGUAGES, CallError, SetupUpdate, SetupView, clean_number
from .voice_agent import DEFAULT_LLM

KEYCHAIN_SERVICE = "Polly Calls"
KEY = "elevenlabs-key"
TOKEN = "twilio-token"


def fake_mode() -> bool:
    return os.environ.get("POLLY_CALLS_FAKE", "").strip() in ("1", "true", "yes")


class Secrets(Protocol):
    def get(self, name: str) -> str | None: ...

    def set(self, name: str, value: str) -> None: ...

    def delete(self, name: str) -> None: ...


class KeychainSecrets:
    def get(self, name: str) -> str | None:
        import keyring
        from keyring.errors import KeyringError

        try:
            return keyring.get_password(KEYCHAIN_SERVICE, name)
        except KeyringError:
            return None

    def set(self, name: str, value: str) -> None:
        import keyring

        keyring.set_password(KEYCHAIN_SERVICE, name, value)

    def delete(self, name: str) -> None:
        import keyring
        from keyring.errors import PasswordDeleteError

        with contextlib.suppress(PasswordDeleteError):
            keyring.delete_password(KEYCHAIN_SERVICE, name)


class MemorySecrets:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}

    def get(self, name: str) -> str | None:
        return self.values.get(name)

    def set(self, name: str, value: str) -> None:
        self.values[name] = value

    def delete(self, name: str) -> None:
        self.values.pop(name, None)


class Saved(Wire):
    twilio_sid: str = ""
    from_number: str = ""
    my_number: str = ""
    voice_id: str = ""
    voice_name: str = ""
    language: str = "en"
    caller_name: str = ""
    llm: str = DEFAULT_LLM
    # What Polly made in the user's ElevenLabs account, and for which number and settings.
    phone_number_id: str = ""
    number_for: str = ""
    agent_id: str = ""
    agent_stamp: str = ""
    # The account's API refused the hang-up tool once: made without it since.
    no_end_call: bool = False
    problem: str = Field(default="", max_length=400)


class Setup:
    def __init__(self, root: Path, secrets: Secrets, fake: bool) -> None:
        self.path = root / "calls" / "setup.json"
        self.secrets = secrets
        self.fake = fake
        self.saved = self._load()

    def _load(self) -> Saved:
        try:
            return Saved.model_validate(json.loads(self.path.read_text()))
        except (OSError, ValueError):
            return Saved()

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            json.dump(self.saved.model_dump(by_alias=True), f, indent=1)
        os.replace(tmp, self.path)

    def key(self) -> str:
        return self.secrets.get(KEY) or ""

    def token(self) -> str:
        return self.secrets.get(TOKEN) or ""

    def caller_name(self) -> str:
        """Who calls are made for: the setup's name, else the profile's."""
        if self.saved.caller_name:
            return self.saved.caller_name
        from .. import profile

        p = profile.profile()
        return (p.name or p.call_me).strip()

    def view(self) -> SetupView:
        s = self.saved
        has_key = bool(self.key())
        number_ready = (
            has_key
            and bool(s.phone_number_id)
            and s.number_for == s.from_number
            and bool(s.from_number)
        )
        agent_ready = has_key and bool(s.agent_id)
        return SetupView(
            source="fake" if self.fake else "elevenlabs",
            has_key=has_key,
            twilio_sid=s.twilio_sid,
            has_twilio_token=bool(self.token()),
            from_number=s.from_number,
            my_number=s.my_number,
            voice_id=s.voice_id,
            voice_name=s.voice_name,
            language=s.language,
            caller_name=self.caller_name(),
            ready=number_ready and agent_ready,
            number_ready=number_ready,
            agent_ready=agent_ready,
            problem=s.problem,
        )

    def ready(self) -> bool:
        return self.view().ready

    def apply(self, body: SetupUpdate) -> None:
        """Stores what changed. Checks numbers and the language; says what is wrong."""
        s = self.saved
        if body.my_number is not None:
            s.my_number = clean_number(body.my_number) if body.my_number.strip() else ""
        if body.from_number is not None:
            s.from_number = (
                clean_number(body.from_number, s.my_number) if body.from_number.strip() else ""
            )
        if body.twilio_sid is not None:
            sid = body.twilio_sid.strip()
            if sid and not sid.startswith("AC"):
                raise CallError(
                    "The Twilio Account SID starts with AC. It is on the Twilio console's home page."
                )
            s.twilio_sid = sid
        if body.language is not None:
            if body.language not in LANGUAGES:
                raise CallError("Pick one of the listed languages.")
            s.language = body.language
        if body.voice_id is not None:
            s.voice_id = body.voice_id.strip()
        if body.voice_name is not None:
            s.voice_name = body.voice_name.strip()
        if body.caller_name is not None:
            s.caller_name = body.caller_name.strip()
        if body.elevenlabs_key is not None:
            if body.elevenlabs_key.strip():
                self.secrets.set(KEY, body.elevenlabs_key.strip())
            else:
                self.secrets.delete(KEY)
                s.agent_id = s.agent_stamp = s.phone_number_id = s.number_for = ""
        if body.twilio_token is not None:
            if body.twilio_token.strip():
                self.secrets.set(TOKEN, body.twilio_token.strip())
            else:
                self.secrets.delete(TOKEN)
        self.save()

    def forget(self) -> None:
        self.secrets.delete(KEY)
        self.secrets.delete(TOKEN)
        self.saved = Saved()
        self.save()
