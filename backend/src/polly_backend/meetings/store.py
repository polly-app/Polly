"""Meetings on disk, in Polly's data folder:

    meetings/<id>.json            the record (brief, attachments, chat, asks, boards, notes)
    meetings/<id>/boards/<b>.html each board's page as the agent wrote it
    meetings/<id>/room/           the meeting session's working folder (kept empty)

Every write goes to a temporary file first and replaces the old one, so a crash never leaves half
a record."""

import json
import os
import shutil
import tempfile
from pathlib import Path

from .models import MEETING_ID, MeetingRecord


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


class MeetingStore:
    def __init__(self, root: Path) -> None:
        self.root = Path(root) / "meetings"

    def _file(self, meeting_id: str) -> Path:
        if not MEETING_ID.match(meeting_id):
            raise ValueError("not a meeting id")
        return self.root / f"{meeting_id}.json"

    def folder(self, meeting_id: str) -> Path:
        self._file(meeting_id)
        return self.root / meeting_id

    def room(self, meeting_id: str) -> Path:
        """The meeting session's own folder: empty, so nothing the host did not attach is in reach."""
        path = self.folder(meeting_id) / "room"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def load(self, meeting_id: str) -> MeetingRecord | None:
        try:
            raw = json.loads(self._file(meeting_id).read_text(encoding="utf-8"))
            return MeetingRecord.model_validate(raw)
        except (FileNotFoundError, ValueError):
            return None

    def save(self, record: MeetingRecord) -> None:
        _write(self._file(record.id), json.dumps(record.wire(), indent=1, ensure_ascii=False))

    def all(self) -> list[MeetingRecord]:
        out = []
        for path in self.root.glob("*.json") if self.root.is_dir() else []:
            record = self.load(path.stem)
            if record is not None:
                out.append(record)
        return sorted(out, key=lambda r: -r.started_at)

    def save_board(self, meeting_id: str, board_id: str, html: str) -> None:
        _write(self.folder(meeting_id) / "boards" / f"{board_id}.html", html)

    def board(self, meeting_id: str, board_id: str) -> str | None:
        try:
            return (self.folder(meeting_id) / "boards" / f"{board_id}.html").read_text(encoding="utf-8")
        except FileNotFoundError:
            return None

    def delete(self, meeting_id: str) -> None:
        """The record and its folder (boards), gone."""
        self._file(meeting_id).unlink(missing_ok=True)
        shutil.rmtree(self.folder(meeting_id), ignore_errors=True)

    def clear_room(self, meeting_id: str) -> None:
        shutil.rmtree(self.folder(meeting_id) / "room", ignore_errors=True)
