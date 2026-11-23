"""What Polly remembers about each agent's computer, in `computers.json` in the data folder.

The file is a cache, not the truth: the sandbox itself carries the labels that say whose it is,
so a lost file only costs one lookup by label. It is written through a temp file and a rename,
like `agents.json`."""

import time
import uuid
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from ..agents.store import _read_json, _write_json

ComputerState = Literal["none", "starting", "running", "stopped", "error"]
Control = Literal["agent", "user"]
ActionStatus = Literal["running", "done", "failed", "waiting"]

ACTIONS_KEPT = 30


class Action(BaseModel):
    """One line of the "last actions" list: something the agent did on its computer, or a
    change of who is in control."""

    id: str = Field(default_factory=lambda: f"act-{uuid.uuid4().hex[:8]}")
    ts: float = Field(default_factory=time.time)
    by: Literal["agent", "user"] = "agent"
    tool: str
    text: str
    status: ActionStatus = "running"
    # Where on the screen it happened (screen pixels), for the agent's cursor in the live view.
    x: int | None = None
    y: int | None = None


class Page(BaseModel):
    """The page open in the computer's browser, for the address bar over the live view."""

    url: str = ""
    title: str = ""
    canGoBack: bool = True


class ComputerRecord(BaseModel):
    agentId: str
    sandboxId: str | None = None
    state: ComputerState = "none"
    control: Control = "agent"
    lastActions: list[Action] = Field(default_factory=list)
    lastError: str = ""
    page: Page | None = None
    # The sandbox was made with secrets mounted, so new keys work without a restart.
    secretsReady: bool = False
    # The keys mounted now (a signature of the mapping), so they are mounted again only on change.
    mounted: str = ""


class ComputerStore:
    def __init__(self, root: Path) -> None:
        self.path = root / "computers.json"

    def load(self) -> tuple[str, dict[str, ComputerRecord]]:
        """This install's id and its records. Nothing is mid-flight when the file is read back:
        control is the agent's, a start that was cut short reads as stopped."""
        raw = _read_json(self.path)
        raw = raw if isinstance(raw, dict) else {}
        home = raw.get("home") if isinstance(raw.get("home"), str) else ""
        records: dict[str, ComputerRecord] = {}
        for item in raw.get("computers", []) if isinstance(raw.get("computers"), list) else []:
            try:
                record = ComputerRecord.model_validate(item)
            except ValueError:
                continue
            record.control = "agent"
            if record.state == "starting":
                record.state = "stopped" if record.sandboxId else "none"
            for action in record.lastActions:
                if action.status == "running":
                    action.status = "failed"
            records[record.agentId] = record
        return home or f"home-{uuid.uuid4().hex[:10]}", records

    def save(self, home: str, records: dict[str, ComputerRecord]) -> None:
        rows = [r.model_dump() for r in records.values()]
        _write_json(self.path, {"version": 1, "home": home, "computers": rows})
