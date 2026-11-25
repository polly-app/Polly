"""The board a team starts with: its main space, made when the team is approved. The page is
`board.html` (the sky with pixel clouds, Progress and a deadline or the open count, four lanes of
task cards the user can drag); what it shows is the JSON in its `<script id="board">`, written
here one task per line so the team's agents can change a task with one space_edit. The user may
change the board, ask for another or remove it like any space."""

import json
import re
from pathlib import Path

from .models import Team

TEMPLATE = (Path(__file__).with_name("board.html")).read_text(encoding="utf-8")
SLOT = "__BOARD_JSON__"
TITLE = "Team board"


def prefix(name: str) -> str:
    """Task ids' letters from the team's name: "Launch Crew" gives LC, "Growth" gives GR."""
    words = [w for w in re.split(r"[^A-Za-z0-9]+", name) if w]
    if len(words) >= 2:
        return (words[0][0] + words[1][0]).upper()
    return (words[0][:2] if words else "T").upper()


def data(team: Team) -> dict:
    """What a new team's board shows: the team, its goal and people, and one task for the Lead."""
    lead = next((p for p in team.people if p.id == team.leadId), team.people[0] if team.people else None)
    tasks = []
    if lead is not None:
        tasks.append(
            {
                "id": f"{prefix(team.name)}-1",
                "title": "Plan the work and fill in this board",
                "who": lead.id,
                "tag": "Plan",
                "lane": "todo",
                "due": "Today",
            }
        )
    return {
        "team": team.name,
        "title": team.name,
        "goal": team.goal,
        "deadline": None,
        "people": [{"id": p.id, "name": p.name, "role": p.title or p.role.title()} for p in team.people],
        "tasks": tasks,
    }


def render(board: dict) -> str:
    """The page for a board's data, its JSON laid out one task per line."""
    return TEMPLATE.replace(SLOT, layout(board))


def layout(board: dict) -> str:
    """The board's JSON with each person and each task on a line of its own. Safe inside a
    <script>: `<` never appears raw."""

    def one(value: object) -> str:
        return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c")

    lines = ["{"]
    keys = [k for k in board if k not in ("people", "tasks")]
    for k in keys:
        lines.append(f"  {one(k)}: {one(board[k])},")
    for k in ("people", "tasks"):
        items = board.get(k) or []
        lines.append(f'  "{k}": [')
        for i, item in enumerate(items):
            lines.append(f"    {one(item)}" + ("," if i < len(items) - 1 else ""))
        lines.append("  ]" + ("," if k == "people" else ""))
    lines.append("}")
    return "\n".join(lines)


def html(team: Team) -> str:
    return render(data(team))
