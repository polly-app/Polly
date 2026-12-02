"""The mode itself: on and off, setup, status, Repair, delete, and the runtime, memory and build it
holds. One instance, `local.service`, made by `routes.install`.

**On** means: the companion is on, the user accepted the mode's consent and the models' licences,
both models are present and verified, and the user turned the switch on. If a model goes missing or
its files change, the mode turns itself off and the status says Repair.

**The key.** The Mac app makes a 32-byte key in the Keychain and sends it on its own socket
(`local.key`). It is held here in memory only. Under `POLLY_LOCAL_FAKE=1` with no app, a fixed key
opens a memory that holds only made-up data.

**Status line.** `problem` is one reason code, or "" when all is well (the page shows nothing then)."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import shutil
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from . import download, manifest
from .memory.build import Builder, Outcome, batch_from_app
from .memory.readers import Batch
from .memory.search import Search
from .memory.store import MemoryLocked, Store
from .runtime import FakeRuntime, Runtime, RuntimeError_, make
from .settings import (
    FROM_APP,
    LOCAL_CONSENT_VERSION,
    NEEDS_FULL_DISK,
    SOURCES,
    ConsentBody,
    LocalPatch,
    LocalSettings,
    SettingsStore,
)

log = logging.getLogger("polly.companion.local")

FAKE_KEY = bytes(range(32))
IDLE_TO_START = 600.0
IDLE_BACK = 60.0
STALE_IDLE = 180.0
OVERDUE = 20 * 3600.0
HOT = ("serious", "critical")


class LocalError(Exception):
    """A refused change; the code is what the page shows a sentence for."""


Publish = Callable[[dict[str, Any]], None]
Emit = Callable[[dict[str, Any]], Awaitable[None]]


class LocalService:
    def __init__(self, companion: Any, publish: Publish | None = None, fake: bool | None = None, fetcher: download.Fetcher | None = None) -> None:
        self.companion = companion
        self.root: Path = companion.store.root / "local"
        self.store_file = SettingsStore(self.root)
        self.settings: LocalSettings = self.store_file.load()
        self.fake = (os.environ.get("POLLY_LOCAL_FAKE") == "1") if fake is None else fake
        self.publish = publish or (lambda _m: None)
        self.fetcher = fetcher
        self.runtime: Runtime | None = None
        self.memory: Store | None = None
        self.search: Search | None = None
        self.key: bytes | None = FAKE_KEY if self.fake else None
        self.models_ready = False
        self.problem = ""
        self.download_task: asyncio.Task | None = None
        self.download_state: dict[str, Any] = {"state": "idle"}
        self.build_task: asyncio.Task | None = None
        self.build_state: dict[str, Any] = {"state": "idle"}
        self.idle: dict[str, Any] = {}
        self.manual_build = False
        self._fake_downloaded = bool(self.settings.licences) or os.environ.get("POLLY_LOCAL_FAKE_MISSING") != "1"
        self.check_models(deep=False)

    # --- Paths and models ---------------------------------------------------------------------

    @property
    def models_root(self) -> Path:
        return self.root / "models"

    @property
    def memory_path(self) -> Path:
        return self.root / "memory.db"

    def assistant_model(self) -> manifest.Model:
        man = manifest.load()
        ram = manifest.ram_bytes()
        chosen = man.get(self.settings.assistant) if self.settings.assistant else None
        if chosen is None or chosen.kind != "assistant" or chosen not in man.allowed(ram):
            chosen = man.recommended(ram)
        return chosen

    def wanted_models(self) -> list[manifest.Model]:
        return [self.assistant_model(), manifest.load().search]

    def check_models(self, deep: bool) -> bool:
        if self.fake:
            self.models_ready = self._fake_downloaded
        else:
            self.models_ready = all(not download.verify(self.models_root, m, deep=deep) for m in self.wanted_models())
        if not self.models_ready and self.settings.on:
            self._save(on=False)
            self.problem = "models-missing"
        elif self.models_ready and self.problem == "models-missing":
            self.problem = ""
        return self.models_ready

    # --- On and off ---------------------------------------------------------------------------

    @property
    def is_on(self) -> bool:
        return bool(self.companion.is_on and self.settings.on and self.models_ready)

    def _save(self, **changes: Any) -> LocalSettings:
        self.settings = self.settings.model_copy(update=changes)
        self.store_file.save(self.settings)
        return self.settings

    def needs_licence(self) -> list[str]:
        return [m.id for m in self.wanted_models() if m.id not in self.settings.licences]

    async def accept(self, body: ConsentBody) -> None:
        if body.version != LOCAL_CONSENT_VERSION:
            raise LocalError("consent-out-of-date")
        known = {m.id for m in manifest.load().models}
        licences = sorted(set(self.settings.licences) | {i for i in body.licences if i in known})
        self._save(consent_version=body.version, licences=licences)
        self._changed()

    async def update(self, patch: LocalPatch) -> LocalSettings:
        changes = patch.model_dump(exclude_unset=True, exclude_none=True)
        if "assistant" in changes:
            model = manifest.load().get(changes["assistant"]) if changes["assistant"] else None
            if changes["assistant"] and (model is None or model.kind != "assistant" or model not in manifest.load().allowed(manifest.ram_bytes())):
                raise LocalError("bad-model")
        if "folders" in changes:
            from .memory.readers.folders import allowed_root

            folders = []
            for f in changes["folders"]:
                root = allowed_root(f)
                if root is None:
                    raise LocalError("bad-folder")
                if str(root) not in folders:
                    folders.append(str(root))
            changes["folders"] = folders
        if "sources" in changes:
            merged = {k: v.model_copy() for k, v in self.settings.sources.items()}
            for sid, sp in (patch.sources or {}).items():
                cur = merged.get(sid) or LocalSettings().sources[sid]
                merged[sid] = cur.model_copy(update=sp.model_dump(exclude_unset=True, exclude_none=True))
            changes["sources"] = merged
        if changes.get("on"):
            if not self.companion.is_on:
                raise LocalError("companion-off")
            if self.settings.consent_version != LOCAL_CONSENT_VERSION:
                raise LocalError("consent-required")
        new = self.settings.model_copy(update=changes)
        old_assistant = self.assistant_model().id
        self.settings = new
        if changes.get("on") or "assistant" in changes:
            if self.needs_licence():
                self.settings = self.store_file.load()
                raise LocalError("licence-required")
            if not self.check_models(deep=False):
                self.settings = self.store_file.load()
                raise LocalError("models-missing")
        self.store_file.save(new)
        if self.assistant_model().id != old_assistant:
            await self._drop_runtime()
        if not new.on:
            await self._drop_runtime()
            await self.stop_build()
        self._changed()
        return new

    async def companion_off(self) -> None:
        """The companion was switched off: the mode stops what it runs (its setting stays)."""
        await self.stop_build()
        await self._drop_runtime()

    # --- Runtime and memory -------------------------------------------------------------------

    def ensure_runtime(self) -> Runtime:
        if self.runtime is None:
            if self.fake:
                self.runtime = FakeRuntime()
            else:
                a, s = self.wanted_models()
                self.runtime = make(False, download.model_dir(self.models_root, a), download.model_dir(self.models_root, s))
        return self.runtime

    async def _drop_runtime(self) -> None:
        rt, self.runtime = self.runtime, None
        if rt is not None:
            with contextlib.suppress(Exception):
                await rt.close()
        self.search = None

    def set_key(self, key: bytes) -> None:
        if len(key) != 32:
            return
        if self.key != key and self.memory is not None:
            self.close_memory()
        self.key = key

    def ensure_memory(self) -> Store | None:
        if self.memory is not None:
            return self.memory
        if self.key is None:
            return None
        try:
            self.memory = Store(self.memory_path, self.key)
        except MemoryLocked as e:
            log.warning("the memory could not be opened: %s", e)
            self.problem = "memory-locked" if str(e) == "wrong-key" else self.problem
            return None
        return self.memory

    def ensure_search(self) -> Search | None:
        mem = self.ensure_memory()
        if mem is None:
            return None
        if self.search is None or self.search.store is not mem or self.search.runtime is not self.runtime:
            self.search = Search(mem, self.ensure_runtime())
        return self.search

    def close_memory(self) -> None:
        mem, self.memory = self.memory, None
        self.search = None
        if mem is not None:
            with contextlib.suppress(Exception):
                mem.close()

    # --- Download and Repair ------------------------------------------------------------------

    def _download_event(self, **state: Any) -> None:
        self.download_state = state
        self.publish({"type": "companion.local.download", **state})

    async def start_download(self) -> dict[str, Any]:
        if self.needs_licence():
            raise LocalError("licence-required")
        if self.download_task is not None and not self.download_task.done():
            return self.download_state
        self.download_task = asyncio.get_running_loop().create_task(self._download())
        return {"state": "running"}

    async def _download(self) -> None:
        models = self.wanted_models()
        total = sum(m.bytes for m in models)
        try:
            if self.fake:
                for step in range(1, 11):
                    await asyncio.sleep(0.15)
                    self._download_event(state="running", stage="models", done=total * step // 10, total=total)
                self._fake_downloaded = True
            else:
                self._download_event(state="running", stage="runtime", done=0, total=total)
                await download.install_runtime()

                async def progress(done: int, all_: int) -> None:
                    self._download_event(state="running", stage="models", done=done, total=all_)

                await download.download(self.models_root, models, progress, self.fetcher)
                self._download_event(state="running", stage="verify", done=total, total=total)
                bad = await asyncio.to_thread(lambda: [f for m in models for f in download.verify(self.models_root, m, deep=True)])
                if bad:
                    raise download.DownloadError("hash-mismatch")
            self.check_models(deep=False)
            if self.problem == "models-missing":
                self.problem = ""
            self._download_event(state="done", done=total, total=total)
        except asyncio.CancelledError:
            self._download_event(state="cancelled")
            raise
        except download.DownloadError as e:
            log.warning("the model download failed: %s", e.code)
            self._download_event(state="failed", error=e.code)
        except Exception:
            log.exception("the model download failed")
            self._download_event(state="failed", error="download-failed")
        finally:
            self._changed()

    async def cancel_download(self) -> None:
        task = self.download_task
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

    async def repair(self) -> dict[str, Any]:
        await self._drop_runtime()
        if not self.fake and self.check_models(deep=True):
            self.problem = ""
            self._changed()
            return {"state": "done"}
        return await self.start_download()

    async def delete_all(self) -> None:
        """Models, memory and the mode's settings go. Called by its own route and by "Delete my
        companion data" (before the companion's folder goes)."""
        await self.cancel_download()
        await self.stop_build()
        await self._drop_runtime()
        self.close_memory()
        shutil.rmtree(self.root, ignore_errors=True)
        self.settings = LocalSettings()
        self.models_ready = False
        self._fake_downloaded = False
        self.problem = ""
        self.download_state = {"state": "idle"}
        self.build_state = {"state": "idle"}
        self._changed()

    async def delete_memory(self) -> None:
        await self.stop_build()
        self.close_memory()
        for suffix in ("", "-wal", "-shm"):
            Path(str(self.memory_path) + suffix).unlink(missing_ok=True)
        self._save(last_build=0.0, build_error="", source_errors={})
        self._changed()

    # --- Status -------------------------------------------------------------------------------

    def _changed(self) -> None:
        self.publish({"type": "companion.local.status", "status": self.status()})

    def status(self) -> dict[str, Any]:
        man = manifest.load()
        ram = manifest.ram_bytes()
        chosen = self.assistant_model()
        problem = self.problem
        if not problem and self.settings.build_error:
            problem = "build-failed"
        if not problem and self.settings.source_errors:
            problem = "source-failed"
        stats = None
        if self.memory is None and self.key is not None and self.settings.on and self.models_ready:
            self.ensure_memory()
        if self.memory is not None:
            with contextlib.suppress(Exception):
                stats = self.memory.stats()
        return {
            "on": self.is_on,
            "wanted": self.settings.on,
            "consentVersion": self.settings.consent_version,
            "consentCurrent": LOCAL_CONSENT_VERSION,
            "companionOn": bool(self.companion.is_on),
            "fake": self.fake,
            "ramGb": round(ram / manifest.GB),
            "assistant": chosen.id,
            "recommended": man.recommended(ram).id,
            "models": [
                {**m.wire(), "allowed": m in man.allowed(ram) or m.kind == "search", "accepted": m.id in self.settings.licences}
                for m in man.models
            ],
            "modelsReady": self.models_ready,
            "runtimeReady": True if self.fake else download.runtime_ready(),
            "needsLicence": self.needs_licence(),
            "freeBytes": _free(self.root),
            "missingBytes": 0 if self.fake or self.models_ready else download.missing_bytes(self.models_root, self.wanted_models()),
            "sources": {s: {**self.settings.source(s).wire(), "error": self.settings.source_errors.get(s, ""), "fullDisk": s in NEEDS_FULL_DISK, "fromApp": s in FROM_APP} for s in SOURCES},
            "folders": self.settings.folders,
            "buildHour": self.settings.build_hour,
            "lastBuild": self.settings.last_build,
            "buildError": self.settings.build_error,
            "download": self.download_state,
            "build": self.build_state,
            "memory": stats,
            "memoryLocked": self.key is None,
            "problem": problem,
        }

    # --- The build ----------------------------------------------------------------------------

    def on_idle(self, frame: dict[str, Any]) -> None:
        """`local.idle` from the app, about once a minute: idle seconds, power, thermal state."""
        try:
            self.idle = {
                "idle": float(frame.get("idleSeconds", 0)),
                "power": bool(frame.get("onPower", False)),
                "thermal": str(frame.get("thermal", "nominal"))[:20],
                "at": time.time(),
            }
        except (TypeError, ValueError):
            return
        if self.build_due():
            self.start_build(manual=False)

    def build_due(self, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        if not self.is_on or self.key is None or not self.settings.sources_on():
            return False
        if self.build_task is not None and not self.build_task.done():
            return False
        idle = self.idle
        if not idle or now - idle.get("at", 0) > STALE_IDLE:
            return False
        if not idle.get("power") or idle.get("idle", 0) < IDLE_TO_START or idle.get("thermal") in HOT:
            return False
        last = self.settings.last_build
        if now - last > OVERDUE:
            return True
        lt = time.localtime(now)
        today = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, self.settings.build_hour, 0, 0, 0, 0, -1))
        slot = today if now >= today else today - 86400
        return last < slot

    def should_stop(self) -> bool:
        if not self.is_on:
            return True
        idle = self.idle
        if self.manual_build:
            return idle.get("thermal") == "critical"
        if not idle or time.time() - idle.get("at", 0) > STALE_IDLE:
            return True
        return idle.get("idle", 0) < IDLE_BACK or not idle.get("power") or idle.get("thermal") in HOT

    def start_build(self, manual: bool) -> dict[str, Any]:
        if not self.is_on:
            raise LocalError("mode-off")
        if self.key is None or self.ensure_memory() is None:
            raise LocalError("memory-locked")
        if not self.settings.sources_on():
            raise LocalError("no-sources")
        if self.build_task is not None and not self.build_task.done():
            return self.build_state
        self.manual_build = manual
        self.build_task = asyncio.get_running_loop().create_task(self._build())
        return {"state": "running"}

    async def stop_build(self) -> None:
        task = self.build_task
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

    async def app_reader(self, source: str, since: float, cursor: str, limit: int) -> Batch:
        from .. import native

        bridge = native.bridge
        if bridge is None:
            from .memory.snapshot import SourceError

            raise SourceError("not-connected")
        reply = await bridge.call("local_read", {"source": source, "since": since, "cursor": cursor, "limit": limit})
        return batch_from_app(reply, source)

    def readers(self) -> dict[str, Any]:
        from .memory.readers.contacts import read as read_book
        from .memory.readers.folders import FoldersReader
        from .memory.readers.mail import MailReader
        from .memory.readers.messages import MessagesReader
        from .memory.readers.notes import NotesReader

        tmp = self.root / "tmp"
        tmp.mkdir(parents=True, exist_ok=True)
        book = None
        if "contacts" in self.settings.sources_on():
            with contextlib.suppress(Exception):
                book = read_book(tmp_root=tmp)
        names = book.name_for if book is not None else (lambda _h: "")
        return {
            "mail": MailReader(tmp_root=tmp),
            "messages": MessagesReader(names=names, tmp_root=tmp),
            "notes": NotesReader(tmp_root=tmp),
            "folders": FoldersReader(self.settings.folders),
            "_book": (lambda: book) if book is not None else (lambda: read_book(tmp_root=tmp)),
        }

    def _build_event(self, **state: Any) -> None:
        self.build_state = state
        self.publish({"type": "companion.local.build", **state})

    async def _build(self) -> None:
        mem = self.ensure_memory()
        assert mem is not None
        now = time.time()
        sources = {s: now - self.settings.source(s).days * 86400 for s in self.settings.sources_on()}
        if self.fake:
            # The stand-in reads made-up items, never the user's sources.
            from .memory.readers.sample import SampleReader

            readers: dict[str, Any] = {src: SampleReader(src) for src in sources if src != "contacts"}
        else:
            readers = self.readers()
        book = readers.pop("_book", None)
        self._build_event(state="running", phase="read", done=0, total=0)

        async def progress(phase: str, done: int, total: int) -> None:
            self._build_event(state="running", phase=phase, done=done, total=total)

        builder = Builder(mem, self.ensure_runtime(), sources, readers, self.app_reader, book, self.should_stop, progress)
        outcome = Outcome()
        try:
            outcome = await builder.run()
        except asyncio.CancelledError:
            self._build_event(state="stopped")
            raise
        finally:
            self.manual_build = False
        errors = outcome.sources
        if outcome.ok and not outcome.stopped:
            self._save(last_build=time.time(), build_error="", source_errors=errors)
            self._build_event(state="done", read=outcome.read, built=outcome.built, dropped=outcome.dropped)
        elif outcome.ok:
            self._save(source_errors=errors)
            self._build_event(state="paused", read=outcome.read, built=outcome.built)
        else:
            self._save(build_error=outcome.error, source_errors=errors)
            self._build_event(state="failed", error=outcome.error)
        self._changed()

    # --- What the mode does for the user --------------------------------------------------------

    async def memory_for(self, text: str, around: str = "", budget: int = 1200) -> tuple[str, str, str]:
        """(memory text, the user's style notes, the user's name) for a prompt; empty without a memory."""
        search = self.ensure_search()
        if search is None:
            return "", "", ""
        try:
            found = await search.query(text, around, budget)
        except RuntimeError_:
            return "", "", ""
        _summary, style = search.me()
        row = search.store.db.execute("SELECT name FROM entities WHERE id = 1").fetchone()
        name = row[0] if row and row[0] != "You" else ""
        return found.text, style, name


def _free(path: Path) -> int:
    p = path
    while not p.exists() and p != p.parent:
        p = p.parent
    try:
        return shutil.disk_usage(p).free
    except OSError:
        return 0
