// The tablet on the user's desk in the top-floor office. Clicking it, or pressing E next to it,
// opens the same screen as Tab does. Built from plain shapes: a thin dark slab on a small stand
// with a lit screen showing a few blocks of colour. No logo, no button, no notch.

import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { CanvasTexture, type Mesh, type MeshBasicMaterial, SRGBColorSpace } from "three";
import { brand } from "../../../shared/brand";
import { playerPose } from "../../explore/Explorer";
import { worldToLocal } from "../../interior/hqFrame";
import { interiorSession } from "../../interior/interiorStore";
import { CEO_LEVEL } from "../../interior/specialFloors";
import type { Theme } from "../../interior/themes";
import { useHub } from "../hubStore";
import { hubUi } from "../hubUi";
import { DESK_TABLET, DESK_TABLET_REACH } from "./chiefSeat";

const W = 0.27;
const H = 0.19;
const THICK = 0.009;
/** How far the slab leans back on its stand. */
const LEAN = 1.02;

/** The picture on the screen: a title bar and a few cards, like the People tab from far away. */
function screenTexture(theme: Theme, needs: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 180;
  const g = c.getContext("2d")!;
  const accent = theme === "halloween" ? brand.yellow : brand.purple;
  g.fillStyle = "rgb(20, 16, 32)";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = accent;
  g.fillRect(12, 12, 70, 14);
  g.globalAlpha = 0.35;
  g.fillStyle = brand.white;
  for (const x of [90, 132, 174]) g.fillRect(x, 12, 34, 14);
  g.globalAlpha = 1;
  const cards = [
    [12, 40],
    [134, 40],
    [12, 88],
    [134, 88],
    [12, 136],
    [134, 136],
  ];
  cards.forEach(([x, y], i) => {
    g.fillStyle = "rgba(255, 255, 255, 0.12)";
    g.fillRect(x, y, 110, 38);
    g.fillStyle = i < needs ? brand.lime : i % 3 === 1 ? brand.blue : "rgba(255, 255, 255, 0.5)";
    g.fillRect(x + 8, y + 8, 22, 22);
    g.fillStyle = "rgba(255, 255, 255, 0.7)";
    g.fillRect(x + 38, y + 10, 56, 6);
    g.fillStyle = "rgba(255, 255, 255, 0.35)";
    g.fillRect(x + 38, y + 22, 40, 5);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function DeskTablet({ theme, shown }: { theme: Theme; shown: boolean }) {
  const needs = useHub().data.approvals.length;
  const texture = useMemo(() => screenTexture(theme, Math.min(needs, 6)), [theme, needs]);
  useEffect(() => () => texture.dispose(), [texture]);
  const dot = useRef<Mesh>(null);
  const since = useRef(0);

  useFrame((state, dt) => {
    // A waiting request makes the corner light breathe.
    if (dot.current) (dot.current.material as MeshBasicMaterial).opacity = needs ? 0.55 + 0.45 * Math.sin(state.clock.elapsedTime * 4) : 0;
    since.current += dt;
    if (since.current < 0.2) return;
    since.current = 0;
    const here = shown && interiorSession.active && interiorSession.level === CEO_LEVEL && !interiorSession.ride && !interiorSession.dollhouse;
    const [x, z] = worldToLocal(playerPose.x, playerPose.z);
    hubUi.setNearDesk(here && Math.hypot(x - DESK_TABLET.x, z - DESK_TABLET.z) < DESK_TABLET_REACH);
  });
  useEffect(() => () => hubUi.setNearDesk(false), []);

  const open = (e: { stopPropagation(): void }) => {
    e.stopPropagation();
    hubUi.open();
  };

  return (
    <group position={[DESK_TABLET.x, DESK_TABLET.y, DESK_TABLET.z]} rotation-y={DESK_TABLET.yaw} onClick={open}>
      {/* The stand: a low wedge behind the slab. */}
      <mesh position={[0, 0.03, -0.06]} rotation-x={-0.5}>
        <boxGeometry args={[0.1, 0.012, 0.13]} />
        <meshStandardMaterial color="rgb(40, 40, 46)" roughness={0.55} metalness={0.4} />
      </mesh>
      <group position={[0, 0.085, -0.005]} rotation-x={-Math.PI / 2 + LEAN}>
        <RoundedBox args={[W, H, THICK]} radius={0.004} smoothness={3}>
          <meshStandardMaterial color="rgb(26, 26, 31)" roughness={0.4} metalness={0.5} />
        </RoundedBox>
        <mesh position={[0, 0, THICK / 2 + 0.0006]}>
          <planeGeometry args={[W - 0.02, H - 0.02]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
        <mesh ref={dot} position={[W / 2 - 0.02, H / 2 - 0.02, THICK / 2 + 0.0012]}>
          <circleGeometry args={[0.007, 16]} />
          <meshBasicMaterial color={brand.lime} transparent opacity={0} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}
