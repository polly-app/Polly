"""The office's floors, as levels: 1 and up, with no top. Levels 26 and 27 are the HQ's two named
floors at its crown (the Amenity floor and the CEO office) and take no office desks, so the
office levels go 1 to 25 and then 28, 29 and on. A floor exists while someone sits on it; the
office draws a floor past the tower's own storeys in a free storey (the web's virtual floors).

Level 1 is always the first Open office. Single agents fill Open office floors, the lowest
first, and open the lowest free level when they are full. Each team takes the lowest free level
from 2 up. Pure."""

from collections.abc import Iterable, Iterator

DESKS_PER_FLOOR = 8
AMENITY_LEVEL = 26
CEO_LEVEL = 27
NAMED_LEVELS = frozenset({AMENITY_LEVEL, CEO_LEVEL})
# The first level a team may take: level 1 is always an Open office.
FIRST_TEAM_LEVEL = 2


def is_office_level(level: int) -> bool:
    return level >= 1 and level not in NAMED_LEVELS


def office_levels(start: int = 1) -> Iterator[int]:
    """Every office level from `start` up, without end."""
    level = max(start, 1)
    while True:
        if level not in NAMED_LEVELS:
            yield level
        level += 1


def lowest_free(used: Iterable[int], start: int = 1) -> int:
    """The lowest office level from `start` up that nobody uses."""
    taken = set(used)
    return next(level for level in office_levels(start) if level not in taken)
