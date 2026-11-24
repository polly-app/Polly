"""The meeting's notes (spec meeting-notes): the turn that asks the agent for them, reading them
back (summary, decisions, action items with owners and due dates), a plain fallback built from the
record, and the notes space's page.

The notes are Markdown in one fixed shape, so the action items can be read back one by one:

    ## Summary
    A few sentences.

    ## Decisions
    - One decision per line.

    ## Action items
    - [ ] Owner: what to do (due date)

The space's page is plain HTML in the space kit, with a style block of its own: the summary in a
lead card, key numbers, the decisions as a ticked list and the action items as a table."""

import html
import re
import time
from dataclasses import dataclass

from .models import ActionItem, MeetingRecord

TRANSCRIPT_LINES = 400
CHAT_LINES = 200
NOTES_TITLE = "Meeting notes: {title}"

_HEAD = re.compile(r"^#{1,3}\s+(.+?)\s*#*\s*$")
_ITEM = re.compile(r"^\s*[-*+]\s+(?:\[( |x|X)\]\s+)?(.+?)\s*$")
_OWNER = re.compile(r"^(?:\*\*)?([^:*]{1,40}?)(?:\*\*)?\s*:\s+(.+)$")
_DUE = re.compile(r"\s*\((?:due\s*:?\s*)?([^()]{1,40})\)\s*$", re.IGNORECASE)
_NONE = {"none", "none.", "nothing", "n/a", "-", "no decisions", "no action items"}


def notes_title(title: str) -> str:
    return NOTES_TITLE.format(title=title or "Meeting")


def prompt(record: MeetingRecord) -> str:
    """The last turn of a meeting: the notes, from the transcript, the chat, the boards and the draft."""
    people = ", ".join(p.name for p in record.came) or "nobody"
    said = [f"[{_clock(c.at)}] {c.name}: {c.text}" for c in record.transcript[-TRANSCRIPT_LINES:]]
    chat = [f"[{_clock(c.at)}] {c.name}{' (spoken)' if c.voice else ''}: {c.text}" for c in record.chat[-CHAT_LINES:]]
    boards = [f"Screen {b.screen}: {b.title}" for b in record.board_log[-40:]]
    parts = [
        (
            "The host ended the meeting. Write the meeting notes now, from what was said (the "
            "transcript), the chat, the boards you put up and your notes draft. Reply with the notes "
            "only, in exactly this Markdown shape, and nothing before or after them. Do not call any tool."
        ),
        "",
        "## Summary",
        "Two to four sentences: what the meeting was about and where it landed.",
        "",
        "## Decisions",
        "- One decision per line, as decided. Write - None if nothing was decided.",
        "",
        "## Action items",
        "- [ ] Owner: what to do (due date)",
        (
            "One line per item. The owner is the person's name as in the meeting; leave out (due "
            "date) when none was said. Write - None if nothing was assigned."
        ),
        "",
        f"Meeting: {record.title or 'Untitled'}. Goal: {record.goal or 'none given'}.",
        *([f"You are {record.agent_name}, the agent in this meeting."] if record.agent_name else []),
        f"Who came: {people}.",
    ]
    if record.agenda:
        parts.append("Agenda: " + "; ".join(record.agenda))
    parts += ["", "Transcript:", *(said or ["(no captions)"]), "", "Chat:", *(chat or ["(no chat)"])]
    if boards:
        parts += ["", "Boards:", *boards]
    if record.notes_draft.strip():
        parts += ["", "Your notes draft:", record.notes_draft.strip()[:20_000]]
    return "\n".join(parts)


def _clock(at: float) -> str:
    return time.strftime("%H:%M", time.localtime(at))


def looks_like_notes(text: str) -> bool:
    low = text.lower()
    return "## summary" in low and ("## decisions" in low or "## action items" in low)


def tidy(text: str) -> str:
    """The notes without a preamble before the first heading or a code fence round them."""
    t = text.strip()
    t = re.sub(r"^```(?:markdown|md)?\s*\n", "", t)
    t = re.sub(r"\n```\s*$", "", t)
    at = t.lower().find("## summary")
    return t[at:].strip() if at > 0 else t


