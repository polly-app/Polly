"""Skill records. Field names are camelCase on the wire, like the agent records.

A skill is a folder in the Agent Skills format (agentskills.io): a `SKILL.md` with `name` and
`description` in its frontmatter and the how-to below it, and any files it refers to beside it.
What only Polly needs (who made it, who has it, how often it was read) is kept apart from the
folder, so the folder stays a plain skill that works anywhere."""

import re
import time
import uuid
from typing import Literal

from pydantic import Field

from ..agents.models import Wire

# Limits from the Agent Skills format, and Polly's own for the how-to.
NAME_LIMIT = 64
DESCRIPTION_LIMIT = 1024
BODY_LIMIT = 40_000
WHY_LIMIT = 600

_NAME = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


def slug_of(text: str) -> str:
    """A skill name in the format's form: lowercase words joined by hyphens, at most 64 chars."""
    words = re.findall(r"[a-z0-9]+", text.lower())
    slug = ""
    for w in words:
        nxt = f"{slug}-{w}" if slug else w
        if len(nxt) > NAME_LIMIT:
            break
        slug = nxt
    return slug or (words[0][:NAME_LIMIT] if words else "")


def valid_name(name: str) -> bool:
    return 0 < len(name) <= NAME_LIMIT and bool(_NAME.match(name))


def new_draft_id() -> str:
    return f"sd-{uuid.uuid4().hex[:8]}"


class SkillState(Wire):
    """Polly's own record of a skill, beside its folder."""

    # "user", or the id of the agent that wrote it.
    by: str = "user"
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)
    # Who changed it last: "user" or an agent id.
    changed_by: str = "user"
    # Every agent has it, or only `agents`.
    everyone: bool = True
    agents: list[str] = Field(default_factory=list)
    uses: int = 0
    last_used: float = 0.0
    # Where it came from when imported (a folder path), "" when made in Polly.
    source: str = ""


class SkillInfo(Wire):
    name: str
    description: str
    by: str
    created_at: float
    updated_at: float
    changed_by: str
    everyone: bool
    agents: list[str]
    uses: int
    last_used: float
    source: str
    # Files beside SKILL.md (scripts, references, templates).
    files: int = 0
    # Earlier versions kept, for Undo.
    versions: int = 0


class SkillDetail(SkillInfo):
    body: str
    # The folder on disk, and its files relative to it.
    path: str
    file_list: list[str] = Field(default_factory=list)


class NewSkill(Wire):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1, max_length=DESCRIPTION_LIMIT)
    body: str = Field(default="", max_length=BODY_LIMIT)
    everyone: bool = True
    agents: list[str] = Field(default_factory=list)


class ChangeSkill(Wire):
    # A new name renames the skill (and its folder).
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, min_length=1, max_length=DESCRIPTION_LIMIT)
    body: str | None = Field(default=None, max_length=BODY_LIMIT)
    everyone: bool | None = None
    agents: list[str] | None = None


class ImportSkill(Wire):
    # A folder with a SKILL.md in it.
    path: str = Field(min_length=1, max_length=4096)
    everyone: bool = True
    agents: list[str] = Field(default_factory=list)


class Importable(Wire):
    """A skill found in another tool's skills folder, offered for import."""

    path: str
    name: str
    description: str
    # The tool whose folder it is in ("Claude Code").
    where: str
    # A skill of that name is already in Polly.
    taken: bool = False


DraftKind = Literal["new", "change", "update"]
DraftStatus = Literal["waiting", "saved", "declined", "undone"]


class Draft(Wire):
    """A skill an agent wrote: a new one or a change to someone else's waits for the user
    (`waiting`); a change to one of its own is saved at once (`update`) and can be undone."""

    id: str = Field(default_factory=new_draft_id)
    agent_id: str
    kind: DraftKind
    name: str
    description: str
    body: str
    why: str = ""
    status: DraftStatus = "waiting"
    created_at: float = Field(default_factory=time.time)
    decided_at: float = 0.0
    # The chat card it shows as.
    activity_id: str = ""
    # For a saved change: the version it replaced (a file under the history folder), for Undo.
    replaced: str = ""
    # When it was saved, to tell whether it is still the skill's latest change.
    saved_at: float = 0.0
    # The name it was saved under (the user may rename it on the card).
    saved_name: str = ""


class DraftEdit(Wire):
    """What the user changed on the card before saving."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, min_length=1, max_length=DESCRIPTION_LIMIT)
    body: str | None = Field(default=None, max_length=BODY_LIMIT)
