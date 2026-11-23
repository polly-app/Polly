"""The off switch, as one dependency for every companion route.

    router = APIRouter(dependencies=[Depends(require_token), Depends(require_companion_on)])

- HTTP: `403 companion-off`.
- WebSocket: refused before `accept()`, which the server answers with HTTP 403 at the handshake.
- A socket already open when the companion is switched off is closed with 1008 by the service,
  as long as the route runs inside `service.attach(ws)` after `accept()`.

A handler that waits a long time before it stores something should call `require_on(request)`
again before it writes."""

from fastapi import HTTPException, WebSocketException, status
from starlette.requests import HTTPConnection

from .service import CompanionService

OFF = "companion-off"


def service_of(conn: HTTPConnection) -> CompanionService | None:
    return getattr(conn.app.state, "companion", None)


async def require_companion_on(conn: HTTPConnection) -> None:
    svc = service_of(conn)
    if svc is not None and svc.is_on:
        return
    if conn.scope["type"] == "websocket":
        # Refused before accept(): the handshake answers 403.
        raise WebSocketException(status.WS_1008_POLICY_VIOLATION, OFF)
    raise HTTPException(status.HTTP_403_FORBIDDEN, OFF)


def require_on(conn: HTTPConnection) -> None:
    """The same check, for use inside a handler."""
    svc = service_of(conn)
    if svc is None or not svc.is_on:
        raise HTTPException(status.HTTP_403_FORBIDDEN, OFF)
