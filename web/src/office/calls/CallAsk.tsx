// A call waiting for the user, in Needs you: who and what, and Call now, Review or Cancel. The
// full brief, and the setup when calling is not set up, are in the agent's chat.

import { useEffect, useState } from "react";
import type { Approval } from "../hub/contract";
import { hubUi } from "../hub/hubUi";
import { callsStore, useCalls } from "./callsStore";
import { PhoneGlyph, sayNumber } from "./look";
import type { CallCardData } from "./types";

export function CallAskBody({ need, selected, isChief }: { need: Approval; selected: boolean; isChief: boolean }) {
  const { calls, setup } = useCalls();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => callsStore.start(), []);
  const card = need.card as CallCardData | undefined;
  const call = card ? calls[card.callId] : undefined;
  const to = call?.brief.to ?? card?.to ?? "";
  const ready = !!setup?.ready;
  const act = async (work: () => Promise<string>) => {
    setBusy(true);
    setError("");
    const why = await work();
    setBusy(false);
    if (why) setError(why);
  };
  return (
    <>
      {to && <p className="cl-ask-to">{sayNumber(to)}</p>}
      {error && <p className="cl-error">{error}</p>}
      <div className="hub-options">
        <button type="button" tabIndex={-1} className="hub-option is-other" onClick={() => hubUi.openChat(need.agentId, isChief)}>
          {ready ? "Review the brief" : "Set up calling"}
        </button>
        <button type="button" tabIndex={-1} className="hub-option is-deny" disabled={busy || !card} onClick={() => card && void act(() => callsStore.cancel(card.callId))}>
          Cancel
        </button>
        {ready && (
          <button
            type="button"
            tabIndex={-1}
            className="hub-option is-allow"
            data-focused={selected || undefined}
            disabled={busy || !card}
            onClick={() => card && void act(() => callsStore.approve(card.callId))}
          >
            <PhoneGlyph size={13} /> Call now
          </button>
        )}
      </div>
    </>
  );
}
