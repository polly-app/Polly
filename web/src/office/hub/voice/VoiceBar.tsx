// The voice call in the office (voice mode): the card as a bar at the bottom of the screen, above
// the dock, whenever no voice card is on screen (the tablet is closed, or open on a page without
// one). When someone on the call needs an answer, a compact card with numbered options sits above
// it: answer by voice, by click, or with the number keys (only while the tablet is closed).

import { useEffect, useState } from "react";
import { onShortcut } from "../../explore/input";
import { hubStore } from "../hubStore";
import { hubUi } from "../hubUi";
import type { VoiceAsk } from "./voiceClient";
import { VoiceBody } from "./VoiceCard";
import { useVoice, useVoiceCards } from "./voiceStore";

export function VoiceBar() {
  const v = useVoice();
  const cards = useVoiceCards();
  if (v.status === "off" || cards > 0) return null;
  return (
    <div className="vb" role="region" aria-label="Voice call">
      <VoiceBody v={v} variant="bar" above={v.ask && v.status !== "error" ? <CompactAsk ask={v.ask} /> : null} />
    </div>
  );
}

function CompactAsk({ ask }: { ask: VoiceAsk }) {
  const [busy, setBusy] = useState<string | null>(null);
  const pick = (optionId: string) => {
    if (busy) return;
    setBusy(optionId);
    hubStore.resolve(ask.approvalId, optionId).catch(() => setBusy(null));
  };
  // 1 to 9 answer it, while it shows and the tablet is closed.
  useEffect(() => {
    const offs = ask.options.slice(0, 9).map((o) =>
      onShortcut(`Digit${o.n}`, () => {
        if (!hubUi.get().open) pick(o.id);
      }),
    );
    return () => offs.forEach((off) => off());
    // One set per ask.
  }, [ask.approvalId]);
  return (
    <div className="vb-ask" role="group" aria-label={`${ask.who} asks`}>
      <p className="vb-ask-q">
        <span className="vb-ask-who">{ask.who} asks</span>
        {ask.question}
      </p>
      {ask.options.length > 0 ? (
        <>
          <div className="vb-ask-options">
            {ask.options.map((o) => (
              <button key={o.id} type="button" tabIndex={-1} className="vb-ask-option" disabled={busy !== null} onClick={() => pick(o.id)}>
                <kbd className="hub-kbd">{o.n}</kbd>
                {o.label}
              </button>
            ))}
          </div>
          <p className="vb-ask-hint">Say an option, or pick one</p>
        </>
      ) : (
        <p className="vb-ask-hint">Say your answer, or open the chat to type it</p>
      )}
    </div>
  );
}
