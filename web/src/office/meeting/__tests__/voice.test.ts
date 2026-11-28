// The meeting agent's voice on the page (spec meeting-agent-voice), pure parts: the agent's tag
// states, the hold-T hint, the host's words, the mic while holding the floor, T seated in a
// meeting, hearing the agent's track from its seat, and the agent's colour being its own.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MEETING_HALL_ROOM, type Place, type Space, type VoiceRoom, agentVoiceHearing } from "../../voice/hearing";
import { agentHoldsMic, agentMuteStep, agentVoiceMutes, micLive, toggleMute } from "../../voice/mix";
import { hubKey, type HubKeyInput } from "../../hub/hubKeys";
import { AGENT_COLOUR, agentTagState, CONNECTING, FLOOR_WARN_MS, holdable, hostAgentWords, SPEAKING, THINKING, UNREACHABLE, voiceHint, voiceHintWords } from "../agentRules";
import { PERSON_COLOURS, personColour } from "../personColour";
import { FLOOR_MAX_MS } from "../../../shared/net";

const names: Record<string, string> = { maya: "Maya", theo: "Theo", priya: "Priya" };
const nameOf = (id: string) => names[id] ?? "Someone";
const view = (over: Record<string, unknown> = {}) => ({ agent: { name: "Ava", look: "x", words: "", voice: true }, askPolicy: "everyone" as const, hostId: "maya", ...over });
const hint = (over: Partial<Parameters<typeof voiceHint>[0]> = {}) => voiceHint({ view: view(), me: "theo", seated: true, floor: null, heldSince: null, now: 0, nameOf, ...over });

describe("the agent's tag", () => {
  it("says who it listens to, lights while speaking, and keeps the session's words otherwise", () => {
    expect(agentTagState("Putting up a timeline", "Theo")).toEqual({ text: "Listening to Theo", state: "listening" });
    expect(agentTagState(SPEAKING, null)).toEqual({ text: "Speaking", state: "speaking" });
    expect(agentTagState(THINKING, null)).toEqual({ text: "Thinking", state: "thinking" });
    expect(agentTagState("Putting up a timeline", null)).toEqual({ text: "Putting up a timeline", state: "busy" });
    expect(agentTagState("", null)).toEqual({ text: "Ready", state: "rest" });
  });

  it("sends speaking first, then the session's own words while it works, else Thinking", () => {
    const idle = { words: "Ready", busy: false };
    const working = { words: "Putting up a timeline", busy: true };
    expect(hostAgentWords("speaking", working)).toBe(SPEAKING);
    expect(hostAgentWords("thinking", working)).toBe("Putting up a timeline");
    expect(hostAgentWords("thinking", idle)).toBe(THINKING);
    expect(hostAgentWords("listening", idle)).toBe("Ready");
    expect(hostAgentWords("off", working)).toBe("Putting up a timeline");
  });
});

describe("the hold-T hint", () => {
  it("shows only while seated with an agent in", () => {
    expect(hint({ seated: false })).toBeNull();
    expect(hint({ view: view({ agent: null }) })).toBeNull();
    expect(hint({ me: null })).toBeNull();
  });

  it("tells me what holding T does now", () => {
    expect(voiceHintWords(hint()!)).toEqual({ lead: "Hold to ask Ava", rest: "Let go when you're done" });
    expect(voiceHintWords(hint({ floor: "priya" })!)).toEqual({ lead: "Priya is talking to Ava", rest: "" });
    expect(voiceHintWords(hint({ floor: "theo", heldSince: 0, now: 1000 })!)).toEqual({ lead: "Ava is listening", rest: "Let go when you're done" });
    expect(voiceHintWords(hint({ view: view({ agent: { name: "Ava", look: "x", words: SPEAKING, voice: true } }) })!)).toEqual({ lead: "Ava is speaking", rest: "Hold to cut in" });
    expect(voiceHintWords(hint({ view: view({ agent: { name: "Ava", look: "x", words: "Putting up a timeline", voice: true } }) })!).lead).toBe("Ava: Putting up a timeline");
    expect(voiceHintWords(hint({ view: view({ agent: { name: "Ava", look: "x", words: "", voice: false } }) })!)).toEqual({ lead: "Agent voice needs a Gemini key in the host's Settings", rest: "Type @Ava in the chat" });
    expect(voiceHintWords(hint({ view: view({ askPolicy: "host" }) })!)).toEqual({ lead: "Only Maya can ask Ava in this meeting", rest: "" });
    // The host may always ask.
    expect(hint({ me: "maya", view: view({ askPolicy: "host" }) })!.kind).toBe("ready");
  });

  it("counts down the last seconds of a hold", () => {
    const at = (ms: number) => hint({ floor: "theo", heldSince: 0, now: ms });
    expect(at(FLOOR_MAX_MS - FLOOR_WARN_MS - 1)).toMatchObject({ kind: "holding", secondsLeft: null });
    expect(at(FLOOR_MAX_MS - 9_200)).toMatchObject({ secondsLeft: 10 });
    expect(at(FLOOR_MAX_MS + 500)).toMatchObject({ secondsLeft: 0 });
  });

  it("draws the key only when the key does something", () => {
    for (const h of [hint(), hint({ floor: "theo", heldSince: 0 })]) expect(holdable(h!)).toBe(true);
    for (const h of [hint({ floor: "priya" }), hint({ view: view({ askPolicy: "host" }) }), hint({ view: view({ agent: { name: "Ava", look: "x", words: "", voice: false } }) })]) expect(holdable(h!)).toBe(false);
  });
});

