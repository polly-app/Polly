import { describe, expect, it } from "vitest";
import { blocks } from "../../hub/chat/chatModel";
import { scheduleMessage } from "../scheduleHeader";

describe("a schedule's message in the chat", () => {
  it("is told apart from what the user typed", () => {
    expect(scheduleMessage("Schedule: Morning inbox · Every weekday at 8:00\nTriage my inbox.")).toEqual({
      schedule: { name: "Morning inbox", when: "Every weekday at 8:00" },
      text: "Triage my inbox.",
    });
    expect(scheduleMessage("Schedule: what does this word mean?")).toBeNull();
    expect(scheduleMessage("Hello")).toBeNull();
  });

  it("shows as a schedule block in the conversation", () => {
    const msg = (id: string, role: "user" | "agent", text: string) => ({ kind: "message" as const, ts: 1, message: { id, role, text, streaming: false, ts: 1 } });
    const list = blocks([msg("m1", "user", "Schedule: Bills · Every Monday at 9:00\nCheck the mail for bills."), msg("m2", "agent", "Two bills are due."), msg("m3", "user", "Thanks")]);
    expect(list[0]).toMatchObject({ kind: "user", text: "Check the mail for bills.", schedule: { name: "Bills", when: "Every Monday at 9:00" } });
    expect(list[2]).toEqual({ kind: "user", id: "m3", text: "Thanks", ts: 1 });
  });
});
