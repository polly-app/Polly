"""Who may use which app, and at what level.

    grants.json   {"version": 1, "grants": [...]}   in Polly's data folder, written atomically

A grant names an agent or a team, an app and a level (`read` or `write`; write includes
read). There is at most one grant per subject and app. Looking one up: the agent's own grant
decides; only an agent with no grant of its own for the app falls back to its team's.

"Allow once" answers are not grants. They are kept in memory for the Access screen and never
written to disk, so none survives a restart.
"""

import json
import logging
import os
import tempfile
from collections.abc import Callable
from pathlib import Path

from .classify import covers
from .models import ActionClass, Grant, Level, OnceUse, Scope, Subject, now

log = logging.getLogger("polly.apps")

# How many "once" answers the Access screen remembers.
ONCE_LIMIT = 40


def _write_json(path: Path, data: object) -> None:
    """Through a temp file and a rename, so a crash never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class GrantStore:
    def __init__(self, root: Path) -> None:
        self.path = root / "grants.json"
        self.grants: list[Grant] = []
        self.once: list[OnceUse] = []
        # The exact call each waiting "once" is for (a digest of app, action and arguments).
        self._once_keys: dict[str, str] = {}
        self._load()

    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        for item in raw.get("grants", []) if isinstance(raw, dict) else []:
            try:
                self.grants.append(Grant.model_validate(item))
            except ValueError:
                continue  # One bad entry does not lose the rest.

    def _save(self) -> None:
        try:
            _write_json(self.path, {"version": 1, "grants": [g.model_dump() for g in self.grants]})
        except OSError:
            log.exception("could not save the grants")

    # --- Reading -------------------------------------------------------------------------------

    def find(self, subject: Subject, app: str) -> Grant | None:
        return next((g for g in self.grants if g.subject == subject and g.app == app), None)

    def grant_for(self, agent_id: str, team_id: str | None, app: str) -> Grant | None:
        """The grant that decides for this agent and app: its own, else its team's."""
        own = self.find(Subject(kind="agent", id=agent_id), app)
        if own is not None or team_id is None:
            return own
        return self.find(Subject(kind="team", id=team_id), app)

    def level_for(self, agent_id: str, team_id: str | None, app: str) -> Level | None:
        grant = self.grant_for(agent_id, team_id, app)
        return grant.level if grant else None

    def allows(self, agent_id: str, team_id: str | None, app: str, action_class: ActionClass) -> Grant | None:
        """The grant that lets this agent do an action of this class, or None. Always None for
        `ask`: no grant covers an always-ask action."""
        grant = self.grant_for(agent_id, team_id, app)
        return grant if grant and covers(grant.level, action_class) else None

    # --- Changing ------------------------------------------------------------------------------

    def add(self, subject: Subject, app: str, level: Level, scope: Scope = "always") -> Grant:
        """Saves a grant, replacing the subject's earlier grant for the app."""
        grant = Grant(subject=subject, app=app, level=level, scope=scope)
        self.grants = [g for g in self.grants if not (g.subject == subject and g.app == app)]
        self.grants.append(grant)
        self._save()
        return grant

    def remove(self, grant_id: str) -> Grant | None:
        grant = next((g for g in self.grants if g.id == grant_id), None)
        if grant is not None:
            self.grants.remove(grant)
            self._save()
        return grant

    def _drop(self, gone: Callable[[Grant], bool]) -> list[Grant]:
        dropped = [g for g in self.grants if gone(g)]
        if dropped:
            self.grants = [g for g in self.grants if not gone(g)]
            self._save()
        return dropped

    def drop_app(self, app: str) -> list[Grant]:
        """Removes every grant for an app (it was unlinked). Returns what was removed."""
        self.once = [o for o in self.once if o.app != app]
        return self._drop(lambda g: g.app == app)

    def prune(self, exists: Callable[[Subject], bool]) -> list[Grant]:
        """Removes grants whose agent or team is gone. Returns what was removed."""
        return self._drop(lambda g: not exists(g.subject))

    # --- "Allow once" --------------------------------------------------------------------------

    def note_once(self, agent_id: str, app: str, action: str, summary: str, *, used: bool, key: str = "") -> OnceUse:
        """Records an "allow once" answer. `used=False` keeps it for the agent's next call with
        the same `key` (the answer came after the agent stopped waiting)."""
        entry = OnceUse(agentId=agent_id, app=app, action=action, summary=summary, usedAt=now() if used else None)
        self._once_keys[entry.id] = key
        self.once.append(entry)
        for old in self.once[:-ONCE_LIMIT]:
            self._once_keys.pop(old.id, None)
        self.once = self.once[-ONCE_LIMIT:]
        return entry

    def take_once(self, agent_id: str, key: str) -> OnceUse | None:
        """Uses up a waiting "allow once" for exactly this call, if there is one."""
        for entry in self.once:
            if entry.usedAt is None and entry.agentId == agent_id and self._once_keys.get(entry.id) == key:
                entry.usedAt = now()
                return entry
        return None

    def remove_once(self, once_id: str) -> OnceUse | None:
        entry = next((o for o in self.once if o.id == once_id), None)
        if entry is not None:
            self.once.remove(entry)
            self._once_keys.pop(once_id, None)
        return entry
