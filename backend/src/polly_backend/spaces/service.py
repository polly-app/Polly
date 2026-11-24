"""Reading and changing spaces, what the user saved in them, and what the space screens show.

Every change publishes an event on the agents' hub, so the tablet and the screens follow at once:
`space.updated` (the new meta), `space.state`, `space.removed` and `space.screens`."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from typing import Any

from .extract import clip, read_facts
from .models import (
    EDITS_LIMIT,
    HISTORY_KEPT,
    HTML_LIMIT,
    NOTE_LIMIT,
    STATE_LIMIT,
    TITLE_LIMIT,
    Edit,
    Space,
    SpaceChange,
    SpaceKind,
    SpaceMeta,
)
from .store import SpaceStore, safe_id

# `hq:L3-S1`, `dept-2a9c:L1-S1`: the building, then the screen's id on its floor.
_SCREEN_KEY = re.compile(r"^[A-Za-z0-9_-]{1,80}:L\d{1,2}-S\d$")


class SpaceError(Exception):
    """A refused change, in words the user or agent can act on."""


class SpaceService:
    def __init__(self, store: SpaceStore, publish: Callable[[dict], None]) -> None:
        self.store = store
        self.publish = publish

    # --- Reading -------------------------------------------------------------------------------

    def list(self) -> list[SpaceMeta]:
        metas = [m for m in (self.store.meta(i) for i in self.store.ids()) if m is not None]
        return sorted(metas, key=lambda m: m.updated_at, reverse=True)

    def meta(self, space_id: str) -> SpaceMeta | None:
        return self.store.meta(space_id)

    def get(self, space_id: str) -> Space | None:
        meta = self.store.meta(space_id)
        if meta is None:
            return None
        return Space(
            **meta.model_dump(), html=self.store.html(space_id), state=self.store.state(space_id)
        )

    # --- Writing -------------------------------------------------------------------------------

    def write(
        self,
        space_id: str,
        kind: SpaceKind,
        html: str,
        *,
        by: str,
        title: str | None = None,
        note: str = "",
    ) -> SpaceMeta:
        """Replaces the page (or makes the space). Raises `SpaceError` for a page it cannot keep."""
        if not safe_id(space_id):
            raise SpaceError("That is not a space Polly can keep.")
        if not isinstance(html, str) or not html.strip():
            raise SpaceError("The page is empty. Write the HTML of its body.")
        if len(html) > HTML_LIMIT:
            raise SpaceError(
                f"The page is {len(html):,} characters; a space holds at most {HTML_LIMIT:,}. "
                "Make it shorter (fewer rows, less inline data)."
            )
        old = self.store.meta(space_id)
        facts = read_facts(html)
        name = clip(title, TITLE_LIMIT) if title and title.strip() else ""
        version = (old.version if old else 0) + 1
        change = SpaceChange(version=version, by=by, note=clip(note or "", NOTE_LIMIT))
        meta = SpaceMeta(
            id=space_id,
            kind=old.kind if old else kind,
            owner_id=space_id,
            title=name or facts.title or (old.title if old else "") or "Space",
            summary=facts.summary,
            highlights=facts.highlights,
            version=version,
            created_at=old.created_at if old else change.at,
            updated_at=change.at,
            updated_by=by,
            size=len(html),
            history=[change, *(old.history if old else [])][:HISTORY_KEPT],
        )
        self.store.save(meta, html)
        self.publish({"type": "space.updated", "space": meta.wire()})
        return meta

    def edit(
        self,
        space_id: str,
        edits: list[Edit],
        *,
        by: str,
        title: str | None = None,
        note: str = "",
    ) -> SpaceMeta:
        """Applies exact find-and-replace edits in order. Each find must match exactly once in
        the page as the edits before it left it; otherwise nothing changes."""
        old = self.store.meta(space_id)
        if old is None:
            raise SpaceError("There is no space yet. Make it with space_write first.")
        if not edits:
            raise SpaceError("No edits given.")
        if len(edits) > EDITS_LIMIT:
            raise SpaceError(
                f"{len(edits)} edits in one call; at most {EDITS_LIMIT}. Split them, or rewrite "
                "the page with space_write."
            )
        html = before = self.store.html(space_id)
        for n, e in enumerate(edits, start=1):
            found = html.count(e.find)
            if found == 0:
                raise SpaceError(
                    f"Edit {n}: the text to find is not in the space. Read it again with "
                    "space_read and copy the text exactly. Nothing was changed."
                )
            if found > 1:
                raise SpaceError(
                    f"Edit {n}: the text to find is in the space {found} times. Add more of the "
                    "text around it so it matches once. Nothing was changed."
                )
            html = html.replace(e.find, e.replace, 1)
        # The title stays unless one is given or the page's own heading changed.
        heading = read_facts(html).title
        keep = old.title if heading == read_facts(before).title or not heading else heading
        return self.write(space_id, old.kind, html, by=by, title=title or keep, note=note)

    def set_state(self, space_id: str, state: dict[str, Any]) -> None:
        if self.store.meta(space_id) is None:
            raise SpaceError("There is no such space.")
        if not isinstance(state, dict):
            raise SpaceError("The saved state must be an object.")
        try:
            size = len(json.dumps(state, ensure_ascii=False))
        except (TypeError, ValueError) as e:
            raise SpaceError("The saved state is not plain data.") from e
        if size > STATE_LIMIT:
            raise SpaceError(f"The saved state is {size:,} characters; at most {STATE_LIMIT:,}.")
        self.store.save_state(space_id, state)
        self.publish({"type": "space.state", "id": space_id})

    def remove(self, space_id: str) -> bool:
        if self.store.meta(space_id) is None:
            return False
        self.store.remove(space_id)
        screens = self.store.screens()
        kept = {k: v for k, v in screens.items() if v != space_id}
        if kept != screens:
            self.store.save_screens(kept)
            self.publish({"type": "space.screens", "screens": kept})
        self.publish({"type": "space.removed", "id": space_id})
        return True

    def prune(self, keep: Callable[[SpaceMeta], bool]) -> list[str]:
        """Removes the spaces whose owner is gone (`keep` says False). Returns their ids."""
        gone = [m.id for m in self.list() if not keep(m)]
        for space_id in gone:
            self.remove(space_id)
        return gone

    # --- The space screens ---------------------------------------------------------------------

    def screens(self) -> dict[str, str]:
        return self.store.screens()

    def choose(self, key: str, space_id: str | None) -> dict[str, str]:
        """Sets what a screen shows: a space, "" for nothing, or None for automatic."""
        if not _SCREEN_KEY.match(key):
            raise SpaceError("That is not a space screen.")
        if space_id and self.store.meta(space_id) is None:
            raise SpaceError("There is no such space.")
        screens = self.store.screens()
        if space_id is None:
            screens.pop(key, None)
        else:
            screens[key] = space_id
        self.store.save_screens(screens)
        self.publish({"type": "space.screens", "screens": screens})
        return screens
