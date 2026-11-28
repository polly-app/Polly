"""The share links this office made, in `sharing/links.json` beside the data, readable only by
the user (each holds the key that changes or turns off its link)."""

import json
import os
import tempfile
from pathlib import Path

from .models import ShareLink


class LinkStore:
    def __init__(self, root: Path) -> None:
        self.path = Path(root) / "sharing" / "links.json"
        self.links: dict[str, ShareLink] = {}
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        for agent_id, value in (raw.items() if isinstance(raw, dict) else []):
            try:
                self.links[agent_id] = ShareLink.model_validate(value)
            except ValueError:
                continue

    def get(self, agent_id: str) -> ShareLink | None:
        return self.links.get(agent_id)

    def put(self, link: ShareLink) -> None:
        self.links[link.agent_id] = link
        self._save()

    def drop(self, agent_id: str) -> ShareLink | None:
        link = self.links.pop(agent_id, None)
        if link is not None:
            self._save()
        return link

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".links", suffix=".tmp")
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({k: v.wire() for k, v in self.links.items()}, f, indent=2)
            os.replace(tmp, self.path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
