"""The one `polly-games` tool, `chess_move`. Standard library only: the tool server imports it."""

SERVER_NAME = "polly-games"
REMARK_LIMIT = 140

CHESS_MOVE = {
    "name": "chess_move",
    "description": (
        "Play your move in the chess game with the user. Call it once per turn with one of the "
        "legal moves you were given, in SAN (Nf3, exd5, O-O, e8=Q) or UCI (g1f3). Optionally add "
        "a short remark in your own voice, as you would say it across the board."
    ),
    "inputSchema": {
        "type": "object",
        "properties": {
            "move": {"type": "string", "maxLength": 16, "description": "One of the legal moves."},
            "remark": {
                "type": "string",
                "maxLength": REMARK_LIMIT,
                "description": "At most 140 characters, shown as a speech bubble. Optional.",
            },
        },
        "required": ["move"],
        "additionalProperties": False,
    },
}


def tools_list() -> list[dict]:
    return [CHESS_MOVE]
