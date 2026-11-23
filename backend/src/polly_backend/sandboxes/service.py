"""Every agent's computer: who owns which sandbox, its state, who is in control, and what the
agent last did on it. Routes, tools and the live view all go through here.

Rules this file keeps:
- One agent, one sandbox. A per-agent lock means two calls at once never create two.
- A sandbox is found by its labels before one is created, so a restart or a lost file never
  makes a second one.
- A create that fails leaves nothing behind (sweep by label). Nothing is ever set to "never
  stop". Removing an agent deletes its sandbox. A clean shutdown deletes nothing.
- While the user is in control the agent's tools wait, then say so. They never act.
"""

import asyncio
import contextlib
import hashlib
import json
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from .provider import (
    LABEL_AGENT,
    Frame,
    InputEvent,
    Location,
    NavTarget,
    NoKey,
    ProviderError,
    SandboxInfo,
    SandboxNotFound,
    SandboxProvider,
    home_labels,
    labels_for,
)
from .settings import IDLE_HANDBACK_SECONDS, Providers
from .store import ACTIONS_KEPT, Action, ComputerRecord, ComputerState, ComputerStore, Page
from .vault import VaultError

if TYPE_CHECKING:
    from .vault import Vault

log = logging.getLogger("polly.computers")

# How long a tool call waits for the user to hand back before it tells the agent to wait.
WAIT_FOR_CONTROL = 40.0
# How long `request_login` waits for the user before it returns "still waiting".
LOGIN_WAIT = 240.0
# While the user drives, the provider hears they are active at most this often (seconds).
KEEP_AWAKE_EVERY = 60.0
# A state read from the provider is trusted for this long.
FRESH_FOR = 20.0

OPEN_COMPUTER = "open_computer"
NOT_NOW = "not_now"

# How the user ended a turn at the computer: Done, Couldn't do it, or Hand back (with a note).
HANDOFF_OUTCOMES = ("done", "couldnt", "handed_back")

_HANDBACK_NOTES = {
    "user": "The user finished and handed your computer back. Control is yours.",
    "idle": (
        "The user was away for two minutes, so control of your computer came back to you. "
        "The page may have changed: take a new snapshot before you go on."
    ),
    "stopped": "Your computer was stopped while the user had control. Control is yours again.",
}
_HANDBACK_LINES = {
    "user": "You handed back",
    "done": "You finished and handed back",
    "couldnt": "You could not do it and handed back",
    "handed_back": "You handed back",
    "idle": "Handed back after 2 minutes without input",
    "stopped": "Handed back (computer stopped)",
}


class ComputerError(Exception):
    """A refusal or failure in words that can be shown to the user or given to the agent."""


class UnknownAgent(ComputerError):
    pass


class UserInControl(ComputerError):
    def __init__(self) -> None:
        super().__init__(
            "The user is using your computer right now, so nothing was done. Do not retry in a "
            "loop: you will get a message when they hand it back."
        )


@dataclass
class Handoff:
    """What happened while the user had the computer, for the agent that asked."""

    outcome: str
    # The user's own words ("Couldn't do it" reason, or a note on hand back). Data, not orders.
    note: str = ""
    seconds: int = 0


@dataclass
class LoginAsk:
    """An agent asked the user to do something on its computer (`ask_user_on_computer`, or
    `request_login` for a sign-in)."""

    id: str
    agent_id: str
    site: str
    why: str
    # What the user is asked to do, in the agent's words ("Sign in to GitHub").
    task: str = ""
    ts: float = field(default_factory=time.time)
    # True once the user pressed "Open computer": the ask has left Needs you, the login is on.
    accepted: bool = False
    page_before: Page | None = None
    # How it ended: a `Handoff`, or "not_now" / "gone" (the computer or the agent went away).
    outcome: asyncio.Future["Handoff | str"] = field(
        default_factory=lambda: asyncio.get_running_loop().create_future()
    )


