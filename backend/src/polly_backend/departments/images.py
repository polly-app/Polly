"""Making pictures: the interface, its settings, and which maker runs.

`POLLY_IMAGES_FAKE=1` picks the stand-in (`fake_images.py`): small pictures drawn here, no key,
no network. Otherwise `gemini_images.py` runs on Google Cloud (Vertex AI) when the voice
settings say `provider == "vertex"`, with the same project and sign-in, or on the Gemini API
with the voice key otherwise. Nothing here prints or returns a key.

Settings, in the user's `settings.json` under `images` (env wins):
    model     POLLY_IMAGES_MODEL      default `gemini-3.1-flash-lite-image`
    location  POLLY_IMAGES_LOCATION   default `global` (where the image models are served)
    size      POLLY_IMAGES_SIZE       default `1K`
"""

import os
from typing import Protocol

from pydantic import BaseModel

from ..chief import settings_store

# From the Vertex model list (model-versions, read 2026-11-17): GA, "the fastest image
# generation model", 1K only, retires no earlier than 2027-06-28.
DEFAULT_MODEL = "gemini-3.1-flash-lite-image"
# The image models are listed for the `global` endpoint only.
DEFAULT_LOCATION = "global"
DEFAULT_SIZE = "1K"


class ImagesError(Exception):
    """A picture could not be made. The message is plain words for the user."""


class Picture(BaseModel):
    data: bytes
    mime: str = "image/png"

    @property
    def ext(self) -> str:
        return {"image/jpeg": "jpg", "image/webp": "webp"}.get(self.mime, "png")


class ImageMaker(Protocol):
    async def make(self, brief: str, n: int) -> list[Picture]:
        """`n` pictures for one brief. Raises `ImagesError` with a plain reason."""
        ...


class ImagesStatus(BaseModel):
    """What the canvas shows about picture making. Never carries a key."""

    ready: bool
    # Where pictures are made: "fake", "vertex" or "gemini".
    provider: str
    model: str
    # Plain words when not ready ("Add your Google Cloud project id in Settings ...").
    message: str = ""


def fake() -> bool:
    return os.environ.get("POLLY_IMAGES_FAKE") == "1"


def images_settings() -> dict[str, str]:
    stored = settings_store._read().get("images", {})
    stored = stored if isinstance(stored, dict) else {}
    return {
        "model": os.environ.get("POLLY_IMAGES_MODEL") or stored.get("model") or DEFAULT_MODEL,
        "location": os.environ.get("POLLY_IMAGES_LOCATION")
        or stored.get("location")
        or DEFAULT_LOCATION,
        "size": os.environ.get("POLLY_IMAGES_SIZE") or stored.get("size") or DEFAULT_SIZE,
    }


def save_model(model: str) -> None:
    """Stores the image model name (the only image setting the tablet changes)."""
    value = settings_store._read()
    images = dict(value.get("images", {}) or {})
    if model.strip():
        images["model"] = model.strip()
    else:
        images.pop("model", None)
    value["images"] = images
    settings_store._write(value)


def status() -> ImagesStatus:
    model = images_settings()["model"]
    if fake():
        return ImagesStatus(ready=True, provider="fake", model="stand-in pictures")
    voice = settings_store.voice_settings()
    if voice.provider == "vertex":
        if not voice.project:
            return ImagesStatus(
                ready=False,
                provider="vertex",
                model=model,
                message="Pictures are not set up: add your Google Cloud project id in "
                "Settings, under Voice.",
            )
        if not voice.signedIn:
            return ImagesStatus(
                ready=False,
                provider="vertex",
                model=model,
                message="Pictures are not set up: sign in to Google Cloud on this Mac first "
                "(gcloud auth application-default login).",
            )
        return ImagesStatus(ready=True, provider="vertex", model=model)
    key, _ = settings_store.api_key()
    if not key or key == "fake":
        return ImagesStatus(
            ready=False,
            provider="gemini",
            model=model,
            message="Pictures are not set up: choose Google Cloud in Settings, under Voice, "
            "and add your project id, or add a Gemini API key there.",
        )
    return ImagesStatus(ready=True, provider="gemini", model=model)


def maker() -> ImageMaker:
    """The maker to use for the next job. Raises `ImagesError` when picture making is not set
    up, with the same words as `status().message`."""
    if fake():
        from .fake_images import FakeImages

        return FakeImages()
    now = status()
    if not now.ready:
        raise ImagesError(now.message)
    from .gemini_images import GeminiImages

    return GeminiImages.from_settings()
