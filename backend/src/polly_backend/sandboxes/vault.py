"""The Vault: keys, website logins and personal details that agents use without seeing them.

Rules this file keeps:
- A value is written to the macOS Keychain and nowhere else on this Mac: not `vault.json`, not
  a log, an event, a transcript or a tool reply. The page never gets a value back either: a key
  shows its last four characters, a password shows nothing.
- A key also becomes a provider secret (Daytona Secrets) limited to the hosts the user named.
  An agent's computer gets only its placeholder in an environment variable; the provider's proxy
  puts the real value into HTTPS request headers to those hosts.
- A login or a detail is typed into a page by the backend (`vault_fill`), only after the page's
  address matches the login's site and the field is the right kind of field.
- An agent may use an item only when the item says so (every agent, or chosen ones). Every use
  is recorded on the item.
"""

import asyncio
import contextlib
import json
import logging
import re
import secrets
import time
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Literal, Protocol
from urllib.parse import urlparse

from pydantic import BaseModel, Field

from ..agents.store import _read_json, _write_json

log = logging.getLogger("polly.vault")

Kind = Literal["key", "login", "details"]
Match = Literal["address", "site"]

# The personal details an agent may type into forms, in the order the page shows them.
DETAIL_FIELDS: dict[str, str] = {
    "name": "Full name",
    "email": "Email",
    "phone": "Phone",
    "company": "Company",
    "address": "Street address",
    "city": "City",
    "postcode": "Postcode",
    "country": "Country",
    "taxId": "Tax ID",
}
USES_KEPT = 20
KEYCHAIN_SERVICE = "Polly Vault"
_ENV_NAME = re.compile(r"^[A-Z][A-Z0-9_]{1,63}$")
_HOST = re.compile(r"^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,63}$")
# Environment variables a key may not take over.
_RESERVED = {"PATH", "HOME", "USER", "SHELL", "PWD", "LANG", "TERM", "DISPLAY", "POLLY_VAULT"}


class VaultError(Exception):
    """A refusal in words that can be shown to the user or given to the agent."""


class Use(BaseModel):
    agentId: str
    ts: float = Field(default_factory=time.time)
    what: str


class VaultItem(BaseModel):
    """One item as Polly remembers it. Never holds a value."""

    id: str = Field(default_factory=lambda: f"vault-{uuid.uuid4().hex[:10]}")
    kind: Kind
    # Key: the environment variable (ELEVENLABS_API_KEY). Login and details: a label ("GitHub").
    name: str
    # Key: what it is for, in the user's words.
    note: str = ""
    # Key: the hosts it may be sent to.
    hosts: list[str] = Field(default_factory=list)
    # Login: the site's host, and whether the whole site or only that address may use it.
    site: str = ""
    match: Match = "site"
    username: str = ""
    # Details: the fields that have a value.
    fields: list[str] = Field(default_factory=list)
    # "all", or the ids of the agents that may use it.
    agents: Literal["all"] | list[str] = "all"
    # Key: its last four characters, so the user can tell keys apart.
    hint: str = ""
    createdAt: float = Field(default_factory=time.time)
    updatedAt: float = Field(default_factory=time.time)
    uses: list[Use] = Field(default_factory=list)
    # Key: whether the provider has it, and why not when it does not.
    synced: bool = False
    syncError: str = ""


class NewItem(BaseModel):
    kind: Kind
    name: str = Field(min_length=1, max_length=80)
    note: str = Field(default="", max_length=300)
    hosts: list[str] = Field(default_factory=list, max_length=20)
    site: str = Field(default="", max_length=300)
    match: Match = "site"
    username: str = Field(default="", max_length=200)
    agents: Literal["all"] | list[str] = "all"
    # Key or login password: the secret itself.
    value: str = Field(default="", max_length=20_000)
    # Details: field -> value.
    details: dict[str, str] = Field(default_factory=dict)


class ItemPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    note: str | None = Field(default=None, max_length=300)
    hosts: list[str] | None = Field(default=None, max_length=20)
    site: str | None = Field(default=None, max_length=300)
    match: Match | None = None
    username: str | None = Field(default=None, max_length=200)
    agents: Literal["all"] | list[str] | None = None
    # A new value replaces the old one. Empty means "keep it".
    value: str = Field(default="", max_length=20_000)
    details: dict[str, str] | None = None


class Values(Protocol):
    """Where values live. The Keychain on a Mac; memory in tests."""

    def get(self, item_id: str) -> str | None: ...

    def set(self, item_id: str, value: str) -> None: ...

    def delete(self, item_id: str) -> None: ...


class KeychainValues:
    def get(self, item_id: str) -> str | None:
        import keyring

        return keyring.get_password(KEYCHAIN_SERVICE, item_id)

    def set(self, item_id: str, value: str) -> None:
        import keyring

        keyring.set_password(KEYCHAIN_SERVICE, item_id, value)

    def delete(self, item_id: str) -> None:
        import keyring
        from keyring.errors import PasswordDeleteError

        with contextlib.suppress(PasswordDeleteError):
            keyring.delete_password(KEYCHAIN_SERVICE, item_id)


class MemoryValues:
    def __init__(self) -> None:
        self.values: dict[str, str] = {}

    def get(self, item_id: str) -> str | None:
        return self.values.get(item_id)

    def set(self, item_id: str, value: str) -> None:
        self.values[item_id] = value

    def delete(self, item_id: str) -> None:
        self.values.pop(item_id, None)


class Secrets(Protocol):
    """What the Vault needs from the computers: the provider's secret store, and a way to give
    running computers the keys they may now use. Failures raise `VaultError`."""

    async def put_secret(self, name: str, value: str, hosts: list[str]) -> None: ...

    async def remove_secret(self, name: str) -> None: ...

    def keys_changed(self) -> None: ...


def host_of(address: str) -> str:
    """The host of a web address or a bare host, lower case, without "www."."""
    text = address.strip().lower()
    host = urlparse(text if "://" in text else f"https://{text}").hostname or ""
    return host.removeprefix("www.")


def clean_hosts(hosts: list[str]) -> list[str]:
    out: list[str] = []
    for raw in hosts:
        text = raw.strip().lower()
        wild = text.startswith("*.")
        host = host_of(text[2:] if wild else text)
        host = f"*.{host}" if wild else host
        if not _HOST.match(host):
            raise VaultError(f'"{raw.strip()}" is not a host name (for example api.elevenlabs.io).')
        if host not in out:
            out.append(host)
    return out


def site_matches(item: VaultItem, url: str) -> bool:
    host = host_of(url)
    site = host_of(item.site)
    if not host or not site:
        return False
    if item.match == "address":
        return host == site
    return host == site or host.endswith("." + site)


class AskSecret:
    """An agent asked the user for a key it does not have (`request_secret`)."""

    def __init__(self, agent_id: str, name: str, why: str, hosts: list[str]) -> None:
        self.id = f"secret-{uuid.uuid4().hex[:8]}"
        self.agent_id = agent_id
        self.name = name
        self.why = why
        self.hosts = hosts
        self.ts = time.time()
        # "saved", "declined" or "gone".
        self.outcome: asyncio.Future[str] = asyncio.get_running_loop().create_future()


