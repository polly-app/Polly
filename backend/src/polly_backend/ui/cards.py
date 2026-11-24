"""The `polly-ui` tools: what each takes, checked here before anything reaches the chat.

Show cards (a table, a chart) go straight into the agent's conversation as a `card` step. Ask
cards (a choice, a form) also wait for the user: they show in the chat and in Needs you, and
the answer comes back to the agent as the user's next message, so no harness waits on a tool
call. Everything is plain data; nothing an agent sends is drawn as HTML."""

from typing import Any

MAX_TEXT = 300
MAX_TITLE = 120
MAX_COLUMNS = 12
MAX_ROWS = 200
MAX_LABELS = 60
MAX_SERIES = 6
MAX_OPTIONS = 12
MAX_FIELDS = 12
CHART_TYPES = ("bar", "line", "donut")
FIELD_TYPES = ("text", "longtext", "number", "select", "toggle")


class CardError(Exception):
    """A card the agent asked for that cannot be shown, said so the agent can fix it."""


def _text(value: Any, name: str, limit: int = MAX_TEXT, required: bool = True) -> str:
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value.strip()):
        raise CardError(f"`{name}` must be a non-empty string.")
    return value.strip()[:limit]


def _list(value: Any, name: str, limit: int, at_least: int = 1) -> list:
    if not isinstance(value, list) or len(value) < at_least:
        raise CardError(f"`{name}` must be a list with at least {at_least} item(s).")
    if len(value) > limit:
        raise CardError(f"`{name}` has {len(value)} items; at most {limit}.")
    return value


def _cell(value: Any) -> str | float | bool | None:
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return float(value) if isinstance(value, float) else value
    return str(value)[:MAX_TEXT]


def table(args: dict) -> dict:
    columns = [
        _text(c, "columns[]", 60) for c in _list(args.get("columns"), "columns", MAX_COLUMNS)
    ]
    rows = []
    for row in _list(args.get("rows"), "rows", MAX_ROWS, at_least=0):
        if not isinstance(row, list):
            raise CardError("Each row must be a list of cells, one per column.")
        cells = [_cell(c) for c in row[: len(columns)]]
        rows.append(cells + [None] * (len(columns) - len(cells)))
    return {
        "type": "table",
        "title": _text(args.get("title"), "title", MAX_TITLE),
        "note": _text(args.get("note"), "note", required=False),
        "columns": columns,
        "rows": rows,
    }


def chart(args: dict) -> dict:
    kind = args.get("type", "bar")
    if kind not in CHART_TYPES:
        raise CardError(f"`type` must be one of {', '.join(CHART_TYPES)}.")
    labels = [
        _text(str(x) if isinstance(x, (int, float)) else x, "labels[]", 40)
        for x in _list(args.get("labels"), "labels", MAX_LABELS)
    ]
    series = []
    for s in _list(args.get("series"), "series", 1 if kind == "donut" else MAX_SERIES):
        if not isinstance(s, dict):
            raise CardError("Each series is an object: {name, values}.")
        values = _list(s.get("values"), "series[].values", MAX_LABELS)
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in values):
            raise CardError("`series[].values` must be numbers.")
        if len(values) != len(labels):
            raise CardError("Each series needs one value per label.")
        series.append(
            {
                "name": _text(s.get("name", ""), "series[].name", 40, required=False),
                "values": values,
            }
        )
    unit = args.get("unit")
    return {
        "type": "chart",
        "chart": kind,
        "title": _text(args.get("title"), "title", MAX_TITLE),
        "note": _text(args.get("note"), "note", required=False),
        "labels": labels,
        "series": series,
        "unit": unit[:8] if isinstance(unit, str) else "",
    }


def choice(args: dict) -> dict:
    options = [
        _text(o, "options[]", 80)
        for o in _list(args.get("options"), "options", MAX_OPTIONS, at_least=2)
    ]
    if len(set(options)) != len(options):
        raise CardError("`options` must be different from each other.")
    return {
        "type": "choice",
        "title": _text(args.get("question"), "question", MAX_TITLE),
        "note": _text(args.get("detail"), "detail", required=False),
        "options": options,
        "multiple": args.get("multiple") is True,
        "answer": None,
    }


