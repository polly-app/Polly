"""Reading and changing spaces, what the user saved in them, and what the space screens show.

Every change publishes an event on the agents' hub, so the tablet and the screens follow at once:
`space.updated` (the new meta), `space.state`, `space.removed` and `space.screens`."""

from __future__ import annotations

import json
import re
import secrets
from collections.abc import Callable
from typing import Any

from .extract import clip, read_facts
from .models import (
    EDITS_LIMIT,
    HISTORY_KEPT,
    HTML_LIMIT,
    NOTE_LIMIT,
    SPACES_PER_OWNER,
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


def _with_main(metas: list[SpaceMeta]) -> list[SpaceMeta]:
    """Exactly one main space per owner. Records from before an owner could keep several have no
    mark, and a crash between two saves could leave two: then the oldest marked one is main, else
    the owner's oldest space."""
    owners: dict[str, list[SpaceMeta]] = {}
    for m in metas:
        owners.setdefault(m.owner_id, []).append(m)
    for owned in owners.values():
        marked = [m for m in owned if m.main]
        if len(marked) == 1:
            continue
        keep = min(marked or owned, key=lambda m: (m.created_at, m.id))
        for m in owned:
            m.main = m is keep
    return metas


class SpaceService:
    def __init__(self, store: SpaceStore, publish: Callable[[dict], None]) -> None:
        self.store = store
        self.publish = publish

    # --- Reading -------------------------------------------------------------------------------

    def _all(self) -> list[SpaceMeta]:
        return _with_main([m for m in (self.store.meta(i) for i in self.store.ids()) if m is not None])

    def list(self) -> list[SpaceMeta]:
        return sorted(self._all(), key=lambda m: m.updated_at, reverse=True)

    def meta(self, space_id: str) -> SpaceMeta | None:
        found = self.store.meta(space_id)
        if found is None:
            return None
        return next((m for m in self.of_owner(found.owner_id) if m.id == space_id), found)

    def get(self, space_id: str) -> Space | None:
        meta = self.meta(space_id)
        if meta is None:
            return None
        return Space(
            **meta.model_dump(), html=self.store.html(space_id), state=self.store.state(space_id)
        )

    def of_owner(self, owner_id: str) -> list[SpaceMeta]:
        """An owner's spaces: the main one first, then the most recently updated."""
        owned = [m for m in self._all() if m.owner_id == owner_id]
        return sorted(owned, key=lambda m: (not m.main, -m.updated_at))

    def main_of(self, owner_id: str) -> SpaceMeta | None:
        return next((m for m in self.of_owner(owner_id) if m.main), None)

    # --- Writing -------------------------------------------------------------------------------

    def _new_id(self, owner_id: str) -> str:
        prefix = owner_id[: 80 - 7]
        while True:
            space_id = f"{prefix}-{secrets.token_hex(3)}"
            if self.store.meta(space_id) is None:
                return space_id

    def write(
        self,
        owner_id: str,
        kind: SpaceKind,
        html: str,
        *,
        by: str,
        space_id: str | None = None,
        title: str | None = None,
        note: str = "",
    ) -> SpaceMeta:
        """Replaces the page of `space_id`, or makes a new space for the owner: with no
        `space_id`, or one that is not taken yet (a meeting's notes keep a fixed id). Raises
        `SpaceError` for a page it cannot keep."""
        if not safe_id(owner_id) or (space_id is not None and not safe_id(space_id)):
            raise SpaceError("That is not a space Polly can keep.")
        if not isinstance(html, str) or not html.strip():
            raise SpaceError("The page is empty. Write the HTML of its body.")
        if len(html) > HTML_LIMIT:
            raise SpaceError(
                f"The page is {len(html):,} characters; a space holds at most {HTML_LIMIT:,}. "
                "Make it shorter (fewer rows, less inline data)."
            )
        old = self.meta(space_id) if space_id else None
        if old is not None and old.owner_id != owner_id:
            raise SpaceError("That space is kept by someone else.")
        owned = self.of_owner(owner_id)
        if old is None and len(owned) >= SPACES_PER_OWNER:
            raise SpaceError(
                f"There are already {len(owned)} spaces, the most one keeper may have. Change "
                "one of them instead, or ask the user to remove one."
            )
        facts = read_facts(html)
        name = clip(title, TITLE_LIMIT) if title and title.strip() else ""
        version = (old.version if old else 0) + 1
        change = SpaceChange(version=version, by=by, note=clip(note or "", NOTE_LIMIT))
        meta = SpaceMeta(
            id=old.id if old else space_id or self._new_id(owner_id),
            kind=old.kind if old else kind,
            owner_id=owner_id,
            main=old.main if old else not owned,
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
        if old is None:
            # The owner's main one, if only worked out until now, is kept on disk from here on.
            self._settle(owner_id)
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
        return self.write(
            old.owner_id, old.kind, html, by=by, space_id=space_id, title=title or keep, note=note
        )

    def rename(self, space_id: str, title: str) -> SpaceMeta:
        meta = self.meta(space_id)
        if meta is None:
            raise SpaceError("There is no such space.")
        name = clip(title, TITLE_LIMIT) if isinstance(title, str) and title.strip() else ""
        if not name:
            raise SpaceError("A space needs a title.")
        if name != meta.title:
            meta.title = name
            self.store.save_meta(meta)
            self.publish({"type": "space.updated", "space": meta.wire()})
        return meta

    def make_main(self, space_id: str) -> SpaceMeta:
        """Makes a space its owner's main one; the one that was main is not any more."""
        meta = self.meta(space_id)
        if meta is None:
            raise SpaceError("There is no such space.")
        self._settle(meta.owner_id, space_id)
        return self.meta(space_id) or meta

    def _settle(self, owner_id: str, main_id: str | None = None) -> None:
        """Keeps on disk which of an owner's spaces is main (`main_id`, else the one worked out
        now), publishing every space whose mark changed."""
        owned = self.of_owner(owner_id)
        if main_id is None:
            main_id = next((m.id for m in owned if m.main), None)
        for m in owned:
            saved = self.store.meta(m.id)
            want = m.id == main_id
            if saved is not None and saved.main != want:
                saved.main = want
                self.store.save_meta(saved)
                self.publish({"type": "space.updated", "space": saved.wire()})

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
        """Removes a space. When it was its owner's main one, the owner's most recently updated
        other space becomes main."""
        return self._remove(space_id, settle=True)

    def remove_owner(self, owner_id: str) -> list[str]:
        """Removes every space of an owner that is gone (an agent, a department). Returns their
        ids."""
        gone = [m.id for m in self.of_owner(owner_id)]
        for space_id in gone:
            self._remove(space_id, settle=False)
        return gone

    def _remove(self, space_id: str, *, settle: bool) -> bool:
        meta = self.meta(space_id)
        if meta is None:
            return False
        self.store.remove(space_id)
        screens = self.store.screens()
        kept = {k: v for k, v in screens.items() if v != space_id}
        if kept != screens:
            self.store.save_screens(kept)
            self.publish({"type": "space.screens", "screens": kept})
        self.publish({"type": "space.removed", "id": space_id})
        if settle and meta.main:
            rest = sorted(self.of_owner(meta.owner_id), key=lambda m: m.updated_at, reverse=True)
            if rest:
                self._settle(meta.owner_id, rest[0].id)
        return True

    def prune(self, keep: Callable[[SpaceMeta], bool]) -> list[str]:
        """Removes the spaces whose owner is gone (`keep` says False, judged by `owner_id`).
        Returns their ids."""
        gone = [m.id for m in self.list() if not keep(m)]
        for space_id in gone:
            self._remove(space_id, settle=False)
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
