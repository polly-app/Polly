"""The board templates a meeting agent fills: what it is told about them (`HOW_TO`) and one example
per template (`EXAMPLES`), in the space kit's classes. The web's kit (`web/src/office/spaces/kit/`)
styles exactly these classes; a board is the kit page's <body>, shown on a 16:9 meeting screen.

Every board starts with the same head (a short kicker, the title as the first `h1`, a one-line
summary as the first `p`), so the office reads the same title and summary from each, and puts its
key content in the upper two thirds: camera discs in line can cover the lower third of a screen."""

import json

# Board kinds, as `data-board` on the root. Words for the agent's state ("Putting up a timeline").
KINDS: dict[str, str] = {
    "dashboard": "a dashboard",
    "timeline": "a timeline",
    "takeaways": "the key takeaways",
    "actions": "the action items",
    "decisions": "the decisions",
    "compare": "a comparison",
    "agenda": "the agenda",
}


def _chart(spec: dict) -> str:
    return json.dumps(spec).replace("'", "&#39;")


_SIGNUPS = _chart(
    {
        "type": "line",
        "labels": ["W1", "W2", "W3", "W4", "W5", "W6", "W7", "W8"],
        "series": [{"name": "Sign-ups", "values": [320, 410, 380, 520, 610, 590, 720, 840]}],
    }
)
_PLANS = _chart(
    {"type": "donut", "labels": ["Team", "Business", "Starter"], "series": [{"name": "Plans", "values": [58, 27, 15]}], "center": "1,284"}
)

EXAMPLES: dict[str, str] = {
    "dashboard": f"""<div class="board" data-board="dashboard">
  <header class="board-head">
    <span class="board-kicker">Growth review</span>
    <h1>November at a glance</h1>
    <p>Sign-ups keep climbing; churn is the lowest since launch.</p>
  </header>
  <div class="kpis">
    <div class="kpi"><span class="label">Revenue</span><b data-stat="Revenue">$48.2k</b><small class="delta up">+12% on October</small></div>
    <div class="kpi"><span class="label">Active teams</span><b data-stat="Active teams">1,284</b><small class="delta up">+96 this month</small></div>
    <div class="kpi"><span class="label">Churn</span><b data-stat="Churn">2.1%</b><small class="delta down good">-1.3 pts</small></div>
    <div class="kpi"><span class="label">NPS</span><b data-stat="NPS">54</b><small class="delta">flat</small></div>
  </div>
  <div class="panels">
    <section class="panel wide"><h2>Weekly sign-ups</h2><div data-chart='{_SIGNUPS}'></div></section>
    <section class="panel"><h2>By plan</h2><div data-chart='{_PLANS}'></div></section>
  </div>
</div>""",
    "timeline": """<div class="board" data-board="timeline">
  <header class="board-head">
    <span class="board-kicker">Launch plan</span>
    <h1>Road to launch</h1>
    <p>Beta is done; pricing is the step we are on now.</p>
  </header>
  <ol class="timeline">
    <li class="done"><time>Oct 14</time><b>Beta opens</b><span>120 teams invited</span></li>
    <li class="done"><time>Nov 3</time><b>Feedback round</b><span>38 interviews, 4 themes</span></li>
    <li class="now"><time>Nov 24</time><b>Pricing final</b><span>Two plans, yearly discount</span></li>
    <li><time>Dec 2</time><b>Launch</b><span>Blog, email, Product Hunt</span></li>
    <li><time>Dec 16</time><b>First review</b><span>Numbers after two weeks</span></li>
  </ol>
</div>""",
    "takeaways": """<div class="board" data-board="takeaways">
  <header class="board-head">
    <span class="board-kicker">Customer interviews</span>
    <h1>Key takeaways</h1>
    <p>What 38 interviews told us, most important first.</p>
  </header>
  <ol class="takeaways">
    <li><b>Setup is the hardest part</b><span>Most teams stall before inviting a second person.</span></li>
    <li><b>Price is not the blocker</b><span>Only 4 of 38 named price; most named time to value.</span></li>
    <li><b>Reports sell the product</b><span>Managers share the weekly report with their own bosses.</span></li>
  </ol>
</div>""",
    "actions": """<div class="board" data-board="actions">
  <header class="board-head">
    <span class="board-kicker">From this meeting</span>
    <h1>Action items</h1>
    <p>Who does what, and by when.</p>
  </header>
  <table class="actions">
    <thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>State</th></tr></thead>
    <tbody>
      <tr><td>Send the pricing page to legal</td><td class="owner">Priya</td><td class="due">Fri 28 Nov</td><td><span class="badge warn">Open</span></td></tr>
      <tr><td>Draft the launch email</td><td class="owner">Theo</td><td class="due">Mon 1 Dec</td><td><span class="badge accent">In progress</span></td></tr>
      <tr><td>Book the launch review</td><td class="owner">Maya</td><td class="due">Today</td><td><span class="badge good">Done</span></td></tr>
    </tbody>
  </table>
</div>""",
    "decisions": """<div class="board" data-board="decisions">
  <header class="board-head">
    <span class="board-kicker">Pricing</span>
    <h1>Decisions</h1>
    <p>What we agreed, and what is still open.</p>
  </header>
  <ul class="decisions">
    <li><span class="badge good">Decided</span><div><b>Two plans at launch</b><span>Team and Business. Starter waits for Q1.</span></div></li>
    <li><span class="badge good">Decided</span><div><b>Yearly saves two months</b><span>Shown first on the pricing page.</span></div></li>
    <li><span class="badge warn">Open</span><div><b>Free trial length</b><span>14 or 30 days. Maya brings numbers on Friday.</span></div></li>
  </ul>
</div>""",
    "compare": """<div class="board" data-board="compare">
  <header class="board-head">
    <span class="board-kicker">Payments</span>
    <h1>Stripe or Paddle</h1>
    <p>Paddle costs more per sale but handles sales tax for us.</p>
  </header>
  <table class="compare">
    <thead><tr><th></th><th>Stripe</th><th class="pick">Paddle <span class="badge accent">Pick</span></th></tr></thead>
    <tbody>
      <tr><th>Fees</th><td>2.9% + 30c</td><td class="pick">5% + 50c</td></tr>
      <tr><th>Sales tax</th><td>We file it</td><td class="pick">They file it</td></tr>
      <tr><th>Payouts</th><td>2 days</td><td class="pick">Weekly</td></tr>
      <tr><th>Setup</th><td>A day</td><td class="pick">A week</td></tr>
    </tbody>
  </table>
</div>""",
    "agenda": """<div class="board" data-board="agenda">
  <header class="board-head">
    <span class="board-kicker">Weekly sync</span>
    <h1>Agenda</h1>
    <p>Thirty minutes, four items.</p>
  </header>
  <ol class="agenda">
    <li class="done"><b>Last week's numbers</b><span class="who">Maya</span><span class="time">5 min</span></li>
    <li class="now"><b>Pricing decision</b><span class="who">Priya</span><span class="time">10 min</span></li>
    <li><b>Launch checklist</b><span class="who">Theo</span><span class="time">10 min</span></li>
    <li><b>Anything else</b><span class="who">Everyone</span><span class="time">5 min</span></li>
  </ol>
</div>""",
}


