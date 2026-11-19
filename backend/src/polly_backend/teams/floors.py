"""Which office level a new team gets. Levels 1 and 2 are the general floors; teams use 3 to 25 and
never share one."""

from collections.abc import Iterable

FIRST_TEAM_LEVEL = 3
LAST_TEAM_LEVEL = 25


def pick_floor(used: Iterable[int]) -> int | None:
    """The lowest free team level, or None when every level has a team."""
    taken = set(used)
    for level in range(FIRST_TEAM_LEVEL, LAST_TEAM_LEVEL + 1):
        if level not in taken:
            return level
    return None