@dataclass
class Sections:
    summary: str
    decisions: list[str]
    actions: list[ActionItem]


def sections(markdown: str) -> Sections:
    """The notes read back: the summary's text, the decisions, the action items in order."""
    current = ""
    summary: list[str] = []
    decisions: list[str] = []
    actions: list[ActionItem] = []
    for raw in markdown.splitlines():
        line = raw.rstrip()
        head = _HEAD.match(line)
        if head:
            name = head.group(1).lower()
            current = "summary" if "summary" in name else "decisions" if "decision" in name else "actions" if "action" in name else ""
            continue
        if not line.strip():
            if current == "summary" and summary and summary[-1] != "":
                summary.append("")
            continue
        item = _ITEM.match(line)
        if current == "summary":
            summary.append(item.group(2) if item else line.strip())
        elif current == "decisions" and item and item.group(2).strip().lower() not in _NONE:
            decisions.append(item.group(2).strip())
        elif current == "actions" and item and item.group(2).strip().lower() not in _NONE:
            body = item.group(2).strip()
            due = ""
            m = _DUE.search(body)
            if m:
                due, body = m.group(1).strip(), body[: m.start()].strip()
            owner = ""
            o = _OWNER.match(body)
            if o:
                owner, body = o.group(1).strip(), o.group(2).strip()
            actions.append(ActionItem(n=len(actions) + 1, owner=owner, text=body, due=due, done=item.group(1) in ("x", "X")))
    text = "\n".join(summary).strip()
    return Sections(summary=re.sub(r"\n{2,}", "\n\n", text), decisions=decisions, actions=actions)


# --- One shape, whoever wrote them ----------------------------------------------------------------

_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]
_COUNT = re.compile(r"\b(\d+|" + "|".join(_WORDS) + r")\s+(decisions?|action items?)\b", re.IGNORECASE)
# What an action item's text may start with and still be no action: a thing, not a thing to do.
_THINGS = {"the", "a", "an", "this", "that", "these", "those", "our", "my", "your", "their", "its", "some"}


def _key(text: str) -> str:
    return re.sub(r"[^\w]+", " ", text.lower()).strip()


def is_fragment(text: str) -> bool:
    """An extracted item with no verb up front ("The design review next week"): not an action."""
    first = text.strip().split(" ", 1)[0].lower() if text.strip() else ""
    return not first or first in _THINGS


def merge_actions(actions: list[ActionItem]) -> list[ActionItem]:
    """One item per thing to do: the same text said by several people is one item, owned by the
    first who claimed it, with the first due date given; numbered again from 1."""
    out: dict[str, ActionItem] = {}
    for a in actions:
        k = _key(a.text)
        if not k:
            continue
        have = out.get(k)
        if have is None:
            out[k] = a.model_copy()
            continue
        have.owner = have.owner or a.owner
        have.due = have.due or a.due
        have.done = have.done or a.done
    merged = list(out.values())
    for n, a in enumerate(merged, 1):
        a.n = n
    return merged


def _counted(n: int, what: str) -> str:
    one = "decision" if what.lower().startswith("decision") else "action item"
    return f"{n} {one}" if n == 1 else f"{n} {one}s"


def recount(summary: str, decisions: int, actions: int) -> str:
    """A summary that says how many decisions and action items there were says the final numbers."""
    return _COUNT.sub(lambda m: _counted(decisions if m.group(2).lower().startswith("decision") else actions, m.group(2)), summary)


def normalise(markdown: str) -> str:
    """The notes in their one shape, the same for the agent's notes, its draft and the plain
    fallback: decisions once each, action items merged, the summary's counts from those lists,
    and any other section kept as written after them."""
    s = sections(markdown)
    decisions: list[str] = []
    for d in s.decisions:
        if _key(d) and _key(d) not in {_key(x) for x in decisions}:
            decisions.append(d)
    actions = merge_actions(s.actions)
    extra: list[str] = []
    keep = False
    for raw in markdown.splitlines():
        head = _HEAD.match(raw.rstrip())
        if head:
            name = head.group(1).lower()
            keep = not any(w in name for w in ("summary", "decision", "action"))
        if keep:
            extra.append(raw.rstrip())
    summary = recount(s.summary, len(decisions), len(actions)) or "No summary was written."
    lines = ["## Summary", summary, "", "## Decisions", *([f"- {d}" for d in decisions] or ["- None"]), "", "## Action items"]
    lines += [f"- [{'x' if a.done else ' '}] {a.owner + ': ' if a.owner else ''}{a.text}{f' ({a.due})' if a.due else ''}" for a in actions] or ["- None"]
    if extra:
        lines += ["", *extra]
    return "\n".join(lines).strip()


