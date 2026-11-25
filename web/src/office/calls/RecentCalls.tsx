// The latest calls, in Settings › Phone calls: who was called, by which agent, when, and how it
// went. A row opens the agent's chat, where the call's card is.

import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { useCalls } from "./callsStore";
import { PhoneGlyph, sayNumber, statusLine } from "./look";

const SHOWN = 8;

function when(ts: number): string {
  const d = new Date(ts * 1000);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return time;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

export function RecentCalls() {
  const { calls } = useCalls();
  const { data } = useHub();
  const list = Object.values(calls)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, SHOWN);
  if (list.length === 0) return null;
  return (
    <section className="set-panel">
      <header>
        <h4>Recent calls</h4>
      </header>
      <ul className="rc-list">
        {list.map((c) => {
          const line = statusLine(c);
          const agent = data.agents.find((a) => a.id === c.agentId);
          return (
            <li key={c.id}>
              <button type="button" className="rc-row" tabIndex={-1} disabled={!agent} onClick={() => agent && hubUi.openChat(agent.id, agent.role === "chief")}>
                <span className="rc-icon">
                  <PhoneGlyph size={14} />
                </span>
                <span className="rc-text">
                  <b>{c.test ? "Test call" : c.brief.callee}</b>
                  <small>
                    {[c.test ? "" : (c.agentName || agent?.name), sayNumber(c.brief.to), when(c.createdAt)].filter(Boolean).join(" · ")}
                  </small>
                </span>
                <span className="cl-status" data-tone={line.tone}>
                  {line.word}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
