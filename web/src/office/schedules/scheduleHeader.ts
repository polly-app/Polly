// A chat message sent by a schedule: the backend puts `Schedule: <name> · <when>` on its first line
// (`schedules/service.py`, `schedule_text`), then the message. Pure.

export type ScheduleHeader = { name: string; when: string };

const HEADER = "Schedule: ";

/** The schedule a message came from and its text without the header line, or null for a message
 *  the user typed. */
export function scheduleMessage(text: string): { schedule: ScheduleHeader; text: string } | null {
  if (!text.startsWith(HEADER)) return null;
  const end = text.indexOf("\n");
  if (end < 0) return null;
  const head = text.slice(HEADER.length, end);
  const cut = head.lastIndexOf(" · ");
  const name = (cut < 0 ? head : head.slice(0, cut)).trim();
  if (!name) return null;
  return { schedule: { name, when: cut < 0 ? "" : head.slice(cut + 3).trim() }, text: text.slice(end + 1) };
}
