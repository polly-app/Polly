import { afterEach, describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { AgentBrain, createClaims } from "../../interior/agentBehavior";
import { type Building, departmentBuilding, towerHasInterior } from "../../interior/building";
import { BODY_RADIUS } from "../../interior/dimensions";
import { isWalkableIn } from "../../interior/interiorWalkable";
import { layoutFloor } from "../../interior/layout";
import { layoutFor } from "../../interior/layouts";
import { interiorStore } from "../../interior/interiorStore";
import { findPath } from "../../interior/nav";
import { CEO_LEVEL } from "../../interior/specialFloors";
import { LOTS } from "../../world/city";
import { mulberry32 } from "../../world/noise";
import { talkShot } from "../talkCamera";
import { CEO_CHAIR, CEO_GUEST, CEO_LOUNGE, ceoLiftSpots, loungeSeats, nearCeoDesk, nookSeats, pickNear, TALK_REACH } from "../talkPlaces";
import { talkStore } from "../talkStore";

const lobbyOf = (l: { liftLobby: { x0: number; z0: number; x1: number; z1: number } }): [number, number] => [
  (l.liftLobby.x0 + l.liftLobby.x1) / 2,
  (l.liftLobby.z0 + l.liftLobby.z1) / 2,
];

/** Every department tower with an interior, as the layout tests build them. */
const towers: Building[] = LOTS.slice(1)
  .map((lot, i) => (towerHasInterior(lot) ? departmentBuilding(`plot-tower-${i + 1}`, lot, { id: `d${i}`, name: "Studio" }, null) : null))
  .filter((b): b is Building => b !== null);

afterEach(() => interiorStore.reset());

/** Runs a brain for `seconds` in steps of 1/30 s, stopping early once `done` holds. */
function run(brain: AgentBrain, seconds: number, done: () => boolean = () => false): number {
  let t = 0;
  while (t < seconds && !done()) {
    brain.update(1 / 30);
    t += 1 / 30;
  }
  return t;
}

describe("where the user and an agent sit", () => {
  it("uses the nook beside the agent's pod, the user in the nearer armchair, both seats walkable to stand up", () => {
    for (let level = 1; level <= 25; level++) {
      const layout = layoutFloor(1000 + level, level);
      for (const desk of layout.desks) {
        const seats = nookSeats(layout, desk, [desk.approach[0], desk.approach[1]])!;
        expect(seats).not.toBeNull();
        // The nook in the agent's own cell.
        const nook = layout.nooks!.find((n) => n.seats.includes(seats.agent))!;
        expect(nook.cell).toBe(desk.cell);
        // The user's seat is the other one of the pair, and the nearer to where the user stood.
        const other = nook.seats.find((s) => s !== seats.agent)!;
        expect(seats.user.x).toBeCloseTo(other.x);
        expect(Math.hypot(other.x - desk.approach[0], other.z - desk.approach[1])).toBeLessThanOrEqual(
          Math.hypot(seats.agent.x - desk.approach[0], seats.agent.z - desk.approach[1]) + 1e-9,
        );
        // Once up, the user is handed back on a walkable point.
        expect(isWalkableIn(layout, seats.user.out[0], seats.user.out[1])).toBe(true);
      }
    }
  });

  it("uses the review corner's armchairs on a studio floor, both reached from the lift and from every workplace", () => {
    expect(towers.length).toBeGreaterThan(0);
    for (const b of towers) {
      interiorStore.setBuilding(b);
      for (const level of [1, 2]) {
        const layout = layoutFor(level, 0);
        const where = `${b.id} level ${level}`;
        expect(layout.nooks, where).toHaveLength(1);
        const lobby = lobbyOf(layout);
        for (const seat of layout.nooks![0].seats) {
          expect(isWalkableIn(layout, seat.approach[0], seat.approach[1]), `${where}: approach`).toBe(true);
          expect(findPath(layout, lobby, seat.approach), `${where}: lift to the nook`).not.toBeNull();
        }
        for (const desk of layout.desks) {
          const seats = nookSeats(layout, desk, desk.approach)!;
          expect(seats, where).not.toBeNull();
          expect(findPath(layout, seats.agent.approach, desk.approach), `${where}: nook to ${desk.id}`).not.toBeNull();
          expect(isWalkableIn(layout, seats.user.out[0], seats.user.out[1]), `${where}: the user's way out`).toBe(true);
        }
      }
      interiorStore.reset();
    }
  });

  it("has reachable places on the top floor: the lounge, the guest chair, the lift and the way out from the desk", () => {
    const layout = layoutFor(CEO_LEVEL, 0);
    const lobby = lobbyOf(layout);
    for (const spot of CEO_LOUNGE) {
      expect(isWalkableIn(layout, spot.approach[0], spot.approach[1])).toBe(true);
      expect(findPath(layout, lobby, spot.approach)).not.toBeNull();
    }
    expect(isWalkableIn(layout, CEO_GUEST.approach[0], CEO_GUEST.approach[1])).toBe(true);
    expect(isWalkableIn(layout, CEO_GUEST.stand[0], CEO_GUEST.stand[1], BODY_RADIUS)).toBe(true);
    expect(findPath(layout, lobby, CEO_GUEST.approach)).not.toBeNull();
    expect(isWalkableIn(layout, CEO_CHAIR.out[0], CEO_CHAIR.out[1])).toBe(true);
    const { arrive, leave } = ceoLiftSpots();
    expect(isWalkableIn(layout, arrive[0], arrive[1])).toBe(true);
    expect(isWalkableIn(layout, leave[0], leave[1])).toBe(true);
    // The user takes the armchair nearer to them.
    expect(loungeSeats([-3, 2]).agent).toBe(CEO_LOUNGE[1]);
    expect(loungeSeats([3, 2]).agent).toBe(CEO_LOUNGE[0]);
  });

  it("offers the desk from any side within reach, not from across the room", () => {
    expect(nearCeoDesk(0, 4.6)).toBe(true);
    expect(nearCeoDesk(2.2, 7.0)).toBe(true);
    expect(nearCeoDesk(0, 1.4)).toBe(false);
    expect(nearCeoDesk(4.12, -3.3)).toBe(false);
  });
});

describe("who E talks to", () => {
  const me = { x: 0, z: 0, yaw: 0 }; // facing +z
  it("picks the agent the user faces within reach", () => {
    const agents = [
      { id: "behind", x: 0, z: -1.2 },
      { id: "ahead", x: 0.3, z: 1.4 },
    ];
    expect(pickNear(me, agents)).toBe("ahead");
  });
  it("ignores anyone out of reach", () => {
    expect(pickNear(me, [{ id: "far", x: 0, z: TALK_REACH + 0.1 }])).toBeNull();
  });
  it("still finds someone close behind when nobody is ahead", () => {
    expect(pickNear(me, [{ id: "behind", x: 0, z: -0.8 }])).toBe("behind");
  });
});

describe("the conversation's phases", () => {
  const request = { agentId: "a", chief: false, building: "hq", level: 1, user: null, agent: CEO_LOUNGE[1] };

  it("dips in, seats both, ends, and is over once the user is up", () => {
    talkStore.reset();
    expect(talkStore.start(request)).toBe(true);
    expect(talkStore.get().phase).toBe("in");
    expect(talkStore.start(request)).toBe(false);
    talkStore.seated();
    expect(talkStore.get()).toMatchObject({ phase: "on", arrived: true });
    talkStore.end();
    expect(talkStore.get().phase).toBe("out");
    talkStore.done();
    expect(talkStore.get()).toMatchObject({ phase: "off", agentId: null });
  });

  it("lifts the dip at once when called off before the cut", () => {
    talkStore.reset();
    talkStore.start(request);
    talkStore.end();
    expect(talkStore.get().phase).toBe("off");
  });

  it("calls someone in only from the desk, and getting up ends the call", () => {
    talkStore.reset();
    expect(talkStore.call(request)).toBe(false);
    talkStore.sitAtDesk();
    expect(talkStore.call(request)).toBe(true);
    expect(talkStore.get()).toMatchObject({ phase: "on", arrival: "call", arrived: false, desk: true });
    talkStore.arrived();
    expect(talkStore.get().arrived).toBe(true);
    talkStore.leaveDesk();
    expect(talkStore.get()).toMatchObject({ phase: "out", desk: false });
    talkStore.done();
    expect(talkStore.get().phase).toBe("off");
    talkStore.reset();
  });
});

describe("an agent in a meeting", () => {
  it("is seated across from the user at once, then walks back and sits at its own desk", () => {
    const layout = layoutFloor(1001, 1);
    const desk = layout.desks[0];
    const brain = new AgentBrain("a", { layout, ...createClaims() }, desk, true, mulberry32(1));
    expect(brain.atDesk).toBe(true);
    const seats = nookSeats(layout, desk, desk.approach)!;
    brain.meetAt(seats.agent, true);
    expect(brain.pose.x).toBeCloseTo(seats.agent.x);
    expect(brain.pose.z).toBeCloseTo(seats.agent.z);
    expect(brain.pose.sit).toBe(1);
    expect(brain.settled).toBe(true);
    // It stays there for as long as the meeting lasts.
    run(brain, 60);
    expect(brain.settled).toBe(true);
    brain.letGo();
    const took = run(brain, 90, () => brain.atDesk);
    expect(brain.atDesk).toBe(true);
    expect(took).toBeLessThan(60);
    expect(brain.pose.x).toBeCloseTo(desk.seat[0]);
    expect(brain.pose.z).toBeCloseTo(desk.seat[1]);
  });

  it("in a studio, gets up from its workplace for the nook and goes back to it after", () => {
    interiorStore.setBuilding(towers[0]);
    const layout = layoutFor(1, 0);
    for (const desk of layout.desks) {
      const brain = new AgentBrain("r", { layout, ...createClaims() }, desk, true, mulberry32(7));
      expect(brain.atDesk).toBe(true);
      const seats = nookSeats(layout, desk, desk.approach)!;
      brain.meetAt(seats.agent, true);
      expect(brain.settled).toBe(true);
      expect(brain.pose.sit).toBe(1);
      brain.letGo();
      run(brain, 90, () => brain.atDesk);
      expect(brain.atDesk, desk.id).toBe(true);
      expect(brain.pose.x).toBeCloseTo(desk.seat[0]);
      expect(brain.pose.z).toBeCloseTo(desk.seat[1]);
      brain.dispose();
    }
  });

  it("called to the desk, appears beside the guest chair and sits within a couple of seconds", () => {
    const layout = layoutFor(CEO_LEVEL, 0);
    const brain = new AgentBrain("v", { layout, ...createClaims() }, null, false, mulberry32(3));
    const at = brain.appearBeside(CEO_GUEST);
    expect(at).toEqual(CEO_GUEST.stand);
    expect(brain.pose.sit).toBe(0);
    const took = run(brain, 10, () => brain.settled);
    expect(brain.settled).toBe(true);
    expect(took).toBeLessThan(2.5);
    expect(brain.pose.x).toBeCloseTo(CEO_GUEST.x);
    expect(brain.pose.z).toBeCloseTo(CEO_GUEST.z);
    expect(brain.pose.sit).toBe(1);
  });

  it("walks from the lift to the guest chair and sits, then back into the lift", () => {
    const layout = layoutFor(CEO_LEVEL, 0);
    const brain = new AgentBrain("v", { layout, ...createClaims() }, null, false, mulberry32(2));
    const { arrive, leave } = ceoLiftSpots();
    brain.standAt(arrive[0], arrive[1], 0, true);
    brain.meetAt(CEO_GUEST);
    run(brain, 60, () => brain.settled);
    expect(brain.settled).toBe(true);
    expect(brain.pose.x).toBeCloseTo(CEO_GUEST.x);
    expect(brain.pose.z).toBeCloseTo(CEO_GUEST.z);
    expect(brain.pose.sit).toBe(1);
    brain.standAt(leave[0], leave[1], 0);
    run(brain, 60, () => brain.settled);
    expect(brain.settled).toBe(true);
    expect(Math.hypot(brain.pose.x - leave[0], brain.pose.z - leave[1])).toBeLessThan(0.05);
  });
});

describe("the talk shot", () => {
  it("holds the agent's face at the requested place across the window, close up from the user's left", () => {
    const hfov = 1.2;
    const vfov = 0.73;
    const out = { key: "", pos: new Vector3(), look: new Vector3() };
    const user = { x: 0, z: 0, head: 1.3 };
    const face = { x: 0, y: 1.3, z: 2.4 };
    for (const ndc of [-0.6, -0.45, -0.3]) {
      talkShot(user, face, ndc, hfov, vfov, out);
      // To the user's left (facing +z, left is +x), short of the face, and close on it.
      expect(out.pos.x).toBeGreaterThan(user.x);
      expect(out.pos.z).toBeLessThan(face.z);
      expect(out.pos.distanceTo(new Vector3(face.x, face.y, face.z))).toBeLessThan(2.26);
      // The face's bearing from the view direction, flat: left of centre by the asked amount.
      const look = new Vector3().subVectors(out.look, out.pos).setY(0).normalize();
      const toFace = new Vector3(face.x - out.pos.x, 0, face.z - out.pos.z).normalize();
      const angle = Math.atan2(look.x * toFace.z - look.z * toFace.x, look.x * toFace.x + look.z * toFace.z);
      expect(Math.abs(angle)).toBeCloseTo(Math.atan(Math.abs(ndc) * Math.tan(hfov / 2)), 5);
      // Screen left: the face lies to the left of the view direction (positive turn about +y).
      expect(look.z * toFace.x - look.x * toFace.z).toBeGreaterThan(0);
    }
  });
});
