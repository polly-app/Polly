"""Fills in the parts of a team proposal the caller left out. Plain rules, no model call: the
Chief of Staff (a real agent) is expected to send a full draft; this is the floor under it."""

import re
from collections.abc import Iterable

from .models import MAX_MEMBERS, Proposal, ProposalDraft, ProposedMember

# Title, then the words in a goal that call for it. Order is the order people are added.
ROLES: list[tuple[str, tuple[str, ...]]] = [
    ("Researcher", ("research", "find", "compare", "investigate", "analy", "study", "survey")),
    ("Designer", ("design", "landing", "brand", "logo", "mockup", "layout", "visual")),
    ("Video maker", ("video", "clip", "trailer", "animation", "poster", "podcast", "audio")),
    ("Engineer", ("build", "code", "implement", "app", "api", "fix", "site", "page", "script")),
    ("Writer", ("write", "copy", "blog", "docs", "content", "email", "draft", "article")),
    ("Marketer", ("market", "launch", "campaign", "social", "announce", "promot")),
    ("Analyst", ("data", "metric", "report", "numbers", "forecast", "budget")),
    ("Reviewer", ("test", "qa", "verify", "review", "check", "audit")),
]
FALLBACK_TITLES = ("Researcher", "Builder", "Reviewer")
# The studio whose tools a drafted title needs. Cleared when the office has no such studio.
STUDIO_OF = {"Designer": "ui-studio", "Video maker": "media-studio"}

# Words that mean something leaves the building or cannot be undone: the user signs off first.
SIGNOFFS: list[tuple[tuple[str, ...], str]] = [
    (("publish", "post", "announce", "release", "launch"), "Before anything is published"),
    (("send", "email", "mail", "message customers"), "Before anything is sent to other people"),
    (("deploy", "ship", "production"), "Before anything is deployed"),
    (("spend", "pay", "buy", "purchase", "budget"), "Before any money is spent"),
    (("delete", "remove", "drop"), "Before anything is deleted"),
]

LEAD_NAMES = ("Mira", "Jonas", "Priya", "Elan", "Sofia", "Kofi")
MEMBER_NAMES = (
    "Theo", "Nia", "Omar", "Lena", "Jude", "Iris", "Milo", "Zara", "Remy", "Tess", "Arlo", "Wren",
    "Noor", "Cyrus", "Anya", "Felix", "Maren", "Dario",
)  # fmt: skip
STOP = {
    "a", "an", "the", "and", "or", "for", "to", "of", "in", "on", "with", "our", "my", "your",
    "we", "i", "it", "this", "that", "new", "then", "please", "need", "want", "make", "do", "get",
    "into", "from", "by", "at", "as", "is", "be", "us", "me", "up", "out", "about", "some",
    "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "all", "each",
}  # fmt: skip


def _words(text: str) -> list[str]:
    return re.findall(r"[A-Za-z][A-Za-z0-9'-]*", text)


def team_name(goal: str) -> str:
    """Two or three telling words of the goal, then "Team"."""
    picked = [w for w in _words(goal) if w.lower() not in STOP][:3]
    if len(picked) > 2 and len(" ".join(picked)) > 22:
        picked = picked[:2]
    return (" ".join(w.capitalize() for w in picked) + " Team") if picked else "New Team"


def titles_for(goal: str) -> list[str]:
    low = goal.lower()
    titles = [title for title, keys in ROLES if any(k in low for k in keys)]
    for extra in FALLBACK_TITLES:
        if len(titles) >= 2:
            break
        if extra not in titles:
            titles.append(extra)
    return titles[:MAX_MEMBERS]


def deliverables_for(goal: str) -> list[str]:
    parts = [p.strip(" .") for p in re.split(r",|;|\band\b|\bthen\b", goal) if p.strip(" .")]
    parts = [p[0].upper() + p[1:] for p in parts if len(p) > 3]
    if len(parts) < 2:
        parts = [goal.strip(" .")]
    return [*parts[:5], "A short summary of what was done"]


def signoffs_for(goal: str) -> list[str]:
    low = goal.lower()
    return [text for keys, text in SIGNOFFS if any(re.search(rf"\b{k}", low) for k in keys)]


def _free(pool: Iterable[str], taken: set[str]) -> list[str]:
    names = [n for n in pool if n.lower() not in taken]
    # A used-up pool starts again with a number, so a name is always found.
    return names or [f"{n} {len(taken)}" for n in pool]


def draft(
    body: ProposalDraft, taken_names: Iterable[str] = (), harness: str = "claude-code"
) -> Proposal:
    """A full proposal from whatever the caller sent."""
    goal = body.goal.strip()
    members = body.members
    if not members:
        taken = {n.lower() for n in taken_names}
        lead = _free(LEAD_NAMES, taken)[0]
        taken.add(lead.lower())
        pool = _free(MEMBER_NAMES, taken)
        members = [ProposedMember(name=lead, role="lead", title="Team Lead", harness=harness)]
        for i, title in enumerate(titles_for(goal)):
            members.append(
                ProposedMember(
                    name=pool[i % len(pool)],
                    title=title,
                    harness=harness,
                    studio=STUDIO_OF.get(title, ""),
                )
            )
    return Proposal(
        goal=goal,
        name=(body.name or "").strip() or team_name(goal),
        members=members,
        deliverables=body.deliverables if body.deliverables else deliverables_for(goal),
        signoffs=body.signoffs if body.signoffs is not None else signoffs_for(goal),
    )


def problems(p: Proposal) -> list[str]:
    """Why a proposal cannot be approved. Empty when it can."""
    out: list[str] = []
    if not p.goal.strip():
        out.append("The goal is empty.")
    if not p.name.strip():
        out.append("The team needs a name.")
    leads = [m for m in p.members if m.role == "lead"]
    others = [m for m in p.members if m.role == "member"]
    if len(leads) != 1:
        out.append("A team has exactly one Lead.")
    if not others:
        out.append("A team needs at least one member besides the Lead.")
    if len(others) > MAX_MEMBERS:
        out.append(f"A team has at most {MAX_MEMBERS} members besides the Lead.")
    if any(m.studio for m in leads):
        out.append("The Lead works in the HQ, not in a studio.")
    names = [m.name.strip().lower() for m in p.members]
    if any(not n for n in names):
        out.append("Everyone on the team needs a name.")
    if len(set(names)) != len(names):
        out.append("Two people on the team have the same name.")
    return out
