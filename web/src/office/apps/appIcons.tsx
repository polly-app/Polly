// A small picture for each app: its real brand mark on a white tile (settings/connections.ts
// lists the marks). An app with no mark falls back to a line glyph, then to its first letter.

import type { ReactNode } from "react";
import { brand } from "../../shared/brand";
import { LOGOS } from "../settings/connections";

const GLYPHS: Record<string, ReactNode> = {
  // An envelope.
  gmail: (
    <>
      <rect x="3.5" y="6" width="17" height="12.5" rx="2.5" />
      <path d="M4.5 8l7.5 6 7.5-6" />
    </>
  ),
  // A page with lines.
  notion: (
    <>
      <path d="M7 3.5h7.5L19 8v10a2.5 2.5 0 01-2.5 2.5H7A2.5 2.5 0 014.5 18V6A2.5 2.5 0 017 3.5z" />
      <path d="M14.5 3.5V8H19M8.5 12.5h7M8.5 16h5" />
    </>
  ),
  // A channel sign.
  slack: <path d="M9.5 4l-1.5 16M16 4l-1.5 16M4.5 9h16M3.5 15h16" />,
  // Three lines rising.
  linear: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M7 14.5l5-5M9.5 17l6.5-6.5M6.5 11l4-4" />
    </>
  ),
  // A terminal prompt: the harnesses agents run on.
  harnesses: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <path d="M7.5 10l2.5 2-2.5 2M12.5 14.5h4" />
    </>
  ),
  // A speech bubble with lines: how agents answer.
  answers: (
    <>
      <path d="M5 5.5h14a1.5 1.5 0 011.5 1.5v8.5a1.5 1.5 0 01-1.5 1.5h-7l-4.5 3v-3H5a1.5 1.5 0 01-1.5-1.5V7A1.5 1.5 0 015 5.5z" />
      <path d="M8 10h8M8 13h5" />
    </>
  ),
  // A safe with a dial: the Vault.
  vault: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 8.8v1.2M12 14v1.2M8.8 12h1.2M14 12h1.2M6.5 19.5v1M17.5 19.5v1" />
    </>
  ),
  // A folder.
  googledrive: <path d="M4 8.5A2.5 2.5 0 016.5 6h3l2 2.5h6A2.5 2.5 0 0120 11v5.5a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 16.5z" />,
};

/**
 * Brand colours for apps with no mark in `public/logos/` yet: their first letters on a tile of
 * that colour, so a row of apps still reads at a glance.
 */
export const BRAND: Record<string, [string, string]> = {
  outlook: ["#0a64d6", "Ol"],
  googlecalendar: ["#1a73e8", "Ca"],
  calendly: ["#006bff", "Cy"],
  googlemeet: ["#00897b", "Me"],
  zoom: ["#0b5cff", "Zm"],
  googledocs: ["#2684fc", "Do"],
  googlesheets: ["#0f9d58", "Sh"],
  airtable: ["#f82b60", "At"],
  googletasks: ["#2563eb", "Ta"],
  todoist: ["#e44332", "Td"],
  trello: ["#0c66e4", "Tr"],
  asana: ["#f06a6a", "As"],
  jira: ["#0052cc", "Ji"],
  github: ["#24292f", "Gh"],
  sentry: ["#362d59", "Se"],
  supabase: ["#3ecf8e", "Sb"],
  figma: ["#a259ff", "Fi"],
  canva: ["#00c4cc", "Cv"],
  youtube: ["#ff0033", "Yt"],
  spotify: ["#1db954", "Sp"],
  twitter: ["#0f1419", "X"],
  linkedin: ["#0a66c2", "in"],
  reddit: ["#ff4500", "Re"],
  discord: ["#5865f2", "Dc"],
  hubspot: ["#ff7a59", "Hs"],
  ynab: ["#3b5eda", "Yn"],
  yelp: ["#d32323", "Ye"],
  accu_weather: ["#f05514", "Aw"],
  composio_search: [brand.purple, "Ws"],
  exa: ["#1f40ed", "Ex"],
  microsoft_teams: ["#5059c9", "Te"],
  dropbox: ["#0061fe", "Db"],
  one_drive: ["#0364b8", "Od"],
  googleslides: ["#f4b400", "Sl"],
  excel: ["#107c41", "Xl"],
  confluence: ["#1868db", "Cf"],
  clickup: ["#7b68ee", "Cu"],
  monday: ["#ff3d57", "Mo"],
  gitlab: ["#fc6d26", "Gl"],
  instagram: ["#e1306c", "Ig"],
  salesforce: ["#00a1e0", "Sf"],
  zendesk: ["#03363d", "Zd"],
  intercom: ["#1f8ded", "Ic"],
  stripe: ["#635bff", "St"],
  google_maps: ["#34a853", "Ma"],
};

export function AppIcon({ slug, name, size = "md" }: { slug: string; name: string; size?: "xs" | "sm" | "md" | "lg" }) {
  const glyph = GLYPHS[slug];
  const logo = LOGOS[slug];
  return (
    <span className="apps-icon" data-size={size} data-logo={logo ? true : undefined} aria-hidden>
      {logo ? (
        <img src={logo} alt="" draggable={false} />
      ) : glyph ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          {glyph}
        </svg>
      ) : BRAND[slug] ? (
        <span className="apps-mono" style={{ background: BRAND[slug][0] }}>
          {BRAND[slug][1]}
        </span>
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
