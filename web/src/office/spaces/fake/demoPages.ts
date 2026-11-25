// The demo's spaces (no backend connected): the Chief's week and hiring plan, and a producer's
// calculator. Written as an agent would write them: body HTML on the space kit, charts
// from `data-chart`, key numbers marked `data-stat`, and what the user picks kept in Polly.state.

const chart = (spec: unknown) => `<div data-chart='${JSON.stringify(spec).replace(/'/g, "&#39;")}'></div>`;

export const CHIEF_WEEK = `<h1>This week in the office</h1>
<p>What the staff got done, what is still open and what waits for you. I update it every morning.</p>
<div class="stats">
  <div class="stat"><span class="label">Tasks done</span><b data-stat="Tasks done">18</b><small>5 more than last week</small></div>
  <div class="stat"><span class="label">Open tasks</span><b data-stat="Open tasks">7</b><small>2 due today</small></div>
  <div class="stat"><span class="label">Waiting for you</span><b data-stat="Waiting for you">2</b><small>sign-offs</small></div>
  <div class="stat"><span class="label">Hours saved</span><b data-stat="Hours saved">11.5</b><small>my estimate</small></div>
</div>
<div class="grid">
  <section class="card"><h2>Done each day</h2>${chart({ type: "line", labels: ["Mon", "Tue", "Wed", "Thu", "Fri"], series: [{ name: "This week", values: [3, 4, 2, 5, 4] }, { name: "Last week", values: [2, 3, 2, 3, 3] }] })}</section>
  <section class="card"><h2>Where the time went</h2>${chart({ type: "donut", labels: ["Research", "Writing", "Design", "Admin"], series: [{ name: "Hours", values: [9, 6, 4, 2] }] })}</section>
</div>
<section class="card">
  <h2>Open work</h2>
  <div class="row" style="margin-bottom:10px">
    <input type="search" id="q" placeholder="Filter tasks" style="flex:1">
    <select id="who"><option value="">Everyone</option><option>Research</option><option>Media Studio</option><option>UI Studio</option></select>
  </div>
  <table>
    <thead><tr><th>Task</th><th>Who</th><th>Due</th><th>State</th></tr></thead>
    <tbody id="tasks">
      <tr><td>Competitor pricing summary</td><td>Research</td><td>Today</td><td><span class="badge warn">Due today</span></td></tr>
      <tr><td>Launch teaser, 30 seconds</td><td>Media Studio</td><td>Today</td><td><span class="badge accent">In review</span></td></tr>
      <tr><td>Onboarding screens, second pass</td><td>UI Studio</td><td>Wed</td><td><span class="badge">Doing</span></td></tr>
      <tr><td>Newsletter draft</td><td>Research</td><td>Thu</td><td><span class="badge">To do</span></td></tr>
      <tr><td>Podcast intro sting</td><td>Media Studio</td><td>Fri</td><td><span class="badge good">Nearly done</span></td></tr>
    </tbody>
  </table>
</section>
<p class="muted small">Ask me in the chat to add a section or change what is tracked.</p>
<script>
  const q = document.getElementById("q");
  const who = document.getElementById("who");
  const saved = Polly.state.get("filter") || {};
  q.value = saved.q || "";
  who.value = saved.who || "";
  const apply = () => {
    const text = q.value.trim().toLowerCase();
    for (const row of document.querySelectorAll("#tasks tr")) {
      const cells = row.children;
      const hit = (!text || row.textContent.toLowerCase().includes(text)) && (!who.value || cells[1].textContent === who.value);
      row.style.display = hit ? "" : "none";
    }
    Polly.state.set("filter", { q: q.value, who: who.value });
  };
  q.addEventListener("input", apply);
  who.addEventListener("change", apply);
  apply();
</script>`;

