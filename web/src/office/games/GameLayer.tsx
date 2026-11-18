// The game floor inside the 3D scene. Mounted always, it draws nothing unless the player is on
// the table's floor with the shared office live. It:
// - finds the free end the player stands at (the E prompt) and takes it on E;
// - holds the player at their end (walking off, camera behind the end, the body sliding sideways
//   with the paddle) and frees them when they leave;
// - draws the match: the ball (prediction for players, a smoothed 10 Hz view for spectators), two
//   paddles and a shadow blob on the table, all in brand colours.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { type Group, type Mesh, Quaternion, Vector3 } from "three";
import { brand } from "../../shared/brand";
import { sameSpace, TAKE_RADIUS } from "../../shared/net";
import { tt } from "../../shared/net/games";
import { playerControl, playerPose } from "../explore/Explorer";
import { releaseMouse } from "../explore/input";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { useTheme } from "../interior/themeStore";
import { presence } from "../multiplayer/session";
import { spaceFor } from "../multiplayer/space";
import { frame, matchStore, net, serverTick, useMatch } from "./matchClient";
import { attachMouse } from "./mouseInput";
import { lerpPose, lerpVec, renderBall, sampleAt } from "./predict";
import { myEnd, setNear, tableStore, takeEnd, useTable } from "./tableStore";

/** Opponent paddles are drawn this far in the past (ms), spectators' ball too (10 Hz snapshots). */
const OPPONENT_DELAY_MS = 60;
const SPECTATOR_DELAY_MS = 130;
/** The body follows the paddle sideways once it is this far off (m). */
const SLIDE_M = 0.06;
/** The camera while playing: up and behind the end, looking past the player over the table. */
const PLAY_VIEW = { dist: 2.5, pitch: (30 * Math.PI) / 180, ahead: 1.3 };

const onTableFloor = () => sameSpace(spaceFor(interiorSession.active, interiorStore.get().building, interiorSession.level), tt.TABLE_SPACE);

function useOnTableFloor(): boolean {
  return useSyncExternalStore(interiorStore.subscribe, onTableFloor);
}

/** Mount inside the Canvas. */
export function GameLayer() {
  const here = useOnTableFloor();
  const { status } = useSyncExternalStore(presence.subscribe, presence.get);
  const live = status === "live" || status === "reconnecting";
  useEffect(() => {
    if (!here || !live) setNear(null);
  }, [here, live]);
  if (!here || !live) return null;
  return (
    <>
      <TableSpot />
      <PlayerHold />
      <MatchView />
    </>
  );
}

/** The E prompt's "near a free end" and the E key itself. */
function TableSpot() {
  useFrame(() => {
    const t = tableStore.get();
    if (t.match || myEnd(t) !== null) return setNear(null);
    let near: 0 | 1 | null = null;
    for (const end of [0, 1] as const) {
      if (t.ends[end] !== null) continue;
      const spot = tt.standPoint(end);
      if (Math.hypot(playerPose.x - spot.x, playerPose.z - spot.z) < TAKE_RADIUS * 0.9) near = end;
    }
    setNear(near);
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.code !== "KeyE" || e.repeat || e.metaKey || e.ctrlKey || el?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "")) return;
      const near = tableStore.get().near;
      if (near === null) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      takeEnd(near);
    };
    window.addEventListener("keydown", down, { capture: true });
    return () => window.removeEventListener("keydown", down, { capture: true });
  }, []);
  return null;
}

/** While the player holds an end: placed there, walking locked, the cursor free for the paddle. */
function PlayerHold() {
  const table = useTable();
  const end = myEnd(table);
  useEffect(() => {
    if (end === null) return;
    const spot = tt.standPoint(end);
    playerControl.place = { x: spot.x, z: spot.z, yaw: spot.yaw, cam: spot.yaw };
    playerControl.locked = true;
    playerControl.view = PLAY_VIEW;
    releaseMouse(true);
    const detach = attachMouse();
    return () => {
      detach();
      playerControl.locked = false;
      playerControl.view = null;
    };
  }, [end]);
  // The body slides sideways to stay behind the paddle.
  const lastSlide = useRef(0);
  useFrame(() => {
    if (end === null || !net.myPose) return;
    const now = performance.now();
    if (now - lastSlide.current < 100) return;
    const f = tt.facing(end);
    const [x, , z] = tt.tableToWorld(-f * (tt.TABLE_HALF_L + tt.STAND_BEHIND), 0, net.myPose.p[2]);
    if (Math.hypot(playerPose.x - x, playerPose.z - z) < SLIDE_M) return;
    lastSlide.current = now;
    playerControl.glide = { x, z, yaw: tt.standPoint(end).yaw, duration: 0.12 };
  });
  return null;
}