def form(args: dict) -> dict:
    fields = []
    seen: set[str] = set()
    for f in _list(args.get("fields"), "fields", MAX_FIELDS):
        if not isinstance(f, dict):
            raise CardError("Each field is an object: {label, type, ...}.")
        label = _text(f.get("label"), "fields[].label", 60)
        if label in seen:
            raise CardError("Field labels must be different from each other.")
        seen.add(label)
        kind = f.get("type", "text")
        if kind not in FIELD_TYPES:
            raise CardError(f"`fields[].type` must be one of {', '.join(FIELD_TYPES)}.")
        field: dict[str, Any] = {
            "label": label,
            "type": kind,
            "required": f.get("required") is True,
        }
        if kind == "select":
            field["options"] = [
                _text(o, "fields[].options[]", 80)
                for o in _list(f.get("options"), "fields[].options", MAX_OPTIONS)
            ]
        default = f.get("default")
        if isinstance(default, (str, int, float, bool)):
            field["default"] = default if not isinstance(default, str) else default[:MAX_TEXT]
        fields.append(field)
    return {
        "type": "form",
        "title": _text(args.get("title"), "title", MAX_TITLE),
        "note": _text(args.get("detail"), "detail", required=False),
        "fields": fields,
        "submit": _text(args.get("submit"), "submit", 30, required=False) or "Send",
        "answer": None,
    }


_STR = {"type": "string"}
_CELL = {"type": ["string", "number", "boolean", "null"]}


def _schema(need: list[str], **props: dict) -> dict:
    return {"type": "object", "properties": props, "required": need, "additionalProperties": False}


TOOLS: list[dict] = [
    {
        "name": "ui_table",
        "description": "Show a table in the chat with the user. For results that compare things across a few columns.",
        "inputSchema": _schema(
            ["title", "columns", "rows"],
            title=_STR,
            note={**_STR, "description": "One line under the title, optional."},
            columns={"type": "array", "items": _STR, "maxItems": MAX_COLUMNS},
            rows={
                "type": "array",
                "items": {"type": "array", "items": _CELL},
                "maxItems": MAX_ROWS,
            },
        ),
    },
    {
        "name": "ui_chart",
        "description": "Show a chart in the chat with the user: bar, line or donut, one value per label in each series.",
        "inputSchema": _schema(
            ["title", "labels", "series"],
            title=_STR,
            note=_STR,
            type={"type": "string", "enum": list(CHART_TYPES)},
            labels={"type": "array", "items": _STR, "maxItems": MAX_LABELS},
            series={
                "type": "array",
                "maxItems": MAX_SERIES,
                "items": _schema(
                    ["values"], name=_STR, values={"type": "array", "items": {"type": "number"}}
                ),
            },
            unit={**_STR, "description": "A short unit after each number, like % or h."},
        ),
    },
    {
        "name": "ui_choice",
        "description": (
            "Ask the user to pick from options, as buttons in the chat. Returns at once; the answer "
            "comes as the user's next message, so end your turn after asking."
        ),
        "inputSchema": _schema(
            ["question", "options"],
            question=_STR,
            detail=_STR,
            options={"type": "array", "items": _STR, "minItems": 2, "maxItems": MAX_OPTIONS},
            multiple={"type": "boolean", "description": "Let the user pick more than one."},
        ),
    },
    {
        "name": "ui_form",
        "description": (
            "Ask the user for a few details at once, as a small form in the chat. Returns at once; "
            "the answers come as the user's next message, so end your turn after asking."
        ),
        "inputSchema": _schema(
            ["title", "fields"],
            title=_STR,
            detail=_STR,
            submit={**_STR, "description": "The button's word, like Send or Book."},
            fields={
                "type": "array",
                "maxItems": MAX_FIELDS,
                "items": _schema(
                    ["label"],
                    label=_STR,
                    type={"type": "string", "enum": list(FIELD_TYPES)},
                    options={"type": "array", "items": _STR},
                    required={"type": "boolean"},
                    default=_CELL,
                ),
            },
        ),
    },
]

BUILD = {"ui_table": table, "ui_chart": chart, "ui_choice": choice, "ui_form": form}
ASKS = {"ui_choice", "ui_form"}

PREAMBLE = """Cards in the chat (the `polly-ui` tools): when a result reads better as a table or a chart,
show it with ui_table or ui_chart and keep your reply short around it. When you need the user to
decide between a few options, ask with ui_choice; when you need several details, ask with ui_form.
Both return at once and the answer comes as the user's next message, so end your turn after asking.
Use plain Markdown for everything else."""


def answer_text(card: dict, answer: Any) -> str:
    """The user's answer to an ask card, as the message the agent reads."""
    title = card.get("title", "")
    if card.get("type") == "form" and isinstance(answer, dict):
        lines = [f"- {k}: {_said(v)}" for k, v in answer.items()]
        return f'My answers to "{title}":\n' + "\n".join(lines)
    if isinstance(answer, list):
        return f'My answer to "{title}": ' + ", ".join(str(a) for a in answer)
    return f'My answer to "{title}": {answer}'


def _said(value: Any) -> str:
    """A form value as the user would say it (a toggle as yes or no)."""
    if isinstance(value, bool):
        return "yes" if value else "no"
    return str(value)
