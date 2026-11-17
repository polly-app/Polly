import { describe, expect, it } from "vitest";
import { type NeedLike, nextAfter, orderedNeeds } from "../nextNeed";

const ask = (id: string, agentId: string, createdAt: number): NeedLike => ({ id, agentId, createdAt });

describe("who needs the user next", () => {
  it("orders by age, oldest first, whatever order the asks come in", () => {
    const stops = orderedNeeds([ask("c", "cleo", 30), ask("a", "ava", 10), ask("b", "ben", 20)]);
    expect(stops.map((s) => s.agentId)).toEqual(["ava", "ben", "cleo"]);
    expect(stops[0]).toEqual({ agentId: "ava", approvalId: "a", createdAt: 10 });
  });

  it("lists each agent once, at its oldest ask", () => {
    const stops = orderedNeeds([ask("a2", "ava", 40), ask("b", "ben", 20), ask("a1", "ava", 10)]);
    expect(stops).toEqual([
      { agentId: "ava", approvalId: "a1", createdAt: 10 },
      { agentId: "ben", approvalId: "b", createdAt: 20 },
    ]);
  });

  it("keeps a fixed order for asks made at the same moment", () => {
    const one = orderedNeeds([ask("y", "ben", 5), ask("x", "ava", 5)]);
    const two = orderedNeeds([ask("x", "ava", 5), ask("y", "ben", 5)]);
    expect(one).toEqual(two);
    expect(one.map((s) => s.approvalId)).toEqual(["x", "y"]);
  });

  it("starts at the oldest, walks forward, and wraps after the last", () => {
    const stops = orderedNeeds([ask("a", "ava", 10), ask("b", "ben", 20), ask("c", "cleo", 30)]);
    const first = nextAfter(null, stops)!;
    const second = nextAfter(first, stops)!;
    const third = nextAfter(second, stops)!;
    const again = nextAfter(third, stops)!;
    expect([first, second, third, again].map((s) => s.agentId)).toEqual(["ava", "ben", "cleo", "ava"]);
  });

  it("stays on the only one when a single agent needs the user", () => {
    const stops = orderedNeeds([ask("a", "ava", 10)]);
    expect(nextAfter(stops[0], stops)).toEqual(stops[0]);
  });

  it("says nothing needs the user when the list is empty", () => {
    expect(orderedNeeds([])).toEqual([]);
    expect(nextAfter(null, [])).toBeNull();
    expect(nextAfter({ agentId: "ava", approvalId: "a", createdAt: 1 }, [])).toBeNull();
  });

  it("goes on from where it was when the last stop has been answered", () => {
    const all = orderedNeeds([ask("a", "ava", 10), ask("b", "ben", 20), ask("c", "cleo", 30)]);
    const ben = all[1];
    // Ben was answered while the user stood there.
    const left = orderedNeeds([ask("a", "ava", 10), ask("c", "cleo", 30)]);
    expect(nextAfter(ben, left)!.agentId).toBe("cleo");
    // The last one was answered: back to the first.
    expect(nextAfter(all[2], orderedNeeds([ask("a", "ava", 10), ask("b", "ben", 20)]))!.agentId).toBe("ava");
  });

  it("moves to the agent's next ask only after the other agents", () => {
    // Ava's first ask is answered; her second is now her oldest and is newer than Ben's.
    const stops = orderedNeeds([ask("a2", "ava", 40), ask("b", "ben", 20)]);
    expect(stops.map((s) => s.agentId)).toEqual(["ben", "ava"]);
    expect(nextAfter({ agentId: "ava", approvalId: "a1", createdAt: 10 }, stops)!.agentId).toBe("ben");
  });
});
