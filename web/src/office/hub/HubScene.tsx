// The tablet's part inside the canvas: the camera zoom and the "who am I standing at" probe.

import { HubCamera } from "./HubCamera";
import { NearAgentProbe } from "./voice/nearAgent";

export function HubScene() {
  return (
    <>
      <HubCamera />
      <NearAgentProbe />
    </>
  );
}
