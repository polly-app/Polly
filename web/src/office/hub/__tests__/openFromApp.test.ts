import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let hubUi: typeof import("../hubUi").hubUi;
let openFromApp: typeof import("../openFromApp").openFromApp;

beforeAll(async () => {
  vi.stubGlobal("window", {});
  ({ hubUi } = await import("../hubUi"));
  ({ openFromApp } = await import("../openFromApp"));
});

const isChief = (id: string) => id === "chief-1";

describe("a chat the Mac app asks to open", () => {
  beforeEach(() => hubUi.close());

  it("opens an agent's chat, the Chief's tab, or a team's chat", () => {
    expect(openFromApp({ type: "office.openChat", agentId: "agent-rhea" }, isChief)).toBe(true);
    expect(hubUi.get()).toMatchObject({ open: true, tab: "people", chatAgentId: "agent-rhea" });
    openFromApp({ type: "office.openChat", agentId: "chief-1" }, isChief);
    expect(hubUi.get()).toMatchObject({ open: true, tab: "chief", chatAgentId: null });
    openFromApp({ type: "office.openChat", teamId: "team-1" }, isChief);
    expect(hubUi.get()).toMatchObject({ open: true, chatTeamId: "team-1" });
    openFromApp({ type: "office.openChat", chief: true }, isChief);
    expect(hubUi.get()).toMatchObject({ tab: "chief" });
  });

  it("ignores other messages and ids that are not ids", () => {
    expect(openFromApp({ type: "share.open", agentId: "a" }, isChief)).toBe(false);
    expect(openFromApp({ type: "office.openChat", agentId: "../x" }, isChief)).toBe(false);
    expect(hubUi.get().open).toBe(false);
  });
});
