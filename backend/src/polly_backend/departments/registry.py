"""Every department kind, by id. Adding a kind is one file in `kinds/` and one line here."""

from .kinds.design_studio import DESIGN_STUDIO
from .models import DepartmentKind

KINDS: list[DepartmentKind] = [DESIGN_STUDIO]


def kinds() -> list[DepartmentKind]:
    return list(KINDS)


def find(kind_id: str) -> DepartmentKind | None:
    return next((k for k in KINDS if k.id == kind_id), None)
