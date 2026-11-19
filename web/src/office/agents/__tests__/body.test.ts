import { describe, expect, it } from "vitest";
import { AgentBrain, createClaims } from "../../interior/agentBehavior";
import { assignDesks, EMPTY_DESK_STATE } from "../../interior/assignment";
import { layoutFloor } from "../../interior/layout";
import type { AgentSpec } from "../../interior/roster";
import { mulberry32 } from "../../world/noise";
import { DESK_TOP_Y, tabletPlace } from "../deskTabletPlace";
import { deskIdOf, specOf } from "../rosterSpec";
import { bodyFor, STATE_BODY } from "../stateBody";
import { createTabletFocus, ZOOM_MS } from "../tabletFocus";
import type { AgentRecord, AgentState } from "../types";

const record = (over: Partial<AgentRecord> = {}): AgentRecord => ({
  id: "agent-1",
  name: "Pat",
  appearance: "Business_Female_01",
  harness: "claude-code",
  instructions: "",
  role: "member",
  teamId: null,
  desk: { level: 1, index: 0 },
  state: "idle",
  currentTask: "",
  ...over,
});

const run = (brain: AgentBrain, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) brain.update(0.05);
};

describe("state to body", () => {
  it("has a body for every state, using only clips that exist", () => {
    const states: AgentState[] = ["idle", "working", "needs_you", "stuck", "offline"];
    for (const s of states) {
      expect(STATE_BODY[s]).toBeDefined();
      expect([null, "idle", "talk", "wave", "phone"]).toContain(STATE_BODY[s].stance);
    }
    // Nobody roams: an idle agent stays at its desk too.
    for (const s of Object.values(STATE_BODY)) expect(s.atDesk).toBe(true);
    expect(STATE_BODY.working).toMatchObject({ atDesk: true, stance: null });
    expect(STATE_BODY.needs_you.stance).toBe("wave");
  });

  it("falls back to the demo roster's busy and idle", () => {
    expect(bodyFor({ status: "busy" })).toBe(STATE_BODY.working);
    expect(bodyFor({ status: "idle" })).toBe(STATE_BODY.idle);
    expect(bodyFor({ status: "idle", state: "stuck" })).toBe(STATE_BODY.stuck);
  });
});

describe("AgentBrain.setStance", () => {
  const layout = layoutFloor(1000, 1);
  const desk = layout.desks[0];
  const make = (busy: boolean, stance: "wave" | null = null) => new AgentBrain("a", { layout, ...createClaims() }, desk, busy, mulberry32(7), stance);

  it("stands a working agent up beside its desk, waving, and seats it again after", () => {
    const brain = make(true);
    expect(brain.clip).toBe("sit");
    brain.setStance("wave");
    run(brain, 6);
    expect(brain.clip).toBe("wave");
    expect(brain.pose.y).toBe(0);
    expect(Math.hypot(brain.pose.x - desk.approach[0], brain.pose.z - desk.approach[1])).toBeLessThan(0.01);
    // It holds the stance for as long as it is set.
    run(brain, 120);
    expect(brain.clip).toBe("wave");
    brain.setStance(null);
    run(brain, 8);
    expect(brain.clip).toBe("sit");
    expect(Math.hypot(brain.pose.x - desk.seat[0], brain.pose.z - desk.seat[1])).toBeLessThan(0.01);
  });

  it("starts in the stance when created with one, and swaps the clip in place", () => {
    const brain = make(true, "wave");
    expect(brain.clip).toBe("wave");
    brain.setStance("phone");
    expect(brain.clip).toBe("phone");
  });

  it("brings a wandering agent back to its desk", () => {
    const brain = make(false);
    brain.setStance("wave");
    run(brain, 90);
    expect(brain.clip).toBe("wave");
  });
});

describe("desks of real agents", () => {
  const layoutOf = (level: number) => layoutFloor(1000, level);

  it("maps a contract desk to the Desk_Id", () => {
    expect(deskIdOf({ level: 3, index: 0 })).toBe("L3-D01");
    expect(deskIdOf({ level: 12, index: 10 })).toBe("L12-D11");
  });

  it("seats an agent at the desk its record names, even over an earlier assignment", () => {
    const spec = specOf(record({ desk: { level: 2, index: 3 } }));
    const next = assignDesks({ assignment: { "agent-1": "L1-D01" }, newFloors: [] }, [spec], layoutOf, 0);
    expect(next.assignment["agent-1"]).toBe("L2-D04");
  });

  it("falls back to normal placement when the named desk does not exist or is taken", () => {
    const far = specOf(record({ id: "a", desk: { level: 1, index: 900 } }));
    expect(assignDesks(EMPTY_DESK_STATE, [far], layoutOf, 0).assignment.a).toBe("L1-D01");
    const one = specOf(record({ id: "a" }));
    const two = specOf(record({ id: "b" }));
    const both = assignDesks(EMPTY_DESK_STATE, [one, two], layoutOf, 0).assignment;
    expect(both.a).toBe("L1-D01");
    expect(both.b).toBeDefined();
    expect(both.b).not.toBe("L1-D01");
  });

  it("leaves the demo roster's placement as it was", () => {
    const demo: AgentSpec[] = [{ id: "x", name: "X", department: "support", harness: "kiro", status: "idle" }];
    expect(assignDesks(EMPTY_DESK_STATE, demo, layoutOf, 0).assignment.x).toBe("L1-D01");
  });
});

describe("desk tablet", () => {
  it("stands on the desk, within its top, facing back at the sitter", () => {
    for (const desk of layoutFloor(1000, 1).desks) {
      const p = tabletPlace(desk);
      const dx = p.x - desk.x;
      const dz = p.z - desk.z;
      // Along the desk (1.6 m long) and across it (0.8 m deep), in the sitter's frame.
      const fx = Math.sin(desk.facing);
      const fz = Math.cos(desk.facing);
      expect(Math.abs(dx * fx + dz * fz)).toBeLessThan(0.3);
      expect(Math.abs(dx * -fz + dz * fx)).toBeLessThan(0.7);
      // The screen (model +z) points back toward the sitter's side of the desk.
      expect(Math.sin(p.yaw) * fx + Math.cos(p.yaw) * fz).toBeLessThan(-0.8);
    }
    expect(DESK_TOP_Y).toBeGreaterThan(0.7);
  });
});

describe("tablet focus", () => {
  const make = (reduced: boolean) => {
    let now = 0;
    return { focus: createTabletFocus({ now: () => now, reducedMotion: () => reduced }), tick: (ms: number) => (now += ms) };
  };

  it("zooms in from a tablet, then opens, then zooms back on close", async () => {
    const { focus } = make(false);
    focus.open("a", { fromTablet: true });
    expect(focus.get()).toMatchObject({ agentId: "a", phase: "in", zoom: true });
    await new Promise((r) => setTimeout(r, ZOOM_MS + 40));
    expect(focus.get().phase).toBe("open");
    focus.close();
    expect(focus.get().phase).toBe("out");
    await new Promise((r) => setTimeout(r, ZOOM_MS + 40));
    expect(focus.get()).toMatchObject({ agentId: null, phase: "closed" });
  });

  it("does not move the camera with reduced motion or from a list", () => {
    const reduced = make(true).focus;
    reduced.open("a", { fromTablet: true });
    expect(reduced.get()).toMatchObject({ phase: "open", zoom: false });
    reduced.close();
    expect(reduced.get().phase).toBe("closed");
    const list = make(false).focus;
    list.open("a");
    expect(list.get()).toMatchObject({ phase: "open", zoom: false });
  });
});
