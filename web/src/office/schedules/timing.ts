// When a schedule runs, worked out on the page: the same slots as the backend's
// `schedules/timing.py` (for the editor's live "Next" preview and the demo), the timing as a
// plain sentence, the editor's presets, and short local-time labels. Pure: no React or stores.

import type { Every, Timing } from "./types";

export const MIN_MINUTES = 15;
export const MAX_MINUTES = 12 * 60;
export const MAX_HOURS = 24;
export const DEFAULT_AT = "09:00";

export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const timing = (every: Every, patch: Partial<Timing> = {}): Timing => ({ every, interval: 1, at: null, days: [], dayOfMonth: null, ...patch });

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "8:00" read as "08:00"; null when it is not a time. */
export function normalTime(at: string): string | null {
  const t = at.trim();
  const padded = /^\d:\d\d$/.test(t) ? `0${t}` : t;
  return HHMM.test(padded) ? padded : null;
}

/** What is wrong with a timing, in words, or null when it is fine. */
export function problem(s: Timing): string | null {
  if (s.at !== null && normalTime(s.at) === null) return "Pick a time like 08:00.";
  if (s.every === "minutes" && !(Number.isInteger(s.interval) && s.interval >= MIN_MINUTES && s.interval <= MAX_MINUTES)) return `Every ${MIN_MINUTES} to ${MAX_MINUTES} minutes.`;
  if (s.every === "hours" && !(Number.isInteger(s.interval) && s.interval >= 1 && s.interval <= MAX_HOURS)) return `Every 1 to ${MAX_HOURS} hours.`;
  if (s.every === "week" && s.days.length === 0) return "Pick at least one day.";
  if (s.every === "month" && !(Number.isInteger(s.dayOfMonth) && (s.dayOfMonth ?? 0) >= 1 && (s.dayOfMonth ?? 0) <= 31)) return "Pick a day of the month, 1 to 31.";
  return null;
}

/** The timing as the backend keeps it: defaults filled in, fields that do not apply cleared. */
export function tidy(s: Timing): Timing {
  const at = s.at === null ? null : (normalTime(s.at) ?? s.at);
  const interval = s.every === "minutes" || s.every === "hours" ? s.interval : 1;
  return {
    every: s.every,
    interval,
    at: s.every === "minutes" || s.every === "hours" ? at : (at ?? DEFAULT_AT),
    days: s.every === "week" ? [...new Set(s.days)].sort((a, b) => a - b) : [],
    dayOfMonth: s.every === "month" ? (s.dayOfMonth ?? 1) : null,
  };
}

const hm = (at: string | null): [number, number] => {
  const [h, m] = (at ?? "00:00").split(":").map(Number);
  return [h || 0, m || 0];
};
/** Monday = 0, like the backend. */
const weekday = (d: Date) => (d.getDay() + 6) % 7;
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/** The timing's slots on one local day (`day` at any time of it), earliest first, in ms. */
export function slotsOn(s: Timing, day: Date): number[] {
  const [h, m] = hm(s.at);
  const y = day.getFullYear();
  const mo = day.getMonth();
  const d = day.getDate();
  const start = new Date(y, mo, d, h, m);
  if (s.every === "minutes" || s.every === "hours") {
    const step = s.every === "minutes" ? s.interval : s.interval * 60;
    if (step <= 0) return [];
    const out: number[] = [];
    for (let minutes = h * 60 + m; minutes < 24 * 60; minutes += step) out.push(new Date(y, mo, d, 0, minutes).getTime());
    return out;
  }
  if (s.every === "day") return [start.getTime()];
  if (s.every === "weekdays") return weekday(start) < 5 ? [start.getTime()] : [];
  if (s.every === "week") return s.days.includes(weekday(start)) ? [start.getTime()] : [];
  return d === Math.min(s.dayOfMonth ?? 1, daysIn(y, mo)) ? [start.getTime()] : [];
}

