// A studio floor's media wall: four screens (Video, Posters, Audio, Games, `screenLayout.ts`), each
// a canvas texture redrawn only when what it shows changes, never per frame; the store
// subscriptions end on unmount. Only the floor the player is on mounts it (DeptFloor). Near enough
// to read, each screen shows over its texture as live HTML (StudioScreenHtml.tsx through
// ScreenHtml), drawn by the page at the display's resolution.
//
// Walking up to the wall (checked 5 times a second on a timer, not per frame) picks the screen at
// the centre of the view (or, when the view is off the wall, the one nearest the player's line of
// sight), frames it in the accent (drawn in its own picture: four draw calls, whatever is picked)
// and offers F to open its editor full screen. The picked Video
// screen plays its newest render live from a hidden <video>; one live screen at most, and none
// while the player is away.
//
// Placed by the interior (`position`, `rotationY` in the parent's frame); `world` is the wall's
// centre in world metres, for the walk-up check.

import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, type Group, type Mesh, MeshBasicMaterial, Raycaster, SRGBColorSpace, Vector2, Vector3, VideoTexture } from "three";
import { brand } from "../../../shared/brand";
import { playerPose } from "../../explore/Explorer";
import type { Theme } from "../../interior/themes";
import { readDemoVideo } from "../demo";
import { departmentStore, fileUrl } from "../departmentStore";
import { deptUi, useDeptUi } from "../deptUi";
import type { WallKind, WorkGroup } from "../types";
import { ScreenHtml } from "../../worldScreen/ScreenHtml";
import { designWall, mediaWall, screenAt, type WallScreen } from "./screenLayout";
import { StudioScreenHtml } from "./StudioScreenHtml";
import { drawScreen, picturesOf, SCREEN_H, SCREEN_W, type ScreenColours, screenKey, screenSummary, type WhoOf } from "./studioScreen";

/** The plane: 4.8 by 2.7 m. */
export const STUDIO_SCREEN = { w: 4.8, h: 2.7 } as const;
/** The live HTML's own size: the texture's grid (laid out up to twice that when seen large). */
const HTML_PX = { w: SCREEN_W, h: SCREEN_H } as const;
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
  /** The 2 x 2 media wall (default), or the UI Studio's one Designs screen. */
  wall?: WallKind;
};

export function MediaWall({ deptId, position, rotationY, world, theme, size = STUDIO_SCREEN, who, wall: kind = "media", teamId = null }: Props) {
  const screens = useMemo(() => (kind === "designs" ? designWall(size.w, size.h) : mediaWall(size.w, size.h)), [kind, size.w, size.h]);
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
        if (deptUi.get().nearScreen === deptId) deptUi.setNearScreen(null);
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
      if (deptUi.get().nearScreen === deptId) deptUi.setNearScreen(null);
    };
  }, [deptId, world.y, camera, screens, teamId]);

  return (
    <group ref={wall} position={position} rotation-y={rotationY}>
      {screens.map((s) => (
        <Screen
          key={s.group}
          deptId={deptId}
          screen={s}
          theme={theme}
          targeted={picked === s.group}
          who={whoRef}
          teamId={teamId}
          onMesh={(m) => {
            if (m) m.userData.group = s.group;
            meshes.current[s.group] = m ?? undefined;
          }}
        />
      ))}
    </group>
  );
}

