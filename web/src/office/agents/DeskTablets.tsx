// The tablet on each real agent's desk. Clicking it opens that agent's chat, with the camera
// zooming into the tablet first (TabletZoom.tsx). Its screen shows the agent's name and state.
//
// One GLB (`tablet.glb`, made by web/scripts/agents/convert_tablet.py), shared geometry, a few
// shared materials per theme and one small canvas texture per agent for the screen.

import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type BufferGeometry, CanvasTexture, type Group, type Material, type Mesh, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, Vector3 } from "three";
import { AssetGLTFLoader, optimizedUrl } from "../characters/loaders";
import { brand } from "../../shared/brand";
import { playerPose } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { useDeskState } from "../interior/deskStore";
import { floorY } from "../interior/dimensions";
import { floatCopy, modelUrl } from "../interior/modelKit";
import { paletteFor } from "../interior/palette";
import { type AgentSpec, useRoster } from "../interior/roster";
import { useTheme } from "../interior/themeStore";
import type { Theme } from "../interior/themes";
import type { FloorLayout } from "../interior/types";
import { DESK_TOP_Y, tabletPlace } from "./deskTabletPlace";
import { STATE_LABEL } from "./labels";
import { nearTablet, tabletAnchors } from "./tabletAnchors";
import { tabletFocus } from "./tabletFocus";
import type { AgentState } from "./types";

type Part = { geometry: BufferGeometry; name: string };

/** The model's meshes by material name (`Body`, `Bezel`, `Screen`, `Stand`). */
function useTabletParts(): Part[] {
  const gltf = useLoader(AssetGLTFLoader, optimizedUrl(modelUrl("tablet")));
  return useMemo(() => {
    const parts: Part[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      // Float first: the optimized file stores positions as quantised integers, which would clamp.
      const geometry = floatCopy(mesh.geometry).applyMatrix4(mesh.matrixWorld);
      parts.push({ geometry, name: (mesh.material as Material).name });
    });
    return parts;
  }, [gltf]);
}

function shellMaterials(theme: Theme): Record<string, Material> {
  const p = paletteFor(theme);
  return {
    Body: new MeshStandardMaterial({ color: p.metal.clone().lerp(p.screenText, theme === "halloween" ? 0.12 : 0.45), metalness: 0.25, roughness: 0.42 }),
    Bezel: new MeshStandardMaterial({ color: p.monitor, metalness: 0, roughness: 0.25 }),
    Stand: new MeshStandardMaterial({ color: p.metal, metalness: 0.2, roughness: 0.5 }),
  };
}

const STATE_COLOR: Record<AgentState, string> = {
  idle: brand.blue,
  working: brand.blue,
  needs_you: brand.yellow,
  stuck: "#ff5a5a",
  offline: "#8a8794",
};

/** What the tablet's screen shows: the agent, its state and its task. */
function drawScreen(canvas: HTMLCanvasElement, agent: AgentSpec, theme: Theme): void {
  const p = paletteFor(theme);
  const c = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;
  const state = agent.state ?? "idle";
  const font = (weight: number, px: number) => `${weight} ${px}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
  c.fillStyle = `#${p.screenBackground.getHexString()}`;
  c.fillRect(0, 0, w, h);
  c.fillStyle = STATE_COLOR[state];
  c.fillRect(0, 0, w, 14);
  c.fillStyle = `#${p.screenText.getHexString()}`;
  c.textBaseline = "top";
  c.font = font(800, 64);
  c.fillText(agent.name.slice(0, 14), 36, 56);
  c.font = font(700, 34);
  c.fillStyle = STATE_COLOR[state];
  c.fillText(STATE_LABEL[state], 36, 136);
  c.fillStyle = `#${p.screenText.getHexString()}`;
  c.globalAlpha = 0.7;
  c.font = font(500, 26);
  const task = agent.currentTask ?? "";
  c.fillText(task.length > 34 ? `${task.slice(0, 33)}…` : task, 36, 192);
  c.globalAlpha = 1;
  // A message bubble, so the screen reads as a chat from across the room.
  c.fillStyle = `#${p.statusIdle.getHexString()}`;
  c.beginPath();
  c.roundRect(36, h - 104, w - 72, 64, 22);
  c.fill();
  c.fillStyle = brand.white;
  c.font = font(700, 28);
  c.fillText("Open chat", 62, h - 88);
}

