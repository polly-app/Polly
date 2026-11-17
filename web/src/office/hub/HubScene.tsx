// The tablet's part inside the world canvas: the "look down at the iPad" camera offset and the
// "who am I standing at" probe. The iPad itself has its own canvas (device/DeviceStage.tsx).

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
