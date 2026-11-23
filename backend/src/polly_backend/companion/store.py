"""The companion's files, in Polly's data folder:

    companion/settings.json   the switches, consent, deny list

Written to a temporary file first and replaced, so a crash never leaves half a file. The whole
folder goes with "Delete my companion data"."""

import json
import os
import shutil
import tempfile
from pathlib import Path

from .models import CompanionSettings


class CompanionStore:
    def __init__(self, data_dir: Path) -> None:
        self.root = data_dir / "companion"

    @property
    def _settings_path(self) -> Path:
        return self.root / "settings.json"

    def load(self) -> CompanionSettings:
        try:
            return CompanionSettings.model_validate(
                json.loads(self._settings_path.read_text(encoding="utf-8"))
            )
        except (OSError, ValueError):
            return CompanionSettings()

    def save(self, settings: CompanionSettings) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.root, prefix="settings", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(settings.wire(), f, indent=1)
            os.replace(tmp, self._settings_path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def delete_all(self) -> None:
        shutil.rmtree(self.root, ignore_errors=True)
