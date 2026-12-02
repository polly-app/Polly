"""The draft for the focused field, on triple Control.

The app sends `local.fill {id, app, bundle, window, field, around}` on its own socket (the field:
role, label, placeholder, its current text, whether it is secure). This side refuses a secure field
and a deny-listed app, finds what kind of field it is, searches the memory with the field's
surroundings, and asks the assistant model for only the field's text. The answer goes back as
`local.fill.draft {id, text}` or `{id, error}`. Nothing is inserted here: the app inserts it when
the user presses Tab (D3). Screen text is never written to disk."""

from __future__ import annotations

import re
import time
from typing import Any

from . import prompts
from .runtime import RuntimeError_

MAX_AROUND = 6000
MAX_DRAFT = 4000
CHAT_BUNDLES = (
    "com.apple.mobilesms", "com.apple.ichat", "com.tinyspeck.slackmacgap", "net.whatsapp.whatsapp", "desktop.whatsapp",
    "ru.keepcoder.telegram", "org.telegram.desktop", "com.hnc.discord", "com.microsoft.teams2", "com.facebook.archon",
    "com.google.chat", "com.signal.desktop", "org.whispersystems.signal-desktop",
)  # fmt: skip
MAIL_BUNDLES = ("com.apple.mail", "com.microsoft.outlook", "com.readdle.smartemail-mac", "com.superhuman.electron", "com.mimestream.mimestream", "it.bloop.airmail2")
_SUBJECT = re.compile(r"\bsubject\b", re.IGNORECASE)
_TO = re.compile(r"^(to|cc|bcc|recipients?)\b", re.IGNORECASE)
_SEARCH = re.compile(r"\bsearch\b", re.IGNORECASE)
_QUOTES = re.compile(r'^\s*["“](.*)["”]\s*$', re.DOTALL)
_LABEL = re.compile(r"^(reply|draft|answer|response|text|message)\s*:\s*", re.IGNORECASE)


def field_kind(bundle: str, window: str, field: dict[str, Any], around: str) -> str:
    label = " ".join(str(field.get(k) or "") for k in ("label", "placeholder", "help"))
    role = str(field.get("role") or "")
    b = bundle.lower()
    if _SEARCH.search(label) or role == "AXSearchField":
        return "search"
    if _TO.search(label.strip()):
        return "recipients"
    if _SUBJECT.search(label):
        return "subject"
    if b in CHAT_BUNDLES or "message" in label.lower() or "imessage" in label.lower():
        return "chat reply"
    if b in MAIL_BUNDLES or re.search(r"\b(re|fwd?):", window, re.IGNORECASE) or "gmail" in window.lower() or "outlook" in window.lower():
        return "email body"
    if role in ("AXTextField", "AXComboBox") and len(str(field.get("value") or "")) < 200:
        return "form field"
    return "text"


def clean_draft(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text).strip()
    text = _LABEL.sub("", text)
    m = _QUOTES.match(text)
    if m and "\n" not in m.group(1):
        text = m.group(1).strip()
    # A trailing newline would send in a chat app; an em dash is not the user's voice.
    text = re.sub(r"\s*—\s*", ", ", text).rstrip()
    return text[:MAX_DRAFT]


async def draft(svc: Any, frame: dict[str, Any]) -> dict[str, Any]:
    """`{text}` or `{error}`: one of off, secure, denied, no-field, not-a-field, nothing, model-failed."""
    if not svc.is_on:
        return {"error": "off"}
    field = frame.get("field") if isinstance(frame.get("field"), dict) else None
    if field is None:
        return {"error": "no-field"}
    if field.get("secure") is True or str(field.get("subrole") or "") == "AXSecureTextField":
        return {"error": "secure"}
    bundle = str(frame.get("bundle") or "")[:200]
    app = str(frame.get("app") or "")[:120]
    deny = {d.lower() for d in svc.companion.settings.deny_apps}
    if bundle.lower() in deny or app.lower() in deny:
        return {"error": "denied"}
    window = str(frame.get("window") or "")[:300]
    around = str(frame.get("around") or "")[-MAX_AROUND:]
    kind = field_kind(bundle, window, field, around)
    if kind == "search":
        return {"error": "not-a-field"}
    started = time.monotonic()
    memory, style, name = await svc.memory_for(f"{window}\n{field.get('label') or ''}", around[-2500:], budget=1000)
    user = prompts.fill(app, window, kind, {k: str(v)[:300] for k, v in field.items() if k != "value"} | {"value": str(field.get("value") or "")[:2000]}, around, memory, style, name)
    try:
        answer = await svc.ensure_runtime().generate("fill", prompts.FILL_SYSTEM, user, max_tokens=420 if kind == "email body" else 200)
    except RuntimeError_:
        return {"error": "model-failed"}
    text = clean_draft(answer)
    if not text or prompts.NOT_A_FIELD in text[:40].upper().replace("*", ""):
        return {"error": "not-a-field"}
    if prompts.NOTHING in text[:40].upper().replace("*", ""):
        return {"error": "nothing"}
    return {"text": text, "kind": kind, "usedMemory": bool(memory), "ms": int((time.monotonic() - started) * 1000)}
