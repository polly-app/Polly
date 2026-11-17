"""Computer settings: which provider runs the sandboxes, and the Daytona key.

The key comes from `DAYTONA_API_KEY` (the environment or `backend/.env`) or from the tablet's
Settings tab, which stores it in the user's app-support `settings.json` next to the voice key
(readable by the user only, never in the repo). The environment wins. The routes say whether a
key is set and where it came from, never the key itself."""

import os
from collections.abc import Callable
from dataclasses import dataclass, field

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from ..chief import settings_store
from ..config import Settings
from .provider import Network, NoKey, SandboxProvider

IDLE_HANDBACK_SECONDS = 120


@dataclass
class SandboxSettings:
    fake: bool = False
    snapshot: str = ""
    auto_stop_minutes: int = 15
    allow_domains: list[str] = field(default_factory=list)
    browser: str = ""
    env_key: str = ""

    @classmethod
    def from_app(cls, settings: Settings) -> "SandboxSettings":
        return cls(
            fake=settings.sandbox_fake,
            snapshot=settings.sandbox_snapshot.strip(),
            # Never 0 ("never stop"): a computer nobody uses must stop billing.
            auto_stop_minutes=max(1, settings.sandbox_autostop_minutes),
            allow_domains=[
                d.strip() for d in settings.sandbox_allow_domains.split(",") if d.strip()
            ],
            browser=settings.sandbox_browser.strip(),
            # Daytona's own variable name, read from the process environment (`config.py` loads
            # `backend/.env` into it). Never logged.
            env_key=os.environ.get("DAYTONA_API_KEY", "").strip(),
        )

    @property
    def network(self) -> Network:
        return Network(allow_domains=list(self.allow_domains))


class DaytonaKeyStatus(BaseModel):
    hasKey: bool
    # "env", "file", "fake" (the stand-in needs none) or null.
    source: str | None


class DaytonaKeyUpdate(BaseModel):
    # Empty string: forget the stored key.
    apiKey: str = Field(max_length=400)


def stored_key() -> str:
    value = settings_store._read().get("daytona", {})
    return value.get("apiKey", "") if isinstance(value, dict) else ""


def save_key(key: str) -> None:
    value = settings_store._read()
    if key.strip():
        value["daytona"] = {"apiKey": key.strip()}
    else:
        value.pop("daytona", None)
    settings_store._write(value)


class Providers:
    """Hands out the provider for the current settings, and rebuilds it when the key changes."""

    def __init__(self, settings: SandboxSettings, fake: SandboxProvider | None = None) -> None:
        self.settings = settings
        self._fake = fake
        self._real: SandboxProvider | None = None
        self._real_key = ""
        # Providers replaced by a key change, closed at shutdown.
        self._old: list[SandboxProvider] = []

    def key(self) -> tuple[str, str | None]:
        if self.settings.fake:
            return "", "fake"
        if self.settings.env_key:
            return self.settings.env_key, "env"
        stored = stored_key()
        return (stored, "file") if stored else ("", None)

    def status(self) -> DaytonaKeyStatus:
        _, source = self.key()
        return DaytonaKeyStatus(hasKey=source is not None, source=source)

    def available(self) -> bool:
        return self.key()[1] is not None

    def get(self) -> SandboxProvider:
        """Raises `NoKey` when there is nothing to talk to Daytona with."""
        key, source = self.key()
        if source == "fake":
            if self._fake is None:
                from .fake_provider import FakeProvider

                self._fake = FakeProvider(delay=0.4)
            return self._fake
        if source is None:
            raise NoKey()
        if self._real is None or key != self._real_key:
            # Imported here so the SDK loads only when a real key is in use.
            from .daytona_provider import DaytonaProvider

            if self._real is not None:
                self._old.append(self._real)
            self._real = DaytonaProvider(key, browser=self.settings.browser)
            self._real_key = key
        return self._real

    async def close(self) -> None:
        for provider in [*self._old, self._real, self._fake]:
            if provider is not None:
                await provider.close()
        self._old, self._real = [], None


def build_router(
    providers: Providers, require_token: Callable[..., None], changed: Callable[[], None]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/settings/daytona")
    def get_key() -> DaytonaKeyStatus:
        return providers.status()

    @router.put("/settings/daytona")
    def put_key(update: DaytonaKeyUpdate) -> DaytonaKeyStatus:
        save_key(update.apiKey)
        changed()
        return providers.status()

    return router
