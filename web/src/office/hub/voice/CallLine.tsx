// In another agent's chat while a call is on (voice mode): one slim line, "On a call with Chief ·
// Go to call · End". Starting a call here ends that one first (voiceStore.start).

import { chiefOf } from "../hubState";
import { hubStore } from "../hubStore";
import { hubUi } from "../hubUi";
import { useVoice, voiceStore } from "./voiceStore";

export function CallLine({ agentId }: { agentId: string }) {
  const v = useVoice();
  if (v.status === "off" || v.status === "error" || !v.agentId || v.agentId === agentId) return null;
  const callWith = v.agentId;
  const goTo = () => {
    const chief = chiefOf(hubStore.get().data.agents);
    hubUi.openChat(callWith, chief?.id === callWith);
  };
  return (
    <div className="vc-line" role="status">
      <span>On a call with {v.agentName}</span>
      <span className="vc-gap" />
      <button type="button" className="vc-link" tabIndex={-1} onClick={goTo}>
        Go to call
      </button>
      <button type="button" className="vc-link" tabIndex={-1} onClick={() => voiceStore.stop()}>
        End
      </button>
    </div>
  );
}
