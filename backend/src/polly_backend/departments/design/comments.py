"""Comments on design items: pinned to a spot on a page, a frame or a layer, with replies from the
user and the agents, resolved and reopened. Kept in `departments/design-comments.json`.

When a design is sent back, its open comments are carried to the new version (copies with new
ids, so the older version keeps its own history) and go to the maker with the user's note.
Every change is published as `design.comment` (the whole comment) or `design.comment.removed`."""

import json
import logging
import os
import tempfile
import threading
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic import ValidationError

from ..errors import KitError, NotFound
from ..models import Item, new_id, now
from .model import Author, CommentReply, DesignComment

if TYPE_CHECKING:
    from ..service import DepartmentService

log = logging.getLogger("polly.departments")

FILE = "design-comments.json"
LIMIT = 2000
NO_SUCH = "There is no such comment."


class DesignComments:
    def __init__(self, svc: "DepartmentService") -> None:
        self.svc = svc
        self.path: Path = svc.store.root / FILE
        self._all: dict[str, DesignComment] | None = None
        self._lock = threading.Lock()

    # --- Disk ----------------------------------------------------------------------------------

    @property
    def all(self) -> dict[str, DesignComment]:
        if self._all is None:
            self._all = {}
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                raw = {}
            for row in raw.get("comments", []) if isinstance(raw, dict) else []:
                try:
                    comment = DesignComment.model_validate(row)
                except ValidationError:
                    continue
                self._all[comment.id] = comment
        return self._all

    def save(self) -> None:
        data = {"version": 1, "comments": [c.model_dump() for c in self.all.values()]}
        with self._lock:
            try:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=FILE, suffix=".tmp")
                try:
                    with os.fdopen(fd, "w", encoding="utf-8") as f:
                        json.dump(data, f)
                    os.replace(tmp, self.path)
                except BaseException:
                    Path(tmp).unlink(missing_ok=True)
                    raise
            except OSError:
                log.exception("could not save the design comments")

    def _changed(self, comment: DesignComment) -> DesignComment:
        self.save()
        self.svc.publish({"type": "design.comment", "comment": comment.model_dump()})
        return comment

    # --- Reading -------------------------------------------------------------------------------

    def of(self, item_id: str) -> list[DesignComment]:
        return sorted((c for c in self.all.values() if c.itemId == item_id), key=lambda c: c.createdAt)

    def open_of(self, item_id: str) -> list[DesignComment]:
        return [c for c in self.of(item_id) if c.state == "open"]

    def get(self, comment_id: str) -> DesignComment:
        comment = self.all.get(comment_id)
        if comment is None:
            raise NotFound(NO_SUCH)
        return comment

    # --- Changes -------------------------------------------------------------------------------

    def add(self, item: Item, doc: dict, by: Author, page_id: str, node_id: str | None, x: float, y: float, text: str) -> DesignComment:
        text = text.strip()[:LIMIT]
        if not text:
            raise KitError("Write the comment first.")
        if not any(p["id"] == page_id for p in doc["pages"]):
            raise KitError("That page is not in this design.")
        if node_id:
            from .ops import page_of

            if node_id not in doc["nodes"]:
                raise KitError("That layer is not in this design.")
            page = page_of(doc, node_id)
            if page is None or page["id"] != page_id:
                raise KitError("That layer is on another page.")
        comment = DesignComment(
            id=new_id("comment"),
            itemId=item.id,
            pageId=page_id,
            nodeId=node_id or None,
            x=round(float(x), 2),
            y=round(float(y), 2),
            by=by,
            text=text,
            createdAt=now(),
        )
        self.all[comment.id] = comment
        return self._changed(comment)

    def reply(self, comment_id: str, by: Author, text: str) -> DesignComment:
        comment = self.get(comment_id)
        text = text.strip()[:LIMIT]
        if not text:
            raise KitError("Write the reply first.")
        if len(comment.replies) >= 200:
            raise KitError("This thread is full. Start a new comment.")
        comment.replies.append(CommentReply(id=new_id("reply"), by=by, text=text, createdAt=now()))
        return self._changed(comment)

    def set_state(self, comment_id: str, state: str) -> DesignComment:
        comment = self.get(comment_id)
        if comment.state != state:
            comment.state = state  # type: ignore[assignment]
        return self._changed(comment)

    def remove(self, comment_id: str) -> DesignComment:
        comment = self.get(comment_id)
        del self.all[comment_id]
        self.save()
        self.svc.publish({"type": "design.comment.removed", "id": comment.id, "itemId": comment.itemId})
        return comment

    def carry(self, old: Item, new: Item) -> list[DesignComment]:
        """Copies `old`'s open comments onto `new` (new ids, same place, words and replies)."""
        copies = []
        for comment in self.open_of(old.id):
            copy = comment.model_copy(deep=True, update={"id": new_id("comment"), "itemId": new.id})
            self.all[copy.id] = copy
            copies.append(copy)
        if copies:
            self.save()
            for copy in copies:
                self.svc.publish({"type": "design.comment", "comment": copy.model_dump()})
        return copies

    def drop_for(self, item_ids: set[str]) -> None:
        gone = [c for c in self.all.values() if c.itemId in item_ids]
        for comment in gone:
            del self.all[comment.id]
        if gone:
            self.save()