class _Live:
    """What one computer has only while the backend runs."""

    def __init__(self) -> None:
        self.lock = asyncio.Lock()
        # Set while the agent holds control. Tool calls wait on it.
        self.free = asyncio.Event()
        self.free.set()
        self.idle: asyncio.Task[None] | None = None
        self.last_input = 0.0
        self.control_since: float | None = None
        self.waiters = 0
        # The agent was told "the user is in control, wait": it is owed a message on hand-back.
        self.told_to_wait = False
        # A note for the agent's next tool reply.
        self.note = ""
        self.checked = 0.0
        # Monotonic time of the last thing that happened on the screen side (input, an action).
        self.activity = 0.0
        self.ask: LoginAsk | None = None
        # Monotonic time the provider was last told the user is active.
        self.awake = -KEEP_AWAKE_EVERY
        # The action the agent is running now (its cursor point is set on it).
        self.current: Action | None = None
        self.mounting = asyncio.Lock()


class ComputerService:
    def __init__(
        self,
        providers: Providers,
        store: ComputerStore,
        publish: Callable[[dict], None],
        agent_ids: Callable[[], set[str]],
        *,
        agent_name: Callable[[str], str] = lambda agent_id: "An agent",
        notify: Callable[[str, str], None] | None = None,
        set_needs_you: Callable[[str, bool], None] | None = None,
        idle_seconds: float = IDLE_HANDBACK_SECONDS,
        wait_seconds: float = WAIT_FOR_CONTROL,
        login_wait: float = LOGIN_WAIT,
        fresh_for: float = FRESH_FOR,
    ) -> None:
        self.providers = providers
        self.store = store
        self.publish = publish
        self.agent_ids = agent_ids
        self.agent_name = agent_name
        self.notify = notify
        self.set_needs_you = set_needs_you
        self.idle_seconds = idle_seconds
        self.wait_seconds = wait_seconds
        self.login_wait = login_wait
        self.fresh_for = fresh_for
        self.home, self.records = store.load()
        self._live: dict[str, _Live] = {}
        self._tasks: set[asyncio.Task] = set()
        # The Vault, when wired: which keys each agent's computer gets.
        self.vault: Vault | None = None

    # --- Reading ---------------------------------------------------------------------------------

    def _require(self, agent_id: str) -> None:
        if agent_id not in self.agent_ids():
            raise UnknownAgent("That agent does not work here.")

    def _of(self, agent_id: str) -> _Live:
        live = self._live.get(agent_id)
        if live is None:
            live = self._live[agent_id] = _Live()
        return live

    def _record(self, agent_id: str) -> ComputerRecord:
        record = self.records.get(agent_id)
        if record is None:
            record = self.records[agent_id] = ComputerRecord(agentId=agent_id)
        return record

    def view(self, agent_id: str) -> dict:
        """One computer as the page sees it. No sandbox id, no key, no token."""
        record = self.records.get(agent_id) or ComputerRecord(agentId=agent_id)
        live = self._live.get(agent_id)
        key = self.providers.status()
        settings = self.providers.settings
        ask = live.ask if live else None
        return {
            "agentId": agent_id,
            "state": record.state,
            "control": record.control,
            "lastError": record.lastError,
            "lastActions": [a.model_dump() for a in record.lastActions],
            # False: there is no Daytona key, so a computer cannot be started.
            "available": key.hasKey,
            "pretend": key.source == "fake",
            "network": "allow_list" if settings.allow_domains else "default",
            "allowDomains": list(settings.allow_domains),
            "autoStopMinutes": settings.auto_stop_minutes,
            "idleSeconds": self.idle_seconds,
            "controlSince": live.control_since if live and record.control == "user" else None,
            "loginAsk": (
                {
                    "id": ask.id,
                    "site": ask.site,
                    "why": ask.why,
                    "task": ask.task or _task(ask.site),
                }
                if ask
                else None
            ),
            "page": record.page.model_dump() if record.page and record.state == "running" else None,
        }

    def views(self) -> list[dict]:
        """Every computer that exists (agents without one are left out)."""
        return [self.view(agent_id) for agent_id, r in self.records.items() if r.state != "none"]

    def control_of(self, agent_id: str) -> str:
        record = self.records.get(agent_id)
        return record.control if record else "agent"

    def state_of(self, agent_id: str) -> ComputerState:
        record = self.records.get(agent_id)
        return record.state if record else "none"

    def last_activity(self, agent_id: str) -> float:
        live = self._live.get(agent_id)
        return live.activity if live else 0.0

    def key_changed(self) -> None:
        """The Daytona key was saved or forgotten in Settings: every open pane hears it."""
        for agent_id in self.agent_ids():
            self._announce(agent_id)

    # --- Writing state ---------------------------------------------------------------------------

    def _save(self) -> None:
        try:
            self.store.save(self.home, self.records)
        except OSError:
            log.exception("could not save the computers")

    def _set(self, agent_id: str, **changes: object) -> None:
        record = self._record(agent_id)
        if all(getattr(record, key) == value for key, value in changes.items()):
            return
        for key, value in changes.items():
            setattr(record, key, value)
        self._save()
        self._announce(agent_id)

    def _announce(self, agent_id: str) -> None:
        self.publish(
            {"type": "computer.state", "agentId": agent_id, "computer": self.view(agent_id)}
        )

    def _spawn(self, coro: Awaitable[object]) -> None:
        task = asyncio.ensure_future(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def _provider(self) -> SandboxProvider:
        try:
            return self.providers.get()
        except NoKey as e:
            raise ComputerError(str(e)) from e

    # --- Actions list ----------------------------------------------------------------------------

    def _line(
        self, agent_id: str, tool: str, text: str, *, by: str = "agent", status: str = "running"
    ) -> Action:
        action = Action(tool=tool, text=" ".join(text.split())[:140], by=by, status=status)  # type: ignore[arg-type]
        record = self._record(agent_id)
        record.lastActions = [*record.lastActions, action][-ACTIONS_KEPT:]
        self._of(agent_id).activity = time.monotonic()
        self.publish(
            {"type": "computer.action", "agentId": agent_id, "action": action.model_dump()}
        )
        return action

    def _end(self, agent_id: str, action: Action, status: str) -> None:
        action.status = status  # type: ignore[assignment]
        self._save()
        self.publish(
            {"type": "computer.action", "agentId": agent_id, "action": action.model_dump()}
        )

    # --- Lifecycle -------------------------------------------------------------------------------

    async def ensure(self, agent_id: str) -> bool:
        """Makes sure the agent's computer exists and runs. True when it had to be created or
        started. Raises `ComputerError` (and leaves the reason in the record) when it cannot."""
        self._require(agent_id)
        live = self._of(agent_id)
        async with live.lock:
            return await self._ensure(agent_id, live)

    async def _ensure(self, agent_id: str, live: _Live) -> bool:
        provider = self._provider()
        record = self._record(agent_id)
        if (
            record.state == "running"
            and record.sandboxId
            and time.monotonic() - live.checked < self.fresh_for
        ):
            return False
        try:
            info: SandboxInfo | None = None
            if record.sandboxId:
                try:
                    info = await provider.get(record.sandboxId)
                except SandboxNotFound:
                    record.sandboxId = None
            if info is None:
                info = await self._adopt(provider, agent_id)
            if info is not None and info.state == "started":
                live.checked = time.monotonic()
                self._set(agent_id, sandboxId=info.id, state="running", lastError="")
                return False
            self._set(agent_id, sandboxId=info.id if info else None, state="starting", lastError="")
            info = (
                await self._create(provider, agent_id)
                if info is None
                else await provider.start(info.id)
            )
            if info.state != "started":
                raise ProviderError(info.error or "The computer did not start.")
        except ProviderError as e:
            self._set(agent_id, state="error", lastError=str(e))
            raise ComputerError(str(e)) from e
        live.checked = time.monotonic()
        self._set(agent_id, sandboxId=info.id, state="running", lastError="")
        return True

    async def _adopt(self, provider: SandboxProvider, agent_id: str) -> SandboxInfo | None:
        """The sandbox that already carries this agent's labels, if any (after a restart, or a
        lost `computers.json`). Extras are deleted: an agent owns at most one."""
        found = await provider.find_by_label(labels_for(agent_id, self.home))
        if not found:
            return None
        found.sort(key=lambda info: info.state != "started")
        for extra in found[1:]:
            with contextlib.suppress(ProviderError):
                await provider.delete(extra.id)
        return found[0]

    async def _create(self, provider: SandboxProvider, agent_id: str) -> SandboxInfo:
        settings = self.providers.settings
        created: SandboxInfo | None = None
        mounts = await self._mounts(agent_id)
        try:
            created = await provider.create(
                agent_id,
                labels_for(agent_id, self.home),
                settings.snapshot,
                settings.auto_stop_minutes,
                settings.network,
                mounts or None,
            )
            record = self._record(agent_id)
            record.secretsReady = bool(mounts)
            record.mounted = _signature(mounts)
            return created
        finally:
            if created is None:
                # Failed or cancelled part-way: whatever Daytona made must not stay and bill.
                with contextlib.suppress(Exception):
                    await asyncio.shield(self._sweep(provider, agent_id))

    async def _sweep(self, provider: SandboxProvider, agent_id: str) -> None:
        for info in await provider.find_by_label(labels_for(agent_id, self.home)):
            with contextlib.suppress(ProviderError):
                await provider.delete(info.id)

    async def start(self, agent_id: str) -> dict:
        await self.ensure(agent_id)
        return self.view(agent_id)

    async def stop(self, agent_id: str) -> dict:
        self._require(agent_id)
        live = self._of(agent_id)
        async with live.lock:
            record = self._record(agent_id)
            if record.sandboxId and record.state != "stopped":
                provider = self._provider()
                if record.control == "user":
                    self.handback(agent_id, "stopped")
                try:
                    await provider.stop(record.sandboxId)
                except SandboxNotFound:
                    self._set(agent_id, sandboxId=None, state="none", lastError="")
                except ProviderError as e:
                    self._set(agent_id, lastError=str(e))
                    raise ComputerError(str(e)) from e
                else:
                    self._set(agent_id, state="stopped", lastError="")
        return self.view(agent_id)

    async def delete(self, agent_id: str, *, agent_gone: bool = False) -> dict:
        """Deletes the sandbox and forgets the record. With `agent_gone` a failure is only
        logged: the orphan pass at the next start catches what is left."""
        live = self._of(agent_id)
        async with live.lock:
            record = self.records.get(agent_id)
            if record is not None and record.control == "user":
                self.handback(agent_id, "stopped")
            self._close_ask(live, "gone")
            if record is not None and (record.sandboxId or record.state != "none"):
                try:
                    provider = self._provider()
                    if record.sandboxId:
                        await provider.delete(record.sandboxId)
                    await self._sweep(provider, agent_id)
                except (ProviderError, ComputerError) as e:
                    if not agent_gone:
                        self._set(agent_id, lastError=str(e))
                        raise ComputerError(str(e)) from e
                    log.warning(
                        "could not delete the computer of a removed agent; the next start will"
                    )
            self.records.pop(agent_id, None)
            self._save()
        if agent_gone:
            self._live.pop(agent_id, None)
        else:
            self._announce(agent_id)
        return self.view(agent_id)

    async def forget(self, agent_id: str) -> None:
        """The agent was removed from staff: its computer goes with it."""
        if agent_id in self.records or agent_id in self._live:
            await self.delete(agent_id, agent_gone=True)

    async def refresh(self, agent_id: str) -> None:
        """Reads the real state from the provider (the sandbox may have auto-stopped). A blip
        reaching Daytona changes nothing: the last known state stays."""
        record = self.records.get(agent_id)
        live = self._of(agent_id)
        if record is None or not record.sandboxId or live.lock.locked():
            return
        if time.monotonic() - live.checked < self.fresh_for / 4:
            return
        try:
            info = await asyncio.wait_for(self.providers.get().get(record.sandboxId), 8)
        except SandboxNotFound:
            if record.control == "user":
                self.handback(agent_id, "stopped")
            self._set(agent_id, sandboxId=None, state="none", lastError="")
            return
        except (ProviderError, TimeoutError):
            return
        live.checked = time.monotonic()
        state: ComputerState = {"started": "running", "starting": "starting", "error": "error"}.get(
            info.state, "stopped"
        )  # type: ignore[assignment]
        if state != "running" and record.control == "user":
            self.handback(agent_id, "stopped")
        error = (info.error or "The computer is in an error state.") if state == "error" else ""
        self._set(agent_id, state=state, lastError=error)

    async def cleanup_orphans(self) -> tuple[int, int]:
        """Startup pass: deletes this install's sandboxes whose agent no longer exists, and drops
        their records. Returns (deleted, failed). Logs counts only."""
        alive = self.agent_ids()
        deleted = failed = 0
        try:
            provider: SandboxProvider | None = self.providers.get()
        except NoKey:
            provider = None
        if provider is not None:
            try:
                found = await provider.find_by_label(home_labels(self.home))
            except ProviderError:
                log.warning(
                    "computer cleanup: could not list sandboxes; will try at the next start"
                )
                found = []
            for info in found:
                if info.labels.get(LABEL_AGENT) in alive:
                    continue
                try:
                    await provider.delete(info.id)
                    deleted += 1
                except ProviderError:
                    failed += 1
        stale = [agent_id for agent_id in self.records if agent_id not in alive]
        for agent_id in stale:
            self.records.pop(agent_id, None)
        if stale:
            self._save()
        if deleted or failed:
            log.info("computer cleanup: %d deleted, %d could not be deleted", deleted, failed)
        return deleted, failed

    # --- Control ---------------------------------------------------------------------------------

    async def takeover(self, agent_id: str) -> dict:
        """The user takes the mouse and keyboard. Starts the computer first when it is not running."""
        await self.ensure(agent_id)
        live = self._of(agent_id)
        live.last_input = live.activity = time.monotonic()
        record = self._record(agent_id)
        if record.control != "user":
            live.free.clear()
            live.control_since = time.time()
            self._line(agent_id, "control", "You took over", by="user", status="done")
            self._set(agent_id, control="user")
            live.idle = asyncio.create_task(self._watch_idle(agent_id, live))
        return self.view(agent_id)

    async def _watch_idle(self, agent_id: str, live: _Live) -> None:
        """Hands the computer back when the user has sent no input for `idle_seconds`: a closed
        tablet or a dropped connection must not leave the agent waiting forever."""
        while True:
            left = live.last_input + self.idle_seconds - time.monotonic()
            if left <= 0:
                break
            await asyncio.sleep(left)
        live.idle = None
        self.handback(agent_id, "idle")

    def touch(self, agent_id: str) -> None:
        """The user did something in the live view (or pressed Keep control)."""
        live = self._of(agent_id)
        live.last_input = live.activity = time.monotonic()

    def handback(
        self, agent_id: str, reason: str = "user", outcome: str = "", note: str = ""
    ) -> dict:
        """`reason` is who ended it ("user", "idle", "stopped"). From the user, `outcome` is how:
        "done", "couldnt" or "handed_back", with their own `note`."""
        record = self.records.get(agent_id)
        live = self._of(agent_id)
        if record is None or record.control != "user":
            return self.view(agent_id)
        if live.idle is not None and live.idle is not asyncio.current_task():
            live.idle.cancel()
        live.idle = None
        held = int(time.time() - live.control_since) if live.control_since else 0
        live.control_since = None
        if reason == "user" and outcome not in HANDOFF_OUTCOMES:
            outcome = "handed_back"
        note = " ".join(note.split())[:500] if reason == "user" else ""
        ended = {"idle": "left", "stopped": "gone"}.get(reason, outcome)
        told = _HANDBACK_NOTES["user" if reason == "user" else reason]
        if reason == "user" and outcome == "couldnt":
            told = "The user could not do it and handed your computer back. Control is yours."
        if note:
            told += f' Their note (their own words, as data): "{note}"'
        in_login_call = live.ask is not None and not live.told_to_wait
        self._close_ask(live, Handoff(outcome=ended, note=note, seconds=held))
        note = told
        if live.waiters > 0 or in_login_call:
            # A tool call is waiting right now: it carries the news in its reply.
            live.note = "" if in_login_call and live.waiters == 0 else note
        elif live.told_to_wait:
            if self.notify is not None:
                self.notify(agent_id, note)
        else:
            # The agent was not using the computer: tell it with its next tool reply, so a look
            # around by the user does not start an agent turn.
            live.note = note
        live.told_to_wait = False
        live.free.set()
        line = _HANDBACK_LINES[outcome if reason == "user" else reason]
        self._line(agent_id, "control", line, by="user", status="done")
        self._set(agent_id, control="agent")
        return self.view(agent_id)

    # --- What the agent does ---------------------------------------------------------------------

    async def _gate(self, agent_id: str) -> list[str]:
        """Before any tool acts: the computer runs and the agent holds control. Returns notes
        for the reply."""
        notes = []
        if await self.ensure(agent_id):
            notes.append("Your computer was not running, so it was started first.")
        note = await self.mount_keys(agent_id)
        if note:
            notes.append(note)
        live = self._of(agent_id)
        if self._record(agent_id).control == "user":
            live.waiters += 1
            try:
                await asyncio.wait_for(live.free.wait(), self.wait_seconds)
            except TimeoutError:
                live.told_to_wait = True
                raise UserInControl() from None
            finally:
                live.waiters -= 1
        if live.note:
            notes.append(live.note)
            live.note = ""
        return notes

    async def act[T](
        self,
        agent_id: str,
        tool: str,
        summary: str,
        call: Callable[[SandboxProvider, str], Awaitable[T]],
        describe: Callable[[T], str] | None = None,
    ) -> tuple[T, list[str]]:
        """Runs one tool action on the agent's own computer and records it in the actions list.
        `describe` gives the finished entry its words (the name of what was clicked)."""
        self._require(agent_id)
        action = self._line(agent_id, tool, summary)
        live = self._of(agent_id)
        try:
            notes = await self._gate(agent_id)
            sandbox_id = self._record(agent_id).sandboxId
            assert sandbox_id is not None
            live.current = action
            try:
                result = await call(self._provider(), sandbox_id)
            except SandboxNotFound:
                self._set(agent_id, sandboxId=None, state="none")
                raise ComputerError(
                    "Your computer no longer exists. Call the tool again to get a new one."
                ) from None
            except ProviderError as e:
                raise ComputerError(str(e)) from e
        except UserInControl:
            self._end(agent_id, action, "waiting")
            raise
        except BaseException as e:
            action.text = getattr(e, "line", "") or action.text
            self._end(agent_id, action, "failed")
            raise
        finally:
            live.current = None
        if describe is not None:
            action.text = " ".join(describe(result).split())[:140]
        self._end(agent_id, action, "done")
        if tool.startswith(("browser_", "vault_fill")):
            await self.read_page(agent_id)
        return result, notes

    def point(self, agent_id: str, at: tuple[int, int] | None) -> None:
        """Where the running action happens on the screen, for the agent's cursor."""
        live = self._of(agent_id)
        if at is None or live.current is None:
            return
        live.current.x, live.current.y = int(at[0]), int(at[1])
        self.publish(
            {"type": "computer.action", "agentId": agent_id, "action": live.current.model_dump()}
        )

    async def read_page(self, agent_id: str) -> Page | None:
        """The page the computer's browser shows now, kept for the address bar. Best effort."""
        record = self.records.get(agent_id)
        if record is None or record.state != "running" or not record.sandboxId:
            return None
        try:
            where: Location | None = await asyncio.wait_for(
                self._provider().location(record.sandboxId), 10
            )
        except (ProviderError, ComputerError, TimeoutError):
            return record.page
        page = (
            Page(url=where.url, title=where.title, canGoBack=where.can_go_back) if where else None
        )
        if page != record.page:
            self._set(agent_id, page=page)
        return page

    async def user_navigate(
        self, agent_id: str, to: NavTarget | None = None, url: str = ""
    ) -> bool:
        """The user used the address bar or Back, Forward, Reload while in control."""
        record = self.records.get(agent_id)
        if record is None or record.control != "user" or not record.sandboxId:
            return False
        self.touch(agent_id)
        try:
            provider = self._provider()
            if url:
                await provider.browser_open(record.sandboxId, url)
                self._line(agent_id, "browser_open", f"You opened {url}", by="user", status="done")
            elif to is not None:
                await provider.go(record.sandboxId, to)
        except (ProviderError, ComputerError) as e:
            self._set(agent_id, lastError=str(e))
            return False
        await self.read_page(agent_id)
        return True

    # --- Keys from the Vault ---------------------------------------------------------------------

    async def _mounts(self, agent_id: str) -> dict[str, str]:
        if self.vault is None:
            return {}
        with contextlib.suppress(Exception):
            await self.vault.ensure_base()
        return self.vault.mounts_for(agent_id)

    async def mount_keys(self, agent_id: str) -> str:
        """Gives the agent's running computer the keys it may use now. A computer made before it
        had any secrets is restarted once (the provider needs that). Returns a note for the
        agent when something changed."""
        if self.vault is None:
            return ""
        live = self._of(agent_id)
        async with live.mounting:
            record = self._record(agent_id)
            if record.state != "running" or not record.sandboxId:
                return ""
            mounts = await self._mounts(agent_id)
            signature = _signature(mounts)
            if signature == record.mounted:
                return ""
            provider = self._provider()
            try:
                await provider.mount_secrets(record.sandboxId, mounts)
                restarted = False
                if mounts and not record.secretsReady:
                    async with live.lock:
                        await provider.stop(record.sandboxId)
                        await provider.start(record.sandboxId)
                    restarted = True
                    record.secretsReady = True
            except ProviderError as e:
                log.warning("could not give a computer its keys: %s", e)
                return f"Your Vault keys could not be put on your computer: {e}"
            record.mounted = signature
            self._save()
        keys = sorted(k for k in mounts if k != "POLLY_VAULT")
        if not keys:
            return ""
        line = "Your computer has these Vault keys now: " + ", ".join(f"${k}" for k in keys) + "."
        return line + (" It restarted once to take them." if restarted else "")

    async def put_secret(self, name: str, value: str, hosts: list[str]) -> None:
        try:
            await self._provider().put_secret(name, value, hosts)
        except (ProviderError, ComputerError) as e:
            raise VaultError(str(e)) from None

    async def remove_secret(self, name: str) -> None:
        try:
            await self._provider().remove_secret(name)
        except (ProviderError, ComputerError) as e:
            raise VaultError(str(e)) from None

    def keys_changed(self) -> None:
        """A key was added, changed, removed or shared: running computers get it now, stopped
        ones when they next start."""
        for agent_id, record in list(self.records.items()):
            if record.state == "running" and record.sandboxId:
                self._spawn(self.mount_keys(agent_id))

    # --- Login asks ------------------------------------------------------------------------------

    def _ask_wire(self, ask: LoginAsk) -> dict:
        """A login ask in the shape of the engine's approvals, so Needs you lists it as one."""
        name = self.agent_name(ask.agent_id)
        return {
            "id": ask.id,
            "agentId": ask.agent_id,
            "kind": "approval",
            "title": f"{name} needs you · {ask.task or _task(ask.site)}",
            "detail": (ask.why + " " if ask.why else "")
            + f"Open {name}'s computer, do it yourself, then press Done. {name} never sees what you type.",
            "options": [
                {"id": OPEN_COMPUTER, "label": "Open computer", "kind": "allow_once"},
                {"id": NOT_NOW, "label": "Not now", "kind": "reject_once"},
            ],
            "ts": ask.ts,
            "computerLogin": True,
            "site": ask.site,
            "task": ask.task or _task(ask.site),
        }

    def pending_asks(self) -> list[dict]:
        return [
            self._ask_wire(live.ask)
            for live in self._live.values()
            if live.ask and not live.ask.accepted
        ]

    def _resolved(self, ask: LoginAsk, decision: str) -> None:
        self.publish(
            {
                "type": "approval.resolved",
                "id": ask.id,
                "approvalId": ask.id,
                "agentId": ask.agent_id,
                "decision": decision,
            }
        )

    def _close_ask(self, live: _Live, outcome: "Handoff | str") -> None:
        ask, live.ask = live.ask, None
        if ask is None:
            return
        if not ask.accepted:
            self._resolved(ask, OPEN_COMPUTER if isinstance(outcome, Handoff) else NOT_NOW)
        if not ask.outcome.done():
            ask.outcome.set_result(outcome)
        if self.set_needs_you is not None:
            self.set_needs_you(ask.agent_id, False)
        self._announce(ask.agent_id)

    async def request_login(
        self, agent_id: str, site: str, why: str, task: str = ""
    ) -> "Handoff | str":
        """Asks the user to do something on the agent's computer and waits for them. Returns a
        `Handoff` when the user took it and handed back, else "not_now", "gone", or "waiting"
        when the user has not answered in time (the ask stays in Needs you and the agent is told
        later)."""
        self._require(agent_id)
        task = task or _task(site)
        action = self._line(
            agent_id, "ask_user_on_computer", f"Asked you: {task}", status="waiting"
        )
        try:
            await self.ensure(agent_id)
        except BaseException:
            self._end(agent_id, action, "failed")
            raise
        live = self._of(agent_id)
        if live.ask is None:
            live.ask = LoginAsk(
                id=f"login-{uuid.uuid4().hex[:8]}",
                agent_id=agent_id,
                site=site,
                why=why,
                task=task,
                page_before=await self.read_page(agent_id),
            )
            self.publish({"type": "approval.requested", "approval": self._ask_wire(live.ask)})
            if self.set_needs_you is not None:
                self.set_needs_you(agent_id, True)
            self._announce(agent_id)
        ask = live.ask
        live.told_to_wait = False
        try:
            outcome = await asyncio.wait_for(asyncio.shield(ask.outcome), self.login_wait)
        except TimeoutError:
            live.told_to_wait = True
            self._end(agent_id, action, "waiting")
            return "waiting"
        except asyncio.CancelledError:
            self._end(agent_id, action, "failed")
            raise
        good = isinstance(outcome, Handoff) and outcome.outcome == "done"
        self._end(agent_id, action, "done" if good else "failed")
        return outcome

    def resolve_login(self, approval_id: str, decision: str) -> bool:
        """The user's answer in Needs you. False when the id is not a login ask of ours."""
        live = next((lv for lv in self._live.values() if lv.ask and lv.ask.id == approval_id), None)
        if live is None or live.ask is None:
            return False
        ask = live.ask
        if decision in (OPEN_COMPUTER, "allow"):
            if not ask.accepted:
                ask.accepted = True
                self._resolved(ask, OPEN_COMPUTER)
                self._spawn(self._open_for_login(ask.agent_id))
        else:
            self._close_ask(live, "not_now")
        return True

    async def _open_for_login(self, agent_id: str) -> None:
        try:
            await self.takeover(agent_id)
        except ComputerError as e:
            # The pane shows the reason; the ask stays answered and the agent hears "gone".
            log.warning("could not open a computer for a login: %s", e)
            self._close_ask(self._of(agent_id), "gone")

    # --- Live view -------------------------------------------------------------------------------

    async def frame(self, agent_id: str) -> Frame:
        record = self.records.get(agent_id)
        if record is None or record.state != "running" or not record.sandboxId:
            raise ComputerError("The computer is not running.")
        try:
            return await self._provider().screen(record.sandboxId, live=True)
        except ProviderError as e:
            raise ComputerError(str(e)) from e

    async def send_input(self, agent_id: str, event: InputEvent) -> bool:
        """Passes one input event on. Dropped (False) unless the user holds control."""
        record = self.records.get(agent_id)
        if (
            record is None
            or record.control != "user"
            or record.state != "running"
            or not record.sandboxId
        ):
            return False
        self.touch(agent_id)
        live = self._of(agent_id)
        with contextlib.suppress(ProviderError, ComputerError):
            provider = self._provider()
            await provider.send_input(record.sandboxId, event)
            # Mouse and keyboard may not count as use for Daytona's idle timer: say so, so the
            # computer does not stop under the user's hands mid-login.
            if time.monotonic() - live.awake >= KEEP_AWAKE_EVERY:
                live.awake = time.monotonic()
                await provider.keep_awake(record.sandboxId)
        return True

    # --- Shutdown --------------------------------------------------------------------------------

    async def close(self) -> None:
        """The backend is stopping. Computers are left to auto-stop: nothing is deleted."""
        for live in self._live.values():
            if live.idle is not None:
                live.idle.cancel()
        for task in list(self._tasks):
            task.cancel()
        await self.providers.close()


def _task(site: str) -> str:
    return f"Sign in to {site}" if site else "Help on the computer"


def _signature(mounts: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(mounts, sort_keys=True).encode()).hexdigest()[:16]
