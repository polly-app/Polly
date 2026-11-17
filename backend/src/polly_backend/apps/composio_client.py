"""The real `AppsClient`, on the Composio SDK (see "Findings" in the connected-apps design).

The SDK is synchronous, so each call runs in a worker thread. Every failure becomes an
`AppsError` with a plain sentence: the SDK's own text is not passed on, so nothing from a
request (a key, a token) can reach a log, an event or an agent."""

import asyncio
import logging
from collections.abc import Callable
from typing import Any, TypeVar

from . import catalog
from .client import ActionInfo, AppsError, LinkedAccount, LinkStart, LinkStatus, UnknownAction

log = logging.getLogger("polly.apps")

T = TypeVar("T")

_ENDED = {"FAILED", "EXPIRED", "REVOKED"}
# Fields of a connected account that name it and hold no secret.
_ACCOUNT_KEYS = ("email", "user_email", "account_email", "workspace_name", "team_name", "name")


def _account_name(item: Any) -> str:
    alias = getattr(item, "alias", None)
    if isinstance(alias, str) and alias.strip():
        return alias.strip()
    data = getattr(item, "data", None)
    if isinstance(data, dict):
        for key in _ACCOUNT_KEYS:
            value = data.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:80]
    return ""


def _info(app: str, tool: Any) -> ActionInfo:
    params = getattr(tool, "input_parameters", None)
    return ActionInfo(
        app=app,
        slug=str(getattr(tool, "slug", "")),
        name=str(getattr(tool, "name", "") or getattr(tool, "slug", "")),
        description=str(getattr(tool, "description", "") or ""),
        tags=tuple(str(t) for t in (getattr(tool, "tags", None) or [])),
        params=params if isinstance(params, dict) else {},
        version=str(getattr(tool, "version", "") or ""),
    )


class ComposioClient:
    def __init__(self, api_key: str, user_id: str) -> None:
        from composio import Composio

        self._sdk = Composio(api_key=api_key, allow_tracking=False)
        self._user_id = user_id
        # Action descriptions only (names, hints, versions). Nothing about access is cached.
        self._actions: dict[str, ActionInfo] = {}

    async def _call(self, what: str, fn: Callable[[], T]) -> T:
        try:
            return await asyncio.to_thread(fn)
        except AppsError:
            raise
        except Exception as e:  # noqa: BLE001
            # The exception's own text may quote the request, so only its type is logged.
            log.warning("composio: %s failed (%s)", what, type(e).__name__)
            status = getattr(e, "status_code", None)
            if status in (401, 403):
                raise AppsError(
                    "Composio did not accept the key. Check it in Settings, Connected apps."
                ) from None
            if status == 429:
                raise AppsError("Composio is busy (too many requests). Try again in a minute.") from None
            raise AppsError(f"Could not {what}: Composio did not answer as expected.") from None

    def _active(self, app: str | None = None) -> list[Any]:
        return list(
            self._sdk.connected_accounts.list(
                user_ids=[self._user_id],
                toolkit_slugs=[app] if app else list(catalog.SLUGS),
                statuses=["ACTIVE"],
            ).items
        )

    async def list_apps(self) -> dict[str, LinkedAccount]:
        items = await self._call("read the connected apps", self._active)
        out: dict[str, LinkedAccount] = {}
        for item in items:
            slug = str(getattr(getattr(item, "toolkit", None), "slug", "")).lower()
            if catalog.find(slug) and slug not in out:
                out[slug] = LinkedAccount(slug, _account_name(item))
        return out

    def _auth_config(self, app: str) -> str:
        found = self._sdk.auth_configs.list(toolkit_slug=app).items
        if found:
            return max(found, key=lambda c: str(getattr(c, "created_at", ""))).id
        return self._sdk.auth_configs.create(app, {"type": "use_composio_managed_auth"}).id

    async def start_link(self, app: str) -> LinkStart:
        def start() -> LinkStart:
            request = self._sdk.connected_accounts.link(self._user_id, self._auth_config(app))
            if not request.redirect_url:
                raise AppsError("Composio gave no sign-in page for this app.")
            return LinkStart(url=request.redirect_url, link_id=request.id)

        return await self._call(f"start the {catalog.name_of(app)} sign-in", start)

    async def link_status(self, link_id: str) -> LinkStatus:
        account = await self._call("check the sign-in", lambda: self._sdk.connected_accounts.get(link_id))
        status = str(getattr(account, "status", ""))
        if status == "ACTIVE":
            return LinkStatus("active", account=_account_name(account))
        if status in _ENDED:
            reason = getattr(account, "status_reason", None)
            said = {"EXPIRED": "The sign-in ran out of time.", "REVOKED": "The sign-in was withdrawn."}
            return LinkStatus("failed", error=str(reason) if reason else said.get(status, "The sign-in failed."))
        return LinkStatus("pending")

    async def list_actions(self, app: str, query: str = "", limit: int = 15) -> list[ActionInfo]:
        tools = await self._call(
            f"look up {catalog.name_of(app)} actions",
            lambda: self._sdk.tools.get_raw_composio_tools(toolkits=[app], search=query or None, limit=limit),
        )
        found = [_info(app, t) for t in tools]
        for info in found:
            self._actions[info.slug] = info
        return found

    async def describe(self, app: str, action: str) -> ActionInfo:
        from composio.exceptions import ToolNotFoundError

        info = self._actions.get(action)
        if info is None:

            def fetch() -> ActionInfo:
                try:
                    tool = self._sdk.tools.get_raw_composio_tool_by_slug(action)
                except ToolNotFoundError:
                    raise UnknownAction(f"{catalog.name_of(app)} has no action called {action}.") from None
                toolkit = str(getattr(getattr(tool, "toolkit", None), "slug", "")).lower()
                return _info(toolkit, tool)

            info = await self._call("look up the action", fetch)
            self._actions[action] = info
        # An action of another app is not this app's action, whatever the grant says.
        if info.app != app:
            raise UnknownAction(f"{catalog.name_of(app)} has no action called {action}.")
        return info

    async def execute(self, app: str, action: str, args: dict[str, Any]) -> Any:
        info = await self.describe(app, action)

        def run() -> Any:
            result = self._sdk.tools.execute(
                action,
                args,
                user_id=self._user_id,
                version=info.version or None,
                # Composio refuses "latest" unless told so; the described version is used when known.
                dangerously_skip_version_check=None if info.version else True,
            )
            if not result.get("successful", False):
                # The app's own complaint ("Recipient address rejected"): data for the agent.
                raise AppsError(str(result.get("error") or "The app refused the action.")[:500])
            return result.get("data")

        return await self._call(f"run {action}", run)

    async def unlink(self, app: str) -> None:
        def remove() -> None:
            for item in self._active(app):
                self._sdk.connected_accounts.delete(item.id)

        await self._call(f"disconnect {catalog.name_of(app)}", remove)
