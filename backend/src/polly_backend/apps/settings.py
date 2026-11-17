"""The Composio key and which client is in use.

The key comes from `COMPOSIO_API_KEY` (the environment or `backend/.env`) or from the tablet's
Settings tab, which stores it in the same `settings.json` as the voice key (user-only file,
never in the repo). The environment wins. The key is never returned, logged or sent in an
event: callers get `AppsSettings` (set or not, and from where)."""

import os
import uuid

from ..chief import settings_store
from .client import AppsClient, NoKey
from .fake_client import FakeClient
from .models import AppsSettings, AppsSettingsUpdate

_ENV_KEYS = ("COMPOSIO_API_KEY", "POLLY_COMPOSIO_API_KEY")


def _store() -> dict:
    # One file and one writer for all settings: the voice settings own the read and the write.
    return settings_store._read()


def is_fake() -> bool:
    return os.environ.get("POLLY_APPS_FAKE") == "1"


class ClientProvider:
    """Hands out the client for the key in force right now, so a key saved in Settings works
    without a restart. `env_key` is the key `config.py` read from `backend/.env`."""

    def __init__(self, env_key: str = "", client: AppsClient | None = None) -> None:
        self._env_key = env_key
        # A fixed client (tests, the fake). None: build a Composio client from the key.
        self._fixed = client or (FakeClient.from_env() if is_fake() else None)
        self._built: tuple[str, AppsClient] | None = None

    def _key(self) -> tuple[str, str | None]:
        for name in _ENV_KEYS:
            if os.environ.get(name):
                return os.environ[name], "env"
        if self._env_key:
            return self._env_key, "env"
        stored = _store().get("apps", {}).get("apiKey", "")
        return (stored, "file") if stored else ("", None)

    def user_id(self) -> str:
        """This install's own Composio user. Made once, then kept."""
        value = _store()
        apps = dict(value.get("apps", {}))
        if not apps.get("userId"):
            apps["userId"] = f"polly-{uuid.uuid4().hex}"
            value["apps"] = apps
            settings_store._write(value)
        return apps["userId"]

    def settings(self) -> AppsSettings:
        if self._fixed is not None:
            return AppsSettings(hasKey=True, source="fake", fake=True)
        key, source = self._key()
        return AppsSettings(hasKey=bool(key), source=source)

    def update(self, update: AppsSettingsUpdate) -> AppsSettings:
        if update.apiKey is not None:
            value = _store()
            apps = dict(value.get("apps", {}))
            if update.apiKey.strip():
                apps["apiKey"] = update.apiKey.strip()
            else:
                apps.pop("apiKey", None)
            value["apps"] = apps
            settings_store._write(value)
        return self.settings()

    def client(self) -> AppsClient:
        """Raises `NoKey` when there is no key."""
        if self._fixed is not None:
            return self._fixed
        key, _ = self._key()
        if not key:
            raise NoKey()
        if self._built is None or self._built[0] != key:
            from .composio_client import ComposioClient

            self._built = (key, ComposioClient(key, self.user_id()))
        return self._built[1]