class Vault:
    def __init__(
        self,
        root: Path,
        values: Values,
        publish: Callable[[dict], None],
        *,
        home: Callable[[], str],
        agent_name: Callable[[str], str] = lambda agent_id: "An agent",
        set_needs_you: Callable[[str, bool], None] | None = None,
        ask_wait: float = 240.0,
    ) -> None:
        self.path = root / "vault.json"
        self.values = values
        self.publish = publish
        self.home = home
        self.agent_name = agent_name
        self.set_needs_you = set_needs_you
        self.ask_wait = ask_wait
        self.secrets: Secrets | None = None
        self.items: dict[str, VaultItem] = {}
        self.base_secret = ""
        self.asks: dict[str, AskSecret] = {}
        self._cache: dict[str, str] = {}
        self._lock = asyncio.Lock()
        self._load()

    # --- Storage ---------------------------------------------------------------------------------

    def _load(self) -> None:
        raw = _read_json(self.path)
        raw = raw if isinstance(raw, dict) else {}
        for row in raw.get("items", []) if isinstance(raw.get("items"), list) else []:
            try:
                item = VaultItem.model_validate(row)
            except ValueError:
                continue
            self.items[item.id] = item
        base = raw.get("baseSecret")
        self.base_secret = base if isinstance(base, str) else ""

    def _save(self) -> None:
        rows = [i.model_dump() for i in self.items.values()]
        try:
            _write_json(self.path, {"version": 1, "items": rows, "baseSecret": self.base_secret})
        except OSError:
            log.exception("could not save the vault")

    def _value(self, item_id: str) -> str:
        if item_id not in self._cache:
            self._cache[item_id] = self.values.get(item_id) or ""
        return self._cache[item_id]

    def _set_value(self, item_id: str, value: str) -> None:
        self.values.set(item_id, value)
        self._cache[item_id] = value

    def _changed(self) -> None:
        self._save()
        self.publish({"type": "vault.changed", "items": self.view()})

    # --- Reading ---------------------------------------------------------------------------------

    def view(self) -> list[dict]:
        """Every item as the page sees it: no values."""
        return [i.model_dump() for i in sorted(self.items.values(), key=lambda i: i.createdAt)]

    def may_use(self, item: VaultItem, agent_id: str) -> bool:
        return item.agents == "all" or agent_id in item.agents

    def for_agent(self, agent_id: str) -> list[VaultItem]:
        return [i for i in self.items.values() if self.may_use(i, agent_id)]

    def secret_name(self, item: VaultItem) -> str:
        return f"polly-{self.home()}-{item.id}"

    def mounts_for(self, agent_id: str) -> dict[str, str]:
        """Environment variable -> provider secret, for every key this agent may use. Always has
        the base secret, so a computer made with it never needs a restart to take keys later."""
        mounts = {"POLLY_VAULT": self.base_secret} if self.base_secret else {}
        for item in self.for_agent(agent_id):
            if item.kind == "key" and item.synced:
                mounts[item.name] = self.secret_name(item)
        return mounts

    def scrub_values(self, agent_id: str) -> list[tuple[str, str]]:
        """(value, label) pairs that must never show in this agent's tool replies."""
        out = []
        for item in self.for_agent(agent_id):
            if item.kind == "details":
                continue
            value = self._value(item.id)
            if len(value) >= 4:
                out.append((value, item.name))
        return out

    def find(self, agent_id: str, ref: str) -> VaultItem:
        """An item this agent may use, by id or name (case does not matter)."""
        wanted = ref.strip().lower()
        for item in self.for_agent(agent_id):
            if wanted in (item.id.lower(), item.name.lower()):
                return item
        raise VaultError(
            f'There is no "{ref.strip()}" in the Vault that you may use. Call vault_list to see what there is.'
        )

    def listing(self, agent_id: str) -> list[dict]:
        """What `vault_list` tells an agent: names, kinds, where they may go. Never values."""
        rows = []
        for item in self.for_agent(agent_id):
            if item.kind == "key":
                rows.append(
                    {
                        "item": item.name,
                        "kind": "key",
                        "for": item.note,
                        "env": f"${item.name}",
                        "hosts": item.hosts,
                        "ready": item.synced,
                        "use": (
                            f"Send ${item.name} in a request header over HTTPS to "
                            f"{', '.join(item.hosts)}. It is a placeholder that only works there."
                            if item.synced
                            else "Not on your computer yet: "
                            + (item.syncError or "try again soon.")
                        ),
                    }
                )
            elif item.kind == "login":
                rows.append(
                    {
                        "item": item.name,
                        "kind": "login",
                        "site": item.site,
                        "wholeSite": item.match == "site",
                        "username": item.username,
                        "use": "vault_fill with part username or password, on that site's sign-in page.",
                    }
                )
            else:
                rows.append(
                    {
                        "item": item.name,
                        "kind": "details",
                        "parts": item.fields,
                        "use": "vault_fill with one of the parts to type it into a form field.",
                    }
                )
        return rows

    # --- Writing ---------------------------------------------------------------------------------

    def _check(self, item: VaultItem, *, value: str, details: dict[str, str] | None) -> None:
        if item.kind == "key":
            item.name = item.name.strip().upper().replace(" ", "_").replace("-", "_")
            if not _ENV_NAME.match(item.name) or item.name in _RESERVED:
                raise VaultError(
                    "A key's name is an environment variable in capitals, like ELEVENLABS_API_KEY."
                )
            if any(
                i.kind == "key" and i.name == item.name and i.id != item.id
                for i in self.items.values()
            ):
                raise VaultError(f"There is already a key called {item.name}.")
            item.hosts = clean_hosts(item.hosts)
            if not item.hosts:
                raise VaultError(
                    "Name at least one host the key may be sent to, for example api.elevenlabs.io."
                )
        elif item.kind == "login":
            item.name = " ".join(item.name.split())
            item.site = host_of(item.site)
            if not item.site or not _HOST.match(item.site):
                raise VaultError("Give the site's address, for example github.com.")
            item.username = item.username.strip()
        else:
            item.name = " ".join(item.name.split())
            if details is not None:
                unknown = set(details) - set(DETAIL_FIELDS)
                if unknown:
                    raise VaultError(f"Unknown detail: {min(unknown)}.")
        if isinstance(item.agents, list):
            item.agents = sorted({a for a in item.agents if a})

    async def create(self, body: NewItem) -> VaultItem:
        item = VaultItem(
            kind=body.kind,
            name=body.name,
            note=body.note.strip(),
            hosts=body.hosts,
            site=body.site,
            match=body.match,
            username=body.username,
            agents=body.agents,
        )
        self._check(item, value=body.value, details=body.details)
        if item.kind in ("key", "login") and not body.value:
            raise VaultError("Type the key." if item.kind == "key" else "Type the password.")
        if item.kind == "details":
            details = {k: v.strip() for k, v in body.details.items() if v.strip()}
            if not details:
                raise VaultError("Fill in at least one detail.")
            item.fields = [f for f in DETAIL_FIELDS if f in details]
            self._set_value(item.id, json.dumps(details))
        else:
            self._set_value(item.id, body.value)
            if item.kind == "key":
                item.hint = body.value[-4:] if len(body.value) >= 12 else ""
        self.items[item.id] = item
        if item.kind == "key":
            await self._sync(item)
        self._changed()
        return item

    async def update(self, item_id: str, body: ItemPatch) -> VaultItem:
        item = self.items.get(item_id)
        if item is None:
            raise VaultError("That item is not in the Vault any more.")
        changes = body.model_dump(exclude_unset=True, exclude={"value", "details"})
        draft = item.model_copy(update={k: v for k, v in changes.items() if v is not None})
        self._check(draft, value=body.value, details=body.details)
        renamed = item.kind == "key" and draft.name != item.name
        resync = item.kind == "key" and (bool(body.value) or draft.hosts != item.hosts)
        if body.value:
            if item.kind == "details":
                raise VaultError("Details are changed one by one.")
            self._set_value(item.id, body.value)
            if item.kind == "key":
                draft.hint = body.value[-4:] if len(body.value) >= 12 else ""
        if item.kind == "details" and body.details is not None:
            details = {k: v.strip() for k, v in body.details.items() if v.strip()}
            if not details:
                raise VaultError("Keep at least one detail, or remove the item.")
            draft.fields = [f for f in DETAIL_FIELDS if f in details]
            self._set_value(item.id, json.dumps(details))
        draft.updatedAt = time.time()
        self.items[item.id] = draft
        if resync:
            await self._sync(draft)
        if renamed or resync or draft.agents != item.agents:
            self._keys_changed()
        self._changed()
        return draft

    async def delete(self, item_id: str) -> None:
        item = self.items.pop(item_id, None)
        if item is None:
            return
        self.values.delete(item_id)
        self._cache.pop(item_id, None)
        if item.kind == "key" and self.secrets is not None:
            try:
                await self.secrets.remove_secret(self.secret_name(item))
            except VaultError as e:
                log.warning("could not remove a key from the computers' secret store: %s", e)
            self._keys_changed()
        self._changed()

    def _keys_changed(self) -> None:
        if self.secrets is not None:
            self.secrets.keys_changed()

    async def _sync(self, item: VaultItem) -> None:
        """Puts a key into the provider's secret store, limited to its hosts."""
        if self.secrets is None:
            item.synced, item.syncError = False, "Computers are not set up."
            return
        try:
            await self.ensure_base()
            await self.secrets.put_secret(self.secret_name(item), self._value(item.id), item.hosts)
        except VaultError as e:
            item.synced, item.syncError = False, _plain(e)
            return
        item.synced, item.syncError = True, ""
        self._keys_changed()

    async def ensure_base(self) -> str:
        """The one secret every computer is made with, so keys can be added without a restart.
        Its value is random and it may only be sent to a host that does not exist."""
        async with self._lock:
            if self.base_secret or self.secrets is None:
                return self.base_secret
            name = f"polly-{self.home()}-base"
            await self.secrets.put_secret(name, secrets.token_urlsafe(24), ["vault.polly.invalid"])
            self.base_secret = name
            self._save()
            return name

    async def resync(self) -> None:
        """Keys that could not reach the provider (no Daytona key yet, a blip) try again."""
        pending = [i for i in self.items.values() if i.kind == "key" and not i.synced]
        for item in pending:
            await self._sync(item)
        if pending:
            self._changed()

    def used(self, item: VaultItem, agent_id: str, what: str) -> None:
        item.uses = [*item.uses, Use(agentId=agent_id, what=what[:160])][-USES_KEPT:]
        self._changed()

    def fill_value(self, item: VaultItem, part: str) -> str:
        """The value `vault_fill` types. Only the backend calls this."""
        if item.kind == "login":
            if part == "username":
                return item.username
            if part == "password":
                return self._value(item.id)
            raise VaultError('For a login, part is "username" or "password".')
        if item.kind == "details":
            try:
                details = json.loads(self._value(item.id) or "{}")
            except ValueError:
                details = {}
            value = details.get(part) if isinstance(details, dict) else None
            if not isinstance(value, str) or not value:
                parts = ", ".join(item.fields) or "none"
                raise VaultError(f'"{item.name}" has no {part!r}. It has: {parts}.')
            return value
        raise VaultError(
            f"{item.name} is a key: it is already on your computer as ${item.name}. Use it in a "
            "request header, never in a page."
        )

    # --- Asking the user for a key ---------------------------------------------------------------

    def _ask_wire(self, ask: AskSecret) -> dict:
        who = self.agent_name(ask.agent_id)
        where = ", ".join(ask.hosts) if ask.hosts else "the hosts you choose"
        return {
            "id": ask.id,
            "agentId": ask.agent_id,
            "kind": "approval",
            "title": f"{who} asks for a key · {ask.name}",
            "detail": (ask.why + " " if ask.why else "")
            + f"Only {who}'s computer uses it, and only to reach {where}. {who} never sees it.",
            "options": [
                {"id": "add_key", "label": "Add key", "kind": "allow_once"},
                {"id": "decline", "label": "Decline", "kind": "reject_once"},
            ],
            "ts": ask.ts,
            "vaultRequest": {"name": ask.name, "why": ask.why, "hosts": ask.hosts},
        }

    def pending_asks(self) -> list[dict]:
        return [self._ask_wire(a) for a in self.asks.values()]

    async def request(self, agent_id: str, name: str, why: str, hosts: list[str]) -> str:
        """Asks the user for a key and waits. "saved", "declined", "gone" or "waiting"."""
        name = name.strip().upper().replace(" ", "_").replace("-", "_")
        if not _ENV_NAME.match(name) or name in _RESERVED:
            raise VaultError("Name the key like an environment variable: ELEVENLABS_API_KEY.")
        hosts = clean_hosts(hosts)
        existing = next(
            (i for i in self.items.values() if i.kind == "key" and i.name == name), None
        )
        if existing is not None and self.may_use(existing, agent_id):
            return "saved"
        ask = next(
            (a for a in self.asks.values() if a.agent_id == agent_id and a.name == name), None
        )
        if ask is None:
            ask = AskSecret(agent_id, name, why, hosts)
            self.asks[ask.id] = ask
            self.publish({"type": "approval.requested", "approval": self._ask_wire(ask)})
            if self.set_needs_you is not None:
                self.set_needs_you(agent_id, True)
        try:
            return await asyncio.wait_for(asyncio.shield(ask.outcome), self.ask_wait)
        except TimeoutError:
            return "waiting"

    def _close(self, ask: AskSecret, outcome: str, decision: str) -> None:
        self.asks.pop(ask.id, None)
        self.publish(
            {
                "type": "approval.resolved",
                "id": ask.id,
                "approvalId": ask.id,
                "agentId": ask.agent_id,
                "decision": decision,
            }
        )
        if not ask.outcome.done():
            ask.outcome.set_result(outcome)
        if self.set_needs_you is not None:
            self.set_needs_you(ask.agent_id, False)

    async def answer(
        self, ask_id: str, value: str, hosts: list[str] | None, save_for: str
    ) -> VaultItem:
        """The user typed the key in the sheet. `save_for` is "agent" (only the agent that
        asked) or "all"."""
        ask = self.asks.get(ask_id)
        if ask is None:
            raise VaultError("That request has already been answered.")
        if not value.strip():
            raise VaultError("Type the key.")
        existing = next(
            (i for i in self.items.values() if i.kind == "key" and i.name == ask.name), None
        )
        if existing is not None:
            # The key is there for other agents: this one may now use it too, with the new value.
            agents = existing.agents
            if save_for == "all":
                agents = "all"
            elif isinstance(agents, list) and ask.agent_id not in agents:
                agents = [*agents, ask.agent_id]
            item = await self.update(
                existing.id,
                ItemPatch(value=value.strip(), agents=agents, hosts=hosts or None),
            )
            self._close(ask, "saved", "add_key")
            return item
        item = await self.create(
            NewItem(
                kind="key",
                name=ask.name,
                note=ask.why[:300],
                hosts=hosts if hosts else ask.hosts,
                value=value.strip(),
                agents="all" if save_for == "all" else [ask.agent_id],
            )
        )
        self._close(ask, "saved", "add_key")
        return item

    def decline(self, ask_id: str) -> bool:
        ask = self.asks.get(ask_id)
        if ask is None:
            return False
        self._close(ask, "declined", "decline")
        return True

    def forget_agent(self, agent_id: str) -> None:
        """The agent left: its asks close and items chosen for it no longer name it."""
        for ask in [a for a in self.asks.values() if a.agent_id == agent_id]:
            self._close(ask, "gone", "decline")
        touched = False
        for item in self.items.values():
            if isinstance(item.agents, list) and agent_id in item.agents:
                item.agents = [a for a in item.agents if a != agent_id]
                touched = True
        if touched:
            self._changed()


def _plain(error: Exception) -> str:
    text = " ".join(str(error).split())[:200]
    return text or "The computers' secret store could not be reached."


def scrub(value: object, pairs: list[tuple[str, str]]) -> object:
    """Every string inside `value` with each secret replaced by [secret:NAME]."""
    if not pairs:
        return value
    if isinstance(value, str):
        for secret, label in pairs:
            if secret in value:
                value = value.replace(secret, f"[secret:{label}]")
        return value
    if isinstance(value, list):
        return [scrub(v, pairs) for v in value]
    if isinstance(value, dict):
        return {k: scrub(v, pairs) for k, v in value.items()}
    return value