/** The first slot strictly after `ms`, or null (a timing with a problem has none). */
export function nextAfter(s: Timing, ms: number): number | null {
  if (problem(s)) return null;
  const from = new Date(ms);
  for (let i = 0; i < 400; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    for (const slot of slotsOn(s, day)) if (slot > ms) return slot;
  }
  return null;
}

/** "8:00": a time inside a sentence. */
export const sayTime = (at: string | null) => {
  const [h, m] = hm(at);
  return `${h}:${String(m).padStart(2, "0")}`;
};

const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${tail}`;
};

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The timing as a plain sentence: "Every weekday at 8:00". Matches the backend's. */
export function describe(s: Timing): string {
  if (s.every === "minutes" || s.every === "hours") {
    const unit = s.every === "minutes" ? "minute" : "hour";
    const head = s.interval === 1 ? `Every ${unit}` : `Every ${s.interval} ${unit}s`;
    return s.at === null || s.at === "00:00" ? head : `${head} from ${sayTime(s.at)}`;
  }
  const at = sayTime(s.at ?? DEFAULT_AT);
  if (s.every === "day") return `Every day at ${at}`;
  if (s.every === "weekdays") return `Every weekday at ${at}`;
  if (s.every === "week") {
    const days = [...new Set(s.days)].sort((a, b) => a - b);
    if (same(days, [5, 6])) return `Weekends at ${at}`;
    if (same(days, [0, 1, 2, 3, 4, 5, 6])) return `Every day at ${at}`;
    if (same(days, [0, 1, 2, 3, 4])) return `Every weekday at ${at}`;
    const names = days.map((d) => DAY_NAMES[d]);
    if (names.length === 0) return "Weekly";
    const joined = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `Every ${joined} at ${at}`;
  }
  return `On the ${ordinal(s.dayOfMonth ?? 1)} of every month at ${at}`;
}

/** "Today, 08:00", "Tomorrow, 08:00", else "Tue 25 Nov, 08:00". Local time, no seconds. */
export function when(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(d) - start(today)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  if (days === -1) return `Yesterday, ${time}`;
  const year = d.getFullYear() === today.getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${DAY_SHORT[weekday(d)]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year}, ${time}`;
}

// --- The editor's presets ------------------------------------------------------------------------

export type Preset = "morning" | "weekdays" | "weekly" | "monthly" | "hours" | "custom";

export const PRESETS: { id: Preset; label: string }[] = [
  { id: "morning", label: "Every morning" },
  { id: "weekdays", label: "Weekdays" },
  { id: "weekly", label: "Weekly on…" },
  { id: "monthly", label: "Monthly" },
  { id: "hours", label: "Every N hours" },
  { id: "custom", label: "Custom" },
];

/** The timing a preset chip starts from, keeping the time already chosen where it fits. */
export function fromPreset(p: Preset, current: Timing, today = new Date()): Timing {
  const at = current.every === "minutes" || current.every === "hours" ? null : current.at;
  switch (p) {
    case "morning":
      return timing("day", { at: at ?? "08:00" });
    case "weekdays":
      return timing("weekdays", { at: at ?? "08:00" });
    case "weekly":
      return timing("week", { at: at ?? DEFAULT_AT, days: current.every === "week" && current.days.length ? current.days : [weekday(today)] });
    case "monthly":
      return timing("month", { at: at ?? DEFAULT_AT, dayOfMonth: current.dayOfMonth ?? today.getDate() });
    case "hours":
      return timing("hours", { interval: current.every === "hours" ? current.interval : 2, at: current.every === "hours" ? current.at : null });
    case "custom":
      return current;
  }
}

/** The chip a timing shows as (custom for minutes). */
export function presetOf(s: Timing): Preset {
  switch (s.every) {
    case "day":
      return "morning";
    case "weekdays":
      return "weekdays";
    case "week":
      return "weekly";
    case "month":
      return "monthly";
    case "hours":
      return "hours";
    default:
      return "custom";
  }
}
