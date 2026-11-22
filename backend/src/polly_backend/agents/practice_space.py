"""The practice agent's space: asked for a space, a dashboard, a tracker or a report, it makes its
space with the real `polly-spaces` tools (a small board with two numbers, a chart and a checklist
the user can tick), and asked again it changes the same space with an edit: one more request
counted and the last request written under the title. So the whole loop runs with no account."""

import html as markup
import json
import re
from collections.abc import Awaitable, Callable
from typing import Any

from .practice_studio import Studio

WORDS = ("space", "dashboard", "tracker", "report")
_ASKED = re.compile(r'<b data-stat="Asked">(\d+)</b>')
_LAST = re.compile(r'<p id="last">[^<]*</p>')


def space_server(servers: list[Any]) -> Any | None:
    return next(
        (s for s in servers if getattr(s, "name", "") == "polly-spaces" and getattr(s, "command", None)),
        None,
    )


def wants_space(low: str) -> bool:
    return any(w in low for w in WORDS)


def page(said: str) -> str:
    asked = markup.escape(said[:120])
    days = json.dumps(
        {"type": "bar", "labels": ["Mon", "Tue", "Wed", "Thu", "Fri"],
         "series": [{"name": "Done", "values": [2, 3, 1, 4, 2]}]}
    )
    return f"""<h1>Practice board</h1>
<p>A small space the practice agent keeps, to try spaces without an account.</p>
<p id="last">Last asked: {asked}</p>
<div class="stats">
  <div class="stat"><span class="label">Asked</span><b data-stat="Asked">1</b></div>
  <div class="stat"><span class="label">Open items</span><b data-stat="Open items">3</b></div>
</div>
<div class="grid">
  <section class="card"><h2>This week</h2><div data-chart='{markup.escape(days)}'></div></section>
  <section class="card"><h2>Checklist</h2>
    <label><input type="checkbox" data-item="plan"> Plan the week</label><br>
    <label><input type="checkbox" data-item="send"> Send the update</label><br>
    <label><input type="checkbox" data-item="tidy"> Tidy the board</label>
  </section>
</div>
<script>
  const ticked = Polly.state.get("ticked") || {{}};
  for (const box of document.querySelectorAll("[data-item]")) {{
    box.checked = !!ticked[box.dataset.item];
    box.addEventListener("change", () => {{
      ticked[box.dataset.item] = box.checked;
      Polly.state.set("ticked", ticked);
    }});
  }}
</script>
"""


async def act(server: Any, said: str, say: Callable[[str], Awaitable[None]]) -> None:
    client = Studio(server)
    await client.start()
    try:
        ok, text = await client.call("space_read", {})
        found = json.loads(text) if ok else {}
        if not ok:
            await say(f"The space tools did not answer: {text}")
            return
        if not found.get("exists"):
            ok, text = await client.call(
                "space_write",
                {"html": page(said), "title": "Practice board", "note": "Made the practice board."},
            )
            await say(
                "I made my space: a practice board with two numbers, a chart and a checklist you "
                "can tick. Open it with the Space button above."
                if ok
                else f"The space tools refused: {text}"
            )
            return
        html = str(found.get("html", ""))
        edits = []
        count = _ASKED.search(html)
        n = int(count.group(1)) + 1 if count else 1
        if count:
            edits.append({"find": count.group(0), "replace": f'<b data-stat="Asked">{n}</b>'})
        last = _LAST.search(html)
        if last:
            line = f'<p id="last">Last asked: {markup.escape(said[:120])}</p>'
            edits.append({"find": last.group(0), "replace": line})
        if edits:
            ok, text = await client.call(
                "space_edit", {"edits": edits, "note": f"Counted request {n}."}
            )
        else:
            ok, text = await client.call(
                "space_write", {"html": page(said), "note": "Started the board again."}
            )
        await say(
            f"I changed my space: request {n} is counted and written under the title."
            if ok
            else f"The space tools refused: {text}"
        )
    finally:
        await client.close()
