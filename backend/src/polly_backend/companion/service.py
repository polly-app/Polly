"""The companion's settings and consent, the off switch, and "Delete my companion data".

Off means off: while `enabled` is false every companion route refuses (`deps.require_companion_on`)
and nothing is read or stored except these settings. Switching off closes every open companion
socket with 1008."""

import contextlib
import inspect
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any

from fastapi import WebSocket, status

from .models import CONSENT_VERSION, NAME_LIMIT, CompanionSettings, SettingsPatch
from .store import CompanionStore

log = logging.getLogger("polly.companion")


class CompanionError(Exception):
    """A refused change, in words the user can act on."""


def _clean(names: list[str]) -> list[str]:
    """Trimmed, no blanks, no repeats, each short enough."""
    seen: dict[str, None] = {}
    for name in names:
        name = name.strip()[:NAME_LIMIT]
        if name:
            seen.setdefault(name)
    return list(seen)


class CompanionService:
    def __init__(self, store: CompanionStore, fake: bool = False) -> None:
        self.store = store
        # `POLLY_COMPANION_FAKE`: later milestones swap in their stand-ins when this is true.
        self.fake = fake
        self._settings = store.load()
        self._sockets: set[WebSocket] = set()
        # Called by "Delete my companion data" before the folder goes (M6 adds the deletion of
        # the `kind: "companion"` agents here).
        self.delete_hooks: list[Callable[[], Awaitable[None] | None]] = []
        # Called when the companion is switched off (Private Intelligence stops its build and model).
        self.off_hooks: list[Callable[[], Awaitable[None] | None]] = []

    @property
    def settings(self) -> CompanionSettings:
        return self._settings

    @property
    def is_on(self) -> bool:
        return self._settings.enabled

    def wire(self) -> dict[str, Any]:
        from . import local

        return {**self._settings.wire(), "fake": self.fake, "consentCurrent": CONSENT_VERSION, "privateMode": local.is_on()}

    async def update(self, patch: SettingsPatch) -> CompanionSettings:
        changes = patch.model_dump(exclude_unset=True, exclude_none=True)
        for key in ("proactive_apps", "deny_apps"):
            if key in changes:
                changes[key] = _clean(changes[key])
        if changes.get("enabled") and self._settings.consent_version != CONSENT_VERSION:
            raise CompanionError("consent-required")
        from .. import harnesses

        if harnesses.never_offered(changes.get("brain_model") or ""):
            raise CompanionError("model-not-offered")
        # Another harness: its models and levels are other names, so the brain goes back to the
        # recommended pick unless this patch names one.
        if changes.get("harness", self._settings.harness) != self._settings.harness:
            changes.setdefault("brain_model", "")
            changes.setdefault("brain_effort", "")
        new = self._settings.model_copy(update=changes)
        self.store.save(new)
        self._settings = new
        if not new.enabled:
            await self.close_sockets()
            for hook in self.off_hooks:
                try:
                    result = hook()
                    if inspect.isawaitable(result):
                        await result
                except Exception:
                    log.exception("a companion off hook failed")
        return new

    async def accept_consent(self, version: int) -> CompanionSettings:
        if version != CONSENT_VERSION:
            raise CompanionError("consent-out-of-date")
        new = self._settings.model_copy(update={"consent_version": version})
        self.store.save(new)
        self._settings = new
        return new

    async def delete_data(self) -> list[str]:
        """Deletes everything. A hook that fails is logged and does not keep the folder from going.
        Returns the names of the hooks that failed (none when all went well)."""
        self._settings = self._settings.model_copy(update={"enabled": False})
        await self.close_sockets()
        failed: list[str] = []
        for hook in self.delete_hooks:
            try:
                result = hook()
                if inspect.isawaitable(result):
                    await result
            except Exception:
                log.exception("a companion delete hook failed")
                failed.append(getattr(hook, "__qualname__", repr(hook)))
        self.store.delete_all()
        self._settings = CompanionSettings()
        return failed

    # --- Open sockets --------------------------------------------------------------------------

    @contextlib.asynccontextmanager
    async def attach(self, ws: WebSocket) -> AsyncIterator[None]:
        """Every companion WebSocket route runs inside this, after it has accepted: switching the
        companion off then closes it with 1008."""
        self._sockets.add(ws)
        try:
            yield
        finally:
            self._sockets.discard(ws)

    async def close_sockets(self) -> None:
        for ws in list(self._sockets):
            with contextlib.suppress(Exception):
                await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        self._sockets.clear()
