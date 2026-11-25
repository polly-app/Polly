"""Fills in the parts of a team proposal the caller left out. Plain rules, no model call: the
Chief of Staff (a real agent) is expected to send a full draft; this is the floor under it. A
routine is never drafted: only the Chief adds one, when the work really needs it."""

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
# What each drafted title does, for the card.
ABOUT = {
    "Researcher": "Finds and checks the facts the team works from.",
    "Designer": "Designs the screens on the UI Studio canvas.",
    "Video maker": "Makes the videos and posters in the Media Studio.",
    "Engineer": "Builds and fixes the code.",
    "Writer": "Writes the copy, docs and messages.",
    "Marketer": "Plans the launch and the campaign.",
    "Analyst": "Works through the numbers and reports on them.",
    "Reviewer": "Checks the work before it goes out.",
    "Builder": "Makes what the plan calls for.",
}
LEAD_ABOUT = "Splits the work, keeps everyone moving, reviews it and reports to the Chief of Staff."
# The studio whose tools a drafted title needs. Cleared when the office has no such studio.
STUDIO_OF = {"Designer": "ui-studio", "Video maker": "media-studio"}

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


def _free(pool: Iterable[str], taken: set[str]) -> list[str]:
    names = [n for n in pool if n.lower() not in taken]
    # A used-up pool starts again with a number, so a name is always found.
    return names or [f"{n}{len(taken)}" for n in pool]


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
        members = [
            ProposedMember(
                name=lead, role="lead", title="Team Lead", about=LEAD_ABOUT, harness=harness
            )
        ]
        for i, title in enumerate(titles_for(goal)):
            members.append(
                ProposedMember(
                    name=pool[i % len(pool)],
                    title=title,
                    about=ABOUT.get(title, ""),
                    harness=harness,
                    studio=STUDIO_OF.get(title, ""),
                )
            )
    return Proposal(
        goal=goal,
        name=(body.name or "").strip() or team_name(goal),
        members=members,
        routine=body.routine,
    )


# Words a mention means by itself (@You is the user, @Chief the Chief of Staff).
RESERVED = {"you", "chief", "everyone", "all", "user", "polly", "routine"}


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
    if any(n in RESERVED for n in names):
        out.append("Nobody on a team can be called You, Chief or Everyone.")
    if any(" " in n for n in names):
        out.append("Use one-word names, so teammates can tag each other with @Name.")
    if any(not n for n in names):
        out.append("Everyone on the team needs a name.")
    if len(set(names)) != len(names):
        out.append("Two people on the team have the same name.")
    return out
