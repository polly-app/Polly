import { describe, expect, it } from "vitest";
import { describe as say, fromPreset, nextAfter, presetOf, problem, timing, slotsOn, tidy, when } from "../timing";

const at = (y: number, mo: number, d: number, h = 0, m = 0) => new Date(y, mo - 1, d, h, m).getTime();
const show = (ms: number | null) => (ms === null ? null : new Date(ms).toString().slice(0, 21));

describe("schedule slots", () => {
  it("finds the next daily and weekday slot", () => {
    const day = tidy(timing("day", { at: "8:00" }));
    expect(day.at).toBe("08:00");
    expect(nextAfter(day, at(2026, 11, 24, 7, 59))).toBe(at(2026, 11, 24, 8, 0));
    expect(nextAfter(day, at(2026, 11, 24, 8, 0))).toBe(at(2026, 11, 25, 8, 0));
    // Friday 27 Nov after 8:00 → Monday 30 Nov.
    expect(nextAfter(tidy(timing("weekdays", { at: "08:00" })), at(2026, 11, 27, 9))).toBe(at(2026, 11, 30, 8, 0));
  });

  it("handles weeks, short months and intervals like the backend", () => {
    expect(nextAfter(tidy(timing("week", { days: [4, 0], at: "17:30" })), at(2026, 11, 24, 12))).toBe(at(2026, 11, 27, 17, 30));
    const month = tidy(timing("month", { dayOfMonth: 31, at: "09:00" }));
    expect(show(nextAfter(month, at(2027, 2, 1)))).toBe(show(at(2027, 2, 28, 9)));
    expect(nextAfter(month, at(2027, 2, 28, 10))).toBe(at(2027, 3, 31, 9));
    expect(nextAfter(timing("minutes", { interval: 15 }), at(2026, 11, 24, 10, 7))).toBe(at(2026, 11, 24, 10, 15));
    const hours = timing("hours", { interval: 3, at: "08:00" });
    expect(slotsOn(hours, new Date(2026, 10, 24)).map((t) => new Date(t).getHours())).toEqual([8, 11, 14, 17, 20, 23]);
    expect(nextAfter(hours, at(2026, 11, 24, 23, 30))).toBe(at(2026, 11, 25, 8));
  });

  it("refuses timings the backend would refuse", () => {
    expect(problem(timing("minutes", { interval: 5 }))).toMatch(/15/);
    expect(problem(timing("week", { days: [] }))).toMatch(/day/);
    expect(problem(timing("day", { at: "25:00" }))).toMatch(/time/);
    expect(problem(timing("month", { dayOfMonth: 0 }))).toMatch(/1 to 31/);
    expect(nextAfter(timing("minutes", { interval: 5 }), Date.now())).toBeNull();
    expect(problem(tidy(timing("weekdays")))).toBeNull();
  });
});

describe("schedule words", () => {
  it("says a timing as the backend does", () => {
    expect(say(timing("weekdays", { at: "08:00" }))).toBe("Every weekday at 8:00");
    expect(say(timing("week", { days: [1, 3], at: "09:00" }))).toBe("Every Tuesday and Thursday at 9:00");
    expect(say(timing("week", { days: [5, 6], at: "10:00" }))).toBe("Weekends at 10:00");
    expect(say(timing("month", { dayOfMonth: 22 }))).toBe("On the 22nd of every month at 9:00");
    expect(say(timing("hours", { interval: 2 }))).toBe("Every 2 hours");
    expect(say(timing("hours", { interval: 1, at: "09:00" }))).toBe("Every hour from 9:00");
    expect(say(timing("minutes", { interval: 30 }))).toBe("Every 30 minutes");
  });

  it("labels times without seconds, near ones by day", () => {
    const now = at(2026, 11, 24, 12);
    expect(when(at(2026, 11, 24, 8), now)).toBe("Today, 08:00");
    expect(when(at(2026, 11, 25, 8), now)).toBe("Tomorrow, 08:00");
    expect(when(at(2026, 11, 26, 18, 5), now)).toBe("Thu 26 Nov, 18:05");
    expect(when(at(2027, 1, 4, 9), now)).toBe("Mon 4 Jan 2027, 09:00");
  });

  it("moves between presets keeping the chosen time", () => {
    const start = timing("weekdays", { at: "07:15" });
    expect(fromPreset("morning", start)).toMatchObject({ every: "day", at: "07:15" });
    expect(fromPreset("weekly", start, new Date(2026, 10, 24))).toMatchObject({ every: "week", days: [1], at: "07:15" });
    expect(fromPreset("hours", start)).toMatchObject({ every: "hours", interval: 2, at: null });
    expect(presetOf(timing("minutes", { interval: 30 }))).toBe("custom");
  });
});
