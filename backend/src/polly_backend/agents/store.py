"""The staff and their conversations on disk, as JSON files in Polly's data folder.

    agents.json            the staff (agent records without their live state)
    transcripts/<id>.json  the last items of each conversation
    workspaces/<id>/       the folder of its own each agent works in, unless it was given one
    folders.json           the default folder for new agents and the folders chosen lately
"""

import json
import os
import shutil
import tempfile
from pathlib import Path

from .models import AgentRecord, FolderSettings, Transcript

# How much of a conversation is kept on disk.
TRANSCRIPT_LIMIT = 300
# agents.json: 2 since agents get their own banner colours.
SAVE_VERSION = 2


def default_data_dir() -> Path:
    return Path.home() / "Library" / "Application Support" / "Polly"


def _write_json(path: Path, data: object) -> None:
    """Writes through a temp file and a rename, so a crash never leaves half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _read_json(path: Path) -> object | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


class StaffStore:
    def __init__(self, root: Path) -> None:
        self.root = root
        # The version of the agents.json last loaded (`SAVE_VERSION` when there was none).
        self.loaded_version = SAVE_VERSION

    def load_agents(self) -> list[AgentRecord]:
        raw = _read_json(self.root / "agents.json")
        items = raw.get("agents", []) if isinstance(raw, dict) else []
        # Version 1 saved every agent without a template on the same blue banner; the manager
        # gives those their own colours once (see `AgentManager._vary_banners`).
        self.loaded_version = raw.get("version", SAVE_VERSION) if isinstance(raw, dict) and items else SAVE_VERSION
        out: list[AgentRecord] = []
        for item in items:
            try:
                out.append(AgentRecord.model_validate(item))
            except ValueError:
                continue  # One bad entry does not lose the rest of the staff.
        return out

    def save_agents(self, agents: list[AgentRecord]) -> None:
        # Live state is not saved: it is worked out again at launch.
        rows = [a.model_dump(by_alias=True, exclude={"state", "current_task", "state_detail", "work_folder", "last_chat_at"}) for a in agents]
        _write_json(self.root / "agents.json", {"version": SAVE_VERSION, "agents": rows})

    def workspace(self, agent_id: str) -> Path:
        path = self.root / "workspaces" / agent_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def load_folders(self) -> FolderSettings:
        raw = _read_json(self.root / "folders.json")
        try:
            return FolderSettings.model_validate(raw) if raw else FolderSettings()
        except ValueError:
            return FolderSettings()

    def save_folders(self, folders: FolderSettings) -> None:
        _write_json(self.root / "folders.json", folders.model_dump(by_alias=True))

    def load_transcript(self, agent_id: str) -> Transcript:
        raw = _read_json(self.root / "transcripts" / f"{agent_id}.json")
        try:
            t = Transcript.model_validate(raw) if raw else Transcript()
        except ValueError:
            return Transcript()
        # Nothing was mid-flight when the file is read back.
        for m in t.messages:
            m.streaming = False
        for a in t.activities:
            if a.status in ("pending", "running"):
                a.status = "failed"
        t.approvals = []
        return t

    def save_transcript(self, agent_id: str, t: Transcript) -> None:
        kept = Transcript(
            messages=t.messages[-TRANSCRIPT_LIMIT:],
            activities=t.activities[-TRANSCRIPT_LIMIT:],
            files=t.files[-TRANSCRIPT_LIMIT:],
        )
        _write_json(self.root / "transcripts" / f"{agent_id}.json", kept.model_dump(by_alias=True))

    def images_dir(self, agent_id: str) -> Path:
        """Where the images an agent showed in its chat are kept."""
        return self.root / "chat-images" / agent_id

    @property
    def files_root(self) -> Path:
        """Where the files the user attached in each agent's chat are kept, a folder per agent."""
        return self.root / "chat-files"

    def clear_images(self, agent_id: str) -> None:
        """Forgets the pictures and attached files of an agent's chat."""
        shutil.rmtree(self.images_dir(agent_id), ignore_errors=True)
        shutil.rmtree(self.files_root / agent_id, ignore_errors=True)

    def forget(self, agent_id: str) -> None:
        """Removes a fired agent's conversation. Its workspace stays: the files are the user's."""
        (self.root / "transcripts" / f"{agent_id}.json").unlink(missing_ok=True)
        self.clear_images(agent_id)
        ws = self.root / "workspaces" / agent_id
        if ws.is_dir() and not any(ws.iterdir()):
            shutil.rmtree(ws, ignore_errors=True)
