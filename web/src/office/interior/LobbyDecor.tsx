// What only the lobby has, on top of the shared shell and the furniture kit: the Polly wordmark
// on the dark bulkhead over the lift recess (the shell's Core cladding), with a warm glow strip
// under the bulkhead, so the first thing anyone sees walking in is the lift under the company name;
// and a smaller wordmark on the walnut front of the reception desk, facing the doors.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { useTexture } from "@react-three/drei";
import { useMemo } from "react";
import { SRGBColorSpace } from "three";
import { wordmark } from "../../shared/brand";
import { ceilingY, floorY } from "./dimensions";
import { LEAF_H } from "./Lift";
import { FURNITURE_SIZE } from "./furniture";
import { liftFrame } from "./liftFrame";
import { RECEPTION_DESK } from "./lobby";
import { shellMaterial } from "./shellMaterials";
import { UNIT_BOX } from "./sharedGfx";
import type { Theme } from "./themes";

const FLOOR = floorY(0, 0);
const CEILING = ceilingY(0, 0);
const { recess, core } = liftFrame(0);
/** Underside of the bulkhead over the recess (see `coreCladding`), and its face. */
const BULKHEAD_Y = FLOOR + LEAF_H + 0.35;
const FACE_Z = core.z1 - 0.02;
/** The wordmark's aspect ratio (its SVG view box is 150 x 45). */
const LOGO_W = 3.6;
/** The wordmark on the reception desk's front (its walnut face is 5 cm behind the counter's edge). */
const DESK_LOGO_W = 1.15;
const DESK_FRONT_Z = RECEPTION_DESK.z + FURNITURE_SIZE.receptionDesk.d / 2 - 0.05;

function Wordmark({ theme, width, position }: { theme: Theme; width: number; position: [number, number, number] }) {
  const texture = useTexture(theme === "halloween" ? wordmark.purple : wordmark.gradient);
  useMemo(() => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
  }, [texture]);
  return (
    <mesh position={position}>
      <planeGeometry args={[width, (width * 45) / 150]} />
      <meshBasicMaterial map={texture} transparent toneMapped={false} />
    </mesh>
  );
}

export function LobbyDecor({ theme }: { theme: Theme }) {
  return (
    <group>
      {/* A warm glow strip under the bulkhead, washing the lift doors. */}
      <mesh
        geometry={UNIT_BOX}
        material={shellMaterial(theme, "glow")}
        position={[0, BULKHEAD_Y - 0.005, FACE_Z - 0.3]}
        scale={[recess.x1 - recess.x0 - 0.4, 0.01, 0.05]}
      />
      {/* Well above the lift counter (which sits just over the doors), in the middle of the bulkhead. */}
      <Wordmark theme={theme} width={LOGO_W} position={[0, (BULKHEAD_Y + CEILING) / 2 + 0.3, FACE_Z + 0.012]} />
      {/* On the reception desk's front, between the brass strip and the counter. */}
      <Wordmark theme={theme} width={DESK_LOGO_W} position={[RECEPTION_DESK.x, FLOOR + 0.6, DESK_FRONT_Z + 0.004]} />
    </group>
  );
}
