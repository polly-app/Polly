// The CEO office's wall screen: the agents dashboard (dashboardModel.ts, drawn by
// wallScreenCanvas.ts) on a 3.6 x 1.8 m plane in front of the screen wall. The 2048 x 1024 canvas
// texture is drawn when what it shows changes (the tablet's data, the departments, where agents
// sit, a portrait arriving) and once a minute for the ages, never per frame.
// Near enough to read, the same dashboard shows over it as live HTML (WallDashboard.tsx through
// ScreenHtml), drawn by the page at the display's resolution; the texture is what shows from afar.
//
// Walking up to it (in front, within reach; checked 5 times a second on a timer) shows the F hint
// in the HUD (interior/officeUi.ts); F opens the same dashboard full screen.
//
// Coordinates are HQ-local with y up from the HQ base (the parent group sits there), as in the
// other floor components.

import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, type Mesh, MeshBasicMaterial, type Object3D, SRGBColorSpace, Vector3 } from "three";
import { portraitUrl } from "../characters/catalog";
import { departmentStore } from "../departments/departmentStore";
import { playerPose } from "../explore/Explorer";
import { useAgentAvatars } from "../hub/avatars";
import { hubStore, useHub } from "../hub/hubStore";
import { activityLog } from "./activityLog";
import { dashboardKey, dashboardModel } from "./dashboardModel";
import { agentLevel, deskStore } from "./deskStore";
import { floorY } from "./dimensions";
import { officeUi } from "./officeUi";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";
import { ScreenHtml } from "../worldScreen/ScreenHtml";
import { WallDashboard } from "./WallDashboard";
import { DASH_LOOK, drawDashboard, SCREEN_HEIGHT, SCREEN_WIDTH } from "./wallScreenCanvas";

/** Size of the display plane and the height of its centre above the floor, in metres. */
// The panel runs from the cabinet top (0.9 m) to 3.0 m: a 0.1 m bezel at the sides, 0.15 m above
// and below.
const PLANE = { w: 3.6, h: 1.8, centerY: 1.95 } as const;
/** The screen wall is 0.12 m thick: the plane floats 0.02 m in front of its face. */
const FACE_Z = 0.06 + 0.02;
/** The live HTML's own size: the texture's grid. */
const HTML_PX = { w: SCREEN_WIDTH, h: SCREEN_HEIGHT } as const;
/** How close the player must stand, in front of it, for F to work (metres). */
const REACH = 4.6;

type Props = { layout: FloorLayout; theme: Theme };

export function WallScreen({ layout, theme }: Props) {
  const placement = useMemo(() => layout.furniture.find((p) => p.type === "wallScreen"), [layout]);
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const mesh = useRef<Mesh>(null);

  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SCREEN_WIDTH;
    canvas.height = SCREEN_HEIGHT;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    return { canvas, texture, material };
  }, []);

  // Portraits by agent id: decoded before they are drawn, loaded once per avatar.
  const faces = useRef(new Map<string, { avatar: string; img: HTMLImageElement | null }>());
  const redraw = useRef<(force?: boolean) => void>(() => undefined);
  const avatars = data.agents.map((a) => `${a.id}=${avatarOf(a)}`).join(",");
  useEffect(() => {
    let live = true;
    for (const a of hubStore.get().data.agents) {
      const avatar = avatarOf(a);
      if (faces.current.get(a.id)?.avatar === avatar) continue;
      const entry = { avatar, img: null as HTMLImageElement | null };
      faces.current.set(a.id, entry);
      const img = new Image();
      img.src = portraitUrl(avatar);
      img.decode().then(
        () => {
          if (!live || faces.current.get(a.id) !== entry) return;
          entry.img = img;
          redraw.current(true);
        },
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatars]);

  // Draw on change: the stores' events, the minute timer, the theme.
  useEffect(() => {
    const ctx = gfx.canvas.getContext("2d");
    if (!ctx) return;
    let last = "";
    activityLog.start(hubStore);
    const model = () => dashboardModel(hubStore.get().data, departmentStore.get().data, Date.now(), (id) => agentLevel(deskStore.get(), id), activityLog.get());
    const draw = (force = false) => {
      const m = model();
      const key = dashboardKey(m);
      if (!force && key === last) return;
      last = key;
      drawDashboard(ctx, m, DASH_LOOK[theme], (id) => faces.current.get(id)?.img ?? undefined);
      gfx.texture.needsUpdate = true;
    };
    redraw.current = draw;
    draw(true);
    void document.fonts?.ready.then(() => draw(true));
    const offs = [hubStore.subscribe(() => draw()), departmentStore.subscribe(() => draw()), deskStore.subscribe(() => draw()), activityLog.subscribe(() => draw())];
    const minute = window.setInterval(() => draw(), 30_000);
    return () => {
      offs.forEach((off) => off());
      window.clearInterval(minute);
    };
  }, [gfx, theme]);

  // The walk-up check: in front of the plane, within reach, on this floor.
  useEffect(() => {
    const at = new Vector3();
    const normal = new Vector3();
    // Only what this wall set is cleared by it (a hidden copy never fights a shown one).
    let mine = false;
    const report = (near: boolean) => {
      if (!near && !mine) return;
      mine = near;
      officeUi.setNear(near);
    };
    const timer = window.setInterval(() => {
      const m = mesh.current;
      // Not drawn (the floor is kept mounted but hidden, or not there yet): nobody is at it.
      let shown = !!m;
      for (let o: Object3D | null = m; o && shown; o = o.parent) shown = o.visible;
      if (!m || !shown) {
        report(false);
        return;
      }
      m.getWorldPosition(at);
      normal.set(0, 0, 1).transformDirection(m.matrixWorld);
      const ox = playerPose.x - at.x;
      const oz = playerPose.z - at.z;
      const front = ox * normal.x + oz * normal.z;
      report(front > 0.4 && Math.hypot(ox, oz) < REACH && Math.abs(playerPose.y - (at.y - PLANE.centerY)) < 1.5);
    }, 200);
    return () => {
      window.clearInterval(timer);
      report(false);
    };
  }, []);

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  if (!placement) return null;
  return (
    <group position={[placement.x, floorY(layout.level, 0), placement.z]} rotation-y={(placement.rot * Math.PI) / 2}>
      <mesh ref={mesh} position={[0, PLANE.centerY, FACE_Z]} material={gfx.material}>
        <planeGeometry args={[PLANE.w, PLANE.h]} />
        {/* Near enough to read, the same dashboard as live HTML, sharp at the display's resolution. */}
        <ScreenHtml width={PLANE.w} height={PLANE.h} px={HTML_PX}>
          <WallDashboard theme={theme} />
        </ScreenHtml>
      </mesh>
    </group>
  );
}
