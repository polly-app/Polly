// A schedule's message in an agent's chat: what Polly sent at the schedule's time, shown as that,
// not as something the user typed.

import type { ScheduleHeader } from "./scheduleHeader";
import "./schedules.css";

export function ScheduleMessage({ schedule, text, time }: { schedule: ScheduleHeader; text: string; time: string | null }) {
  return (
    <div className="rh-chat" aria-label={`Schedule ${schedule.name}`}>
      <div className="rh-chat-head">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" />
        </svg>
        <span className="rh-chat-kind">Schedule</span>
        <span className="rh-chat-name">{schedule.name}</span>
        {schedule.when && <span className="rh-chat-when">{schedule.when}</span>}
        {time && <span className="rh-chat-time">{time}</span>}
      </div>
      <p className="rh-chat-text">{text}</p>
    </div>
  );
}
