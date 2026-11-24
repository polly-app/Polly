"""The practice agent in a meeting: with the real `polly-meeting` tools it puts a board up when an
ask names one (a timeline, a dashboard, the key takeaways, the action items, the decisions, a
comparison, the agenda), takes one down ("clear screen 3"), keeps notes ("notes"), and otherwise
answers from `meeting_context`: who is here and the brief's goal. So a meeting runs end to end
with no account. The boards are the kit's own examples (`meetings/boards.py`), retitled a little
from the ask."""

import html as markup
import json
import re
from collections.abc import Awaitable, Callable
from typing import Any

from ..meetings import boards, notes
from ..spaces.extract import read_facts
from .practice_studio import Studio

SERVER = "polly-meeting"
# Words in an ask, and the template they ask for (the first that matches wins).
WANTS: tuple[tuple[str, str], ...] = (
    ("action item", "actions"),
    ("actions", "actions"),
    ("todo", "actions"),
    ("timeline", "timeline"),
    ("roadmap", "timeline"),
    ("dashboard", "dashboard"),
    ("kpi", "dashboard"),
    ("numbers", "dashboard"),
    ("takeaway", "takeaways"),
    ("summary", "takeaways"),
    ("decision", "decisions"),
    ("compare", "compare"),
    ("comparison", "compare"),
    ("versus", "compare"),
    ("agenda", "agenda"),
)
_SCREEN = re.compile(r"\b(?:screen|s)\s*([1-4])\b", re.IGNORECASE)
_ASK = re.compile(r"Ask from ([^:\n]+):\s*(.*)\Z", re.DOTALL)
_KICKER = re.compile(r'<span class="board-kicker">[^<]*</span>')


def meeting_server(servers: list[Any]) -> Any | None:
    return next((s for s in servers if getattr(s, "name", "") == SERVER and getattr(s, "command", None)), None)


def read_ask(prompt: str) -> tuple[str, str]:
    """(who asked, what they asked) from the last "Ask from" in a prompt."""
    at = prompt.rfind("Ask from ")
    m = _ASK.match(prompt[at:]) if at >= 0 else None
    if not m:
        return "", prompt.strip()
    return m.group(1).strip(), m.group(2).strip()


def wanted(text: str) -> str | None:
    low = text.lower()
    return next((kind for word, kind in WANTS if word in low), None)


def screen_of(text: str, default: int = 2) -> int:
    m = _SCREEN.search(text)
    return int(m.group(1)) if m else default


def board_for(kind: str, title: str) -> str:
    """The kit's example for `kind`, its kicker naming the meeting."""
    html = boards.EXAMPLES[kind]
    if title:
        html = _KICKER.sub(f'<span class="board-kicker">{markup.escape(title[:60])}</span>', html, count=1)
    return html


NOTES_MARK = "Write the meeting notes now"
_LINE = re.compile(r"^\[\d\d:\d\d\] ([^:]{1,40}?)(?: \(spoken\))?: (.+)$")
_WILL = re.compile(r"\bI (?:will|can|'ll) (own )?(.+?)(?: by (\w+(?: \w+)?))?[.!]?$", re.IGNORECASE)
# A when at the end of a promise with no "by": "the design review next week".
_WHEN = re.compile(r"\s+(next week|this week|tomorrow|today|next month)$", re.IGNORECASE)


def write_notes(prompt: str) -> str:
    """The practice agent's notes, from the transcript and chat in the notes prompt."""
    lines: list[tuple[str, str]] = []
    for raw in prompt.splitlines():
        m = _LINE.match(raw.strip())
        if m:
            lines.append((m.group(1).strip(), m.group(2).strip()))
    # The agent's own lines in the chat ("I can see the screen…") are nobody's promise.
    me = re.search(r"^You are (.+?), the agent in this meeting\.$", prompt, re.MULTILINE)
    if me:
        lines = [(n, t) for n, t in lines if n != me.group(1)]
    people = sorted({n for n, _ in lines})
    decisions = [t.rstrip(".") + "." for _, t in lines if re.search(r"\b(decided|agreed|we will go with)\b", t, re.IGNORECASE)]
    # One item per thing to do, owned by the first who claimed it ("I will send the budget" said
    # by three people is one item); "I can own X" is "Own X"; no verb up front, no item.
    found: dict[str, str] = {}
    for who, t in lines:
        m = _WILL.search(t)
        if not m:
            continue
        what = ("own " if m.group(1) else "") + m.group(2).strip().rstrip(".")
        due = m.group(3) or ""
        w = _WHEN.search(what)
        if w and not due:
            due, what = w.group(1), what[: w.start()]
        if notes.is_fragment(what):
            continue
        text = what[0].upper() + what[1:]
        key = text.lower()
        if key not in found:
            found[key] = f"- [ ] {who}: {text}{f' ({due})' if due else ''}"
    decisions = list(dict.fromkeys(decisions))
    actions = list(found.values())
    title = re.search(r"^Meeting: (.+?)\. Goal:", prompt, re.MULTILINE)
    topic = title.group(1) if title else "The meeting"
    first = lines[0][1] if lines else "nothing was said aloud"
    summary = (
        f"{topic} with {', '.join(people) if people else 'the room'}. It opened with: {first} "
        f"{len(lines)} lines were said or written; {len(decisions)} decisions and {len(actions)} action items came out of it."
    )
    return "\n".join(
        ["## Summary", summary, "", "## Decisions", *([f"- {d}" for d in decisions] or ["- None"]), "", "## Action items", *(actions or ["- None"])]
    )


async def act(server: Any, prompt: str, say: Callable[[str], Awaitable[None]], images: int = 0) -> None:
    if NOTES_MARK in prompt:
        # The end of the meeting: the notes are the answer, no tools.
        await say(write_notes(prompt))
        return
    name, text = read_ask(prompt)
    low = text.lower()
    client = Studio(server)
    await client.start()
    try:
        ok, raw = await client.call("meeting_context", {})
        context = json.loads(raw) if ok else {}
        title = str(context.get("title") or "")
        hello = f"{name}, " if name else ""
        if images:
            await say(f"{hello}I can see the screen you showed me. As the practice agent I only act it out: one image came in.")
            return
        if "clear" in low and _SCREEN.search(text):
            n = screen_of(text)
            ok, raw = await client.call("clear_board", {"screen": n})
            await say(f"{hello}screen {n} is clear." if ok else f"I could not clear it: {raw}")
            return
        if "notes" in low:
            notes = f"# {title or 'Meeting'} notes\n\n- {name or 'Someone'} asked: {text}\n"
            ok, raw = await client.call("write_notes", {"markdown": notes})
            await say(f"{hello}I added that to the notes draft." if ok else f"I could not keep notes: {raw}")
            return
        kind = wanted(text)
        if kind is not None:
            n = screen_of(text)
            html = board_for(kind, title)
            heading = read_facts(html).title or kind.capitalize()
            ok, raw = await client.call("put_board", {"screen": n, "title": heading, "html": html})
            what = boards.KINDS[kind]
            await say(f"{hello}I put {what} on screen {n}." if ok else f"I could not put it up: {raw}")
            return
        people = context.get("people") or []
        here = ", ".join(people) if people else "nobody yet"
        goal = str(context.get("goal") or "").strip()
        line = f"{hello}I am the practice agent, so I act things out. Here now: {here}."
        if goal:
            line += f" The goal is: {goal}"
        await say(line)
    finally:
        await client.close()
