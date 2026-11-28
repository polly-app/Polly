"""The office's harness: the one harness every agent runs on, how it signs in, and the model and
effort it uses.

Polly runs all of its agents on a single harness at a time (Claude Code, Codex, Kiro...). The user
picks it once when the office is set up and can change it in Settings. It signs in either with
the harness's own account (the user signs in once in a terminal) or with an API key from one of
the providers the harness can use, which Polly hands to the harness in its environment. Model and
effort start on Auto: Polly leaves them to the harness.

Stored in the user's app-support `settings.json` (readable by the user only, next to the voice
key), never in the repo. The routes never return a key, only whether one is set and from where.
A key already in the environment (`ANTHROPIC_API_KEY`...) counts and wins over the file.

The models a harness offers come from the harness itself: Polly starts it once in an empty folder
and reads the session settings it reports over ACP (`check`). Until then the setup has no list
and the model stays on Auto.
"""

import asyncio
import hashlib
import os
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import Field

from . import harnesses
from .agents.models import ConfigChoice, ConfigOption, Wire

AUTO = "auto"
Auth = Literal["account", "key"]
_SLOT = "harness"


# --- What is stored ----------------------------------------------------------------------------


def _settings():
    # Imported late: the `chief` package imports the agent manager, which imports this module.
    from .chief import settings_store

    return settings_store


def _stored() -> dict:
    value = _settings()._read().get(_SLOT, {})
    return value if isinstance(value, dict) else {}


def _store(value: dict) -> None:
    whole = _settings()._read()
    whole[_SLOT] = value
    _settings()._write(whole)


def harness_id() -> str:
    """The harness every agent runs on: the one chosen in setup, else `POLLY_DEFAULT_HARNESS`,
    else the first installed one (see `harnesses.default_id`)."""
    chosen = _stored().get("id", "")
    if chosen and harnesses.find(chosen) is not None:
        return chosen
    return harnesses.default_id()


def harness() -> harnesses.Harness:
    found = harnesses.find(harness_id())
    assert found is not None
    return found


def _auth(h: harnesses.Harness, stored: dict) -> Auth:
    wanted = stored.get("auth")
    if wanted == "key" and h.providers:
        return "key"
    if wanted == "account" and h.account:
        return "account"
    # A harness with only one way in uses it; otherwise its account first.
    return "account" if h.account or not h.providers else "key"


def _provider(h: harnesses.Harness, stored: dict) -> harnesses.Provider | None:
    if not h.providers:
        return None
    wanted = stored.get("provider", "")
    return next((p for p in h.providers if p.id == wanted), h.providers[0])


def _keys(stored: dict) -> dict[str, str]:
    keys = stored.get("keys", {})
    return {k: v for k, v in keys.items() if isinstance(v, str) and v} if isinstance(keys, dict) else {}


def key_of(provider: harnesses.Provider, stored: dict | None = None) -> tuple[str, str | None]:
    """The provider's key and where it came from: the environment, the settings file, or nowhere."""
    for name in provider.env:
        if os.environ.get(name):
            return os.environ[name], "env"
    saved = _keys(_stored() if stored is None else stored).get(provider.id, "")
    return (saved, "file") if saved else ("", None)


# --- What the harness offers -------------------------------------------------------------------


@dataclass
class _Seen:
    """The settings a harness reported the last time Polly started it."""

    options: list[ConfigOption]


# By harness id; filled by `check` and by every agent session that starts (see `seen`).
_seen: dict[str, _Seen] = {}


def seen(harness_id: str, options: list[ConfigOption]) -> None:
    """Called with the settings an agent's session reported, so the setup's model and effort
    lists stay current without starting the harness just for them. Kept in the settings file
    too, so the names are there again after a restart."""
    if not options:
        return
    _seen[harness_id] = _Seen(list(options))
    stored = dict(_stored())
    kept = dict(stored.get("seen", {})) if isinstance(stored.get("seen"), dict) else {}
    wire = [o.wire() for o in options if o.category in ("model", "thought_level")]
    if kept.get(harness_id) != wire:
        kept[harness_id] = wire
        stored["seen"] = kept
        _store(stored)


def _remembered(harness_id: str) -> _Seen | None:
    """What the harness reported in an earlier run of the backend, from the settings file."""
    kept = _stored().get("seen", {})
    raw = kept.get(harness_id) if isinstance(kept, dict) else None
    if not isinstance(raw, list):
        return None
    try:
        return _Seen([ConfigOption.model_validate(o) for o in raw])
    except ValueError:
        return None


