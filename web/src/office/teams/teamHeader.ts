// What a team agent's own chat keeps when it is tagged in its team's chat: the backend puts
// `Team chat · <team>` on the first line (teams/service.py, `digest`), then the latest lines of the
// chat. The agent's chat shows it as a note from the team chat, not as something the user typed.
// Pure.

const HEADER = "Team chat · ";

/** The team a message came from and its lines without the header, or null for anything else. */
export function teamChatMessage(text: string): { team: string; text: string } | null {
  if (!text.startsWith(HEADER)) return null;
  const end = text.indexOf("\n");
  const team = (end < 0 ? text.slice(HEADER.length) : text.slice(HEADER.length, end)).trim();
  if (!team) return null;
  return { team, text: end < 0 ? "" : text.slice(end + 1).trim() };
}