const toWorld = (p: tt.Vec3, out: Vector3) => out.set(...tt.tableToWorld(p[0], p[1], p[2]));
const UP = new Vector3(0, 1, 0);

/** The ball, the paddles and the ball's shadow, while a match is on. */
function MatchView() {
  const m = useMatch();
  const theme = useTheme();
  const halloween = theme === "halloween";
  const ball = useRef<Mesh>(null);
  const shadow = useRef<Mesh>(null);
  const paddles = [useRef<Group>(null), useRef<Group>(null)];
  const tmp = useMemo(() => ({ v: new Vector3(), n: new Vector3(), q: new Quaternion() }), []);
  const colors = useMemo(
    () => ({ ball: halloween ? brand.yellow : brand.white, paddles: [brand.purple, brand.blue], rubber: [brand.lilac, brand.lime], handle: brand.ink }),
    [halloween],
  );

  useFrame(() => {
    const view = matchStore.get();
    if (view.status !== "live") return;
    const now = performance.now();
    frame(now);
    const tick = serverTick(now);
    // Ball
    let bp: tt.Vec3 | null;
    if (view.role === "player") bp = renderBall(net.pred, now);
    else bp = sampleAt(net.ball, tick - (SPECTATOR_DELAY_MS * tt.TICK_HZ) / 1000, lerpVec);
    const b = ball.current;
    const sh = shadow.current;
    if (b && sh) {
      const state = view.role === "player" ? net.pred.s : net.latest;
      const visible = !!bp && !!state && state.phase !== "over";
      b.visible = visible;
      if (visible && bp) {
        toWorld(bp, b.position);
        const over = tt.overTable(bp[0], bp[2]) && bp[1] > tt.TABLE_Y;
        sh.visible = over;
        if (over) {
          toWorld([bp[0], tt.TABLE_Y + 0.002, bp[2]], sh.position);
          const k = Math.max(0.35, 1 - (bp[1] - tt.TABLE_Y) / 1.2);
          sh.scale.setScalar(k);
        }
      } else sh.visible = false;
    }
    // Paddles: mine from my own input now; the other from snapshots a little in the past.
    for (const seat of [0, 1] as const) {
      const g = paddles[seat].current;
      if (!g) continue;
      const mine = view.role === "player" && view.seat === seat;
      const delay = view.role === "player" ? OPPONENT_DELAY_MS : SPECTATOR_DELAY_MS;
      const pose = mine ? net.myPose : view.away[seat] ? null : sampleAt(net.paddles[seat], tick - (delay * tt.TICK_HZ) / 1000, lerpPose);
      g.visible = !!pose;
      if (!pose) continue;
      toWorld(pose.p, g.position);
      // The face normal in the world (the table frame is turned like the HQ).
      const a = tt.tableToWorld(0, 0, 0);
      const c = tt.tableToWorld(pose.n[0], pose.n[1], pose.n[2]);
      tmp.n.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize();
      // The disc's axis is local +y; turn it to the face normal.
      tmp.q.setFromUnitVectors(UP, tmp.n);
      g.quaternion.copy(tmp.q);
    }
  });

  if (m.status !== "live") return null;
  return (
    <group>
      <mesh ref={ball} castShadow={false}>
        <sphereGeometry args={[tt.BALL_R, 16, 12]} />
        <meshStandardMaterial color={colors.ball} roughness={0.35} emissive={colors.ball} emissiveIntensity={halloween ? 0.4 : 0.05} />
      </mesh>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <circleGeometry args={[0.035, 20]} />
        <meshBasicMaterial color={brand.ink} transparent opacity={0.28} depthWrite={false} />
      </mesh>
      {([0, 1] as const).map((seat) => (
        <group key={seat} ref={paddles[seat]}>
          {/* The blade: a thin disc, rubber on the hitting face, and a short handle below it. */}
          <mesh>
            <cylinderGeometry args={[tt.PADDLE_R, tt.PADDLE_R, 0.012, 24]} />
            <meshStandardMaterial color={colors.paddles[seat]} roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.0065, 0]}>
            <cylinderGeometry args={[tt.PADDLE_R * 0.94, tt.PADDLE_R * 0.94, 0.002, 24]} />
            <meshStandardMaterial color={colors.rubber[seat]} roughness={0.8} />
          </mesh>
          <mesh position={[0, 0, -tt.PADDLE_R - 0.045]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.012, 0.014, 0.1, 10]} />
            <meshStandardMaterial color={colors.handle} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
