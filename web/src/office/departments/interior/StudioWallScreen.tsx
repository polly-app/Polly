// A studio floor's screen wall: the Media Studio's review wall (Video) or its posters wall (Posters),
// `screenLayout.ts`, or the UI Studio's one Designs screen. Each shows its editor's view of one piece, read-only: live HTML
// up close and a texture painted from the same markup far away, painted again only when what it
// shows changes, never per frame (PaintedScreen). Only the floor the player is on mounts it
// (DeptFloor).
//
// Walking up to a wall (checked 5 times a second on a timer, not per frame) picks the screen at
// the centre of the view (or, when the view is off the wall, the one nearest the player's line of
// sight), frames it in the accent and offers F to open what it shows in its editor. The picked
// Video screen plays its piece up close; none plays while the player is away.
//
// Placed by the interior (`position`, `rotationY` in the parent's frame); `world` is the wall's
// centre in world metres, for the walk-up check. A floor can have two walls of one department: each
// clears the walk-up state only when it holds one of its own screens (they are far enough apart that
// the player is never near both).

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type Group, type Mesh, Raycaster, Vector2, Vector3 } from "three";
import { brand } from "../../../shared/brand";
import { playerPose } from "../../explore/Explorer";
import type { Theme } from "../../interior/themes";
import { deptUi, useDeptUi } from "../deptUi";
import type { WallKind, WorkGroup } from "../types";
import { DesignWallScreen } from "./DesignWallScreen";
import { MediaWallScreen } from "./MediaWallScreen";
import { designWall, mediaWall, posterWall, screenAt, type WallScreen } from "./screenLayout";
import type { ScreenColours, WhoOf } from "./studioScreen";

/** The plane: 4.8 by 2.7 m. */
export const STUDIO_SCREEN = { w: 4.8, h: 2.7 } as const;
/** How close the player must stand (in front of it) for F to work. */
const REACH = 4.5;

const COLOURS: Record<Theme, ScreenColours> = {
  // A neutral near-black: the work carries the colour.
  default: { background: "#151518", panel: "#24242a", text: brand.white, muted: "#9a9aa8", accent: brand.purple, good: "#2fbf71", warn: "#f2b84b" },
  halloween: { background: "#120f26", panel: "#241d4a", text: "#f6f2ff", muted: "#a49cc8", accent: "#ff8a1f", good: "#2fbf71", warn: "#ff8a1f" },
};

type Props = {
  deptId: string;
  position: [number, number, number];
  rotationY: number;
  /** Centre of the wall in world metres (its height is used for the walk-up prompt's floor check). */
  world: { x: number; y: number; z: number };
  theme: Theme;
  /** The whole wall's size in metres (default `STUDIO_SCREEN`): a low ceiling takes a smaller one. */
  size?: { w: number; h: number };
  /** "Theo, floor 2" for an agent id. */
  who: WhoOf;
  /** On a team's floor: the team whose work the screens show (the whole studio's when null). */
  teamId?: string | null;
  /** The Media Studio's review wall (default: Video) or posters wall, or the UI Studio's one Designs screen. */
  wall?: WallKind | "posters";
};

/** The screens of a wall of `kind` in a `w` × `h` spot. */
function screensOf(kind: WallKind | "posters", w: number, h: number): WallScreen[] {
  if (kind === "designs") return designWall(w, h);
  return kind === "posters" ? posterWall(w, h) : mediaWall(w, h);
}

export function MediaWall({ deptId, position, rotationY, world, theme, size = STUDIO_SCREEN, who, wall: kind = "media", teamId = null }: Props) {
  const screens = useMemo(() => screensOf(kind, size.w, size.h), [kind, size.w, size.h]);
  const meshes = useRef<Partial<Record<WorkGroup, Mesh>>>({});
  const { camera } = useThree();
  const ui = useDeptUi();
  const picked = ui.nearScreen === deptId ? ui.nearGroup : null;
  const whoRef = useRef(who);
  whoRef.current = who;

  // The walk-up check and which screen is looked at. The wall's centre, facing and sideways
  // direction are read from the scene (the tower stands rotated on its lot).
  const wall = useRef<Group>(null);
  useEffect(() => {
    const ray = new Raycaster();
    const centre = new Vector2(0, 0);
    const at = new Vector3();
    const normal = new Vector3();
    const right = new Vector3();
    // Whether the walk-up state is this wall's: its department and one of its screens.
    const mine = () => {
      const ui = deptUi.get();
      return ui.nearScreen === deptId && screens.some((s) => s.group === ui.nearGroup);
    };
    const timer = setInterval(() => {
      const g = wall.current;
      if (!g) return;
      g.getWorldPosition(at);
      normal.set(0, 0, 1).transformDirection(g.matrixWorld);
      right.set(1, 0, 0).transformDirection(g.matrixWorld);
      const ox = playerPose.x - at.x;
      const oz = playerPose.z - at.z;
      const front = ox * normal.x + oz * normal.z;
      const near = front > 0.3 && Math.hypot(ox, oz) < REACH && Math.abs(playerPose.y - world.y) < 3.5;
      if (!near) {
        if (mine()) deptUi.setNearScreen(null);
        return;
      }
      ray.setFromCamera(centre, camera);
      const hit = ray.intersectObjects(Object.values(meshes.current).filter(Boolean) as Mesh[], false)[0];
      let group = hit ? ((hit.object.userData.group as WorkGroup | undefined) ?? null) : null;
      if (!group) {
        // Off the wall: where the player's line of sight crosses the wall plane, along it.
        const fx = Math.sin(playerPose.yaw);
        const fz = Math.cos(playerPose.yaw);
        const toward = -(fx * normal.x + fz * normal.z);
        const t = toward > 0.2 ? front / toward : 0;
        const along = (ox + fx * t) * right.x + (oz + fz * t) * right.z;
        group = screenAt(screens, along, 0.1);
      }
      deptUi.setNearScreen(deptId, group, teamId);
    }, 200);
    return () => {
      clearInterval(timer);
      if (mine()) deptUi.setNearScreen(null);
    };
  }, [deptId, world.y, camera, screens, teamId]);

  return (
    <group ref={wall} position={position} rotation-y={rotationY}>
      {screens.map((s) => {
        const onMesh = (m: Mesh | null) => {
          if (m) m.userData.group = s.group;
          meshes.current[s.group] = m ?? undefined;
        };
        // The UI Studio's one screen shows the floor's live canvas; the media screens their piece.
        return s.group === "designs" ? (
          <DesignWallScreen key={s.group} deptId={deptId} screen={s} colours={COLOURS[theme]} targeted={picked === s.group} who={whoRef} teamId={teamId} onMesh={onMesh} />
        ) : (
          <MediaWallScreen key={s.group} deptId={deptId} group={s.group} screen={s} colours={COLOURS[theme]} targeted={picked === s.group} who={whoRef} teamId={teamId} onMesh={onMesh} />
        );
      })}
    </group>
  );
}
