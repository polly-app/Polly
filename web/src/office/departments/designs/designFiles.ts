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

/** Who sends-back go to: the item's maker, else the first resident who makes things. */
export function makerOf(dept: Department, kind: DepartmentKind | undefined, item: Item, agentName: (id: string) => string | undefined): string {
  const byId = item.madeBy ? agentName(item.madeBy) : undefined;
  if (byId) return byId;
  const index = item.madeBy ? dept.residentIds.indexOf(item.madeBy) : -1;
  if (index >= 0 && kind?.residents[index]) return kind.residents[index].name;
  return kind?.residents.find((r) => r.makes)?.name ?? "the designer";
}

/** The platform a brief names ("Platform: iPhone app…" as the New design form writes it), or "". */
export function platformOf(brief: string): string {
  const line = /^Platform:\s*(.+)$/im.exec(brief)?.[1] ?? "";
  if (/iphone|ios/i.test(line)) return "iPhone";
  if (/android/i.test(line)) return "Android";
  if (/ipad|tablet/i.test(line)) return "iPad";
  if (/web|desktop/i.test(line)) return "Web";
  return "";
}

/** The brief without the platform line the form adds, for showing. */
export const briefText = (brief: string): string => brief.replace(/\n*^Platform:.*$/im, "").trim();

/** Which designs a filter keeps. */
export type DesignFilter = "all" | "waiting" | "making" | "approved";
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
