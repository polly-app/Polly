"""What one agent tool is: its name, who gets it, its description and argument schema, and the
function that runs it. The tool table itself is in `tools.py` (and `design/tools.py`)."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .service import DepartmentService


def _schema(required: list[str], **props: dict) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


Run = Callable[["DepartmentService", str, dict], Awaitable[Any]]


@dataclass(frozen=True)
class Tool:
    name: str
    # "lead" (team Leads), "resident" (a department's residents, when their kind lists it),
    # "studio" (every resident, whatever its kind lists) or "staff" (any agent, while a studio that
    # makes designs is on the island).
    who: str
    description: str
    schema: dict
    run: Run
    # Whether it can run on this Mac now (a program it needs is there).
    available: Callable[[], bool] = field(default=lambda: True)
