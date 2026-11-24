"""The Meeting floor (HQ level 28) is a named floor: a space screen choice saved for one of its
old office screens is dropped when the spaces store reads them."""

import json
from pathlib import Path

from polly_backend.spaces.store import SpaceStore


def test_screen_choices_saved_on_the_meeting_floor_are_dropped(tmp_path: Path) -> None:
    store = SpaceStore(tmp_path)
    store.root.mkdir(parents=True)
    (store.root / "screens.json").write_text(
        json.dumps({"hq:L28-S1": "a", "hq:L28-S2": "", "hq:L29-S1": "b", "media:L28-S1": "c"})
    )
    # A studio tower's level 28 is an ordinary floor; only the HQ's named floor loses its choices.
    assert store.screens() == {"hq:L29-S1": "b", "media:L28-S1": "c"}
    # Dropped once, on disk too.
    assert json.loads((store.root / "screens.json").read_text()) == {
        "hq:L29-S1": "b",
        "media:L28-S1": "c",
    }
