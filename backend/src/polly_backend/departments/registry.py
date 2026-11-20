"""Every department kind, by id. Adding a kind is one file in `kinds/` and one line here."""

from .kinds.media_studio import MEDIA_STUDIO
from .kinds.ui_studio import UI_STUDIO
from .models import DepartmentKind

KINDS: list[DepartmentKind] = [MEDIA_STUDIO, UI_STUDIO]
# Old kind ids, read as their new ones.
ALIASES: dict[str, str] = {"design-studio": "media-studio"}


def kinds() -> list[DepartmentKind]:
    return list(KINDS)


def find(kind_id: str) -> DepartmentKind | None:
    kind_id = ALIASES.get(kind_id, kind_id)
    return next((k for k in KINDS if k.id == kind_id), None)
