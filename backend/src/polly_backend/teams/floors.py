"""Which office level a new team gets: the lowest level from 2 up that no team and no Open office
uses. There is no top (see `polly_backend/floors.py`)."""

from collections.abc import Iterable

from ..floors import FIRST_TEAM_LEVEL, lowest_free

__all__ = ["FIRST_TEAM_LEVEL", "pick_floor"]


def pick_floor(used: Iterable[int]) -> int:
    """The lowest free team level."""
    return lowest_free(used, FIRST_TEAM_LEVEL)
