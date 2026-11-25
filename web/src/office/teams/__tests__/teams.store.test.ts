import { describe, expect, it } from "vitest";
import { createFakeTeams } from "../fake/fakeTeams";
import { insertTag, mentionOf, tagChoices, tagTarget, typingTag, withMentionLinks } from "../mentions";
import { teamChatMessage } from "../teamHeader";
import { createTeamsStore, EMPTY_TEAMS, reduce, teamsByRecent, unread, waitingOnYou } from "../teamsStore";
import { USER } from "../types";
import { post, proposal, team } from "./fixtures";

describe("teams store reducer", () => {
  it("keeps pending proposals and drops answered ones", () => {
    let s = reduce(EMPTY_TEAMS, { type: "team.proposed", proposal: proposal() });
    s = reduce(s, { type: "team.proposal_updated", proposal: proposal({ name: "edited" }) });
    expect(s.proposals.map((p) => p.name)).toEqual(["edited"]);
    expect(reduce(s, { type: "team.proposal_updated", proposal: proposal({ status: "approved" }) }).proposals).toEqual([]);
    expect(reduce(s, { type: "team.proposal_rejected", proposal: proposal({ status: "rejected" }) }).proposals).toEqual([]);
  });

  it("keeps each team's chat in order, once, and forgets it all on dismissal", () => {
    let s = reduce(EMPTY_TEAMS, { type: "team.created", team: team() });
    s = reduce(s, { type: "team.post", post: post("1") });
    s = reduce(s, { type: "team.post", post: post("2", { at: 20 }) });
    s = reduce(s, { type: "team.post", post: post("2", { at: 20 }) });
    s = reduce(s, { type: "agent.updated", agent: { id: "a1", teamId: "team-1", state: "working", currentTask: "x" } });
    s = reduce(s, { type: "agent.updated", agent: { id: "solo", teamId: null, state: "working", currentTask: "" } });
    expect(s.posts["team-1"].map((p) => p.id)).toEqual(["1", "2"]);
    expect(Object.keys(s.agents)).toEqual(["a1"]);
    s = reduce(s, { type: "team.dismissed", team: team() });
    expect(s.teams).toEqual([]);
    expect(s.posts["team-1"]).toBeUndefined();
    expect(s.agents).toEqual({});
  });

  it("counts unread posts from others, and what waits on you", () => {
    const store = createTeamsStore();
    store.load({ proposals: [proposal()], teams: [team({ status: "needs_you" }), team({ id: "team-2", status: "working" })], posts: [post("1"), post("2", { fromId: USER, at: 11 }), post("3", { kind: "system", at: 12 })] }, "fake");
    expect(unread(store.get(), "team-1")).toBe(1);
    expect(waitingOnYou(store.get())).toBe(2);
    store.markRead("team-1");
    expect(unread(store.get(), "team-1")).toBe(0);
  });

  it("lists the team with the newest post first", () => {
    const list = teamsByRecent([team({ id: "old", lastAt: 1 }), team({ id: "new", lastAt: 9 })]);
    expect(list.map((t) => t.id)).toEqual(["new", "old"]);
  });
});

describe("tags", () => {
  const people = team().people;

  it("finds who a tag means, as the backend does", () => {
    expect(tagTarget("theo", people)).toBe("a1");
    expect(tagTarget("Theo's", people)).toBe("a1");
    expect(tagTarget("You", people)).toBe(USER);
    expect(tagTarget("everyone", people)).toBe("everyone");
    expect(tagTarget("chief", people)).toBe("chief");
    expect(tagTarget("Nobody", people)).toBeNull();
  });

  it("turns known tags into chip links and leaves code and addresses alone", () => {
    const text = withMentionLinks("@Theo look, then @You. Not `@Nia` or me@mail.com or @Nobody", people);
    expect(text).toBe("[@Theo](#mention-a1) look, then [@You](#mention-user). Not `@Nia` or me@mail.com or @Nobody");
    expect(mentionOf("#mention-a1")).toBe("a1");
    expect(mentionOf("https://x.y")).toBeNull();
  });

  it("offers teammates while a tag is typed and puts the chosen one in", () => {
    expect(typingTag("hi @th", 6)).toEqual({ start: 3, query: "th" });
    expect(typingTag("mail me@th", 10)).toBeNull();
    expect(tagChoices(people, "t").map((c) => c.name)).toEqual(["Theo"]);
    expect(tagChoices(people, "").map((c) => c.name)).toEqual(["Mira", "Theo", "Nia", "everyone"]);
    expect(insertTag("hi @th more", 3, 6, "Theo")).toEqual({ text: "hi @Theo more", caret: 9 });
  });

  it("reads the team header an agent's own chat keeps", () => {
    expect(teamChatMessage("Team chat · Launch Crew\nMira: @Theo go")).toEqual({ team: "Launch Crew", text: "Mira: @Theo go" });
    expect(teamChatMessage("Hello")).toBeNull();
  });
});

describe("the in-page demo", () => {
  it("has a team chat going and a proposal waiting", async () => {
    const api = createFakeTeams({ setTimer: () => 0 });
    const snap = await api.snapshot();
    expect(snap.teams).toHaveLength(1);
    expect(snap.proposals).toHaveLength(1);
    expect(snap.posts.length).toBeGreaterThan(4);
    expect(snap.posts.some((p) => p.mentions.includes(USER))).toBe(true);
  });

  it("sends a post that tags nobody to the Lead, who answers with a tag", async () => {
    const timers: (() => void)[] = [];
    const api = createFakeTeams({ setTimer: (fn) => timers.push(fn) });
    const store = createTeamsStore();
    api.subscribe((e) => store.apply(e));
    store.load(await api.snapshot(), "fake");
    const t = store.get().teams[0];
    await api.post(t.id, "How is it going?");
    expect(store.get().agents[t.leadId]?.state).toBe("working");
    timers.shift()!();
    const last = store.get().posts[t.id].at(-1)!;
    expect(last.fromId).toBe(t.leadId);
    expect(last.mentions.length).toBe(1);
  });

  it("makes a team from the proposal and briefs its Lead", async () => {
    const api = createFakeTeams({ setTimer: () => 0 });
    const store = createTeamsStore();
    api.subscribe((e) => store.apply(e));
    store.load(await api.snapshot(), "fake");
    const made = await api.approve(store.get().proposals[0].id);
    expect(store.get().proposals).toEqual([]);
    expect(store.get().posts[made.id].map((p) => p.fromId)).toEqual(["polly", "chief"]);
    expect(made.routine?.who).toEqual([made.people.find((p) => p.name === "Ravi")!.id]);
  });
});
