// Stage 6, "Map and teleport": the tablet's Map tab, the teleport with its dust, and the key that
// goes to whoever needs the user next. The scene mounts `MapScene` (inside the canvas) and
// `MapOverlay` (DOM, over it); the tablet's key handler calls `mapKeyDown`.

import { registerDevArea } from "../dev/areas";
import { registerHubSlot } from "../hub/slots";
import { liveAgents } from "../interior/agentPoses";
import { worldToLocal } from "../interior/hqFrame";
import { MapTab } from "./MapTab";
import { mapUi } from "./mapUi";
import { goToNextNeed } from "./nextNeedAction";
import { teleportTo } from "./teleport";

registerHubSlot("map", MapTab);
// The dev hook's `map` area (spec dev-mcp).
registerDevArea("map", () => {
  const s = mapUi.get();
  return { going: s.going, notice: s.notice?.text ?? null, prompt: s.prompt, bursts: s.bursts.length, focusId: s.focusId, warm: s.warm };
});

// Dev only: lets the console start a teleport or a dust burst (like `__explore`).
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __map?: unknown }).__map = { mapUi, teleportTo, goToNextNeed, liveAgents, worldToLocal };

export { MapOverlay } from "./MapOverlay";
export { MapScene } from "./MapScene";
export { MapTab } from "./MapTab";
export { mapKeyDown } from "./mapKeyDown";
export { teleportTo } from "./teleport";
export { goToNextNeed } from "./nextNeedAction";
