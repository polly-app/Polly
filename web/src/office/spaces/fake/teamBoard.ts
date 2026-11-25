// The demo team's board: the backend's own board page (teams/board.html, what every new team
// starts with) filled with the Launch Crew's work, so the demo shows the board as it really is.

import template from "../../../../../backend/src/polly_backend/teams/board.html?raw";

type Board = {
  team: string;
  title: string;
  goal: string;
  deadline: { label: string; date: string; note: string } | null;
  people: { id: string; name: string; role: string }[];
  tasks: { id: string; title: string; who: string; tag: string; lane: string; due: string; blocked?: boolean }[];
};

/** As the backend's `board.render`: the data in the page, one person and one task per line. */
export function renderBoard(board: Board): string {
  const one = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const head = Object.entries(board)
    .filter(([k]) => k !== "people" && k !== "tasks")
    .map(([k, v]) => `  ${one(k)}: ${one(v)},`);
  const list = (k: "people" | "tasks", last: boolean) => [`  "${k}": [`, ...board[k].map((x, i) => `    ${one(x)}${i < board[k].length - 1 ? "," : ""}`), `  ]${last ? "" : ","}`];
  const json = ["{", ...head, ...list("people", false), ...list("tasks", true), "}"].join("\n");
  return template.replace("__BOARD_JSON__", json);
}

/** Nine days from today, for the demo's launch date. */
function launch(): { date: string; note: string } {
  const d = new Date(Date.now() + 9 * 86400e3);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { date, note: `${d.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })} · 10:00` };
}

export const LAUNCH_CREW_BOARD = (): string =>
  renderBoard({
    team: "Launch Crew",
    title: "The spring launch",
    goal: "A landing page, the waitlist email and three posts, all in one voice.",
    deadline: { label: "Launch", ...launch() },
    people: [
      { id: "fake-mira", name: "Mira", role: "Team Lead" },
      { id: "fake-theo", name: "Theo", role: "Researcher" },
      { id: "fake-nia", name: "Nia", role: "Writer" },
      { id: "fake-omar", name: "Omar", role: "Analyst" },
    ],
    tasks: [
      { id: "LC-14", title: "Pricing section copy", who: "fake-nia", tag: "Copy", lane: "todo", due: "Thu" },
      { id: "LC-15", title: "Post 3: the team angle", who: "fake-nia", tag: "Social", lane: "todo", due: "Fri" },
      { id: "LC-16", title: "Waitlist segments for the email", who: "fake-omar", tag: "Data", lane: "todo", due: "Thu" },
      { id: "LC-11", title: "Landing page hero and first fold", who: "fake-nia", tag: "Copy", lane: "doing", due: "Today" },
      { id: "LC-12", title: "Competitor claims, one table", who: "fake-theo", tag: "Research", lane: "doing", due: "Wed" },
      { id: "LC-13", title: "Send-time test plan", who: "fake-omar", tag: "Data", lane: "doing", due: "Fri", blocked: true },
      { id: "LC-09", title: "Launch email draft", who: "fake-nia", tag: "Email", lane: "review", due: "Wed" },
      { id: "LC-10", title: "Brand voice notes", who: "fake-mira", tag: "Voice", lane: "review", due: "Tue" },
      { id: "LC-05", title: "What customers ask support", who: "fake-theo", tag: "Research", lane: "done", due: "" },
      { id: "LC-06", title: "Waitlist numbers by plan", who: "fake-omar", tag: "Data", lane: "done", due: "" },
    ],
  });
