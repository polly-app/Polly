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
