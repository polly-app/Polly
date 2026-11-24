"""HTTP routes of games: the owner's page (start, turns, end, who can play) and the `polly-games`
tool server's `chess_move` callback. Every route needs the token."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, Response, status

from .models import MoveBody, NewChess, TurnBody
from .service import Busy, GameError, GameService, NotFoundError, StartError


def make_router(svc: GameService, require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["games"])

    def refused(e: GameError) -> HTTPException:
        if isinstance(e, NotFoundError):
            return HTTPException(status.HTTP_404_NOT_FOUND, str(e))
        if isinstance(e, Busy):
            return HTTPException(status.HTTP_409_CONFLICT, str(e))
        if isinstance(e, StartError):
            return HTTPException(status.HTTP_502_BAD_GATEWAY, str(e))
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    @router.get("/games/agents")
    async def agents() -> list[dict]:
        return svc.agents()

    @router.post("/games/chess")
    async def open_chess(body: NewChess) -> dict:
        try:
            return {"gameId": await svc.open(body.agent_id)}
        except GameError as e:
            raise refused(e) from e

    @router.post("/games/chess/{game_id}/turn")
    async def turn(game_id: str, body: TurnBody) -> dict:
        try:
            return await svc.turn(game_id, body)
        except GameError as e:
            raise refused(e) from e

    @router.delete("/games/chess/{game_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def end(game_id: str) -> Response:
        await svc.end(game_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.post("/games/chess/{game_id}/move")
    async def move(game_id: str, body: MoveBody) -> dict:
        try:
            return {"result": svc.move(game_id, body)}
        except GameError as e:
            raise refused(e) from e

    return router