export const VIDEO_CALCULATOR = `<h1>Video budget calculator</h1>
<p>What a video costs to make here, and how long it takes. Move the sliders; I keep your last numbers.</p>
<div class="stats">
  <div class="stat"><span class="label">Estimate</span><b data-stat="Estimate" id="cost">$420</b></div>
  <div class="stat"><span class="label">Ready in</span><b data-stat="Ready in" id="days">3 days</b></div>
  <div class="stat"><span class="label">Renders</span><b id="renders-out">2</b></div>
</div>
<section class="card">
  <h2>The video</h2>
  <p><label for="length">Length: <b id="length-out"></b></label><input type="range" id="length" min="10" max="180" step="5" value="45"></p>
  <p><label for="scenes">Scenes: <b id="scenes-out"></b></label><input type="range" id="scenes" min="1" max="20" value="6"></p>
  <p><label for="renders">Review rounds: <b id="rounds-out"></b></label><input type="range" id="renders" min="1" max="5" value="2"></p>
  <p style="margin:0"><label><input type="checkbox" id="voice"> Voice-over</label> <label style="margin-left:14px"><input type="checkbox" id="music" checked> Licensed music</label></p>
</section>
<section class="card">
  <h2>How it adds up</h2>
  <table><tbody id="lines"></tbody></table>
</section>
<script>
  const ids = ["length", "scenes", "renders", "voice", "music"];
  const input = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
  const saved = Polly.state.get("inputs") || {};
  for (const id of ids) if (saved[id] !== undefined) input[id].type === "checkbox" ? (input[id].checked = saved[id]) : (input[id].value = saved[id]);
  const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const update = () => {
    const length = +input.length.value, scenes = +input.scenes.value, rounds = +input.renders.value;
    const lines = [
      ["Script and storyboard", 60 + scenes * 8],
      ["Scenes", scenes * 22],
      ["Rendering", length * 0.9 * rounds],
      ["Voice-over", input.voice.checked ? 40 + length * 0.6 : 0],
      ["Music licence", input.music.checked ? 35 : 0],
    ];
    const total = lines.reduce((a, [, v]) => a + v, 0);
    document.getElementById("cost").textContent = money(total);
    document.getElementById("days").textContent = Math.max(1, Math.round(1 + scenes / 4 + rounds / 2)) + " days";
    document.getElementById("renders-out").textContent = rounds;
    document.getElementById("length-out").textContent = length + " s";
    document.getElementById("scenes-out").textContent = scenes;
    document.getElementById("rounds-out").textContent = rounds;
    document.getElementById("lines").innerHTML = lines.filter(([, v]) => v).map(([k, v]) => "<tr><td>" + k + "</td><td class=num>" + money(v) + "</td></tr>").join("") + "<tr><td><b>Total</b></td><td class=num><b>" + money(total) + "</b></td></tr>";
    Polly.state.set("inputs", Object.fromEntries(ids.map((id) => [id, input[id].type === "checkbox" ? input[id].checked : +input[id].value])));
  };
  for (const id of ids) input[id].addEventListener("input", update);
  update();
</script>`;

export const CHIEF_HIRING = `<h1>Hiring plan</h1>
<p>Who the office needs next, why, and where each hire stands. Tick a role off once they start.</p>
<div class="stats">
  <div class="stat"><span class="label">Open roles</span><b data-stat="Open roles" id="open">3</b></div>
  <div class="stat"><span class="label">Started</span><b data-stat="Started" id="started">1</b></div>
</div>
<section class="card">
  <h2>Roles</h2>
  <table>
    <thead><tr><th></th><th>Role</th><th>Why</th><th>Where it stands</th></tr></thead>
    <tbody>
      <tr><td><input type="checkbox" data-role="analyst" checked></td><td>Data analyst</td><td>Weekly numbers are pulled by hand</td><td><span class="badge good">Started</span></td></tr>
      <tr><td><input type="checkbox" data-role="writer"></td><td>Copywriter</td><td>The media studio waits on scripts</td><td><span class="badge warn">Two to compare</span></td></tr>
      <tr><td><input type="checkbox" data-role="support"></td><td>Support agent</td><td>Replies to customers take two days</td><td><span class="badge">Not started</span></td></tr>
      <tr><td><input type="checkbox" data-role="finance"></td><td>Bookkeeper</td><td>Invoices are filed at month end</td><td><span class="badge">Not started</span></td></tr>
    </tbody>
  </table>
</section>
<script>
  const boxes = [...document.querySelectorAll("[data-role]")];
  const saved = Polly.state.get("started") || {};
  for (const box of boxes) if (saved[box.dataset.role] !== undefined) box.checked = saved[box.dataset.role];
  const count = () => {
    const on = boxes.filter((b) => b.checked).length;
    document.getElementById("started").textContent = on;
    document.getElementById("open").textContent = boxes.length - on;
  };
  for (const box of boxes)
    box.addEventListener("change", () => {
      Polly.state.set("started", Object.fromEntries(boxes.map((b) => [b.dataset.role, b.checked])));
      count();
    });
  count();
</script>`;

/** A first space an agent makes in the demo when asked, from what was asked. */
export function demoBoard(name: string, asked: string, count: number): string {
  const safe = asked.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c);
  return `<h1>${name}'s board</h1>
<p>What I am keeping for you. Ask me in the chat and I change this page.</p>
<p class="muted" id="last">Last asked: ${safe}</p>
<div class="stats">
  <div class="stat"><span class="label">Requests</span><b data-stat="Requests">${count}</b></div>
  <div class="stat"><span class="label">Open items</span><b data-stat="Open items">3</b></div>
</div>
<section class="card"><h2>This week</h2>${chart({ type: "bar", labels: ["Mon", "Tue", "Wed", "Thu", "Fri"], series: [{ name: "Done", values: [2, 3, 1, 4, 2] }] })}</section>`;
}
