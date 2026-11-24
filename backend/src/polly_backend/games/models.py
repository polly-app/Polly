"""Request bodies of the games routes. Field names are camelCase on the wire."""

import re
from typing import Literal

from pydantic import Field, field_validator, model_validator

from ..agents.models import Wire

GAME_ID = re.compile(r"^[0-9a-f]{16}$")
UCI = re.compile(r"^[a-h][1-8][a-h][1-8][qrbn]?$")
# The most legal moves a chess position has is 218.
LEGAL_LIMIT = 256
SAN_LIMIT = 12
HISTORY_LIMIT = 1200
FEN_LIMIT = 100
MOVE_LIMIT = 16
REMARK_LIMIT = 140
# What the tool server may send as a remark before it is cut to `REMARK_LIMIT`.
REMARK_INPUT_LIMIT = 1000


class NewChess(Wire):
    agent_id: str = Field(min_length=1, max_length=80)


class TurnBody(Wire):
    fen: str = Field(min_length=1, max_length=FEN_LIMIT)
    san: list[str] = Field(default_factory=list, max_length=HISTORY_LIMIT)
    legal_uci: list[str] = Field(min_length=1, max_length=LEGAL_LIMIT)
    legal_san: list[str] = Field(min_length=1, max_length=LEGAL_LIMIT)
    side: Literal["w", "b"]

    @field_validator("san", "legal_san")
    @classmethod
    def _short(cls, moves: list[str]) -> list[str]:
        for m in moves:
            if not m.strip() or len(m) > SAN_LIMIT:
                raise ValueError("a move in SAN is 1 to 12 characters")
        return [m.strip() for m in moves]

    @field_validator("legal_uci")
    @classmethod
    def _uci(cls, moves: list[str]) -> list[str]:
        out = [m.strip().lower() for m in moves]
        for m in out:
            if not UCI.match(m):
                raise ValueError(f"{m!r} is not a UCI move")
        return out

    @model_validator(mode="after")
    def _aligned(self) -> "TurnBody":
        if len(self.legal_uci) != len(self.legal_san):
            raise ValueError("legalUci and legalSan must list the same moves in the same order")
        return self


class MoveBody(Wire):
    move: str = Field(max_length=MOVE_LIMIT)
    remark: str | None = Field(default=None, max_length=REMARK_INPUT_LIMIT)
