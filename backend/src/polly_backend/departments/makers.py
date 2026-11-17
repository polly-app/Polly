"""How an item of each kind is made from a brief, when the kit makes one itself (no resident
there to do it, or a Retry). A kind's `itemKind` picks the maker; the kit never names one."""

from collections.abc import Awaitable, Callable

from . import images
from .images import ImagesError, Picture
from .models import ItemKind


async def _image(brief: str) -> Picture:
    return (await images.maker().make(brief, 1))[0]


async def _video(_: str) -> Picture:
    raise ImagesError("A video is made from its composition. Ask the studio to make it again.")


MAKERS: dict[ItemKind, Callable[[str], Awaitable[Picture]]] = {"image": _image, "video": _video}


async def make(kind: ItemKind, brief: str) -> Picture:
    return await MAKERS[kind](brief)


def ready_message(kind: ItemKind) -> str:
    """Plain words when items of this kind cannot be made now, else ""."""
    if kind == "image":
        now = images.status()
        return "" if now.ready else now.message
    return ""