def _option(harness_id: str, category: str) -> ConfigOption | None:
    got = _seen.get(harness_id) or _remembered(harness_id)
    if got is None:
        return None
    return next((o for o in got.options if o.category == category and o.kind == "select"), None)


def _own_models(h: harnesses.Harness, stored: dict | None = None) -> bool:
    """Whether Polly's own list applies: the harness has one, and it thinks with its maker's
    models (its account, or the maker's own key, not another provider's address)."""
    if not h.models:
        return False
    stored = _stored() if stored is None else stored
    if _auth(h, stored) == "key":
        provider = _provider(h, stored)
        return provider is not None and not provider.extra
    return True


def models(h: harnesses.Harness) -> list[ConfigChoice] | None:
    """The models to choose from: Polly's own list for the harness when it has one (none on
    another provider's address: Auto, or a model typed by name), else the ones the harness
    reported, or None when it has not been started yet. Never Haiku, never the harness's
    "default" (that is what Auto means)."""
    if h.models:
        if not _own_models(h):
            return []
        return [ConfigChoice(value=m.id, name=m.name, description=m.description) for m in h.models]
    if h.id not in _seen and _remembered(h.id) is None:
        return None
    option = _option(h.id, "model")
    if option is None:
        return []
    return [c for c in option.choices if c.value != "default" and not harnesses.never_offered(c.value, c.name)]


def efforts(h: harnesses.Harness) -> list[ConfigChoice]:
    """The harness's effort levels: its own reasoning setting when it offers one over ACP, else the
    levels Polly can set for it, else none."""
    option = _option(h.id, "thought_level")
    if option is not None:
        # The harness's "default" is what Auto means; names in Polly's words ("Extra high").
        return [
            ConfigChoice(value=c.value, name=_level_name(c.value) if c.value in _LEVELS else c.name, description=c.description, group=c.group)
            for c in option.choices
            if c.value != "default"
        ]
    if h.effort is not None:
        return [ConfigChoice(value=level, name=_level_name(level)) for level in h.effort.levels]
    return []


_LEVELS = ("minimal", "low", "medium", "high", "xhigh", "max")


def _level_name(level: str) -> str:
    return {"xhigh": "Extra high", "max": "Max", "minimal": "Minimal"}.get(level, level.title())


# --- The wire ----------------------------------------------------------------------------------


class Account(Wire):
    """The harness's own sign-in, when it can say: whether it is signed in, and to which plan."""

    known: bool = False
    signed_in: bool = False
    # "Max", "Pro"... when the harness says.
    plan: str = ""


async def account(h: harnesses.Harness) -> Account:
    """Asks the harness whether its account is signed in (Claude Code can; others are found out
    when they start)."""
    import json

    if not h.account_status or not _installed(h):
        return Account()
    command, *args = h.account_status
    try:
        proc = await asyncio.create_subprocess_exec(
            command,
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            env={**os.environ, "PATH": harnesses.search_path()},
        )
        out, _ = await asyncio.wait_for(proc.communicate(), 10)
        data = json.loads(out.decode() or "{}")
    except (OSError, TimeoutError, ValueError):
        return Account()
    if not isinstance(data, dict):
        return Account()
    plan = str(data.get("subscriptionType") or "")
    return Account(known=True, signed_in=bool(data.get("loggedIn")), plan=plan.title() if plan else "")


class KeyState(Wire):
    has_key: bool
    # "env" or "file", or None.
    source: str | None = None


class HarnessSetup(Wire):
    """What `GET /settings/harness` answers."""

    harness: str
    installed: bool
    auth: Auth
    # The API-key provider in use ("" when the harness has none).
    provider: str
    # Whether each of the harness's providers has a key, by provider id. Never the keys.
    keys: dict[str, KeyState] = Field(default_factory=dict)
    # "auto", or one of `models`' values (or a model name the harness takes by name).
    model: str = AUTO
    effort: str = AUTO
    # The harness's models, as it reported them; None until it has been started once.
    models: list[ConfigChoice] | None = None
    efforts: list[ConfigChoice] = Field(default_factory=list)
    # Whether the user has been through setup (the office shows it until then).
    setup_done: bool = False
    # Whether agents can start: installed, and a key when signing in with one.
    ready: bool = False
    # Why not, in words the user can act on.
    problem: str = ""