def fallback(record: MeetingRecord, why: str) -> str:
    """Notes from the record alone, when the agent wrote none in time and kept no draft."""
    people = ", ".join(p.name for p in record.came) or "nobody"
    asks = [a for a in record.asks if a.state == "answered"]
    summary = f"{record.title or 'The meeting'} with {people}. {why}"
    if record.goal:
        summary += f" The goal was: {record.goal}"
    lines = ["## Summary", summary.strip(), "", "## Decisions", "- None", "", "## Action items", "- None"]
    if asks or record.board_log:
        lines += ["", "## What the agent was asked"]
        lines += [f"- {a.name}: {a.text}" for a in asks[-12:]] or ["- Nothing"]
    return "\n".join(lines)


# --- The notes space's page ------------------------------------------------------------------------

STYLE = """
.mn{max-width:880px;margin:0 auto}
.mn-kicker{display:flex;align-items:center;gap:8px;color:var(--accent);font-size:11.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin:0 0 10px}
.mn-kicker::before{content:"";width:18px;height:2px;border-radius:2px;background:var(--accent)}
.mn h1{font-size:30px;letter-spacing:-.02em;margin:0 0 10px}
.mn-meta{display:flex;flex-wrap:wrap;gap:6px 18px;color:var(--muted);font-size:13px;margin:0 0 22px}
.mn-meta b{color:var(--ink);font-weight:600}
.mn-lead{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:20px 24px;margin:0 0 18px;border-left:3px solid var(--accent)}
.mn-lead h2,.mn-sec h2{font-size:12px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin:0 0 10px}
.mn-lead p{font-size:15.5px;line-height:1.6;margin:0 0 10px}
.mn-lead p:last-child{margin:0}
.mn-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:0 0 18px}
.mn-stat{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:12px 16px}
.mn-stat span{display:block;color:var(--muted);font-size:11.5px;font-weight:600}
.mn-stat b{display:block;font-size:22px;font-weight:700;letter-spacing:-.01em;margin-top:2px}
.mn-sec{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:18px 22px;margin:0 0 18px}
.mn-dec{list-style:none;margin:0;padding:0}
.mn-dec li{position:relative;padding:8px 0 8px 30px;border-top:1px solid var(--line);margin:0}
.mn-dec li:first-child{border-top:0;padding-top:2px}
.mn-dec li::before{content:"";position:absolute;left:2px;top:9px;width:16px;height:16px;border-radius:50%;background:color-mix(in srgb,var(--accent) 14%,transparent)}
.mn-dec li:first-child::before{top:3px}
.mn-dec li::after{content:"";position:absolute;left:7px;top:12px;width:6px;height:9px;border:solid var(--accent);border-width:0 2px 2px 0;transform:rotate(45deg)}
.mn-dec li:first-child::after{top:6px}
.mn-act{width:100%;border-collapse:collapse;font-size:13.5px}
.mn-act th{text-align:left;color:var(--muted);font-size:11.5px;font-weight:600;padding:0 10px 8px 0;border-bottom:1px solid var(--line)}
.mn-act td{padding:10px 10px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}
.mn-act tr:last-child td{border-bottom:0}
.mn-act td:first-child{width:28px;color:var(--muted);font-variant-numeric:tabular-nums}
.mn-owner{display:inline-block;padding:2px 9px;border-radius:999px;background:var(--card-2);font-weight:600;font-size:12.5px;white-space:nowrap}
.mn-due{white-space:nowrap;color:var(--muted)}
.mn-none{color:var(--muted);margin:0}
.mn-people{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}
.mn-people li{margin:0;padding:4px 12px 4px 4px;border-radius:999px;background:var(--card-2);font-size:13px;display:flex;align-items:center;gap:8px}
.mn-people i{font-style:normal;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;background:var(--card);box-shadow:var(--shadow);font-size:11px;font-weight:700;color:var(--muted)}
.mn-foot{color:var(--muted);font-size:12px;margin:6px 0 0}
@media (max-width:640px){.mn-stats{grid-template-columns:repeat(2,1fr)}}
"""


