"""One search for the ask box, the fill and suggestions: vectors over chunks and facts, plus the
graph. Entities named in the request or around the field bring their profile, their facts and the
names of their strongest links. The result is text cut to a budget the assistant model can take
(about four characters a token).

Embeddings are float16 blobs in `memory.db`, loaded into one matrix per kind and kept until the
store changes; a dot product with the query's unit vector is the cosine."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from . import graph
from .store import ME, Store

CHUNKS_K = 6
FACTS_K = 12
NAMED_MAX = 4
CHUNK_CHARS = 420
MIN_SCORE = 0.2


@dataclass
class Result:
    text: str = ""
    named: list[str] = field(default_factory=list)
    chunks: int = 0
    facts: int = 0


def _date(at: float) -> str:
    return time.strftime("%-d %b %Y", time.localtime(at)) if at else ""


class Search:
    def __init__(self, store: Store, runtime: Any) -> None:
        self.store = store
        self.runtime = runtime
        self._version = -1
        self._chunks: tuple[list[int], Any] = ([], None)
        self._facts: tuple[list[int], Any] = ([], None)
        self._names: list[tuple[int, str, str, list[str]]] = []

    def _matrix(self, ids: list[int], blobs: list[bytes]) -> tuple[list[int], Any]:
        import numpy as np

        if not ids:
            return [], None
        vecs = [np.frombuffer(b, dtype=np.float16) for b in blobs]
        dim = max((len(v) for v in vecs), key=lambda d: sum(len(v) == d for v in vecs))
        keep = [(i, v) for i, v in zip(ids, vecs, strict=True) if len(v) == dim]
        mat = np.stack([v for _, v in keep]).astype(np.float32)
        mat /= np.maximum(np.linalg.norm(mat, axis=1, keepdims=True), 1e-9)
        return [i for i, _ in keep], mat

    def _refresh(self) -> None:
        if self._version == self.store.version:
            return
        self._chunks = self._matrix(*self.store.chunk_vectors())
        self._facts = self._matrix(*self.store.fact_vectors())
        import json

        self._names = [
            (r[0], r[1], r[2], json.loads(r[3]))
            for r in self.store.db.execute("SELECT id, name, norm, emails FROM entities WHERE forgotten = 0 AND id != ? AND type != 'me'", (ME,))
        ]
        self._version = self.store.version

    @staticmethod
    def _top(ids: list[int], mat: Any, q: Any, k: int) -> list[tuple[int, float]]:
        import numpy as np

        if mat is None or q is None or mat.shape[1] != q.shape[0]:
            return []
        scores = mat @ q
        n = min(k, len(ids))
        best = np.argpartition(-scores, n - 1)[:n]
        return sorted(((ids[i], float(scores[i])) for i in best), key=lambda t: -t[1])

    def named_in(self, text: str) -> list[int]:
        """Entities whose name or email appears in the text, most specific first."""
        low = f" {graph.norm(text)} "
        raw = text.lower()
        hits: list[tuple[int, int]] = []
        # A first name counts when only one person in the memory has it ("Reply to Maya").
        firsts: dict[str, list[int]] = {}
        for eid, _name, n, _emails in self._names:
            parts = n.split()
            if len(parts) > 1 and len(parts[0]) >= 3:
                firsts.setdefault(parts[0], []).append(eid)
        for eid, name, n, emails in self._names:
            if any(e and e in raw for e in emails):
                hits.append((100, eid))
            elif len(n) >= 4 and f" {n} " in low:
                hits.append((len(n), eid))
            else:
                first = n.split()[0] if n.split() else ""
                if len(firsts.get(first, [])) == 1 and f" {first} " in low:
                    hits.append((len(first) // 2, eid))
        hits.sort(reverse=True)
        out: list[int] = []
        for _, eid in hits:
            if eid not in out:
                out.append(eid)
        return out[:NAMED_MAX]

    async def query(self, text: str, around: str = "", budget_tokens: int = 1200) -> Result:
        self._refresh()
        q_text = f"{text}\n{around}".strip()[:2000]
        if not q_text:
            return Result()
        q = None
        if self._chunks[1] is not None or self._facts[1] is not None:
            vecs = await self.runtime.embed([q_text], "query")
            q = vecs[0] if len(vecs) else None
        budget = budget_tokens * 4
        db = self.store.db
        parts: list[str] = []
        used = 0
        named_names: list[str] = []
        shown_facts: set[int] = set()

        def add(block: str) -> bool:
            nonlocal used
            if used + len(block) > budget:
                return False
            parts.append(block)
            used += len(block) + 1
            return True

        # People and things named in the request or around the field.
        for eid in self.named_in(q_text):
            row = db.execute("SELECT name, type, org FROM entities WHERE id = ?", (eid,)).fetchone()
            if row is None:
                continue
            name, kind, org = row
            named_names.append(name)
            summary, _ = self.store.profile(eid)
            facts = db.execute("SELECT id, text FROM facts WHERE entity = ? ORDER BY at DESC LIMIT 8", (eid,)).fetchall()
            links = graph.neighbours(db, eid, 4)
            lines = [f"{name} ({kind}{', ' + org if org else ''})"]
            if summary:
                lines.append(f"  {summary}")
            for fid, ftext in facts:
                shown_facts.add(fid)
                lines.append(f"  - {ftext}")
            if links:
                lines.append("  Linked: " + ", ".join(f"{'you' if i == ME else n} ({k.replace('_', ' ')})" for i, n, k in links))
            if not add("\n".join(lines)):
                break
        # Facts and passages close to the request.
        n_facts = 0
        fact_lines = []
        for fid, score in self._top(*self._facts, q, FACTS_K):
            if score < MIN_SCORE or fid in shown_facts:
                continue
            row = db.execute("SELECT f.text, e.name FROM facts f JOIN entities e ON e.id = f.entity WHERE f.id = ?", (fid,)).fetchone()
            if row:
                fact_lines.append(f"- {row[0]}" + ("" if row[1] == "You" else f" (about {row[1]})"))
                n_facts += 1
        if fact_lines:
            add("Related facts:\n" + "\n".join(fact_lines))
        n_chunks = 0
        for cid, score in self._top(*self._chunks, q, CHUNKS_K):
            if score < MIN_SCORE:
                continue
            row = db.execute(
                "SELECT c.text, i.source, i.title, i.at FROM chunks c JOIN items i ON i.id = c.item WHERE c.id = ?", (cid,)
            ).fetchone()
            if not row:
                continue
            body = row[0].strip().replace("\n", " ")
            body = body[:CHUNK_CHARS] + ("…" if len(body) > CHUNK_CHARS else "")
            if not add(f"[{row[1]}, {_date(row[3])}, \"{row[2][:80]}\"] {body}"):
                break
            n_chunks += 1
        return Result("\n\n".join(parts), named_names, n_chunks, n_facts)

    def me(self) -> tuple[str, str]:
        """The user's own profile and writing style."""
        return self.store.profile(ME)
