"""The board a team starts with: made when the team is approved, from the team's own name, goal
and people, with its tasks laid out one per line for the agents' edits."""

import json
import re
import unittest

from polly_backend.teams import board
from polly_backend.teams.models import Team, TeamPerson


def board_json(html: str) -> dict:
    m = re.search(r'<script type="application/json" id="board">\n(.*?)\n</script>', html, re.DOTALL)
    assert m, "no board data"
    return json.loads(m.group(1))


class BoardTest(unittest.TestCase):
    def team(self) -> Team:
        people = [
            TeamPerson(id="a1", name="Mira", role="lead", title="Team Lead"),
            TeamPerson(id="a2", name="Theo", role="member", title=""),
        ]
        return Team(name="Launch Crew", goal="Ship it </script> soon", floor=3, leadId="a1", memberIds=["a2"], people=people)

    def test_data_and_layout(self) -> None:
        html = board.html(self.team())
        data = board_json(html)
        self.assertEqual((data["team"], data["title"], data["deadline"]), ("Launch Crew", "Launch Crew", None))
        self.assertEqual([p["role"] for p in data["people"]], ["Team Lead", "Member"])
        self.assertEqual(data["tasks"], [{"id": "LC-1", "title": "Plan the work and fill in this board", "who": "a1", "tag": "Plan", "lane": "todo", "due": "Today"}])
        # Nothing in the data can end the script, and each task has a line of its own.
        self.assertNotIn("</script> soon", html)
        self.assertIn('    {"id": "LC-1"', html)
        self.assertNotIn(board.SLOT, html)

    def test_prefix(self) -> None:
        self.assertEqual([board.prefix(n) for n in ("Launch Crew", "Growth", "a", "")], ["LC", "GR", "A", "T"])
