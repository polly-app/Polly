"""The one tool registry. Each milestone that gives the companion tools adds a `tools_*.py` module
next to this file with `TOOLS: list[ToolSpec]`; this file is never edited again.

`live.py` (the talk layer, `target == "live"`) and `mcp_server.py` (the hidden brain,
`target == "brain"`) only read it."""

import importlib
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal

# The modules later milestones may add. A listed module that does not exist is skipped; any other
# import error (a typo, a missing package inside it) is raised, so a broken tool never hides.
MODULES = (
    "tools_look",
    "tools_guide",
    "tools_explain",
    "tools_act",
    "tools_brain",
    "tools_office",
)


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    # JSON schema of the arguments.
    schema: dict[str, Any]
    # `async def handler(args: dict) -> Any` (its extra arguments are the owning milestone's).
    handler: Callable[..., Any]
    target: Literal["live", "brain"]


def load(modules: tuple[str, ...] = MODULES, package: str = __package__ or "") -> list[ToolSpec]:
    found: list[ToolSpec] = []
    names: set[str] = set()
    for module in modules:
        full = f"{package}.{module}"
        try:
            mod = importlib.import_module(full)
        except ModuleNotFoundError as e:
            if e.name == full:
                continue
            raise
        for spec in mod.TOOLS:
            if not isinstance(spec, ToolSpec):
                raise TypeError(f"{full}.TOOLS holds {spec!r}, not a ToolSpec")
            if spec.name in names:
                raise ValueError(f"two companion tools are called {spec.name!r}")
            names.add(spec.name)
            found.append(spec)
    return found


def tools(target: Literal["live", "brain"] | None = None) -> list[ToolSpec]:
    return [t for t in load() if target is None or t.target == target]