class HarnessSetupUpdate(Wire):
    harness: str | None = None
    auth: Auth | None = None
    provider: str | None = None
    # For `provider` (or the one in use). Omitted: keep. Empty string: forget the stored key.
    api_key: str | None = Field(default=None, max_length=1000)
    model: str | None = Field(default=None, max_length=200)
    effort: str | None = Field(default=None, max_length=60)
    setup_done: bool | None = None


class HarnessCheck(Wire):
    """What `POST /settings/harness/check` answers: whether the harness started and signed in,
    and the setup with the models it reported."""

    ok: bool
    problem: str = ""
    setup: HarnessSetup
    account: Account = Field(default_factory=Account)


def _installed(h: harnesses.Harness) -> bool:
    import shutil

    return shutil.which(h.requires, path=harnesses.search_path()) is not None


def setup() -> HarnessSetup:
    stored = _stored()
    h = harness()
    auth = _auth(h, stored)
    provider = _provider(h, stored)
    keys = {p.id: KeyState(has_key=(s := key_of(p, stored)[1]) is not None, source=s) for p in h.providers}
    installed = _installed(h)
    problem = ""
    if not installed:
        problem = f"{h.name} is not installed on this Mac."
    elif auth == "key" and provider is not None and not keys[provider.id].has_key:
        problem = f"Add your {provider.name} API key to use {h.name}."
    model = stored.get("model") or AUTO
    if harnesses.never_offered(model):
        model = AUTO
    effort = stored.get("effort") or AUTO
    levels = efforts(h)
    if effort != AUTO and levels and effort not in {c.value for c in levels}:
        effort = AUTO
    return HarnessSetup(
        harness=h.id,
        installed=installed,
        auth=auth,
        provider=provider.id if provider else "",
        keys=keys,
        model=model,
        effort=effort,
        models=models(h),
        efforts=levels,
        setup_done=bool(stored.get("setupDone")),
        ready=not problem,
        problem=problem,
    )


def update(body: HarnessSetupUpdate) -> HarnessSetup:
    """Saves the changes. A new harness starts back on Auto, and on its own default sign-in."""
    stored = dict(_stored())
    if body.harness is not None and body.harness != stored.get("id", harness_id()):
        if harnesses.find(body.harness) is None:
            raise ValueError(f"Polly does not know the harness {body.harness!r}.")
        stored["id"] = body.harness
        for slot in ("auth", "provider", "model", "effort"):
            stored.pop(slot, None)
    elif body.harness is not None:
        stored["id"] = body.harness
    h = harnesses.find(stored.get("id", "")) or harness()
    if body.auth is not None:
        if body.auth == "key" and not h.providers:
            raise ValueError(f"{h.name} signs in with its own account only.")
        if body.auth == "account" and not h.account:
            raise ValueError(f"{h.name} needs an API key.")
        stored["auth"] = body.auth
    if body.provider is not None:
        if not any(p.id == body.provider for p in h.providers):
            raise ValueError(f"{h.name} does not use {body.provider!r}.")
        stored["provider"] = body.provider
    if body.api_key is not None:
        provider = _provider(h, stored)
        if provider is None:
            raise ValueError(f"{h.name} takes no API key.")
        keys = _keys(stored)
        if body.api_key.strip():
            keys[provider.id] = body.api_key.strip()
        else:
            keys.pop(provider.id, None)
        stored["keys"] = keys
    if body.model is not None:
        if harnesses.never_offered(body.model):
            raise ValueError("Haiku is not offered for agents. Choose another model, or Auto.")
        stored["model"] = body.model.strip() or AUTO
    if body.effort is not None:
        stored["effort"] = body.effort.strip() or AUTO
    if body.setup_done is not None:
        stored["setupDone"] = body.setup_done
    _store(stored)
    return setup()


# --- What a session gets -----------------------------------------------------------------------


@dataclass(frozen=True)
class Run:
    """What the office's setup means for one session: the harness, extra environment, and the
    choices to make by setting category (`model`, `thought_level`) once the session exists."""

    harness: harnesses.Harness
    # None unsets a variable the backend itself has.
    env: dict[str, str | None]
    choices: dict[str, str]
    # Changes whenever anything above does, so a session started before a change is replaced.
    stamp: str


