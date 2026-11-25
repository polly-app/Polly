// Small pure helpers about a UI Studio's design files: titles, versions, who made them.

import type { Department, DepartmentKind, Item } from "../types";

/** The first line of a brief, as a file title. */
export const designTitle = (brief: string): string => {
  const line = brief.split("\n")[0].trim();
  return line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line || "Untitled design";
};

/** Every version of the design `item` belongs to, newest first. */
export function versionsOf(items: Record<string, Item>, item: Item): Item[] {
  const group = item.group || item.id;
  return Object.values(items)
    .filter((i) => (i.group || i.id) === group)
    .sort((a, b) => b.version - a.version);
}

/** Who sends-back go to: the item's maker, else whoever owns its job. */
export function makerOf(dept: Department, kind: DepartmentKind | undefined, item: Item, agentName: (id: string) => string | undefined, ownerId = ""): string {
  for (const id of [item.madeBy, ownerId]) {
    if (!id) continue;
    const byId = agentName(id);
    if (byId) return byId;
    const index = dept.residentIds.indexOf(id);
    if (index >= 0 && kind?.residents[index]) return kind.residents[index].name;
  }
  return "the designer";
}

/** The platform a brief names (a "Platform: iPhone app…" line), or "". */
export function platformOf(brief: string): string {
  const line = /^Platform:\s*(.+)$/im.exec(brief)?.[1] ?? "";
  if (/iphone|ios/i.test(line)) return "iPhone";
  if (/android/i.test(line)) return "Android";
  if (/ipad|tablet/i.test(line)) return "iPad";
  if (/web|desktop/i.test(line)) return "Web";
  return "";
}

/** The brief without its platform line, for showing. */
export const briefText = (brief: string): string => brief.replace(/\n*^Platform:.*$/im, "").trim();

/** Which designs a filter keeps. "archived" is applied to the archived results only (`worksOf`'s
 * "only"), so here it keeps whatever the search matches. */
export type DesignFilter = "all" | "waiting" | "making" | "approved" | "archived";
export function keeps(filter: DesignFilter, item: Item, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q && !item.brief.toLowerCase().includes(q)) return false;
  switch (filter) {
    case "waiting":
      return item.state === "review";
    case "making":
      return item.state === "making" || item.state === "commented" || item.state === "redo";
    case "approved":
      return item.state === "approved";
    default:
      return true;
  }
}
