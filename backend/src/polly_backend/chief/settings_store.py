"""Voice settings: where Gemini Live runs, the key or project, the live model and the voice.

Stored in the user's app-support folder (`settings.json`, readable by the user only), never in
the repo. A key in the environment (`POLLY_GEMINI_API_KEY`, `GEMINI_API_KEY`) wins over the
file. The routes never return the key, only whether one is set.

Two providers:
- `gemini`: the Gemini Developer API, with an API key.
- `vertex`: Google Cloud (Vertex AI, now "Gemini Enterprise Agent Platform"), billed to a
  Cloud project. No key: it signs in with Application Default Credentials
  (`gcloud auth application-default login`) and needs a project id and a location.
"""

import json
import os
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, Depends
from pydantic import BaseModel

DEFAULT_MODEL = "gemini-3.1-flash-live-preview"
DEFAULT_VERTEX_MODEL = "gemini-3.8-live"
DEFAULT_VERTEX_LOCATION = "us-central1"
DEFAULT_VOICE = "Aoede"
PROVIDERS = ("gemini", "vertex")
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
    # The live model of the chosen provider.
    model: str
    voiceName: str
    provider: str = "gemini"
    # Vertex only: the Cloud project and location, and whether a Google Cloud sign-in is on
    # this Mac.
    project: str = ""
    location: str = DEFAULT_VERTEX_LOCATION
    signedIn: bool = False
    # Whether a voice call can start: a key for `gemini`, a project and a sign-in for `vertex`.
    ready: bool = False


class VoiceSettingsUpdate(BaseModel):
    # Omitted: keep the stored key. Empty string: forget it.
    apiKey: str | None = None
    model: str | None = None
    voiceName: str | None = None
    provider: str | None = None
    project: str | None = None
    location: str | None = None


def api_key() -> tuple[str, str | None]:
    """The key and where it came from (`("", None)` when there is none)."""
    for name in _ENV_KEYS:
        if os.environ.get(name):
            return os.environ[name], "env"
    if os.environ.get("POLLY_VOICE_FAKE") == "1":
        # The stand-in voice session (chief/fake_live.py) needs no key.
        return "fake", "fake"
    stored = _read().get("voice", {}).get("apiKey", "")
    return (stored, "file") if stored else ("", None)


def _provider(voice: dict) -> str:
    chosen = os.environ.get("POLLY_VOICE_PROVIDER") or voice.get("provider") or "gemini"
    return chosen if chosen in PROVIDERS else "gemini"


def google_signed_in() -> bool:
    """Whether Application Default Credentials are on this Mac. A file check only: it does not
    prove the account can use the project, which the first call finds out."""
    explicit = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if explicit:
        return os.path.isfile(explicit)
    config = os.environ.get("CLOUDSDK_CONFIG") or os.path.expanduser("~/.config/gcloud")
    return os.path.isfile(os.path.join(config, "application_default_credentials.json"))


def voice_settings() -> VoiceSettings:
    voice = _read().get("voice", {})
    key, source = api_key()
    provider = _provider(voice)
    project = voice.get("project") or os.environ.get("GOOGLE_CLOUD_PROJECT", "")
    location = (
        voice.get("location")
        or os.environ.get("GOOGLE_CLOUD_LOCATION")
        or DEFAULT_VERTEX_LOCATION
    )
    signed_in = google_signed_in()
    if source == "fake":
        ready = True
    elif provider == "vertex":
        ready = bool(project) and signed_in
    else:
        ready = bool(key)
    return VoiceSettings(
        hasKey=bool(key),
        source=source,
        model=(voice.get("vertexModel") or DEFAULT_VERTEX_MODEL)
        if provider == "vertex"
        else (voice.get("model") or DEFAULT_MODEL),
        voiceName=voice.get("voiceName") or DEFAULT_VOICE,
        provider=provider,
        project=project,
        location=location,
        signedIn=signed_in,
        ready=ready,
    )


def not_ready_message() -> str:
    """What to tell the user when a voice call cannot start."""
    settings = voice_settings()
    if settings.provider != "vertex":
        return "Add a Gemini API key in Settings to talk."
    if not settings.project:
        return "Add your Google Cloud project id in Settings to talk."
    return "Sign in to Google Cloud on this Mac first: gcloud auth application-default login"


def update_voice(update: VoiceSettingsUpdate) -> VoiceSettings:
    value = _read()
    voice = dict(value.get("voice", {}))
    if update.apiKey is not None:
        if update.apiKey.strip():
            voice["apiKey"] = update.apiKey.strip()
        else:
            voice.pop("apiKey", None)
    if update.provider is not None and update.provider in PROVIDERS:
        voice["provider"] = update.provider
    if update.project is not None:
        voice["project"] = update.project.strip()
    if update.location is not None:
        voice["location"] = update.location.strip()
    if update.model is not None:
        # Each provider keeps its own model, so switching back and forth loses nothing.
        slot = "vertexModel" if _provider(voice) == "vertex" else "model"
        voice[slot] = update.model.strip()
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