function DeskTablet({ agent, parts, shell, theme, position, yaw }: { agent: AgentSpec; parts: Part[]; shell: Record<string, Material>; theme: Theme; position: [number, number, number]; yaw: number }) {
  const group = useRef<Group>(null);
  const screen = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 384;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    // The model's UVs follow glTF (v runs down), as a loaded image texture would.
    texture.flipY = false;
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, []);
  useEffect(() => {
    drawScreen(screen.canvas, agent, theme);
    screen.texture.needsUpdate = true;
  }, [screen, agent, theme]);
  useEffect(
    () => () => {
      screen.texture.dispose();
      screen.material.dispose();
    },
    [screen],
  );
  useEffect(() => {
    const g = group.current;
    if (!g) return;
    tabletAnchors.set(agent.id, g);
    return () => {
      if (tabletAnchors.get(agent.id) === g) tabletAnchors.delete(agent.id);
    };
  }, [agent.id]);

  return (
    <group
      ref={group}
      position={position}
      rotation-y={yaw}
      onClick={(e) => {
        e.stopPropagation();
        tabletFocus.open(agent.id, { fromTablet: true });
      }}
      onPointerOver={() => (document.body.style.cursor = "pointer")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      {parts.map((part) => (
        <mesh key={part.name} geometry={part.geometry} material={part.name === "Screen" ? screen.material : shell[part.name]} />
      ))}
    </group>
  );
}

const REACH = 3;
const world = new Vector3();

/** The tablets of the real agents whose desks are on this floor. */
export function DeskTablets({ layout, shown }: { layout: FloorLayout; shown: boolean }) {
  const roster = useRoster();
  const desks = useDeskState();
  const theme = useTheme();
  const parts = useTabletParts();
  const shell = useMemo(() => shellMaterials(theme), [theme]);
  useEffect(() => () => Object.values(shell).forEach((m) => m.dispose()), [shell]);
  const y = floorY(layout.level, 0) + DESK_TOP_Y;

  const placed = useMemo(() => {
    const out: { agent: AgentSpec; position: [number, number, number]; yaw: number }[] = [];
    for (const agent of roster) {
      if (!agent.live) continue;
      const desk = layout.desks.find((d) => d.id === desks.assignment[agent.id]);
      if (!desk) continue;
      const place = tabletPlace(desk);
      out.push({ agent, position: [place.x, y, place.z], yaw: place.yaw });
    }
    return out;
  }, [roster, desks, layout, y]);

  // Which tablet the walking player can reach (for the "E" hint), checked a few times a second.
  const since = useRef(0);
  useFrame((_, dt) => {
    since.current += dt;
    if (since.current < 0.2) return;
    since.current = 0;
    let best: string | null = null;
    let bestD = REACH;
    if (shown && modeStore.get() === "explore") {
      for (const { agent } of placed) {
        const g = tabletAnchors.get(agent.id);
        if (!g) continue;
        g.getWorldPosition(world);
        const d = Math.hypot(world.x - playerPose.x, world.z - playerPose.z);
        if (d < bestD && Math.abs(world.y - playerPose.y) < 2.5) {
          bestD = d;
          best = agent.id;
        }
      }
    }
    if (shown || nearTablet.get() === null) nearTablet.set(best);
  });
  useEffect(() => () => nearTablet.set(null), []);

  return (
    <group>
      {placed.map((p) => (
        <DeskTablet key={p.agent.id} agent={p.agent} parts={parts} shell={shell} theme={theme} position={p.position} yaw={p.yaw} />
      ))}
    </group>
  );
}
