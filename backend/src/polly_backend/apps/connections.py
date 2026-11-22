"""Which apps are linked, and the sign-in that links one.

Link state lives at Composio. `apps()` keeps a short cache for the tablet's lists only; the
gate asks `is_linked`, which always goes to Composio. A sign-in is started here, opened in
the user's browser, and watched until it ends: `app.state` events tell the tablet, and
`on_change` listeners tell the gate."""

import asyncio
import contextlib
import logging
import time
import webbrowser
from collections.abc import Callable
from dataclasses import dataclass

from . import catalog
from .client import AppsError, LinkedAccount, NoKey
from .models import App
from .settings import ClientProvider

log = logging.getLogger("polly.apps")

POLL_SECONDS = 2.0
# How long the user has to finish signing in. Composio's own link runs out after 10 minutes.
LINK_TIMEOUT = 300.0
DISPLAY_CACHE_SECONDS = 15.0


def open_in_browser(url: str) -> bool:
    """Opens the sign-in page in the user's default browser. The backend runs on the user's
    Mac, and a page inside the app cannot open a browser window itself. Only https pages."""
    if not url.startswith("https://"):
        return False
    try:
        return bool(webbrowser.open(url))
    except Exception:  # noqa: BLE001
        return False


@dataclass
class _Link:
    link_id: str
    url: str
    opened: bool
    task: asyncio.Task[None] | None = None


class Connections:
    def __init__(
        self,
        provider: ClientProvider,
        publish: Callable[[dict], None],
        opener: Callable[[str], bool] | None = open_in_browser,
        poll_seconds: float = POLL_SECONDS,
        timeout: float = LINK_TIMEOUT,
    ) -> None:
        self.provider = provider
        self.publish = publish
        self.opener = opener
        self.poll_seconds = poll_seconds
        self.timeout = timeout
        # Called with the app after every change of its link state.
        self.on_change: list[Callable[[App], None]] = []
        self._links: dict[str, _Link] = {}
        self._errors: dict[str, str] = {}
        self._cache: tuple[float, dict[str, LinkedAccount]] | None = None

    # --- Reading -------------------------------------------------------------------------------

    async def _linked(self, fresh: bool) -> dict[str, LinkedAccount]:
        if not fresh and self._cache and time.monotonic() - self._cache[0] < DISPLAY_CACHE_SECONDS:
            return self._cache[1]
        linked = await self.provider.client().list_apps()
        self._cache = (time.monotonic(), linked)
        return linked

    def _app(self, slug: str, linked: dict[str, LinkedAccount]) -> App:
        spec = catalog.find(slug)
        app = App(slug=slug, name=catalog.name_of(slug), group=spec.group if spec else "")
        if slug in linked:
            app.state, app.account = "linked", linked[slug].account or None
        elif slug in self._links:
            link = self._links[slug]
            app.state, app.linkUrl, app.opened = "linking", link.url, link.opened
        elif slug in self._errors:
            app.state, app.error = "error", self._errors[slug]
        return app

    async def apps(self, fresh: bool = False) -> list[App]:
        """Every app Polly offers with its state. With no key (or Composio down) they all read
        as not linked: the settings route says why."""
        try:
            linked = await self._linked(fresh)
        except AppsError:
            linked = {}
        return [self._app(spec.slug, linked) for spec in catalog.APPS]

    async def is_linked(self, slug: str) -> bool:
        """Asked at the moment of an app call: straight from Composio, never the cache. Raises
        `AppsError` when Composio cannot say."""
        return slug in await self._linked(fresh=True)

    def linked_now(self) -> dict[str, LinkedAccount]:
        """The last known linked apps, without asking Composio (for listings only)."""
        return self._cache[1] if self._cache else {}

    # --- Linking -------------------------------------------------------------------------------

    def _changed(self, app: App) -> None:
        self.publish({"type": "app.state", "app": app.model_dump()})
        for listener in list(self.on_change):
            try:
                listener(app)
            except Exception:
                log.exception("an app listener failed")

    async def start_link(self, slug: str) -> App:
        """Starts (or shows again) the sign-in for an app. Raises `AppsError` when it cannot."""
        if catalog.find(slug) is None:
            raise AppsError(f"Polly does not offer an app called {slug}.")
        client = self.provider.client()
        linked = await self._linked(fresh=True)
        if slug in linked:
            return self._app(slug, linked)
        link = self._links.get(slug)
        if link is None:
            self._errors.pop(slug, None)
            try:
                started = await client.start_link(slug)
            except AppsError as e:
                self._errors[slug] = str(e)
                self._changed(self._app(slug, linked))
                raise
            link = _Link(started.link_id, started.url, opened=False)
            self._links[slug] = link
            link.task = asyncio.create_task(self._watch(slug, link))
        link.opened = bool(self.opener and self.opener(link.url))
        app = self._app(slug, linked)
        self._changed(app)
        return app

    async def _watch(self, slug: str, link: _Link) -> None:
        """Polls the sign-in until it is done, fails or runs out of time."""
        deadline = time.monotonic() + self.timeout
        error = ""
        try:
            while True:
                await asyncio.sleep(self.poll_seconds)
                try:
                    status = await self.provider.client().link_status(link.link_id)
                except AppsError as e:
                    # Composio hiccups do not end a sign-in the user may still be finishing.
                    if time.monotonic() > deadline:
                        error = str(e)
                        break
                    continue
                if status.state == "active":
                    break
                if status.state == "failed":
                    error = status.error or "The sign-in did not finish."
                    break
                if time.monotonic() > deadline:
                    error = "The sign-in was not finished in time. Try again."
                    break
        except asyncio.CancelledError:
            return
        if self._links.get(slug) is link:
            del self._links[slug]
        if error:
            self._errors[slug] = error
        try:
            linked = await self._linked(fresh=True)
        except AppsError:
            linked = {}
        self._changed(self._app(slug, linked))

    def _stop_link(self, slug: str) -> None:
        link = self._links.pop(slug, None)
        if link and link.task:
            link.task.cancel()
        self._errors.pop(slug, None)

    async def cancel_link(self, slug: str) -> App:
        """Gives up a sign-in in progress (or clears a failed one)."""
        self._stop_link(slug)
        app = self._app(slug, self.linked_now())
        self._changed(app)
        return app

    async def unlink(self, slug: str) -> App:
        """Disconnects an app at Composio. Raises `AppsError` when it cannot."""
        self._stop_link(slug)
        with contextlib.suppress(NoKey):
            await self.provider.client().unlink(slug)
        linked = dict(self.linked_now())
        linked.pop(slug, None)
        self._cache = (time.monotonic(), linked)
        app = self._app(slug, linked)
        self._changed(app)
        return app

    def forget(self) -> None:
        """Drops what is cached (the key changed)."""
        self._cache = None
        for slug in list(self._links):
            self._stop_link(slug)
        self._errors.clear()

    async def shutdown(self) -> None:
        for slug in list(self._links):
            self._stop_link(slug)