def kind_of(html: str) -> str | None:
    """The template a board uses, from its root's `data-board`, or None for free HTML."""
    for kind in KINDS:
        if f'data-board="{kind}"' in html:
            return kind
    return None


HOW_TO = """Boards (the `polly-meeting` tools): put_board(title, html) puts a page on one of the
meeting's four screens (1 is the big front screen, 2 and 3 the sides, 4 the back) for everyone in
the room; clear_board(screen) takes it down. Leave out `screen` and each new board goes on a free
screen, so boards made one after another fill the room instead of replacing each other; pass
`screen` only when someone asks for a screen ("put it on 3") or to change the board already there.
Your answer says which screen it went on (the tool's reply has it). A board on a screen someone
is sharing waits under the share and shows when it ends.
How to write one: the content of <body>, in the space kit (styles are already in; no network, no
outside scripts, fonts or images). Use a template so boards look the same every time: a root
<div class="board" data-board="KIND"> with a head (<span class="board-kicker">, the title as <h1>,
one line as <p>), then the template's part. Kinds: dashboard (.kpis of .kpi with data-stat numbers,
.panels of .panel with data-chart charts), timeline (ol.timeline, li.done / li.now), takeaways
(ol.takeaways), actions (table.actions with td.owner and td.due, a .badge for the state), decisions
(ul.decisions, a .badge good "Decided" or warn "Open"), compare (table.compare, th.pick and td.pick
on the recommended column), agenda (ol.agenda with .who and .time). Charts: <div data-chart='{"type":
"bar"|"line"|"donut", "labels": [...], "series": [{"name": "...", "values": [...]}]}'>. Keep it to
what fits one 16:9 screen read from across a room: at most 4 KPIs, 6 timeline steps, 5 takeaways,
7 rows; short words. Key content goes high on the screen. At most 200 KB.
The examples, one per template:"""


def how_to() -> str:
    return HOW_TO + "\n\n" + "\n\n".join(f"{kind}:\n{html}" for kind, html in EXAMPLES.items())
