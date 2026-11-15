// What only the lobby has, on top of the shared shell and the furniture kit: the face of the
// partition that closes the back cells, and the bulkhead over the lift alcove carrying the Polly
// wordmark, so the first thing anyone sees walking in is the lift under the company name.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { useTexture } from "@react-three/drei";
import { useMemo } from "react";
import { SRGBColorSpace } from "three";
import { wordmark } from "../../shared/brand";
import { CELL_LINES, CORE, LIFT_LOBBY, ceilingY, floorY } from "./dimensions";
import { glowMaterial, themedMaterial, UNIT_BOX } from "./sharedGfx";
import type { Theme } from "./themes";

const FLOOR = floorY(0, 0);
const CEILING = ceilingY(0, 0);
/** Underside of the bulkhead over the lift alcove: well above the lift doors. */
const BULKHEAD_Y = 3.6;
const BULKHEAD_D = 0.25;
/** The wordmark's aspect ratio (its SVG view box is 150 x 45). */
const LOGO_W = 3.9;
const LOGO_H = (LOGO_W * 45) / 150;

function Wordmark({ theme }: { theme: Theme }) {
  const texture = useTexture(theme === "halloween" ? wordmark.purple : wordmark.gradient);
  useMemo(() => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
  }, [texture]);
  const y = (BULKHEAD_Y + CEILING) / 2;
  return (
    <mesh position={[0, y, LIFT_LOBBY.z1 + 0.012]}>
      <planeGeometry args={[LOGO_W, LOGO_H]} />
      <meshBasicMaterial map={texture} transparent toneMapped={false} />
    </mesh>
  );
}

export function LobbyDecor({ theme }: { theme: Theme }) {
  const wall = themedMaterial(theme, "wall");
  const core = themedMaterial(theme, "core");
  const trim = themedMaterial(theme, "liftTrim");
  const height = CEILING - FLOOR;
  const z = CORE.z0 - 0.1; // the partition's face, just behind the Core's back line
  const span = CELL_LINES[1] - CELL_LINES[0];
  const bulkH = CEILING - BULKHEAD_Y;
  return (
    <group>
      {/* The partition, either side of the Core. */}
      {[-1, 1].map((s) => (
        <mesh
          key={s}
          geometry={UNIT_BOX}
          material={wall}
          position={[s * (CORE.x1 + span / 2), FLOOR + height / 2, z]}
          scale={[span, height, 0.2]}
          receiveShadow
        />
      ))}
      {/* The bulkhead over the alcove, with a brass edge and a glowing strip under it. */}
      <mesh
        geometry={UNIT_BOX}
        material={core}
        position={[0, BULKHEAD_Y + bulkH / 2, LIFT_LOBBY.z1 - BULKHEAD_D / 2]}
        scale={[LIFT_LOBBY.x1 - LIFT_LOBBY.x0, bulkH, BULKHEAD_D]}
      />
      <mesh geometry={UNIT_BOX} material={trim} position={[0, BULKHEAD_Y + 0.03, LIFT_LOBBY.z1 + 0.005]} scale={[LIFT_LOBBY.x1 - LIFT_LOBBY.x0, 0.06, 0.02]} />
      <mesh
        geometry={UNIT_BOX}
        material={glowMaterial(theme, "lamp")}
        position={[0, BULKHEAD_Y - 0.01, LIFT_LOBBY.z1 - BULKHEAD_D / 2]}
        scale={[LIFT_LOBBY.x1 - LIFT_LOBBY.x0 - 0.3, 0.02, 0.08]}
      />
      <Wordmark theme={theme} />
    </group>
  );
}
