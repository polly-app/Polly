// Under a long piece of work an agent just finished: "Save as a skill", which asks the agent to
// write down how it did it (its skill card follows), or "No thanks", remembered for that turn.

import { useState } from "react";
import { hubStore } from "../hub/hubStore";
import { OFFER_MESSAGE } from "./offer";
import "./skills.css";

const KEY = "polly.skills.offerDismissed";

function dismissed(agentId: string): string {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
    return typeof all[agentId] === "string" ? all[agentId] : "";
  } catch {
    return "";
  }
}

function dismiss(agentId: string, turnId: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
    localStorage.setItem(KEY, JSON.stringify({ ...all, [agentId]: turnId }));
  } catch {
    // Remembering is a convenience only.
  }
}

export function SkillOffer({ agentId, turnId }: { agentId: string; turnId: string }) {
  const [gone, setGone] = useState(() => dismissed(agentId) === turnId);
  const [sending, setSending] = useState(false);
  if (gone) return null;
  return (
    <p className="sk-offer" role="note">
      <span>That took a lot of steps. Keep how it was done for next time?</span>
      <button
        type="button"
        className="sk-btn"
        tabIndex={-1}
        disabled={sending}
        onClick={() => {
          setSending(true);
          dismiss(agentId, turnId);
          void hubStore.send(agentId, OFFER_MESSAGE).finally(() => setGone(true));
        }}
      >
        Save as a skill
      </button>
      <button
        type="button"
        className="sk-link"
        tabIndex={-1}
        onClick={() => {
          dismiss(agentId, turnId);
          setGone(true);
        }}
      >
        No thanks
      </button>
    </p>
  );
}
