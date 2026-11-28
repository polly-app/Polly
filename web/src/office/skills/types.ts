// Skills on the wire (the backend's `skills/models.py`). A skill is a how-to in the Agent Skills
// format: a name (lowercase words with hyphens), one line on when to use it, and the steps.

export type SkillInfo = {
  name: string;
  description: string;
  /** "user", or the id of the agent that wrote it. */
  by: string;
  createdAt: number;
  updatedAt: number;
  changedBy: string;
  /** Every agent has it, or only `agents`. */
  everyone: boolean;
  agents: string[];
  uses: number;
  lastUsed: number;
  /** The folder it was imported from, "" when made in Polly. */
  source: string;
  /** Files beside its SKILL.md. */
  files: number;
  /** Earlier versions kept for Undo. */
  versions: number;
};

export type SkillDetail = SkillInfo & { body: string; path: string; fileList: string[] };

/** A skill in another tool's skills folder, offered for import. */
export type Importable = { path: string; name: string; description: string; where: string; taken: boolean };

/** A skill an agent wrote, as its card in the chat (backend `SkillService._card`). */
export type SkillCardData = {
  type: "skill";
  title: string;
  note: string;
  draftId: string;
  /** Set while it waits for the user. */
  askId?: string | null;
  kind: "new" | "change" | "update";
  status: "waiting" | "saved" | "declined" | "undone";
  name: string;
  description: string;
  body: string;
  why: string;
  agentName: string;
  canUndo: boolean;
};

/** "Weekly Sales Report" → "weekly-sales-report", as the backend names skills. */
export function slugOf(text: string): string {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  let slug = "";
  for (const w of words) {
    const next = slug ? `${slug}-${w}` : w;
    if (next.length > 64) break;
    slug = next;
  }
  return slug || (words[0] ?? "").slice(0, 64);
}

/** Whether an agent has a skill. */
export function hasSkill(skill: SkillInfo, agentId: string): boolean {
  return skill.everyone || skill.agents.includes(agentId);
}

/** The `agents`/`everyone` change that gives a skill to an agent, or takes it away. */
export function accessFor(skill: SkillInfo, agentId: string, on: boolean, allAgents: string[]): { everyone: boolean; agents: string[] } {
  if (on) {
    if (skill.everyone) return { everyone: true, agents: skill.agents };
    const agents = [...new Set([...skill.agents, agentId])];
    return { everyone: false, agents };
  }
  // Taken from one agent of everyone: everyone else keeps it.
  const base = skill.everyone ? allAgents : skill.agents;
  return { everyone: false, agents: base.filter((a) => a !== agentId) };
}
