// Who is already in the office, as the setup shows them: the Chief of Staff, the HQ's people,
// and each studio's, each with the character they show as.

import { useAgentStore } from "../agents/agentStore";
import type { AgentRecord } from "../agents/types";
import { pickAgentAvatar } from "../characters/appearance";
import { INSTALLED_AVATARS } from "../characters/catalog";
import { useCharacterState } from "../characters/store";

const installed = new Set(INSTALLED_AVATARS.map((a) => a.id));

export type Person = { id: string; name: string; title: string; avatar: string; templateId: string | null };
export type Studio = { id: string; name: string; people: Person[] };
export type OfficeStaff = { chief: Person | null; hq: Person[]; studios: Studio[]; hiredTemplates: Set<string> };

/** Backend fields the web record type leaves out. */
type Extra = { title?: string; templateId?: string | null; kind?: string };

const STUDIO_BY_TITLE: Record<string, string> = { "Product designer": "UI Studio", "Media maker": "Media Studio", "Video producer": "Media Studio" };

export function studioName(people: readonly Person[]): string {
  for (const p of people) if (STUDIO_BY_TITLE[p.title]) return STUDIO_BY_TITLE[p.title];
  return "Studio";
}

export function useOfficeStaff(): OfficeStaff {
  const { agents } = useAgentStore();
  const { user, agentSalt } = useCharacterState();
  const person = (a: AgentRecord): Person => {
    const x = a as AgentRecord & Extra;
    return {
      id: a.id,
      name: a.role === "chief" ? "Chief of Staff" : a.name,
      title: x.title ?? "",
      avatar: installed.has(a.appearance) ? a.appearance : pickAgentAvatar(a.id, user.avatar, new Set(), agentSalt, a.name),
      templateId: x.templateId ?? null,
    };
  };
  const staff = agents.filter((a) => (a as AgentRecord & Extra).kind !== "companion");
  const chief = staff.find((a) => a.role === "chief");
  const hq = staff.filter((a) => a.role !== "chief" && !a.departmentId).map(person);
  const byDept = new Map<string, Person[]>();
  for (const a of staff) if (a.departmentId) byDept.set(a.departmentId, [...(byDept.get(a.departmentId) ?? []), person(a)]);
  const studios = [...byDept.entries()].map(([id, people]) => ({ id, name: studioName(people), people })).sort((a, b) => a.name.localeCompare(b.name));
  const hiredTemplates = new Set(staff.map((a) => (a as AgentRecord & Extra).templateId).filter((t): t is string => !!t));
  return { chief: chief ? person(chief) : null, hq, studios, hiredTemplates };
}
