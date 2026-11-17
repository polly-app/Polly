// The department's residents standing by their tower's door, chatting, with the office's own
// characters. Mounted only while the player is within reach of the tower (checked on the world's
// 5 Hz timer), so far away they cost nothing.

import { Suspense } from "react";
import { useAgentAvatars } from "../../hub/avatars";
import type { Agent } from "../../hub/contract";
import { useHub } from "../../hub/hubStore";
import { Character } from "../../characters/Character";
import { lotPoint } from "../../world/city";
import type { Plot } from "../plots";

/** Two spots under the canopy's edge, a step either side of the doors, turned to each other. */
const SPOTS = [
  { x: -2.6, dz: 3.2, face: 0.9 },
  { x: -1.3, dz: 4.3, face: Math.PI - 0.6 },
  { x: 2.7, dz: 3.6, face: -1.2 },
];

export function TowerPeople({ plot, residentIds, names }: { plot: Plot; residentIds: string[]; names: string[] }) {
  const avatarOf = useAgentAvatars();
  const { data } = useHub();
  const lot = plot.lot;
  return (
    <Suspense fallback={null}>
      {residentIds.slice(0, SPOTS.length).map((id, i) => {
        const agent = data.agents.find((a) => a.id === id) ?? ({ id, name: names[i] ?? "", appearance: "" } as Agent);
        const spot = SPOTS[i];
        const [x, z] = lotPoint(lot, spot.x, lot.d / 2 + spot.dz);
        return (
          <Character
            key={id}
            appearance={{ avatar: avatarOf(agent), badge: null }}
            action={i % 2 ? "idle" : "talk"}
            position={[x, lot.baseY, z]}
            rotationY={lot.ry + spot.face}
            phase={i * 0.37}
          />
        );
      })}
    </Suspense>
  );
}
