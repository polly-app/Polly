// The check loops from the steering doc (.kiro/steering/dev-mcp.md, "Check loops") as MCP prompts:
// each expands into a short list of tool calls for the change at hand.

export type PromptText = { name: string; title: string; description: string; args: Record<string, string>; text: (a: Record<string, string | undefined>) => string };

const lines = (...l: string[]) => l.map((x, i) => `${i + 1}. ${x}`).join("\n");

export const PROMPTS: PromptText[] = [
  {
    name: "check_3d_look",
    title: "Check a 3D change by eye",
    description: "Start web, open a page, go to the place, shoot it, judge, fix, repeat.",
    args: { place: 'Where the change is: a go_to place id (default "entrance:hq").' },
    text: ({ place }) =>
      `Check how the 3D change looks at ${place || "entrance:hq"}.\n` +
      lines(
        'stack_up({ parts: ["web"] }) (add "backend" for real staff), then page_open().',
        `go_to({ place: "${place || "entrance:hq"}" }).`,
        `screenshot() for one view, or contact_sheet({ views: ["follow", "place:${place || "entrance:hq"}", { pos, target }] }).`,
        "Open the PNG and judge it against #3d-art-direction; fix the code, let Vite reload (or page_close and page_open), repeat from 2.",
        'logs({ source: "page", level: "error" }) before calling it done.',
      ),
  },
  {
    name: "check_3d_perf",
    title: "Measure a 3D change",
    description: "perf before and after at the same place, compare, explain anything over budget.",
    args: { place: 'A go_to place id (default "entrance:hq").' },
    text: ({ place }) =>
      `Measure the change at ${place || "entrance:hq"}.\n` +
      lines(
        'stack_up({ parts: ["web"] }), page_open(); check the result says gpu "metal" (perf refuses SwiftShader).',
        `perf({ place: "${place || "entrance:hq"}", seconds: 5, name: "before" }) before the change.`,
        `Make the change, wait for Vite (or page_close and page_open), perf({ place: "${place || "entrance:hq"}", seconds: 5, name: "after" }).`,
        'perf_compare({ a: "before", b: "after" }). Anything over budget or worse needs an answer (#3d-performance rule 21).',
        "Numbers are headless Chrome on ANGLE Metal: never quote them as real-display or ProMotion numbers.",
      ),
  },
  {
    name: "check_acp_agents",
    title: "Check an agent turn",
    description: "Practice agent: send, answer the approval, read the events and backend warnings.",
    args: { text: 'The message to send (default "make a file").' },
    text: ({ text }) =>
      "Check an agent turn on the practice harness.\n" +
      lines(
        'stack_up({ parts: ["backend"] }) (add "web" and page_open to see the chat too).',
        `agent_send({ text: ${JSON.stringify(text || "make a file")} }). With write/make/create/file it returns early with a pending approval.`,
        'approvals_list(), then approval_answer({ id, choice: "allow" }); it returns the rest of the turn (ended: "done").',
        'agent_events({ agentId, since }) for the raw /ws events; agent_send({ text: "slow", wait: false }) then agent_cancel to test stopping.',
        'logs({ source: "backend", level: "warn" }) for engine errors.',
      ),
  },
  {
    name: "check_multiplayer",
    title: "Check multiplayer with bots",
    description: "Shared office, bots, a joined page, what the page sees.",
    args: { bots: "How many bots (default 3)." },
    text: ({ bots }) =>
      "Check multiplayer on the local server.\n" +
      lines(
        "stack_up() (needs server), office_share().",
        `peers_add({ count: ${Number(bots) > 0 ? Number(bots) : 3} }).`,
        'peers_do({ id: "b1", steps: [{ walk: [[2, 4], [6, 4]] }, { talk: true }] }), then peers_list() for what each bot hears.',
        'page_open({ join: true }), then do([{ wait: { until: { area: "multiplayer", path: "status", equals: "live" } } }]) and state({ area: "multiplayer" }).',
        "screenshot() for how the bots look; peers_remove() when done.",
      ),
  },
];
