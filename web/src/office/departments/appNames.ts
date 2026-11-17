// App names for the catalog and the studio card, from the connected apps' own list when it is
// loaded elsewhere; the slug, tidied, otherwise. The kit only knows apps by slug.

const KNOWN: Record<string, string> = { gmail: "Gmail", notion: "Notion", slack: "Slack", linear: "Linear", googledrive: "Drive" };

export const appName = (slug: string): string => KNOWN[slug] ?? slug.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
