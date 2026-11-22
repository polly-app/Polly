// Schedules on the wire (the backend's `schedules/models.py`): a timed message Polly sends to an
// agent, like a standing task. Times are the Mac's local time.

export type Every = "minutes" | "hours" | "day" | "weekdays" | "week" | "month";

export type Timing = {
  every: Every;
  /** For minutes (15 to 720) and hours (1 to 24). */
  interval: number;
  /** "HH:MM", 24-hour. For minutes and hours: when each day's runs start (null = 00:00). */
  at: string | null;
  /** For week: 0 = Monday .. 6 = Sunday. */
  days: number[];
  /** For month: 1 to 31 (the month's last day when it is shorter). */
  dayOfMonth: number | null;
};

export type Outcome = "sent" | "waited" | "skipped" | "failed";
export type Source = "user" | "template" | "agent";

export type Schedule = {
  id: string;
  agentId: string;
  name: string;
  message: string;
  timing: Timing;
  enabled: boolean;
  /** Seconds since the epoch, like every backend timestamp. */
  createdAt: number;
  lastRunAt: number | null;
  nextRunAt: number | null;
  lastOutcome: Outcome | null;
  lastDetail: string;
  source: Source;
  /** A run is waiting for the agent to finish its turn. */
  waiting?: boolean;
};

export type NewSchedule = { name: string; message: string; timing: Timing; enabled?: boolean; source?: Source };
export type SchedulePatch = Partial<Pick<Schedule, "name" | "message" | "timing" | "enabled">>;
