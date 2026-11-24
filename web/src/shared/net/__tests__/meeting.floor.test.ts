// The agent floor's messages and rules (spec meeting-agent-voice): guards for the claim, release,
// heard line and the floor broadcast, the voice flag on lines and on the agent's face, who may
// take the floor, and when it is let go.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type AgentFloor, FLOOR_MAX_MS, floorNow, floorVerdict, parseMeetingClientMessage, parseMeetingServerMessage, spokenTo } from "../index";

const J = JSON.stringify;
const view = (over: Partial<Parameters<typeof floorVerdict>[0]> = {}) => ({
  present: [{ id: "ada" }, { id: "bo" }, { id: "cy" }],
  agent: { voice: true },
  askPolicy: "everyone" as const,
  hostId: "ada",
  ...over,
});

describe("agent floor messages", () => {
  it("reads the claim, the release and the host's heard line", () => {
    expect(parseMeetingClientMessage(J({ t: "agent-floor-claim", extra: 1 }))).toEqual({ t: "agent-floor-claim" });
    expect(parseMeetingClientMessage(J({ t: "agent-floor-release" }))).toEqual({ t: "agent-floor-release" });
    expect(parseMeetingClientMessage(J({ t: "agent-heard", from: "bo", text: "  What did we‮ decide?  " }))).toEqual({ t: "agent-heard", from: "bo", text: "What did we decide?" });
    expect(parseMeetingClientMessage(J({ t: "agent-heard", from: "no spaces", text: "x" }))).toBeNull();
    expect(parseMeetingClientMessage(J({ t: "agent-heard", from: "bo", text: "   " }))).toBeNull();
    expect(parseMeetingClientMessage(J({ t: "agent-heard", from: "bo", text: "x".repeat(3000) }))).toBeNull();
  });

  it("keeps the voice flag on the agent's spoken answer and on its face", () => {
    expect(parseMeetingClientMessage(J({ t: "agent-say", text: "On screen 2.", askId: "", voice: true }))).toEqual({ t: "agent-say", text: "On screen 2.", askId: "", voice: true });
    expect(parseMeetingClientMessage(J({ t: "agent-say", text: "Typed.", askId: "", voice: "yes" }))).toEqual({ t: "agent-say", text: "Typed.", askId: "" });
    expect(parseMeetingClientMessage(J({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice: true } }))).toEqual({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice: true } });
    expect(parseMeetingClientMessage(J({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02" } }))).toEqual({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02", voice: false } });
  });

  it("reads the floor broadcast and spoken chat lines from the server", () => {
    expect(parseMeetingServerMessage(J({ t: "agent-floor", holder: "bo" }))).toEqual({ t: "agent-floor", holder: "bo" });
    expect(parseMeetingServerMessage(J({ t: "agent-floor", holder: null }))).toEqual({ t: "agent-floor", holder: null });
    expect(parseMeetingServerMessage(J({ t: "agent-floor", holder: 4 }))).toBeNull();
    const line = { id: "l1", from: "bo", name: "Bo", text: "Pricing?", at: 1, kind: "ask", askId: "l1", voice: true };
    expect(parseMeetingServerMessage(J({ t: "meeting-chat-line", line }))).toEqual({ t: "meeting-chat-line", line });
    // A plain chat line is never "spoken".
    const say = parseMeetingServerMessage(J({ t: "meeting-chat-line", line: { ...line, kind: "say" } }));
    expect(say && say.t === "meeting-chat-line" && say.line.voice).toBeUndefined();
  });
});

describe("agent floor rules", () => {
  it("gives the floor to someone present when the agent can talk and nobody else holds it", () => {
    expect(floorVerdict(view(), null, "bo")).toEqual({ ok: true });
    expect(floorVerdict(view(), { holder: "bo", since: 0 }, "bo")).toEqual({ ok: true });
    expect(floorVerdict(view(), { holder: "bo", since: 0 }, "cy")).toEqual({ ok: false, why: "busy", holder: "bo" });
    expect(floorVerdict(view(), null, "di")).toMatchObject({ ok: false, why: "absent" });
    expect(floorVerdict(view({ agent: null }), null, "bo")).toMatchObject({ ok: false, why: "no-agent" });
    expect(floorVerdict(view({ agent: { voice: false } }), null, "bo")).toMatchObject({ ok: false, why: "no-voice" });
    expect(floorVerdict(view({ askPolicy: "host" }), null, "bo")).toMatchObject({ ok: false, why: "policy" });
    expect(floorVerdict(view({ askPolicy: "host" }), null, "ada")).toEqual({ ok: true });
  });

  it("lets go when the holder is gone, the agent is gone, or the hold runs out", () => {
    const f: AgentFloor = { holder: "bo", since: 1000 };
    expect(floorNow(view(), f, 1000 + FLOOR_MAX_MS - 1)).toBe(f);
    expect(floorNow(view(), f, 1000 + FLOOR_MAX_MS)).toBeNull();
    expect(floorNow(view({ present: [{ id: "ada" }] }), f, 1001)).toBeNull();
    expect(floorNow(view({ agent: null }), f, 1001)).toBeNull();
    expect(floorNow(view({ agent: { voice: false } }), f, 1001)).toBeNull();
    expect(floorNow(null, f, 1001)).toBeNull();
    expect(floorNow(view(), null, 1001)).toBeNull();
  });

  it("never holds a floor that was refused, whoever asks in whatever order", () => {
    const ids = ["ada", "bo", "cy", "di"];
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom(...ids), fc.boolean()), { maxLength: 30 }), (steps) => {
        let floor: AgentFloor | null = null;
        let t = 0;
        for (const [who, claim] of steps) {
          t += 100;
          if (claim) {
            const v = floorVerdict(view(), floor, who);
            if (v.ok && floor?.holder !== who) floor = { holder: who, since: t };
            if (!v.ok && v.why === "busy" && floor?.holder === who) return false;
          } else if (floor?.holder === who) floor = null;
          floor = floorNow(view(), floor, t);
          if (floor && !["ada", "bo", "cy"].includes(floor.holder)) return false;
        }
        return true;
      }),
    );
  });

  it("names a spoken question by who asked whom", () => {
    expect(spokenTo("Maya", "Ava")).toBe("Maya to Ava");
  });
});
