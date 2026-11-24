"""HTTP routes of the connected-apps feature. Every route needs the token. The settings
routes say whether a key is set and never return it."""

from collections.abc import Callable
from typing import TYPE_CHECKING

from fastapi import APIRouter, Depends, HTTPException, Response

from . import catalog
from .client import AppsError
from .models import (
    App,
    AppAsk,
    AppsSettings,
    AppsSettingsUpdate,
    Grant,
    GrantList,
    NewGrant,
    Subject,
    TeamDefaults,
    ToolCall,
)
from .tools import TOOLS

if TYPE_CHECKING:
    from .wiring import Apps


def make_router(apps: "Apps", require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["apps"])

    def known_app(slug: str) -> str:
        if catalog.find(slug) is None:
            raise HTTPException(404, f"Polly does not offer an app called {slug}.")
        return slug

    def refuse(e: AppsError) -> HTTPException:
        return HTTPException(400, str(e))

    # --- Apps and their link -------------------------------------------------------------------

    @router.get("/apps")
    async def list_apps(fresh: bool = False) -> list[App]:
        return await apps.connections.apps(fresh=fresh)

    @router.get("/apps/settings")
    async def get_settings() -> AppsSettings:
        return apps.provider.settings()

    @router.put("/apps/settings")
    async def put_settings(update: AppsSettingsUpdate) -> AppsSettings:
        settings = apps.provider.update(update)
        # Another key is another Composio project: what was known about links is stale.
        apps.connections.forget()
        return settings

    @router.get("/apps/asks")
    async def list_asks() -> list[AppAsk]:
        """The app asks waiting in Needs you, with the structure the tablet shows."""
        return apps.gate.asks()

    @router.post("/apps/{slug}/link")
    async def link(slug: str) -> App:
        """Starts the sign-in and opens it in the user's browser. The answer carries the page's
        address too, for a "copy link" fallback."""
        try:
            return await apps.connections.start_link(known_app(slug))
        except AppsError as e:
            raise refuse(e) from e

    @router.post("/apps/{slug}/cancel-link")
    async def cancel_link(slug: str) -> App:
        return await apps.connections.cancel_link(known_app(slug))

    @router.post("/apps/{slug}/unlink")
    async def unlink(slug: str) -> App:
        try:
            app = await apps.connections.unlink(known_app(slug))
        except AppsError as e:
            raise refuse(e) from e
        apps.gate.app_unlinked(slug)
        return app

    # --- Grants --------------------------------------------------------------------------------

    def check_subject(subject: Subject) -> None:
        if not apps.staff.exists(subject):
            raise HTTPException(404, "There is no such agent or team.")

    @router.get("/grants")
    async def list_grants() -> GrantList:
        apps.gate.prune(apps.staff.exists)
        return GrantList(grants=list(apps.grants.grants), once=list(apps.grants.once))

    @router.post("/grants", status_code=201)
    async def add_grant(body: NewGrant) -> Grant:
        known_app(body.app)
        check_subject(body.subject)
        return apps.gate.add_grant(body.subject, body.app, body.level, body.scope)

    @router.delete("/grants/{grant_id}", status_code=204)
    async def remove_grant(grant_id: str) -> Response:
        """Takes effect at once: the next call asks again, a waiting call is refused."""
        if apps.gate.remove_grant(grant_id) is None and not apps.gate.remove_once(grant_id):
            raise HTTPException(404, "There is no such grant.")
        return Response(status_code=204)

    @router.put("/teams/{team_id}/defaults")
    async def team_defaults(team_id: str, body: TeamDefaults) -> list[Grant]:
        """Sets what every member of a team may use unless they have a grant of their own."""
        subject = Subject(kind="team", id=team_id)
        check_subject(subject)
        for item in body.defaults:
            known_app(item.app)
        for item in body.defaults:
            if item.level is not None:
                apps.gate.add_grant(subject, item.app, item.level, "project")
            else:
                found = apps.grants.find(subject, item.app)
                if found is not None:
                    apps.gate.remove_grant(found.id)
        return [g for g in apps.grants.grants if g.subject == subject]

    # --- The agents' tools (called by `mcp_server.py`) -------------------------------------------

    def caller(session: str) -> str:
        agent_id = apps.sessions.agent_of(session)
        if agent_id is None:
            raise HTTPException(403, "This tool session is not known. Start the agent again.")
        return agent_id

    @router.get("/app-tools")
    async def list_tools() -> list[dict]:
        return TOOLS

    @router.post("/app-tools/calls/{call_id}/wait")
    async def wait_call(call_id: str, body: ToolCall) -> dict:
        return await apps.tools.wait(caller(body.session), call_id)

    @router.post("/app-tools/calls/{call_id}/cancel")
    async def cancel_call(call_id: str, body: ToolCall) -> dict:
        return {"ok": apps.tools.cancel(caller(body.session), call_id)}

    @router.post("/app-tools/{name}")
    async def call_tool(name: str, body: ToolCall) -> dict:
        """One tool call by one agent: `{ok, text}`, or `{pending: callId}` while the user has
        not answered."""
        agent_id = caller(body.session)
        return await apps.tools.call(agent_id, name, body.args, apps.sessions.limit_of(body.session))

    if apps.provider.settings().fake:
        # Only with the stand-in client (`POLLY_APPS_FAKE=1`): lets a person make an agent ask,
        # to try the tablet's screens. It can reach no real account.
        @router.post("/apps/fake/call")
        async def fake_call(body: dict) -> dict:
            args = body.get("args") if isinstance(body.get("args"), dict) else {}
            name = str(body.get("tool") or "app_run")
            call = {"app": body.get("app"), "action": body.get("action"), "args": args}
            agent_id = str(body.get("agentId", ""))
            result = await apps.tools.call(agent_id, name, call if name == "app_run" else args)
            # Like the agents' tool server: keep waiting until the user has answered.
            while "pending" in result:
                result = await apps.tools.wait(agent_id, result["pending"])
            return result

    return router
