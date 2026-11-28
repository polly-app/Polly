"""The `polly-skills` tools an agent has, and the one place a tool call is carried out. The agent id
comes from the tool server the backend started for it, never from the arguments."""

from typing import Any

from .models import BODY_LIMIT, DESCRIPTION_LIMIT, WHY_LIMIT
from .service import SkillError, SkillService


class ToolError(Exception):
    pass


_STR = {"type": "string"}

TOOLS: list[dict] = [
    {
        "name": "list_skills",
        "description": "List the skills you have: step-by-step how-tos for tasks done before, by name and what each is for.",
        "inputSchema": {"type": "object", "additionalProperties": False, "properties": {}},
    },
    {
        "name": "read_skill",
        "description": (
            "Read a skill before doing the task it is for, and follow it. Gives its steps, its "
            "folder and its files; pass `file` to read one of those files."
        ),
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["name"],
            "properties": {
                "name": {**_STR, "description": "The skill's name, as listed."},
                "file": {**_STR, "description": "A file of the skill, relative to its folder: references/api.md."},
            },
        },
    },
    {
        "name": "save_skill",
        "description": (
            "Save how to do a task that will come up again, or improve a skill you have (same name, "
            "the whole new text). Changes to your own skills are saved at once; a new skill or a "
            "change to someone else's waits for the user's OK."
        ),
        "inputSchema": {
            "type": "object",
            "additionalProperties": False,
            "required": ["name", "description", "instructions"],
            "properties": {
                "name": {**_STR, "description": "Short, lowercase words with hyphens: weekly-sales-report."},
                "description": {
                    **_STR,
                    "maxLength": DESCRIPTION_LIMIT,
                    "description": "One line: what it does and when to use it.",
                },
                "instructions": {
                    **_STR,
                    "maxLength": BODY_LIMIT,
                    "description": (
                        "Markdown: the steps in order, the pitfalls, and how to check the result. "
                        "Written for any agent, without this conversation. No passwords, keys or "
                        "personal details."
                    ),
                },
                "why": {
                    **_STR,
                    "maxLength": WHY_LIMIT,
                    "description": "One line for the user: what you learned that this keeps.",
                },
            },
        },
    },
]


def tools_list() -> list[dict]:
    return TOOLS


def call(svc: SkillService, agent_id: str, name: str, args: dict[str, Any]) -> dict:
    try:
        if name == "list_skills":
            return svc.tool_list(agent_id)
        if name == "read_skill":
            return svc.tool_read(agent_id, str(args.get("name", "")), str(args.get("file") or ""))
        if name == "save_skill":
            return svc.tool_save(agent_id, args)
    except SkillError as e:
        raise ToolError(str(e)) from e
    except (KeyError, ValueError, OSError) as e:
        raise ToolError(str(e).splitlines()[0] if str(e) else "That did not work.") from e
    raise ToolError(f"There is no skills tool called {name!r}.")
