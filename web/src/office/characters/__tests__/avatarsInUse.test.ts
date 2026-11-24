import { describe, expect, it } from "vitest";
import { assignAgentAvatars, avatarsInUse } from "../appearance";

describe("avatarsInUse", () => {
  it("lists the user's avatar, each agent's and the receptionist's, once each", () => {
    const ids = ["agent-ava", "agent-ben", "agent-cleo"];
    const list = avatarsInUse("Business_Male_02", ids, 0);
    const agents = assignAgentAvatars(ids, "Business_Male_02", 0);
    const reception = assignAgentAvatars([...ids, "reception"], "Business_Male_02", 0).get("reception")!;
    expect(list[0]).toBe("Business_Male_02");
    expect(new Set(list)).toEqual(new Set(["Business_Male_02", ...agents.values(), reception]));
    expect(list).toHaveLength(new Set(list).size);
  });
});

describe("characters match names", () => {
  it("gives women's names women's characters and men's names men's", async () => {
    const { avatarById } = await import("../catalog");
    const { nameGender } = await import("../nameGender");
    const people = ["Nova", "Mira", "Kai", "Iris", "Theo", "Juno", "Rhea", "Sam", "Elio", "Priya", "Jonas"].map((name, i) => ({ id: `agent-${i}`, name }));
    for (const salt of [0, 1, 2]) {
      const picked = assignAgentAvatars(people, "Business_Male_02", salt);
      for (const p of people) expect(avatarById(picked.get(p.id)!).gender).toBe(nameGender(p.name));
    }
    expect([nameGender("Nova"), nameGender("Kai"), nameGender("Isabella"), nameGender("Gregor")]).toEqual(["f", "m", "f", "m"]);
  });
});
