// Theater view's framing, for any screen (theater.ts): pure, so the meeting's seat views
// (meeting/seatPlaces.ts) use it without Three.js.

/** The boardroom's margin round the picture. */
const MARGIN = 1.12;

/** A screen's pose: its centre, its facing (yaw, toward the viewer) and its picture's size. */
export type ScreenPose = { x: number; y: number; z: number; yaw: number; width: number; height: number };

/** How far in front of a screen the whole picture fits the view (`vfov` radians, `aspect` width over height). */
export function theaterDistance(pose: Pick<ScreenPose, "width" | "height">, vfov: number, aspect: number, margin = MARGIN): number {
  const t = Math.tan(vfov / 2);
  return Math.max(((pose.height / 2) * margin) / t, ((pose.width / 2) * margin) / (t * aspect));
}

/** The theater shot of a screen, in the pose's own frame: the camera on its axis, looking at its centre. */
export function theaterShot(pose: ScreenPose, vfov: number, aspect: number, margin = MARGIN): { pos: [number, number, number]; look: [number, number, number] } {
  const d = theaterDistance(pose, vfov, aspect, margin);
  const fx = Math.sin(pose.yaw);
  const fz = Math.cos(pose.yaw);
  return { pos: [pose.x + fx * d, pose.y, pose.z + fz * d], look: [pose.x, pose.y, pose.z] };
}
