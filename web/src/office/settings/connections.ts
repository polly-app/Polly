// What the Settings page says about each connection: the apps agents work in (linked through
// Composio) and the services Polly itself runs on. Words and logos only; whether something is
// connected comes from the stores. Pure.

import type { ActionClass } from "../apps/types";

export type Ability = { text: string; kind: ActionClass };

export type AppInfo = {
  /** Who the user signs in with. */
  provider: string;
  /** One line on what agents do with it. */
  blurb: string;
  /** What agents can do there, and how much they ask first. */
  can: readonly Ability[];
};

/** The apps in `backend/.../apps/catalog.py`, in its order. */
export const APP_INFO: Readonly<Record<string, AppInfo>> = {
  gmail: {
    provider: "Google",
    blurb: "Read and search your inbox, and draft replies for you to check",
    can: [
      { text: "Read and search your email", kind: "read" },
      { text: "Write drafts and add labels", kind: "write" },
      { text: "Send or delete email", kind: "ask" },
    ],
  },
  notion: {
    provider: "Notion",
    blurb: "Find pages, and keep notes, docs and databases up to date",
    can: [
      { text: "Search and read pages and databases", kind: "read" },
      { text: "Create and edit pages", kind: "write" },
      { text: "Delete pages", kind: "ask" },
    ],
  },
  slack: {
    provider: "Slack",
    blurb: "Catch up on channels and threads, and post updates for you",
    can: [
      { text: "Read channels and threads", kind: "read" },
      { text: "Send messages", kind: "ask" },
    ],
  },
  linear: {
    provider: "Linear",
    blurb: "Track issues and projects: read them, file new ones and keep them current",
    can: [
      { text: "Read issues, projects and cycles", kind: "read" },
      { text: "Create and update issues", kind: "write" },
      { text: "Delete issues", kind: "ask" },
    ],
  },
  googledrive: {
    provider: "Google",
    blurb: "Find files and folders, and save new work where you keep it",
    can: [
      { text: "Search and read files", kind: "read" },
      { text: "Upload and organise files", kind: "write" },
      { text: "Delete or share files", kind: "ask" },
    ],
  },
};

/** The apps shown before the backend answers (and in the demo), in the catalog's order. */
export const APP_NAMES: readonly [string, string][] = [
  ["gmail", "Gmail"],
  ["notion", "Notion"],
  ["slack", "Slack"],
  ["linear", "Linear"],
  ["googledrive", "Drive"],
];

/**
 * Brand marks in `public/logos/`. Gmail, Notion, Slack, Drive and Composio come from slice-ai's
 * Mac app; Linear (recoloured to its brand #5E6AD2), Gemini and Daytona from logos.composio.dev;
 * Google Cloud from Google's product icons (gstatic). The marketplace's other apps (Outlook to Exa)
 * from logos.composio.dev, by toolkit slug. A missing mark shows a glyph or a letter.
 */
export const LOGOS: Readonly<Record<string, string>> = {
  gmail: "./logos/gmail.png",
  notion: "./logos/notion.png",
  slack: "./logos/slack.png",
  googledrive: "./logos/googledrive.png",
  composio: "./logos/composio.png",
  linear: "./logos/linear.svg",
  gemini: "./logos/gemini.svg",
  googlecloud: "./logos/googlecloud.png",
  daytona: "./logos/daytona.svg",
  outlook: "./logos/outlook.svg",
  googlecalendar: "./logos/googlecalendar.svg",
  calendly: "./logos/calendly.svg",
  googlemeet: "./logos/googlemeet.svg",
  zoom: "./logos/zoom.svg",
  googledocs: "./logos/googledocs.svg",
  googlesheets: "./logos/googlesheets.svg",
  airtable: "./logos/airtable.svg",
  googletasks: "./logos/googletasks.svg",
  todoist: "./logos/todoist.svg",
  trello: "./logos/trello.svg",
  asana: "./logos/asana.svg",
  jira: "./logos/jira.svg",
  github: "./logos/github.svg",
  sentry: "./logos/sentry.svg",
  supabase: "./logos/supabase.svg",
  figma: "./logos/figma.svg",
  canva: "./logos/canva.svg",
  youtube: "./logos/youtube.svg",
  spotify: "./logos/spotify.svg",
  twitter: "./logos/twitter.svg",
  linkedin: "./logos/linkedin.svg",
  reddit: "./logos/reddit.svg",
  discord: "./logos/discord.svg",
  hubspot: "./logos/hubspot.svg",
  ynab: "./logos/ynab.svg",
  yelp: "./logos/yelp.svg",
  accu_weather: "./logos/accu_weather.svg",
  composio_search: "./logos/composio_search.svg",
  exa: "./logos/exa.svg",
};

export type ServiceId = "harnesses" | "answers" | "vault" | "voice" | "computers" | "signins";

type Service = { id: ServiceId; name: string; blurb: string };

/** How every agent runs and answers: the office's one harness, and the answer style. */
export const AGENT_SETTINGS: readonly Service[] = [
  { id: "harnesses", name: "Agent harness", blurb: "The coding agent every agent runs on, how it signs in, and its model and effort" },
  { id: "answers", name: "How agents answer", blurb: "Simple or technical words, short or detailed replies, and what the chat shows" },
  { id: "vault", name: "Vault", blurb: "Keys, website logins and details agents use without seeing them" },
];

export const SERVICES: readonly Service[] = [
  { id: "voice", name: "Voice", blurb: "Talk with your agents out loud, in real time" },
  { id: "computers", name: "Computers", blurb: "A private computer for each agent, with a browser you can watch and take over" },
  { id: "signins", name: "App sign-ins", blurb: "Links your apps, so Polly never sees a password or token" },
];

/** Every setting with a side panel of its own. */
export const ALL_SERVICES: readonly Service[] = [...AGENT_SETTINGS, ...SERVICES];

export const ABILITY_LABEL: Record<ActionClass, string> = { read: "Reads", write: "Once you allow it", ask: "Asks every time" };