function Screen({ deptId, screen, theme, targeted, who, teamId, onMesh }: { deptId: string; screen: WallScreen; theme: Theme; targeted: boolean; who: React.RefObject<WhoOf>; teamId: string | null; onMesh(m: Mesh | null): void }) {
  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, []);
  const pictures = useRef(new Map<string, HTMLImageElement>());
  /** Which file each picture was loaded from (item id to "id:file:part"). */
  const loaded = useRef(new Map<string, string>());
  const [newestVideo, setNewestVideo] = useState<{ id: string; file: string } | null>(null);
  /** The live HTML is up over the texture (it plays the video itself then). */
  const [html, setHtml] = useState(false);
  const targetedRef = useRef(targeted);
  targetedRef.current = targeted;
  const redraw = useRef<() => void>(() => undefined);

  // Draw now and whenever what the screen shows changes (store events), never per frame.
  useEffect(() => {
    const ctx = gfx.canvas.getContext("2d");
    if (!ctx) return;
    let last = "";
    let live = true;
    const asked = new Set<string>();
    const summaryNow = () => screenSummary(departmentStore.get().data, deptId, screen.group, (id) => who.current?.(id) ?? "", teamId);
    const draw = () => {
      drawScreen(ctx, summaryNow(), COLOURS[theme], pictures.current, targetedRef.current);
      gfx.texture.needsUpdate = true;
    };
    redraw.current = draw;
    const update = () => {
      const summary = summaryNow();
      const key = screenKey(summary);
      if (key === last) return;
      last = key;
      draw();
      const n = summary?.newest;
      setNewestVideo(screen.group === "video" && n?.file && n.state !== "making" ? { id: n.id, file: n.file } : null);
      // Load the pictures it shows (covers for videos, sounds and games); draw again as each arrives.
      for (const item of picturesOf(summary)) {
        const part = screen.group === "posters" || !item.cover ? "main" : "cover";
        if (screen.group !== "posters" && part === "main") continue;
        const key = `${item.id}:${item.file}:${part}`;
        // Loaded already, or asked for in this run (a run that ended mid-load asks again).
        if (loaded.current.get(item.id) === key || asked.has(key)) continue;
        asked.add(key);
        fileUrl(item, part)?.then((u) => {
          if (!live) return;
          const img = new Image();
          img.onload = () => {
            if (!live) return;
            pictures.current.set(item.id, img);
            loaded.current.set(item.id, key);
            draw();
          };
          img.src = u;
        }, () => undefined);
      }
    };
    update();
    void document.fonts?.ready.then(() => live && draw());
    const off = departmentStore.subscribe(update);
    return () => {
      live = false;
      off();
    };
  }, [gfx, deptId, theme, screen.group, who, teamId]);

  // The accent frame shows while this screen is picked.
  useEffect(() => redraw.current(), [targeted]);

  // Live: the picked Video screen plays its newest render (a real file; the demo's drawn video is
  // shown as its still). One <video> at most, gone when the screen is not picked, and played by
  // the live HTML instead while that is up.
  useEffect(() => {
    if (!targeted || !newestVideo || html) return;
    const item = departmentStore.get().data.items[newestVideo.id];
    const pending = item ? fileUrl(item) : null;
    if (!pending) return;
    let live = true;
    let video: HTMLVideoElement | null = null;
    let texture: VideoTexture | null = null;
    pending.then((url) => {
      if (!live || readDemoVideo(url)) return;
      video = document.createElement("video");
      video.src = url;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      texture = new VideoTexture(video);
      texture.colorSpace = SRGBColorSpace;
      gfx.material.map = texture;
      gfx.material.needsUpdate = true;
      void video.play().catch(() => undefined);
    }, () => undefined);
    return () => {
      live = false;
      gfx.material.map = gfx.texture;
      gfx.material.needsUpdate = true;
      texture?.dispose();
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [targeted, newestVideo, gfx, html]);

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  return (
    <group position={[screen.dx, screen.dy, 0]}>
      <mesh ref={onMesh} material={gfx.material}>
        <planeGeometry args={[screen.w, screen.h]} />
        {/* Near enough to read, the same screen as live HTML, sharp at the display's resolution. */}
        <ScreenHtml width={screen.w} height={screen.h} px={HTML_PX} maxZoom={2} onShown={setHtml}>
          <StudioScreenHtml deptId={deptId} group={screen.group} colours={COLOURS[theme]} targeted={targeted} who={(id) => who.current?.(id) ?? ""} teamId={teamId} />
        </ScreenHtml>
      </mesh>
    </group>
  );
}
