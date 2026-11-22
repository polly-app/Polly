import { describe, expect, it } from "vitest";
import type { HarnessSetup, HarnessStatus } from "../../agents/types";
import { accountName, choiceName, setupLine } from "../harnessText";

const claude: HarnessStatus = {
  id: "claude-code",
  name: "Claude Code",
  installed: true,
  path: "/usr/local/bin/claude",
  command: [],
  docs: "",
  account: "Claude plan: Pro, Max, Team or Enterprise",
  signIn: "claude auth login",
  providers: [{ id: "anthropic", name: "Anthropic", keysUrl: "", prefix: "sk-ant-" }],
};
const setup = (over: Partial<HarnessSetup> = {}): HarnessSetup => ({
  harness: "claude-code",
  installed: true,
  auth: "account",
  provider: "anthropic",
  keys: {},
  model: "auto",
  effort: "auto",
  models: [{ value: "sonnet", name: "Sonnet", description: "", group: "" }],
  efforts: [{ value: "high", name: "High", description: "", group: "" }],
  setupDone: true,
  ready: true,
  problem: "",
  ...over,
});

describe("the office's harness in words", () => {
  it("names the account without its plans", () => {
    expect(accountName(claude)).toBe("Claude plan");
    expect(accountName(null)).toBe("Its own account");
  });

  it("says the sign-in, model and effort in one line", () => {
    expect(setupLine(setup(), claude)).toBe("Claude plan · Auto model · Auto effort");
    expect(setupLine(setup({ auth: "key", model: "sonnet", effort: "high" }), claude)).toBe("Anthropic key · Sonnet · High effort");
    // A model typed by name, and a harness with no effort levels.
    expect(setupLine(setup({ model: "claude-opus-5-5", efforts: [] }), claude)).toBe("Claude plan · claude-opus-5-5");
  });

  it("names a choice, Auto included", () => {
    expect(choiceName(null, "auto")).toBe("Auto");
    expect(choiceName([{ value: "x", name: "X one", description: "", group: "" }], "x")).toBe("X one");
  });
});
