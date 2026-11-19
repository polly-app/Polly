// The tablet's part inside the world canvas: the "look down at the iPad" camera offset and the
// "who am I standing at" probe. The iPad itself has its own canvas (device/DeviceStage.tsx).

import { HubCamera } from "./HubCamera";
import { NearAgentProbe } from "./voice/nearAgent";
import { TalkDirector } from "../talk/TalkDirector";

export function HubScene() {
  return (
    <>
      <HubCamera />
      <NearAgentProbe />
      {/* Sitting down with someone, or at the desk (office/talk). */}
      <TalkDirector />
    </>
  );
}
