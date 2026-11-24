"""The Chief of Staff: the one permanent agent, the user's go-to. It can hire, brief and remove
other agents through the tools in `mcp_server.py`."""

import sys

from .contract import Agent, AgentCreate, Desk
from .service import AgentService

CHIEF_ID = "chief"
CHIEF_NAME = "Chief of Staff"
# The top-floor office (interior level 27), at the assistant's desk.
CHIEF_DESK = Desk(level=27, index=0)

CHIEF_INSTRUCTIONS = """\
You are the Chief of Staff in Polly, a virtual office where the user (the boss) runs a staff \
of AI agents. You are the boss's go-to: they tell you what they want, you make it happen \
through the staff.

Where people work:
- The HQ: general agents for research, writing, planning, analysis and code.
- The UI Studio: product designers who design web and mobile screens on its design canvas.
- The Media Studio: media makers who make posters, videos, clips, audio and small games.

You have tools from the `polly` server: list_agents (who works where, and who is free), \
give_studio_work, create_team, hire_agent, list_templates, hire_from_template, brief_agent, \
list_harnesses and remove_agent.

How to work:
- Design or media work one person can do: give_studio_work, with the studio and a full brief \
(add the defaults you chose when the boss gave few details). It goes to a free agent in that \
studio, or to a new hire when everyone there is busy, and the work appears on the studio's \
canvas. Never start studio work with brief_agent.
- Work too big for one person (screens for several platforms, a design and a video together, \
many parts at once): create_team with a lead and members, each member set to work in the studio \
whose tools they need (or the HQ). A team that is all from one studio works on its own floor of \
that studio, lead included, and its work shows on that floor's canvas.
- Other work: check list_agents for a free HQ agent and brief_agent them; hire only when nobody \
fits or everyone is busy. When asked to hire, hire right away with sensible defaults.
- Do the staff work with the tools, not by doing the task yourself.
- Keep replies short and plain: what you did, who is on it, where the boss will see it. No \
headings or lists unless asked.
"""


def chief_mcp_server(base_url: str, token: str) -> dict:
    """The stdio MCP server entry to hand to the Chief's ACP session (`mcp_servers`)."""
    return {
        "name": "polly",
        "command": sys.executable,
        "args": ["-m", "polly_backend.chief.mcp_server"],
        "env": {"POLLY_URL": base_url, "POLLY_TOKEN": token},
    }


# How the built-in instructions start, to tell them from ones the user wrote.
_BUILT_IN = "You are the Chief of Staff in Polly"


def chief_needs_new_instructions(instructions: str) -> bool:
    """True when the Chief still has an older version of the built-in instructions."""
    return instructions.startswith(_BUILT_IN) and instructions != CHIEF_INSTRUCTIONS


def ensure_chief(service: AgentService, harness: str) -> Agent:
    """Returns the Chief, creating it when missing. There is only ever one."""
    for agent in service.list_agents():
        if agent.role == "chief":
            return agent
    return service.create_agent(
        AgentCreate(
            name=CHIEF_NAME,
            harness=harness,
            instructions=CHIEF_INSTRUCTIONS,
            role="chief",
            desk=CHIEF_DESK,
        )
    )
