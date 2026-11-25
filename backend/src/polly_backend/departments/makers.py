"""How an item of each kind is made from a brief, when the kit makes one itself (no resident
there to do it, or a Retry). A kind's `itemKind` (or the job's work kind) picks the maker; the
kit never names one. A poster without a composition is a picture; videos and clips are made by
the studio's residents from compositions (`studio.py`), so the kit has none to make here. Audio
pieces and games are no longer made; their entries only keep results saved before readable."""

from collections.abc import Awaitable, Callable

from . import engine, images
from .images import ImagesError, Picture
from .models import ItemKind

NOTHING_MADE = "Nothing was made for this yet. Press Redo to ask the studio again."


async def _picture(brief: str) -> Picture:
    return (await images.maker().make(brief, 1))[0]


async def _composed(_: str) -> Picture:
    raise ImagesError(NOTHING_MADE)


MAKERS: dict[ItemKind, Callable[[str], Awaitable[Picture]]] = {
    "poster": _picture,
    "video": _composed,
    "clip": _composed,
    "audio": _composed,
    "game": _composed,
    # Never called: the service starts a design file itself (`design/kit.py`).
    "design": _composed,
}


async def make(kind: ItemKind, brief: str) -> Picture:
    return await MAKERS[kind](brief)


def ready_message(kind: ItemKind) -> str:
    """Plain words when items of this kind cannot be made now, else ""."""
    if kind == "design":
        # Designs are built from operations; pictures of them need Chrome, which is checked
        # when one is asked for.
        return ""
    if kind == "poster":
        pictures = images.status()
        # A poster is a picture, or a composition rendered by the engine.
        if pictures.ready or engine.status()["ready"]:
            return ""
        return pictures.message
    return engine.status()["message"]
