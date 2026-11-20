// What a department adds to the floors of its tower (the interior draws the shell, the furniture
// and the lift as for any floor): on every studio floor the same media wall (four screens: Video,
// Posters, Audio, Games), so any floor shows the whole studio, and the residents at their places. Residents fill the workplaces of the first studio floor, then the next.
// Everything is in the tower's local frame with y up from its base (the interior's group sits there).

import { Suspense, useMemo } from "react";
import { useAgentAvatars } from "../../hub/avatars";
import type { Agent } from "../../hub/contract";
import { useHub } from "../../hub/hubStore";
import { Character } from "../../characters/Character";
import { lotPoint } from "../../world/city";
import { currentBuilding } from "../../interior/building";
import { STUDIO_DESKS, studioScreen } from "../../interior/deptLayouts";
import { floorY } from "../../interior/dimensions";
import type { Theme } from "../../interior/themes";
import type { Desk, FloorLayout } from "../../interior/types";
import { useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { MediaWall } from "./StudioWallScreen";

/** The sit clip leans back a little: this pulls the body onto the seat (as InteriorAgents does). */
const SIT_FORWARD = 0.06;

/** Which studio floor and workplace each resident takes: in order, the first floor first. */
export function residentPlaces(residentIds: readonly string[], maxLevel: number): Map<string, { level: number; desk: number }> {
  const out = new Map<string, { level: number; desk: number }>();
  residentIds.forEach((id, i) => {
    const level = 1 + Math.floor(i / STUDIO_DESKS);
    if (level <= maxLevel) out.set(id, { level, desk: i % STUDIO_DESKS });
  });
  return out;
}

function Resident({ agent, desk, floor, title, shown, phase }: { agent: Agent; desk: Desk; floor: number; title: string; shown: boolean; phase: number }) {
  const avatarOf = useAgentAvatars();
  const busy = agent.state === "working";
  return (
    <Character
      appearance={{ avatar: avatarOf(agent), badge: null }}
      action="sit"
      position={[desk.seat[0] + Math.sin(desk.facing) * SIT_FORWARD, floor, desk.seat[1] + Math.cos(desk.facing) * SIT_FORWARD]}
      rotationY={desk.facing}
      phase={phase}
      label={
        shown ? (
          <div className="agent-tag" data-status={busy ? "busy" : "idle"}>
            {agent.name}
            <span className="agent-tag-status">{busy ? "Working" : title}</span>
          </div>
        ) : undefined
      }
    />
  );
}

export function DeptFloorExtras({ layout, theme, shown }: { layout: FloorLayout; theme: Theme; shown: boolean }) {
  const b = currentBuilding();
  const { data } = useDepartments();
  const hub = useHub();
  const level = layout.level;
  const dept = b.deptId ? data.departments[b.deptId] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;
  const places = useMemo(() => residentPlaces(dept?.residentIds ?? [], b.maxLevel), [dept?.residentIds, b.maxLevel]);
  if (!b.deptId || level === 0) return null;

  const floor = floorY(level, 0);
  const scr = studioScreen(b, level);
  const [wx, wz] = lotPoint(b.lot, scr.x, scr.z);
  const here = [...places].filter(([, p]) => p.level === level);
  // "Theo, floor 2": who makes a piece and where they sit, for the screens.
  const who = (agentId: string): string => {
    const index = dept?.residentIds.indexOf(agentId) ?? -1;
    if (index < 0) return "";
    const name = hub.data.agents.find((a) => a.id === agentId)?.name ?? kind?.residents[index]?.name ?? "";
    const place = places.get(agentId);
    return [name, place ? `floor ${place.level}` : ""].filter(Boolean).join(", ");
  };
  return (
    <>
      {/* Only the floor the player is on draws its screens (hidden floors stay loaded for the lift). */}
      {shown && (
        <MediaWall
          deptId={b.deptId}
          position={[scr.x, floor + scr.y, scr.z]}
          rotationY={scr.yaw}
          world={{ x: wx, y: b.lot.baseY + floor, z: wz }}
          theme={theme}
          size={{ w: scr.w, h: scr.h }}
          who={who}
          wall={kind?.look.wall ?? "media"}
        />
      )}
      <Suspense fallback={null}>
        {here.map(([id, p], i) => {
          const desk = layout.desks[p.desk];
          if (!desk) return null;
          const index = dept!.residentIds.indexOf(id);
          const agent = hub.data.agents.find((a) => a.id === id) ?? ({ id, name: kind?.residents[index]?.name ?? "", appearance: "" } as Agent);
          return <Resident key={id} agent={agent} desk={desk} floor={floor} title={kind?.residents[index]?.title ?? ""} shown={shown} phase={i * 0.31} />;
        })}
      </Suspense>
    </>
  );
}
