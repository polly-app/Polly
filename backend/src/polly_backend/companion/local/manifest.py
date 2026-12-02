"""The pinned models (`models.json`) and the pick for the Mac's memory.

Every model names its repository, a pinned revision, its licence, the memory it needs and each of
its files with size and SHA-256. A file is used only after its hash matches. A new model or a new
revision comes with an app update, never from the network."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Literal

MANIFEST = Path(__file__).with_name("models.json")
GB = 1024**3

Kind = Literal["assistant", "search"]


@dataclass(frozen=True)
class ModelFile:
    path: str
    size: int
    sha256: str


@dataclass(frozen=True)
class Model:
    id: str
    kind: Kind
    name: str
    repo: str
    revision: str
    license_name: str
    license_url: str
    min_ram_gb: int
    files: tuple[ModelFile, ...]

    @property
    def bytes(self) -> int:
        return sum(f.size for f in self.files)

    def url(self, f: ModelFile) -> str:
        return f"https://huggingface.co/{self.repo}/resolve/{self.revision}/{f.path}"

    def wire(self) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "name": self.name,
            "bytes": self.bytes,
            "minRamGb": self.min_ram_gb,
            "license": {"name": self.license_name, "url": self.license_url},
        }


@dataclass(frozen=True)
class Manifest:
    models: tuple[Model, ...]

    def get(self, model_id: str) -> Model | None:
        return next((m for m in self.models if m.id == model_id), None)

    @property
    def assistants(self) -> list[Model]:
        return sorted((m for m in self.models if m.kind == "assistant"), key=lambda m: m.min_ram_gb)

    @property
    def search(self) -> Model:
        return next(m for m in self.models if m.kind == "search")

    def allowed(self, ram_bytes: int) -> list[Model]:
        """The assistant models this Mac can run, smallest first (the smallest always, so a Mac
        under every minimum still has one, marked by `recommended`)."""
        fits = [m for m in self.assistants if m.min_ram_gb * GB <= ram_bytes + GB // 2]
        return fits or self.assistants[:1]

    def recommended(self, ram_bytes: int) -> Model:
        """The biggest assistant model the Mac's memory allows."""
        return self.allowed(ram_bytes)[-1]


def parse(raw: dict) -> Manifest:
    models = []
    for m in raw["models"]:
        files = tuple(ModelFile(str(f["path"]), int(f["size"]), str(f["sha256"]).lower()) for f in m["files"])
        if not files or any(f.path.startswith("/") or ".." in Path(f.path).parts for f in files):
            raise ValueError(f"bad file list for {m.get('id')}")
        models.append(
            Model(
                id=str(m["id"]),
                kind=m["kind"],
                name=str(m["name"]),
                repo=str(m["repo"]),
                revision=str(m["revision"]),
                license_name=str(m["license"]["name"]),
                license_url=str(m["license"]["url"]),
                min_ram_gb=int(m["minRamGb"]),
                files=files,
            )
        )
    if not any(m.kind == "search" for m in models) or not any(m.kind == "assistant" for m in models):
        raise ValueError("the manifest needs an assistant model and a search model")
    return Manifest(tuple(models))


@cache
def load() -> Manifest:
    return parse(json.loads(MANIFEST.read_text(encoding="utf-8")))


def ram_bytes() -> int:
    """The Mac's memory. `POLLY_LOCAL_RAM_GB` overrides it (tests, and trying a smaller Mac's pick)."""
    forced = os.environ.get("POLLY_LOCAL_RAM_GB", "")
    if forced.replace(".", "", 1).isdigit():
        return int(float(forced) * GB)
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (ValueError, OSError):
        return 8 * GB
