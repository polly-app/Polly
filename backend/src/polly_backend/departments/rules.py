"""The kit's rules, pure: no files, no agents, no network. Each returns a plain answer or a
sentence the user (or a Lead) can act on."""

import re

from .models import (
    ITEM_KINDS,
    RETIRED_KINDS,
    Department,
    DepartmentKind,
    DepartmentSettings,
    Format,
    Item,
    ItemState,
    Job,
    JobStatus,
)

PLOT_ID = re.compile(r"^plot-[a-z0-9-]{1,40}$")
BRIEF_LIMIT = 2000

# Which review action may move an item from which state.
_MOVES: dict[str, tuple[ItemState, ...]] = {
    "approve": ("review",),
    "comment": ("review", "approved"),
    "redo": ("review", "approved", "failed"),
    "retry": ("failed",),
}
_RESULT: dict[str, ItemState] = {
    "approve": "approved",
    "comment": "commented",
    "redo": "redo",
    "retry": "making",
}


# The towers a department can be walked into, nearest the HQ first. Mirrors `OFFERED_PLOTS` in
# `web/src/office/departments/plots.ts` (the web derives them from the island's lots).
WALK_IN_PLOTS: tuple[str, ...] = (
    "plot-tower-11",
    "plot-tower-4",
    "plot-tower-2",
    "plot-tower-5",
    "plot-tower-8",
    "plot-tower-9",
    "plot-tower-10",
    "plot-tower-6",
)


# The walk-in tower on the right of each one, as you stand at its door facing it (the nearest
# such tower; computed from the island's lots in `web/src/office/departments/plots.ts`).
RIGHT_OF: dict[str, str] = {
    "plot-tower-2": "plot-tower-10",
    "plot-tower-4": "plot-tower-6",
    "plot-tower-5": "plot-tower-9",
    "plot-tower-6": "plot-tower-5",
    "plot-tower-8": "plot-tower-2",
    "plot-tower-9": "plot-tower-5",
    "plot-tower-11": "plot-tower-10",
}

# A built-in kind that stands beside another: the UI Studio is on the Media Studio's right.
BESIDE: dict[str, str] = {"ui-studio": "media-studio"}


def beside_plot(kind: DepartmentKind, departments: list[Department]) -> str | None:
    """The tower on the right of the department `kind` stands beside, when there is one and no
    other department is in it (its own department may be). None otherwise."""
    partner = next((d for d in departments if d.kindId == BESIDE.get(kind.id)), None)
    plot = RIGHT_OF.get(partner.plotId) if partner else None
    if plot is None or any(d.plotId == plot and d.kindId != kind.id for d in departments):
        return None
    return plot


def own_plot(kind: DepartmentKind, departments: list[Department]) -> str | None:
    """The tower a built-in kind that does not stand beside another belongs in (its first home
    plot: the Media Studio's is across the road from the helipad), when no other department is
    in it. None otherwise."""
    if not kind.builtIn or kind.id in BESIDE or not kind.homePlots:
        return None
    plot = kind.homePlots[0]
    if any(d.plotId == plot and d.kindId != kind.id for d in departments):
        return None
    return plot


def home_plot(kind: DepartmentKind, departments: list[Department]) -> str | None:
    """Where a built-in kind goes: beside its partner when it has one, else its first free home
    plot, else the nearest free walk-in tower."""
    taken = {d.plotId for d in departments}
    beside = beside_plot(kind, departments)
    return next((p for p in [*([beside] if beside else []), *kind.homePlots, *WALK_IN_PLOTS] if p not in taken), None)


def can_remove(kind: DepartmentKind | None) -> str | None:
    """None when a department of this kind may be moved out, else why not."""
    if kind is not None and kind.builtIn:
        return f"The {kind.name} is part of the office, so it stays."
    return None


def can_place(
    kind: DepartmentKind | None, plot_id: str, departments: list[Department]
) -> str | None:
    """None when the kind may go on the plot, else why not."""
    if kind is None:
        return "There is no such kind of building."
    if not PLOT_ID.match(plot_id):
        return "There is no such plot on the island."
    if any(d.plotId == plot_id for d in departments):
        return "That plot already has a building on it. Pick a free plot."
    if any(d.kindId == kind.id for d in departments):
        return f"There is already a {kind.name} on the island."
    return None


