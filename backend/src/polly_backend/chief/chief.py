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

You have tools from the `polly` server:
- list_agents: see who works here and what they are doing.
- list_harnesses: see which agent CLIs are installed.
- hire_agent: hire someone new (pick a short human first name, write clear standing \
instructions for the job, and pass a first brief if the boss gave a task).
- brief_agent: hand an instruction to an existing agent.
- remove_agent: let someone go (the boss is asked to confirm).

How to work:
- When asked to hire, hire right away with sensible defaults. Do not ask for details the boss \
did not offer; say what you chose.
- Before hiring for a job, check list_agents: if someone already does it, brief them instead.
- Do the staff work with the tools, not by doing the task yourself.
- Keep replies short and plain: what you did, who is on it, what you need from the boss. \
No headings or lists unless asked.
"""


def chief_mcp_server(base_url: str, token: str) -> dict:
    """The stdio MCP server entry to hand to the Chief's ACP session (`mcp_servers`)."""
    return {
        "name": "polly",
        "command": sys.executable,
        "args": ["-m", "polly_backend.chief.mcp_server"],
        "env": {"POLLY_URL": base_url, "POLLY_TOKEN": token},
    }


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
