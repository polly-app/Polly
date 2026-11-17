"""The words of an app ask. Pure: no state, no events.

An ask reads like a person asking: who, which app, what exactly, and for sending or deleting
the content itself. `build` makes the structured ask the tablet shows; `approval_wire` turns
it into the plain approval every other reader of `/approvals` gets (the same model as the
agents' own asks and the team sign-offs)."""

import json
from typing import Any

from . import catalog
from .classify import ASK_WORDS, READ_WORDS, WRITE_WORDS, stem
from .client import ActionInfo
from .models import ActionClass, AppAsk, AskField, AskKind

# How much of one value the tablet shows, and how much the plain detail line carries.
FIELD_LIMIT = 4000
DETAIL_FIELD_LIMIT = 300
MAX_FIELDS = 12

# Argument names agents use, as the labels a person expects, in the order a person reads them.
_LABELS: dict[str, str] = {
    "recipient_email": "To", "to": "To", "recipients": "To", "to_email": "To",
    "channel": "Channel", "channel_id": "Channel", "user": "To", "user_id": "To",
    "cc": "Cc", "bcc": "Bcc",
    "subject": "Subject", "title": "Title", "name": "Name",
    "body": "Message", "text": "Message", "message": "Message", "markdown_text": "Message",
    "content": "Content", "description": "Description",
    "query": "Search", "q": "Search",
    "message_id": "Message", "thread_id": "Thread", "file_id": "File", "page_id": "Page",
    "issue_id": "Issue", "parent_id": "Under",
}  # fmt: skip
_ORDER = list(_LABELS)

_OPTION = {
    "once": {"id": "once", "label": "Allow once", "kind": "allow_once"},
    "project": {"id": "project", "label": "For this project", "kind": "allow_project"},
    "always": {"id": "always", "label": "Always", "kind": "allow_always"},
    "deny": {"id": "deny", "label": "Deny", "kind": "deny"},
}


# Names that keep their capital inside a sentence.
_PROPER = {spec.name.lower(): spec.name for spec in catalog.APPS} | {"google": "Google"}


def _cut(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit].rstrip() + " … (cut)"


def _show(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, (list, tuple)) and all(isinstance(v, str) for v in value):
        return ", ".join(value)
    try:
        return json.dumps(value, ensure_ascii=False, default=str)
    except (TypeError, ValueError):
        return str(value)


def fields_of(args: dict[str, Any]) -> list[AskField]:
    """The call's arguments as labelled lines: who it goes to first, then the subject, then
    the content, then everything else."""
    keys = sorted(args, key=lambda k: (_ORDER.index(k) if k in _ORDER else len(_ORDER), k))
    out: list[AskField] = []
    for key in keys:
        value = args[key]
        if value is None or value == "" or value == [] or value == {}:
            continue
        label = _LABELS.get(key) or key.replace("_", " ").strip().capitalize()
        out.append(AskField(label=label, text=_cut(_show(value), FIELD_LIMIT)))
    if len(out) > MAX_FIELDS:
        extra = len(out) - MAX_FIELDS
        out = out[:MAX_FIELDS] + [AskField(label="And", text=f"{extra} more settings")]
    return out


def phrase(info: ActionInfo) -> str:
    """The action as the end of "… wants to …": "Send email" -> "send an email"."""
    words = (info.name or "").replace("_", " ").split()
    if not words or not words[0].isalpha():
        return ""
    verb = stem(words[0].lower())
    if verb not in ASK_WORDS and verb not in READ_WORDS and verb not in WRITE_WORDS:
        return ""
    rest = [_PROPER.get(w.lower()) or (w if w.isupper() and len(w) > 1 else w.lower()) for w in words[1:]]
    has_article = any(w in ("a", "an", "the", "all", "my", "your", "every", "this") for w in rest)
    if rest and not has_article and not rest[-1].endswith("s"):
        rest.insert(0, "an" if rest[0][0] in "aeiou" else "a")
    return " ".join([verb, *rest])


def title_of(agent_name: str, app_name: str, info: ActionInfo) -> str:
    wants = phrase(info)
    if not wants:
        return f"{agent_name} wants to use {app_name} ({info.name or info.slug})"
    where = "" if app_name.lower() in wants.lower() else f" in {app_name}"
    return f"{agent_name} wants to {wants}{where}"


def _explain(kind: AskKind, action_class: ActionClass, agent_name: str, app_name: str) -> str:
    if kind == "connect":
        return f"{app_name} is not connected yet. Connect it to let {agent_name} go on."
    if action_class == "read":
        return f"This only reads. Nothing in {app_name} changes."
    if action_class == "write":
        return f"This changes things in {app_name}. It does not send or delete."
    return "Polly asks every time for sending, deleting and anything it cannot check."


def build(
    *,
    kind: AskKind,
    agent_id: str,
    agent_name: str,
    app: str,
    app_name: str,
    info: ActionInfo,
    action_class: ActionClass,
    args: dict[str, Any],
    project_name: str = "",
    ts: float | None = None,
) -> AppAsk:
    fields = fields_of(args)
    lines = [_explain(kind, action_class, agent_name, app_name)]
    lines += [f"{f.label}: {_cut(f.text, DETAIL_FIELD_LIMIT)}" for f in fields]
    ask = AppAsk(
        agentId=agent_id,
        agentName=agent_name,
        kind=kind,
        app=app,
        appName=app_name,
        action=info.slug,
        actionName=info.name or info.slug,
        actionClass=action_class,
        title=title_of(agent_name, app_name, info),
        detail="\n".join(lines),
        fields=fields,
        projectName=project_name,
    )
    if ts is not None:
        ask.ts = ts
    return ask


def options(ask: AppAsk) -> list[dict]:
    """The answers an ask takes. An always-ask action is never offered "project" or "always"."""
    if ask.kind == "connect":
        return [{"id": f"connect:{ask.app}", "label": "Connect now", "kind": "other"}, _OPTION["deny"]]
    if ask.kind == "confirm":
        return [_OPTION["once"], _OPTION["deny"]]
    return [_OPTION["once"], _OPTION["project"], _OPTION["always"], _OPTION["deny"]]


def approval_wire(ask: AppAsk) -> dict:
    """The ask as `/approvals` and `approval.requested` carry it."""
    return {
        "id": ask.id,
        "agentId": ask.agentId,
        "kind": "approval",
        "title": ask.title,
        "detail": ask.detail,
        "options": options(ask),
        "ts": ask.ts,
        # Additive: says this approval is an app ask (its structure is at `GET /apps/asks`).
        "source": "apps",
        "app": ask.app,
    }
