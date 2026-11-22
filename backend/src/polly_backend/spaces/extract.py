"""What the office reads out of a space's HTML: its title (the first `h1`), a summary (the first
paragraph) and its highlights (elements marked `data-stat="Label"`, their text the value). Scripts,
styles and templates are skipped. Standard library parser: it never runs anything."""

import logging
from dataclasses import dataclass, field
from html.parser import HTMLParser

from .models import HIGHLIGHT_LIMIT, HIGHLIGHTS, SUMMARY_LIMIT, TITLE_LIMIT, Highlight

log = logging.getLogger(__name__)

_SKIP = {"script", "style", "template", "noscript"}
_VOID = {
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source",
    "track", "wbr",
}


def clip(text: str, limit: int) -> str:
    """Whitespace collapsed, and cut to `limit` characters with an ellipsis."""
    one = " ".join(text.split())
    return one if len(one) <= limit else one[: limit - 1].rstrip() + "…"


@dataclass
class _Open:
    depth: int
    parts: list[str] = field(default_factory=list)
    label: str = ""


@dataclass
class Facts:
    title: str = ""
    summary: str = ""
    highlights: list[Highlight] = field(default_factory=list)


class _Reader(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[str] = []
        self.skip = 0
        self.h1: _Open | None = None
        self.p: _Open | None = None
        self.stats: list[_Open] = []
        self.facts = Facts()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _SKIP:
            self.skip += 1
        if tag in _VOID:
            return
        self.stack.append(tag)
        depth = len(self.stack)
        if self.skip:
            return
        if tag == "h1" and not self.facts.title and self.h1 is None:
            self.h1 = _Open(depth)
        elif tag == "p" and not self.facts.summary and self.p is None:
            self.p = _Open(depth)
        label = next((v for k, v in attrs if k == "data-stat"), None)
        if label is not None and label.strip() and len(self.facts.highlights) < HIGHLIGHTS:
            self.stats.append(_Open(depth, label=label))

    def handle_endtag(self, tag: str) -> None:
        if tag in _VOID or tag not in self.stack:
            return
        # Close everything opened inside it as well (an unclosed `li`, a stray tag).
        while self.stack:
            depth = len(self.stack)
            top = self.stack.pop()
            self._close(depth)
            if top in _SKIP:
                self.skip = max(0, self.skip - 1)
            if top == tag:
                break

    def _close(self, depth: int) -> None:
        if self.h1 and self.h1.depth == depth:
            self.facts.title = clip("".join(self.h1.parts), TITLE_LIMIT)
            self.h1 = None
        if self.p and self.p.depth == depth:
            text = clip("".join(self.p.parts), SUMMARY_LIMIT)
            self.p = None
            if text:
                self.facts.summary = text
        for s in [s for s in self.stats if s.depth == depth]:
            self.stats.remove(s)
            label = clip(s.label, HIGHLIGHT_LIMIT)
            value = clip("".join(s.parts), HIGHLIGHT_LIMIT)
            # A value written with its own label next to it: keep the number.
            if value.lower().startswith(label.lower()) and value[len(label) :].strip():
                value = value[len(label) :].strip(" :")
            if value and len(self.facts.highlights) < HIGHLIGHTS:
                self.facts.highlights.append(Highlight(label=label, value=value))

    def handle_data(self, data: str) -> None:
        if self.skip:
            return
        for o in (self.h1, self.p, *self.stats):
            if o is not None:
                o.parts.append(data)


def read_facts(html: str) -> Facts:
    reader = _Reader()
    try:
        reader.feed(html)
        reader.close()
    except Exception:  # a page that does not parse just tells the office less
        log.debug("a space's HTML did not parse to the end", exc_info=True)
    # Whatever is still open at the end of the page closes there.
    while reader.stack:
        depth = len(reader.stack)
        reader.stack.pop()
        reader._close(depth)
    return reader.facts
