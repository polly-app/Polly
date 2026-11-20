"""Design files on disk: `items/<item id>/design.json` in the department's folder, holding the
document and its revision (`rev`, one more after every applied batch).

Writes go through a temp file and a rename, so a file is never half written. Each file has its
own lock: a batch is read, applied and saved under it, so two batches never interleave. Files are
kept in memory once read; the copy on disk is the truth after a restart."""

import json
import logging
import os
import tempfile
import threading
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic import ValidationError

from ..errors import KitError
from ..models import Item
from . import model, ops

if TYPE_CHECKING:
    from ..service import DepartmentService

log = logging.getLogger("polly.departments")

ITEMS = "items"
FILE = "design.json"
NO_FILE = "This design has no file yet."
BROKEN = "This design's file could not be read. Restore an earlier version."


def relative(item: Item) -> str:
    """The file's name inside the department's folder (what the item stores)."""
    return f"{ITEMS}/{item.id}/{FILE}"


def check_doc(raw: object) -> dict:
    """A whole document from outside (a file, an import): its shape checked, as a plain dict.
    Raises `KitError` with a plain reason."""
    try:
        model.DesignDoc.model_validate(raw)
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"])
        raise KitError(f"This is not a design file: {where} {first['msg'].lower()}.") from None
    assert isinstance(raw, dict)
    trouble = ops.problems(raw)
    if trouble:
        raise KitError(f"This design file is damaged: {trouble[0]}.")
    return raw


class DesignFiles:
    """The design files of every department, for one service."""

    def __init__(self, svc: "DepartmentService") -> None:
        self.svc = svc
        self._cache: dict[str, tuple[int, dict]] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def lock(self, item_id: str) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(item_id, threading.Lock())

    def folder(self, item: Item) -> Path:
        dept = self.svc.department(item.departmentId)
        path = self.svc.folder_of(dept) / ITEMS / item.id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def path(self, item: Item) -> Path:
        return self.folder(item) / FILE

    def exists(self, item: Item) -> bool:
        if item.id in self._cache:
            return True
        dept = self.svc.store.departments.get(item.departmentId)
        if dept is None:
            return False
        return (self.svc.folder_of(dept) / ITEMS / item.id / FILE).is_file()

    def read(self, item: Item) -> tuple[int, dict]:
        """(rev, doc). The doc is shared: never change it in place (`ops.apply_ops` does not)."""
        cached = self._cache.get(item.id)
        if cached is not None:
            return cached
        if not self.exists(item):
            raise KitError(NO_FILE)
        try:
            raw = json.loads(self.path(item).read_text(encoding="utf-8"))
            rev = int(raw["rev"])
            doc = check_doc(raw["doc"])
        except (OSError, ValueError, KeyError, TypeError, KitError):
            log.exception("could not read the design of %s", item.id)
            raise KitError(BROKEN) from None
        self._cache[item.id] = (rev, doc)
        return rev, doc

    def write(self, item: Item, rev: int, doc: dict) -> None:
        path = self.path(item)
        data = json.dumps({"rev": rev, "doc": doc}, separators=(",", ":"))
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=FILE, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(data)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        self._cache[item.id] = (rev, doc)

    def create(self, item: Item, doc: dict) -> int:
        """Starts the item's file with `doc` at rev 1, and points the item at it."""
        with self.lock(item.id):
            self.write(item, 1, doc)
        item.file = relative(item)
        return 1

    def apply(self, item: Item, batch: object, gen: ops.IdGen = ops.random_id) -> tuple[int, dict[str, str], dict, list]:
        """Applies a batch and saves it: (new rev, temporary ids to real ones, new doc, the batch
        as applied). The batch is first given real ids (`ops.materialize`), so the applied batch
        is the one to publish: it gives the same document wherever it is applied. Raises
        `ops.OpError` (nothing saved) when the batch is refused. Every accepted batch moves the
        rev on, even one that changes nothing, so each batch has its own rev and event."""
        with self.lock(item.id):
            rev, doc = self.read(item)
            real, ids = ops.materialize(doc, batch, gen)
            new_doc, _ = ops.apply_ops(doc, real, gen)
            self.write(item, rev + 1, new_doc)
            return rev + 1, ids, new_doc, real  # type: ignore[return-value]

    def copy(self, old: Item, new: Item) -> bool:
        """Starts `new`'s file as a copy of `old`'s (same node ids), at rev 1. True when `old`
        had a file to copy."""
        if not self.exists(old):
            return False
        _, doc = self.read(old)
        self.create(new, ops.clone(doc))
        return True

    def forget(self, item_ids: set[str]) -> None:
        for item_id in item_ids:
            self._cache.pop(item_id, None)
            self._locks.pop(item_id, None)