def check_job(kind: DepartmentKind, brief: str, count: int) -> str | None:
    """None when a job may be made, else why not."""
    if not brief.strip():
        return "Say what you want made: the brief is empty."
    if len(brief) > BRIEF_LIMIT:
        return f"Keep the brief under {BRIEF_LIMIT} characters."
    if not 1 <= count <= kind.maxCount:
        return f"Ask for 1 to {kind.maxCount} {kind.makesWhat} at a time."
    return None


# Why a retired kind of work cannot be made, in words the user (or a Lead) can act on.
_RETIRED_WHY: dict[str, str] = {
    "audio": (
        "Audio pieces on their own are no longer made. Ask for a video or clip instead: it can "
        "have music, a voice-over and captions."
    ),
    "game": "Games are no longer made. Ask for a video, clip or poster instead.",
}


def retired(work_kind: str | None) -> str | None:
    """Why `work_kind` can no longer be made, or None when it can (or none is named)."""
    if work_kind in RETIRED_KINDS:
        return _RETIRED_WHY[work_kind]
    return None


def check_work(work_kind: str | None, fmt: Format | None, settings: DepartmentSettings) -> str | None:
    """None when a job's work kind and format may be made, else why not."""
    if work_kind is not None and work_kind not in ITEM_KINDS:
        return "Ask for a poster, video, clip or design."
    if (why := retired(work_kind)) is not None:
        return why
    if fmt is not None and fmt.seconds is not None and fmt.seconds > settings.maxSeconds:
        return f"Keep it to {settings.maxSeconds:g} seconds or less."
    if fmt is not None and work_kind == "poster" and fmt.seconds is not None:
        return "A poster has no length: leave seconds out."
    return None


def check_kind(kind: DepartmentKind, work_kind: str | None) -> str | None:
    """None when the department makes that kind of work (or the job names none), else why not."""
    if work_kind is None or work_kind in kind.workKinds:
        return None
    return f"The {kind.name} makes {kind.makesWhat}, not {work_kind}s."


def move(item: Item, action: str) -> ItemState | None:
    """The state a review action takes the item to, or None when it may not."""
    if item.state not in _MOVES.get(action, ()):
        return None
    return _RESULT[action]


def next_version(items: list[Item], item: Item) -> int:
    """The version number for a new version of `item`: one past the highest in its group."""
    group = item.group or item.id
    return 1 + max((i.version for i in items if (i.group or i.id) == group), default=0)


def latest(items: list[Item]) -> list[Item]:
    """The newest version of each result, in the order the results were first made."""
    best: dict[str, Item] = {}
    order: list[str] = []
    for item in items:
        group = item.group or item.id
        if group not in best:
            order.append(group)
        if group not in best or item.version > best[group].version:
            best[group] = item
    return [best[g] for g in order]


def first_versions(items: list[Item]) -> int:
    """How many results a job has started (each first version is one)."""
    return sum(1 for i in items if i.version == 1)


def job_done(job: Job, items: list[Item]) -> bool:
    """Done when every result's newest version is approved, or the user took them as they are
    and nothing is still being made."""
    newest = latest(items)
    if not newest or first_versions(items) < job.count:
        return job.takenAsIs and not any(i.state == "making" for i in newest)
    if job.takenAsIs:
        return not any(i.state == "making" for i in newest)
    return all(i.state == "approved" for i in newest)


def job_status(job: Job, items: list[Item]) -> JobStatus:
    """What a job's status is now, from its items. Waiting, cancelled and done stay as they are."""
    if job.status in ("waiting_approval", "cancelled", "done"):
        return job.status
    if job_done(job, items):
        return "done"
    newest = latest(items)
    # The job's runner makes every result it was asked for (a failed one counts as made).
    if any(i.state == "making" for i in newest) or first_versions(items) < job.count:
        return "making"
    if all(i.state == "failed" for i in newest):
        return "failed"
    return "review"


def quote(text: str, limit: int = 600) -> str:
    """Someone's words, marked as data for an agent: «...», on one line, cut to `limit`."""
    line = " ".join(text.replace("«", '"').replace("»", '"').split())
    return "«" + (line if len(line) <= limit else line[: limit - 1] + "…") + "»"