describe("the mic while holding the floor", () => {
  it("is live while held whatever the mute says, and goes back to my choice after", () => {
    expect(micLive({ muted: true, saved: null }, true)).toBe(true);
    expect(micLive({ muted: true, saved: null }, false)).toBe(false);
    expect(micLive({ muted: false, saved: null }, false)).toBe(true);
    // A mute toggle during the hold changes what it goes back to, not the hold.
    const toggled = toggleMute({ muted: true, saved: null });
    expect(micLive(toggled, true)).toBe(true);
    expect(micLive(toggled, false)).toBe(true);
  });

  it("is not muted by the Chief's voice while seated in a meeting", () => {
    expect(agentVoiceMutes("listening", false)).toBe(agentHoldsMic("listening"));
    expect(agentVoiceMutes("listening", true)).toBe(false);
    const s = agentMuteStep({ muted: false, saved: null }, agentVoiceMutes("speaking", true));
    expect(s).toEqual({ muted: false, saved: null });
  });
});

describe("T seated in a meeting", () => {
  const key = (over: Partial<HubKeyInput>): ReturnType<typeof hubKey> => hubKey({ code: "KeyT", modified: false, alt: false, editable: false, open: false, tab: "people", chatOpen: false, nearDesk: false, ...over });
  it("never fires the talk toggle there, and keeps its job everywhere else", () => {
    expect(key({ inMeetingSeat: true })).toEqual({ handled: false, action: null });
    expect(key({ inMeetingSeat: true, open: true })).toEqual({ handled: false, action: null });
    expect(key({})).toEqual({ handled: true, action: { kind: "talk" } });
    expect(key({ inMeetingSeat: false, open: true })).toEqual({ handled: true, action: { kind: "talk" } });
    // Other keys are untouched while seated.
    expect(key({ inMeetingSeat: true, code: "Tab" })).toEqual({ handled: true, action: { kind: "open" } });
  });
});

describe("hearing the agent's track", () => {
  const floor28: Space = { k: "building", id: "hq", level: 28 };
  const hall = (members?: string[]): VoiceRoom => ({ id: "meeting-hall", ...MEETING_HALL_ROOM, toLocal: (x, z) => [x, z], ...(members ? { members: new Set(members) } : {}) });
  const at = (x: number, z: number, sp: Space = floor28): Place => ({ p: [x, 0, z], sp });
  const seat = at(0, 9);

  it("comes from the agent's seat at full volume for everyone present in the hall", () => {
    expect(agentVoiceHearing({ ...at(4, 14), id: "theo" }, seat, [hall(["maya", "theo"])], false)).toEqual({ subscribe: true, gain: 1 });
    expect(agentVoiceHearing({ ...at(-5, 3), id: "maya" }, seat, [hall()], true)).toEqual({ subscribe: true, gain: 1 });
  });

  it("stays in the hall: not outside it, not for someone not invited, not on another floor", () => {
    expect(agentVoiceHearing({ ...at(0, -2), id: "theo" }, seat, [hall(["theo"])], false)).toEqual({ subscribe: false, gain: 0 });
    expect(agentVoiceHearing({ ...at(1, 8), id: "di" }, seat, [hall(["theo"])], false)).toEqual({ subscribe: false, gain: 0 });
    expect(agentVoiceHearing({ ...at(1, 8, { k: "building", id: "hq", level: 27 }), id: "theo" }, seat, [hall(["theo"])], true)).toEqual({ subscribe: false, gain: 0 });
  });

  it("is heard by a member anywhere in the hall, by nobody outside it", () => {
    const r = MEETING_HALL_ROOM.rect;
    fc.assert(
      fc.property(fc.double({ min: r.x0 - 4, max: r.x1 + 4, noNaN: true }), fc.double({ min: r.z0 - 4, max: r.z1 + 4, noNaN: true }), (x, z) => {
        const inside = x > r.x0 + 0.25 && x < r.x1 - 0.25 && z > r.z0 + 0.25 && z < r.z1 - 0.25;
        const outside = x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1;
        const h = agentVoiceHearing({ ...at(x, z), id: "theo" }, seat, [hall(["theo"])], false);
        if (inside) return h.subscribe && h.gain === 1;
        if (outside) return !h.subscribe && h.gain === 0;
        return true;
      }),
    );
  });
});

describe("the agent's colour", () => {
  it("belongs to the agent alone", () => {
    expect(PERSON_COLOURS).not.toContain(AGENT_COLOUR);
    fc.assert(fc.property(fc.string({ minLength: 1, maxLength: 24 }), (id) => personColour(id) !== AGENT_COLOUR));
  });
});

describe("the agent's voice while it opens, and when it can't", () => {
  it("tells the holder it is connecting, and everyone when it could not connect", () => {
    const connecting = hint({ floor: "theo", view: view({ agent: { name: "Ava", look: "x", words: CONNECTING, voice: true } }) });
    expect(connecting).toEqual({ kind: "connecting", agent: "Ava" });
    expect(voiceHintWords(connecting!).lead).toBe("Connecting to Ava…");
    expect(holdable(connecting!)).toBe(true);
    const failed = hint({ view: view({ agent: { name: "Ava", look: "x", words: UNREACHABLE, voice: true } }) });
    expect(failed).toEqual({ kind: "failed", agent: "Ava" });
    expect(voiceHintWords(failed!).lead).toBe("Couldn't reach Ava's voice");
    expect(holdable(failed!)).toBe(true);
  });
  it("sends Connecting only while someone holds the floor, and Couldn't connect after the retries", () => {
    const quiet = { words: "", busy: false };
    expect(hostAgentWords("connecting", quiet, true)).toBe(CONNECTING);
    expect(hostAgentWords("connecting", quiet, false)).toBe("");
    expect(hostAgentWords("failed", quiet)).toBe(UNREACHABLE);
    expect(hostAgentWords("speaking", quiet, true)).toBe(SPEAKING);
  });
});
