// The boardroom on the CEO floor (HQ level 27): the shared screen on its display and the small
// sign by its door with who is inside. Mounted by Interior inside the floor's group, so the
// coordinates are HQ-local with y up from the HQ base (like WallScreen).

import { useEffect, useMemo, useRef } from "react";
import { MeshBasicMaterial, type Mesh, type Object3D } from "three";
import { registerLabel } from "../characters/LabelLayer";
import { floorY } from "../interior/dimensions";
import { usePresence } from "../multiplayer/session";
import { BOARDROOM } from "./hearing";
import { setScreenAnchor } from "./theater";
import { useVideoTexture } from "./videoTexture";
import { media, useVoiceRoom } from "./voiceRoomStore";

/** Where the sign hangs: on the west wall just beside the doorway (z 1.95 to 3.6), outside, at head height. */
const SIGN = { x: 4.75, z: 1.6, y: 2.3 } as const;

/** The shared screen, letterboxed into the display (BOARDROOM.display). */
function BoardroomScreen() {
  const v = useVoiceRoom();
  void v.mediaVersion;
  const track = v.inBoardroom || v.shareTarget === "boardroom" ? media.screen : null;
  const live = useVideoTexture(track);
  const mesh = useRef<Mesh>(null);
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  material.map = live?.texture ?? null;
  material.needsUpdate = true;
  useEffect(() => {
    setScreenAnchor(mesh.current);
    return () => setScreenAnchor(null);
  }, []);
  const d = BOARDROOM.display;
  const fit = useMemo(() => {
    const a = live?.aspect ?? d.width / d.height;
    return a >= d.width / d.height ? { w: d.width, h: d.width / a } : { w: d.height * a, h: d.height };
  }, [live?.aspect, d.width, d.height]);
  return (
    <mesh ref={mesh} position={[d.x, floorY(BOARDROOM.level, 0) + d.y, d.z]} rotation-y={d.yaw} material={material} visible={!!live}>
      <planeGeometry args={[fit.w, fit.h]} />
    </mesh>
  );
}

function SignContent() {
  const v = useVoiceRoom();
  const p = usePresence();
  const names = v.boardroom.map((id) => (id === p.selfId ? "You" : (p.people.find((x) => x.id === id)?.name ?? "Someone")));
  const sharing = v.shareHolder ? (v.shareHolder === p.selfId ? "You" : p.people.find((x) => x.id === v.shareHolder)?.name) : null;
  return (
    <div className="vc-sign">
      <span className="vc-sign-title">Boardroom</span>
      <span className="vc-sign-names">{names.length ? names.join(", ") : "Empty"}</span>
      {sharing && <span className="vc-sign-share">{sharing} sharing</span>}
    </div>
  );
}

function BoardroomSign() {
  const anchor = useRef<Object3D>(null);
  const { status } = usePresence();
  const shown = status === "live";
  useEffect(() => {
    if (!shown || !anchor.current) return;
    return registerLabel("voice-boardroom-sign", <SignContent />, anchor.current, 0);
  }, [shown]);
  return <object3D ref={anchor} position={[SIGN.x, floorY(BOARDROOM.level, 0) + SIGN.y, SIGN.z]} />;
}

export function Boardroom() {
  return (
    <>
      <BoardroomScreen />
      <BoardroomSign />
    </>
  );
}