def _inline(text: str) -> str:
    """Escaped text with **bold**, *italic* and `code`."""
    out = html.escape(text, quote=False)
    out = re.sub(r"`([^`]+)`", r"<code>\1</code>", out)
    out = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", out)
    out = re.sub(r"(?<![*\w])\*([^*\s][^*]*)\*(?!\w)", r"<i>\1</i>", out)
    return out


def _initials(name: str) -> str:
    parts = [p for p in re.split(r"\s+", name.strip()) if p]
    return "".join(p[0] for p in parts[:2]).upper() or "?"


def _minutes(record: MeetingRecord) -> str:
    end = record.ended_at or time.time()
    mins = max(1, round((end - record.started_at) / 60))
    return f"{mins} min" if mins < 60 else f"{mins // 60} h {mins % 60:02d} min"


def page(record: MeetingRecord, markdown: str, by: str) -> str:
    """The notes space's HTML (the body)."""
    s = sections(markdown)
    when = time.strftime("%a %d %b %Y, %H:%M", time.localtime(record.started_at))
    people = record.came
    summary = [p for p in s.summary.split("\n\n") if p.strip()] or ["No summary was written."]
    lead = "".join(f"<p>{_inline(p)}</p>" for p in summary)
    decisions = (
        "<ul class=\"mn-dec\">" + "".join(f"<li>{_inline(d)}</li>" for d in s.decisions) + "</ul>"
        if s.decisions
        else '<p class="mn-none">Nothing was decided.</p>'
    )
    rows = "".join(
        f"<tr><td>{a.n}</td><td><span class=\"mn-owner\">{html.escape(a.owner or 'Unassigned')}</span></td>"
        f"<td>{_inline(a.text)}</td><td class=\"mn-due\">{html.escape(a.due or 'No date')}</td></tr>"
        for a in s.actions
    )
    actions = (
        f'<table class="mn-act"><thead><tr><th>#</th><th>Owner</th><th>Action</th><th>Due</th></tr></thead><tbody>{rows}</tbody></table>'
        if s.actions
        else '<p class="mn-none">Nothing was assigned.</p>'
    )
    chips = "".join(f"<li><i>{html.escape(_initials(p.name))}</i>{html.escape(p.name)}</li>" for p in people) or "<li>Nobody</li>"
    by_line = f"Written by {html.escape(by)}" if by else "Written from the meeting's record"
    # The first <p> is the space's summary (read_facts): the meeting's lead sentence.
    return f"""<style>{STYLE}</style>
<article class="mn">
<div class="mn-kicker">Meeting notes</div>
<h1>{html.escape(record.title or "Meeting")}</h1>
<div class="mn-meta"><span><b>{html.escape(when)}</b></span><span>{html.escape(_minutes(record))}</span><span>{len(people)} {"person" if len(people) == 1 else "people"}</span><span>{by_line}</span></div>
<section class="mn-lead"><h2>Summary</h2>{lead}</section>
<div class="mn-stats">
<div class="mn-stat"><span>Decisions</span><b data-stat="Decisions">{len(s.decisions)}</b></div>
<div class="mn-stat"><span>Action items</span><b data-stat="Action items">{len(s.actions)}</b></div>
<div class="mn-stat"><span>People</span><b data-stat="People">{len(people)}</b></div>
<div class="mn-stat"><span>Length</span><b data-stat="Length">{html.escape(_minutes(record))}</b></div>
</div>
<section class="mn-sec"><h2>Decisions</h2>{decisions}</section>
<section class="mn-sec"><h2>Action items</h2>{actions}</section>
<section class="mn-sec"><h2>Who came</h2><ul class="mn-people">{chips}</ul></section>
<p class="mn-foot">From the meeting's transcript, chat and boards. The host keeps this space.</p>
</article>"""
