"""The mode's own settings, apart from the companion's (`companion/local/settings.json`), so the
companion's settings and their tests do not change when the mode is added.

Nothing here holds source text: switches, the model pick, folder paths the user chose, the build
time and the last build's outcome as reason codes."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Literal

from pydantic import Field

from ...agents.models import Wire

# Bump when the mode's consent text changes (web `companionLocal.ts` has the same number).
LOCAL_CONSENT_VERSION = 1

SourceId = Literal["mail", "calendar", "contacts", "notes", "messages", "folders", "screenshots"]
SOURCES: tuple[SourceId, ...] = ("mail", "calendar", "contacts", "notes", "messages", "folders", "screenshots")
# Read by the backend from files that need Full Disk Access.
NEEDS_FULL_DISK = ("mail", "messages", "notes", "contacts")
# Read by the Mac app and sent over the native socket.
FROM_APP = ("calendar", "screenshots")

DAYS_MIN, DAYS_MAX, DAYS_DEFAULT = 7, 3650, 90
FOLDERS_MAX = 20


class Source(Wire):
    on: bool = False
    days: int = Field(default=DAYS_DEFAULT, ge=DAYS_MIN, le=DAYS_MAX)


class LocalSettings(Wire):
    on: bool = False
    consent_version: int = 0
    # Model ids whose licence the user accepted.
    licences: list[str] = Field(default_factory=list)
    # The assistant model's id; "" is the recommended pick for this Mac.
    assistant: str = ""
    sources: dict[str, Source] = Field(default_factory=lambda: {s: Source() for s in SOURCES})
    folders: list[str] = Field(default_factory=list)
    # The hour (local time) after which the nightly build may start.
    build_hour: int = Field(default=1, ge=0, le=23)
    # The last finished build (seconds since 1970, 0: never) and the last attempt's outcome.
    last_build: float = 0.0
    build_error: str = ""
    # A source that could not be read last time -> its reason code (`memory.readers`).
    source_errors: dict[str, str] = Field(default_factory=dict)

    def source(self, sid: str) -> Source:
        return self.sources.get(sid) or Source()

    def sources_on(self) -> list[str]:
        on = [s for s in SOURCES if self.source(s).on]
        # Contacts only name people: they are read with Mail or Messages, never alone.
        if "contacts" in on and not ({"mail", "messages"} & set(on)):
            on.remove("contacts")
        return on


class SourcePatch(Wire):
    on: bool | None = None
    days: int | None = Field(default=None, ge=DAYS_MIN, le=DAYS_MAX)


class LocalPatch(Wire):
    """`PUT /companion/local/settings`: only what is sent changes."""

    on: bool | None = None
    assistant: str | None = Field(default=None, max_length=80)
    sources: dict[SourceId, SourcePatch] | None = None
    folders: list[str] | None = Field(default=None, max_length=FOLDERS_MAX)
    build_hour: int | None = Field(default=None, ge=0, le=23)


class ConsentBody(Wire):
    version: int
    # The model ids whose licence was shown and accepted with this consent.
    licences: list[str] = Field(default_factory=list, max_length=10)


class SettingsStore:
    def __init__(self, root: Path) -> None:
        self.root = root

    @property
    def path(self) -> Path:
        return self.root / "settings.json"

    def load(self) -> LocalSettings:
        try:
            return LocalSettings.model_validate(json.loads(self.path.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return LocalSettings()

    def save(self, settings: LocalSettings) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.root, prefix="settings", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(settings.wire(), f, indent=1)
            os.replace(tmp, self.path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
