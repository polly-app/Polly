"""Teams on disk, so a team, its chat and its routine outlive a restart.

    teams.json   {"version": 1, "proposals": [...], "teams": [...], "posts": [...]}

in Polly's data folder, written through a temp file and a rename."""

import json
import logging
import os
import tempfile
from pathlib import Path

from .models import Post, Proposal, Team

log = logging.getLogger("polly.teams")

VERSION = 1


class TeamStore:
    def __init__(self, root: Path | None) -> None:
        self.path = root / "teams.json" if root is not None else None
        # The files the user attached in each team's chat, a folder per team.
        self.files_root = root / "team-files" if root is not None else None

    def load(self) -> tuple[list[Proposal], list[Team], list[Post]]:
        if self.path is None:
            return [], [], []
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return [], [], []
        except (OSError, ValueError):
            log.exception("could not read %s", self.path)
            return [], [], []

        def each(key: str, model):
            out = []
            for item in raw.get(key, []) if isinstance(raw, dict) else []:
                try:
                    out.append(model.model_validate(item))
                except ValueError:
                    continue  # One bad entry does not lose the rest.
            return out

        return each("proposals", Proposal), each("teams", Team), each("posts", Post)

    def save(self, proposals: list[Proposal], teams: list[Team], posts: list[Post]) -> None:
        if self.path is None:
            return
        data = {
            "version": VERSION,
            "proposals": [p.model_dump(mode="json") for p in proposals],
            "teams": [t.model_dump(mode="json") for t in teams],
            "posts": [p.model_dump(mode="json") for p in posts],
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=self.path.name, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f)
            os.replace(tmp, self.path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
