// Phone calls in the page: numbers and times in words, the status line, and a call ask as Needs
// you reads it.

import { describe, expect, it } from "vitest";
import { readApproval } from "../../hub/engineShapes";
import { clock, sayNumber, statusLine } from "../look";
import { isCallAskId } from "../types";

describe("phone calls in words", () => {
  it("groups numbers the way people read them", () => {
    expect(sayNumber("+919876543210")).toBe("+91 98765 43210");
    expect(sayNumber("+14155550100")).toBe("+1 (415) 555-0100");
    expect(sayNumber("+4915112345678")).toBe("+4915112345678");
  });

  it("says a call's length", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(134.6)).toBe("2:14");
  });

  it("says where a call is", () => {
    const base = { result: null, error: "", endedBy: "" };
    expect(statusLine({ ...base, status: "waiting" })).toEqual({ word: "Waiting for you", tone: "warn" });
    expect(statusLine({ ...base, status: "live" }).tone).toBe("live");
    expect(statusLine({ ...base, status: "failed" }).word).toBe("Did not go through");
    const done = { outcome: "done" as const, summary: "", agreed: "", reference: "", followUp: "", answers: "" };
    expect(statusLine({ ...base, status: "done", result: done })).toEqual({ word: "Done", tone: "good" });
    expect(statusLine({ ...base, status: "done", result: { ...done, outcome: "partly" } }).word).toBe("Partly done");
    expect(statusLine({ ...base, status: "done", result: done, endedBy: "takeover" }).word).toBe("You took over");
  });
});

describe("a call waiting in Needs you", () => {
  it("keeps the call's card", () => {
    const a = readApproval({
      id: "callask-1a2b",
      agentId: "agent-1",
      kind: "approval",
      title: "Call Paradise",
      detail: "Book a table for 4",
      options: [
        { id: "allow", label: "Call now", kind: "allow_once" },
        { id: "deny", label: "Cancel", kind: "reject_once" },
      ],
      card: { type: "call", title: "Call Paradise", note: "Book a table for 4", callId: "call-1", status: "waiting" },
      ts: 5,
    });
    expect(isCallAskId(a.id)).toBe(true);
    expect(a.card).toMatchObject({ type: "call", callId: "call-1" });
    expect(a.options.map((o) => o.kind)).toEqual(["allow", "deny"]);
  });

  it("drops a card that is not a call", () => {
    const a = readApproval({ id: "x", agentId: "a", title: "t", card: { type: "call" } });
    expect(a.card).toBeUndefined();
  });
});
