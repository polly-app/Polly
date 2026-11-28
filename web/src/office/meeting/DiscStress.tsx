// Development only: `__meeting.stress(n)` floats `n` camera discs (live canvas video, the real
// CameraDisc) over the meeting seats, so the perf budget can be measured with a full table without
// twelve browsers. Mounted by MeetingDirector in development builds; dropped from production.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "three";
import { HQ } from "../interior/hqFrame";
import { floorY } from "../interior/dimensions";
import { MEETING_SEATS } from "../interior/meetingFloor";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { lotPoint } from "../world/city";
import { CameraDisc } from "./CameraDisc";

let setCount: ((n: number) => void) | null = null;
/** Shows `n` stress discs (0 removes them). */
export const stressDiscs = (n: number) => setCount?.(Math.max(0, Math.min(16, Math.floor(n))));

/** One animated canvas, captured as a camera-like track. */
function useFakeTrack(on: boolean): MediaStreamTrack | null {
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  useEffect(() => {
    if (!on) return;
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext("2d")!;
    let t = 0;
    const timer = setInterval(() => {
      t += 1;
      ctx.fillStyle = `hsl(${(t * 3) % 360} 30% 78%)`;
      ctx.fillRect(0, 0, 320, 240);
      ctx.fillStyle = "#444";
      ctx.beginPath();
      ctx.arc(160 + Math.sin(t / 8) * 10, 110, 52, 0, Math.PI * 2);
      ctx.fill();
    }, 66);
    const stream = canvas.captureStream(15);
    setTrack(stream.getVideoTracks()[0]);
    return () => {
      clearInterval(timer);
      stream.getTracks().forEach((x) => x.stop());
      setTrack(null);
    };
  }, [on]);
  return track;
}

function StressSeat({ seat, track, index }: { seat: number; track: MediaStreamTrack; index: number }) {
  const anchor = useRef<Group>(null);
  const pos = useMemo(() => {
    const s = MEETING_SEATS[seat];
    const [x, z] = lotPoint(HQ, s.x, s.z);
    // Seated: the body's origin dropped so the fallback head height lands at a seated head.
    return [x, floorY(MEETING_LEVEL, HQ.baseY) - 0.44, z] as const;
  }, [seat]);
  return (
    <group ref={anchor} position={pos}>
      <CameraDisc id={`stress-${index}`} name={`Person ${index + 1}`} track={track} anchor={anchor} talking={index % 4 === 0} micOn />
    </group>
  );
}

export function DiscStress() {
  const [n, setN] = useState(0);
  useEffect(() => {
    setCount = setN;
    return () => {
      setCount = null;
    };
  }, []);
  const track = useFakeTrack(n > 0);
  if (!track || n === 0) return null;
  const seats = MEETING_SEATS.filter((s) => !s.agent).map((s) => s.id);
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <StressSeat key={i} seat={seats[i % seats.length]} track={track} index={i} />
      ))}
    </>
  );
}
