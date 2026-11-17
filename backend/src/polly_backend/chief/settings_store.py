"""Voice settings: the Gemini API key, the live model and the voice.

Stored in the user's app-support folder (`settings.json`, readable by the user only), never in
the repo. A key in the environment (`POLLY_GEMINI_API_KEY`, `GEMINI_API_KEY`) wins over the
file. The routes never return the key, only whether one is set.
"""

import json
import os
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, Depends
from pydantic import BaseModel

DEFAULT_MODEL = "gemini-3.1-flash-live-preview"
DEFAULT_VOICE = "Aoede"
_ENV_KEYS = ("POLLY_GEMINI_API_KEY", "GEMINI_API_KEY")


def data_dir() -> str:
    return os.environ.get("POLLY_DATA_DIR") or os.path.expanduser(
        "~/Library/Application Support/Polly"
    )


def _path() -> Path:
    return Path(data_dir()) / "settings.json"


def _read() -> dict:
    try:
        value = json.loads(_path().read_text())
        return value if isinstance(value, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _write(value: dict) -> None:
    path = _path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(value, f, indent=1)
    os.replace(tmp, path)


class VoiceSettings(BaseModel):
    hasKey: bool
    # Where the key comes from: the environment, the settings file, or nowhere.
    source: str | None
    model: str
    voiceName: str


class VoiceSettingsUpdate(BaseModel):
    # Omitted: keep the stored key. Empty string: forget it.
    apiKey: str | None = None
    model: str | None = None
    voiceName: str | None = None


def api_key() -> tuple[str, str | None]:
    """The key and where it came from (`("", None)` when there is none)."""
    for name in _ENV_KEYS:
        if os.environ.get(name):
            return os.environ[name], "env"
    if os.environ.get("POLLY_VOICE_FAKE") == "1":
        # The stand-in voice session (chief/fake/live.py) needs no key.
        return "fake", "fake"
    stored = _read().get("voice", {}).get("apiKey", "")
    return (stored, "file") if stored else ("", None)


def voice_settings() -> VoiceSettings:
    voice = _read().get("voice", {})
    key, source = api_key()
    return VoiceSettings(
        hasKey=bool(key),
        source=source,
        model=voice.get("model") or DEFAULT_MODEL,
        voiceName=voice.get("voiceName") or DEFAULT_VOICE,
    )


def update_voice(update: VoiceSettingsUpdate) -> VoiceSettings:
    value = _read()
    voice = dict(value.get("voice", {}))
    if update.apiKey is not None:
        if update.apiKey.strip():
            voice["apiKey"] = update.apiKey.strip()
        else:
            voice.pop("apiKey", None)
    if update.model is not None:
        voice["model"] = update.model.strip()
    if update.voiceName is not None:
        voice["voiceName"] = update.voiceName.strip()
    value["voice"] = voice
    _write(value)
    return voice_settings()


def build_router(require_token: Callable[..., None]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/settings/voice")
    def get_voice() -> VoiceSettings:
        return voice_settings()

    @router.put("/settings/voice")
    def put_voice(update: VoiceSettingsUpdate) -> VoiceSettings:
        return update_voice(update)

    return router
