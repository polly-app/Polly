"""Refusals: every failure the engine reports is one line the agent can act on.

    REFUSED <what>: <why>. Fix: <hint>.

When the same item fails again, the line also points to the change since its last good save, so
an agent that broke a working composition sees where."""

import difflib
from pathlib import Path

from .port import Finding

LAST_GOOD = ".last-good.html"


class Refusal(Exception):
    def __init__(self, what: str, why: str, hint: str = "", code: str = "refused") -> None:
        self.code = code
        self.what = what.strip() or "work"
        self.why = why.strip().rstrip(".")
        self.hint = hint.strip().rstrip(".")
        super().__init__(self.line)

    @property
    def line(self) -> str:
        text = f"REFUSED {self.what}: {self.why}."
        if self.hint:
            text += f" Fix: {self.hint}."
        return text

    def with_drift(self, drift: str) -> "Refusal":
        if drift:
            self.hint = f"{self.hint}. {drift}" if self.hint else drift
            self.args = (self.line,)
        return self


def clock(seconds: float | None) -> str:
    """0:04 for 4.2 s."""
    if seconds is None:
        return ""
    s = max(0, int(seconds))
    return f"{s // 60}:{s % 60:02d}"


def from_finding(f: Finding) -> Refusal:
    """A blocking finding as a refusal line: `REFUSED title: text cut off at 0:04 (element
    #title). Fix: ...`"""
    what = f.element or f.code.replace("_", " ")
    where = []
    if f.at is not None:
        where.append(f"at {clock(f.at)}")
    if f.element:
        where.append(f"(element #{f.element})")
    why = f.why.rstrip(".") + (" " + " ".join(where) if where else "")
    return Refusal(what, why, f.hint, code=f.code)


def first(findings: list[Finding]) -> Refusal | None:
    """The first blocking finding as a refusal, or None when nothing blocks."""
    errors = [f for f in findings if f.severity == "error"]
    if not errors:
        return None
    refusal = from_finding(errors[0])
    if len(errors) > 1:
        refusal.hint += f" ({len(errors) - 1} more after this one)"
        refusal.args = (refusal.line,)
    return refusal


def remember_good(folder: Path, entry: str) -> None:
    """Keeps a copy of the composition that just passed, for `drift`."""
    page = folder / entry
    if page.is_file():
        (folder / LAST_GOOD).write_text(page.read_text(encoding="utf-8", errors="replace"), encoding="utf-8")


def drift(folder: Path, entry: str) -> str:
    """Where the composition changed since its last good save, in one sentence, or ""."""
    good, page = folder / LAST_GOOD, folder / entry
    if not good.is_file() or not page.is_file():
        return ""
    old = good.read_text(encoding="utf-8", errors="replace").splitlines()
    new = page.read_text(encoding="utf-8", errors="replace").splitlines()
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(a=old, b=new, autojunk=False).get_opcodes():
        if tag == "equal":
            continue
        changed = (new[j1:j2] or old[i1:i2] or [""])[0].strip()
        if len(changed) > 70:
            changed = changed[:69] + "…"
        verb = {"delete": "removed", "insert": "added"}.get(tag, "changed")
        return f"It last passed before you {verb} line {j1 + 1} ({changed})"
    return ""