def apply_model_effort(
    h: harnesses.Harness, model: str, effort: str, env: dict[str, str | None], stored: dict | None = None
) -> dict[str, str]:
    """How a model and an effort (each "auto" or a value from `models` / `efforts`) reach a
    session of `h`: the ACP choices to make, by setting category, returned; variables that carry
    them are put in `env`. Used for the office's agents and for the companion's brain."""
    stored = _stored() if stored is None else stored
    choices: dict[str, str] = {}
    if harnesses.never_offered(model):
        model = AUTO
    if model != AUTO:
        if _own_models(h, stored):
            # A model from Polly's own list: through the harness's ACP setting when it offers the
            # same model (by name: "Opus 5.5" is its "opus"), else by exact id in its variable.
            listed = next((m for m in h.models if m.id == model), None)
            option = _option(h.id, "model")
            same = next((c for c in option.choices if listed and c.name == listed.name), None) if option else None
            if same is not None:
                choices["model"] = same.value
            elif h.model_env:
                env[h.model_env] = model
            else:
                choices["model"] = model
        else:
            option = _option(h.id, "model")
            if option is not None and any(c.value == model for c in option.choices):
                choices["model"] = model
            elif h.model_env:
                env[h.model_env] = model
            else:
                choices["model"] = model
    if effort != AUTO:
        if _option(h.id, "thought_level") is not None or h.effort is None or not h.effort.env:
            choices["thought_level"] = effort
        else:
            env[h.effort.env] = effort
    return choices


def run() -> Run:
    stored = _stored()
    h = harness()
    env: dict[str, str | None] = {}
    # No stray sign-in from Polly's own environment may take over: every variable any of the
    # harness's providers uses is removed, then the chosen provider's are set.
    for other in h.providers:
        for name in (*other.env, *(k for k, _ in other.extra), *other.clear):
            env[name] = None
    if _auth(h, stored) == "key":
        provider = _provider(h, stored)
        if provider is not None:
            key, _ = key_of(provider, stored)
            if key:
                env.update({name: key for name in provider.env})
            env.update(dict(provider.extra))
    choices = apply_model_effort(h, stored.get("model") or AUTO, stored.get("effort") or AUTO, env, stored)
    fingerprint = hashlib.sha256(repr((h.id, sorted((k, v or '') for k, v in env.items()), sorted(choices.items()))).encode())
    return Run(harness=h, env=env, choices=choices, stamp=fingerprint.hexdigest()[:16])


# --- Checking the harness ----------------------------------------------------------------------


class _QuietSink:
    def message(self, message) -> None: ...

    def activity(self, activity) -> None: ...

    async def approve(self, approval) -> str | None:
        return None

    def options(self, options) -> None: ...


async def check() -> HarnessCheck:
    """Starts the harness once in an empty folder, the way an agent's session would, and reads
    the settings it reports. Says why when it cannot start or is not signed in."""
    from .agents.session import AcpSession, AgentError

    current = setup()
    h = harness()
    if not current.installed:
        return HarnessCheck(ok=False, problem=current.problem, setup=current)
    if current.auth == "key" and not current.ready:
        return HarnessCheck(ok=False, problem=current.problem, setup=current)
    signed = await account(h) if current.auth == "account" else Account()
    plan = run()
    with tempfile.TemporaryDirectory(prefix="polly-check-") as folder:
        session = AcpSession(
            "setup-check", plan.harness, Path(folder), _QuietSink(), env=plan.env, choices=plan.choices
        )
        try:
            await session.start()
            seen(plan.harness.id, session.options)
            _seen.setdefault(plan.harness.id, _Seen([]))
        except AgentError as e:
            return HarnessCheck(ok=False, problem=str(e), setup=setup(), account=signed)
        finally:
            await session.stop()
    after = setup()
    if signed.known and not signed.signed_in:
        problem = f"{h.name} is not signed in. Run `{h.sign_in}` in a terminal, then check again."
        return HarnessCheck(ok=False, problem=problem, setup=after, account=signed)
    return HarnessCheck(ok=after.ready, problem=after.problem, setup=after, account=signed)


def build_router(
    require_token: Callable[..., None], changed: Callable[[], Awaitable[None]]
) -> APIRouter:
    """`changed` is called after every saved change, so running sessions move to the new setup."""
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/settings/harness", response_model_by_alias=True)
    def get_setup() -> HarnessSetup:
        return setup()

    @router.put("/settings/harness", response_model_by_alias=True)
    async def put_setup(body: HarnessSetupUpdate) -> HarnessSetup:
        try:
            answer = update(body)
        except ValueError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        await changed()
        return answer

    @router.get("/settings/harness/account", response_model_by_alias=True)
    async def get_account() -> Account:
        """Whether the harness's own account is signed in, when the harness can say."""
        return await account(harness())

    @router.post("/settings/harness/check", response_model_by_alias=True)
    async def post_check() -> HarnessCheck:
        return await check()

    return router
