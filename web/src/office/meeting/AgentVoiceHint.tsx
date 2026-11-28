// The T hint while seated with an agent in (spec meeting-agent-voice), centred over the dock:
//
//   ready      [T] Hold to ask Ava · Let go when you're done
//   holding    the agent's colour: [T] Ava is listening · Let go when you're done (the last 10 s count down)
//   connecting [T] Connecting to Ava… · Keep holding (the host's page is opening the voice)
//   failed     [T] Couldn't reach Ava's voice · Hold again to retry, or type in the chat
//   busy       (Theo's face) Theo is talking to Ava
//   speaking   [T] Ava is speaking · Hold to cut in
//   thinking   [T] Ava: Putting up a timeline · Hold to ask again
//   no voice   Agent voice needs a Gemini key in the host's Settings · Type @Ava in the chat
//   only host  Only Maya can ask Ava in this meeting
//
// State in words and colour only: no dots, nothing pulses. Hidden while a full view is open.

import { useEffect, useState } from "react";
import { Face } from "../hub/Face";
import { holdable, voiceHint, voiceHintWords } from "./agentRules";
import { useAgentRoom } from "./agentStore";
import { useMeeting } from "./meetingStore";
import { useScreenUi } from "./screenUi";
import { useRoster } from "./useRoster";

/** Ticks once a second while `on`, for the hold's countdown. */
function useSecond(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

export function AgentVoiceHint() {
  const m = useMeeting();
  const room = useAgentRoom();
  const ui = useScreenUi();
  const { me, who } = useRoster();
  const mine = room.floor !== null && room.floor === me;
  const now = useSecond(mine);
  const hint = voiceHint({ view: m.view, me, seated: m.phase === "seated", floor: room.floor, heldSince: mine ? room.floorAt : null, now, nameOf: (id) => who(id).name });
  if (!hint || ui.full !== null) return null;
  const words = voiceHintWords(hint);
  const busy = hint.kind === "busy" ? who(hint.id) : null;
  return (
    <div className="mv-hint" data-kind={hint.kind} role="status" aria-live="polite">
      {holdable(hint) && <kbd className="mv-key">T</kbd>}
      {busy && <Face avatar={busy.avatar} size="sm" />}
      {hint.kind === "no-voice" && (
        <svg className="mv-glyph" viewBox="0 0 16 16" width="15" height="15" aria-hidden>
          <path d="M8 1.5a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0V4A2.5 2.5 0 0 0 8 1.5Z M3.5 7.5a4.5 4.5 0 0 0 9 0 M8 12v2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M2.5 2.5l11 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      )}
      <span className="mv-lead">{words.lead}</span>
      {words.rest && (
        <>
          <span className="mv-sep" aria-hidden />
          <span className="mv-rest">{words.rest}</span>
        </>
      )}
    </div>
  );
}
