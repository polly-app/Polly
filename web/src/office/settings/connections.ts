// What the Settings page says about each connection: the apps agents work in (linked through
// Composio) and the services Polly itself runs on. Words and logos only; whether something is
// connected comes from the stores. Pure.

import type { ActionClass } from "../apps/types";
import catalog from "../marketplace/catalog.json";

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
  },  outlook: {
    provider: "Microsoft",
    blurb: "Read and sort your Outlook mail and calendar, and draft replies",
    can: [
      { text: "Read and search email and events", kind: "read" },
      { text: "Write drafts and add events", kind: "write" },
      { text: "Send, delete or decline", kind: "ask" },
    ],
  },
  googlecalendar: {
    provider: "Google",
    blurb: "See your schedule, find free time and keep events up to date",
    can: [
      { text: "Read your calendars and events", kind: "read" },
      { text: "Create and move events", kind: "write" },
      { text: "Delete events or send invites", kind: "ask" },
    ],
  },
  calendly: {
    provider: "Calendly",
    blurb: "See who booked time with you and share your booking links",
    can: [
      { text: "Read event types and bookings", kind: "read" },
      { text: "Create one-off links", kind: "write" },
      { text: "Cancel bookings", kind: "ask" },
    ],
  },
  googlemeet: {
    provider: "Google",
    blurb: "Set up Meet calls and find their recordings and notes",
    can: [
      { text: "Read meetings and recordings", kind: "read" },
      { text: "Create meeting spaces", kind: "write" },
    ],
  },
  zoom: {
    provider: "Zoom",
    blurb: "Schedule Zoom meetings and find their recordings",
    can: [
      { text: "Read meetings and recordings", kind: "read" },
      { text: "Schedule and update meetings", kind: "write" },
      { text: "Delete meetings", kind: "ask" },
    ],
  },
  googledocs: {
    provider: "Google",
    blurb: "Read your docs and write or edit them for you",
    can: [
      { text: "Search and read documents", kind: "read" },
      { text: "Create and edit documents", kind: "write" },
      { text: "Delete or share documents", kind: "ask" },
    ],
  },
  googlesheets: {
    provider: "Google",
    blurb: "Read spreadsheets, and add rows or update cells",
    can: [
      { text: "Read sheets and ranges", kind: "read" },
      { text: "Add rows and update cells", kind: "write" },
      { text: "Delete sheets or clear data", kind: "ask" },
    ],
  },
  airtable: {
    provider: "Airtable",
    blurb: "Look up records in your bases and keep them current",
    can: [
      { text: "Read bases, tables and records", kind: "read" },
      { text: "Create and update records", kind: "write" },
      { text: "Delete records", kind: "ask" },
    ],
  },
  googletasks: {
    provider: "Google",
    blurb: "Keep your to-do lists in Google Tasks",
    can: [
      { text: "Read task lists and tasks", kind: "read" },
      { text: "Add and update tasks", kind: "write" },
      { text: "Delete tasks", kind: "ask" },
    ],
  },
  todoist: {
    provider: "Todoist",
    blurb: "Add to your to-dos and check what is due",
    can: [
      { text: "Read projects and tasks", kind: "read" },
      { text: "Add, update and complete tasks", kind: "write" },
      { text: "Delete tasks or projects", kind: "ask" },
    ],
  },
  trello: {
    provider: "Trello",
    blurb: "Read boards and move cards along",
    can: [
      { text: "Read boards, lists and cards", kind: "read" },
      { text: "Create and move cards", kind: "write" },
      { text: "Archive or delete cards", kind: "ask" },
    ],
  },
  asana: {
    provider: "Asana",
    blurb: "Track projects and tasks, and keep them current",
    can: [
      { text: "Read projects and tasks", kind: "read" },
      { text: "Create and update tasks", kind: "write" },
      { text: "Delete tasks", kind: "ask" },
    ],
  },
  jira: {
    provider: "Atlassian",
    blurb: "Read issues and sprints, and file and update tickets",
    can: [
      { text: "Read issues, boards and sprints", kind: "read" },
      { text: "Create and update issues", kind: "write" },
      { text: "Delete issues", kind: "ask" },
    ],
  },
  github: {
    provider: "GitHub",
    blurb: "Read repos, issues and pull requests, and open new ones",
    can: [
      { text: "Read code, issues and pull requests", kind: "read" },
      { text: "Open issues and pull requests, comment", kind: "write" },
      { text: "Merge, close or delete", kind: "ask" },
    ],
  },
  sentry: {
    provider: "Sentry",
    blurb: "Look into errors and see what is breaking",
    can: [
      { text: "Read issues, events and releases", kind: "read" },
      { text: "Assign and update issues", kind: "write" },
      { text: "Delete or resolve in bulk", kind: "ask" },
    ],
  },
  supabase: {
    provider: "Supabase",
    blurb: "Look at your projects, tables and logs",
    can: [
      { text: "Read projects, tables and logs", kind: "read" },
      { text: "Run queries and change rows", kind: "write" },
      { text: "Delete data or projects", kind: "ask" },
    ],
  },
  figma: {
    provider: "Figma",
    blurb: "Read designs and comments, and reply in files",
    can: [
      { text: "Read files, frames and comments", kind: "read" },
      { text: "Add comments", kind: "write" },
      { text: "Delete comments", kind: "ask" },
    ],
  },
  canva: {
    provider: "Canva",
    blurb: "Find designs and start new ones from your brand",
    can: [
      { text: "Read designs and folders", kind: "read" },
      { text: "Create designs and export them", kind: "write" },
      { text: "Delete designs", kind: "ask" },
    ],
  },
  youtube: {
    provider: "Google",
    blurb: "Look up videos and channels, and manage your playlists",
    can: [
      { text: "Search videos and read channels", kind: "read" },
      { text: "Manage playlists", kind: "write" },
      { text: "Upload or delete videos", kind: "ask" },
    ],
  },
  spotify: {
    provider: "Spotify",
    blurb: "Find music and manage your playlists",
    can: [
      { text: "Search music and read playlists", kind: "read" },
      { text: "Create playlists and add songs", kind: "write" },
      { text: "Remove songs or playlists", kind: "ask" },
    ],
  },
  twitter: {
    provider: "X",
    blurb: "Read posts and mentions, and draft posts for you",
    can: [
      { text: "Read posts, mentions and lists", kind: "read" },
      { text: "Like and bookmark", kind: "write" },
      { text: "Post, reply or delete", kind: "ask" },
    ],
  },
  linkedin: {
    provider: "LinkedIn",
    blurb: "Read your profile and draft posts for you to publish",
    can: [
      { text: "Read your profile and company pages", kind: "read" },
      { text: "Post or share", kind: "ask" },
    ],
  },
  reddit: {
    provider: "Reddit",
    blurb: "Read threads and search communities",
    can: [
      { text: "Read posts and comments", kind: "read" },
      { text: "Save posts", kind: "write" },
      { text: "Post, comment or delete", kind: "ask" },
    ],
  },
  discord: {
    provider: "Discord",
    blurb: "Catch up on servers and channels, and post for you",
    can: [
      { text: "Read servers and channels", kind: "read" },
      { text: "Send messages", kind: "ask" },
    ],
  },
  hubspot: {
    provider: "HubSpot",
    blurb: "Look up contacts and deals, and keep the CRM current",
    can: [
      { text: "Read contacts, companies and deals", kind: "read" },
      { text: "Create and update records", kind: "write" },
      { text: "Delete records or send email", kind: "ask" },
    ],
  },
  ynab: {
    provider: "YNAB",
    blurb: "See your budgets and spending, and log transactions",
    can: [
      { text: "Read budgets, accounts and spending", kind: "read" },
      { text: "Add and categorise transactions", kind: "write" },
      { text: "Delete transactions", kind: "ask" },
    ],
  },
  yelp: {
    provider: "Yelp",
    blurb: "Find places, their hours, phone numbers and reviews",
    can: [
      { text: "Search businesses and read reviews", kind: "read" },
    ],
  },
  accu_weather: {
    provider: "AccuWeather",
    blurb: "Check the weather and the forecast anywhere",
    can: [
      { text: "Read current weather and forecasts", kind: "read" },
    ],
  },
  composio_search: {
    provider: "Composio",
    blurb: "Search the web for facts, news and pages",
    can: [
      { text: "Search the web and read results", kind: "read" },
    ],
  },
  exa: {
    provider: "Exa",
    blurb: "Search the web by meaning and pull the content of pages",
    can: [
      { text: "Search and read web pages", kind: "read" },
    ],
  },
  microsoft_teams: {
    provider: "Microsoft",
    blurb: "Catch up on chats and channels, and post updates for you",
    can: [
      { text: "Read chats, channels and meetings", kind: "read" },
      { text: "Create meetings", kind: "write" },
      { text: "Send messages", kind: "ask" },
    ],
  },
  dropbox: {
    provider: "Dropbox",
    blurb: "Find files and save new work to your Dropbox",
    can: [
      { text: "Search and read files", kind: "read" },
      { text: "Upload and organise files", kind: "write" },
      { text: "Delete or share files", kind: "ask" },
    ],
  },
  one_drive: {
    provider: "Microsoft",
    blurb: "Find files in OneDrive and save new work there",
    can: [
      { text: "Search and read files", kind: "read" },
      { text: "Upload and organise files", kind: "write" },
      { text: "Delete or share files", kind: "ask" },
    ],
  },
  googleslides: {
    provider: "Google",
    blurb: "Read your decks and build or edit slides",
    can: [
      { text: "Read presentations", kind: "read" },
      { text: "Create and edit slides", kind: "write" },
      { text: "Delete or share presentations", kind: "ask" },
    ],
  },
  excel: {
    provider: "Microsoft",
    blurb: "Read workbooks, and add rows or update cells",
    can: [
      { text: "Read workbooks and tables", kind: "read" },
      { text: "Add rows and update cells", kind: "write" },
      { text: "Delete sheets or clear data", kind: "ask" },
    ],
  },
  confluence: {
    provider: "Atlassian",
    blurb: "Find team pages and keep docs up to date",
    can: [
      { text: "Search and read pages and spaces", kind: "read" },
      { text: "Create and edit pages", kind: "write" },
      { text: "Delete pages", kind: "ask" },
    ],
  },
  clickup: {
    provider: "ClickUp",
    blurb: "Track tasks and lists, and keep them current",
    can: [
      { text: "Read spaces, lists and tasks", kind: "read" },
      { text: "Create and update tasks", kind: "write" },
      { text: "Delete tasks", kind: "ask" },
    ],
  },
  monday: {
    provider: "monday.com",
    blurb: "Read boards and items, and keep them current",
    can: [
      { text: "Read boards and items", kind: "read" },
      { text: "Create and update items", kind: "write" },
      { text: "Delete items or boards", kind: "ask" },
    ],
  },
  gitlab: {
    provider: "GitLab",
    blurb: "Read projects, issues and merge requests, and open new ones",
    can: [
      { text: "Read code, issues and merge requests", kind: "read" },
      { text: "Open issues and merge requests, comment", kind: "write" },
      { text: "Merge, close or delete", kind: "ask" },
    ],
  },
  instagram: {
    provider: "Meta",
    blurb: "Read your posts, comments and insights",
    can: [
      { text: "Read posts, comments and insights", kind: "read" },
      { text: "Publish posts or reply", kind: "ask" },
    ],
  },
  salesforce: {
    provider: "Salesforce",
    blurb: "Look up accounts, contacts and opportunities, and keep them current",
    can: [
      { text: "Read accounts, contacts and opportunities", kind: "read" },
      { text: "Create and update records", kind: "write" },
      { text: "Delete records", kind: "ask" },
    ],
  },
  zendesk: {
    provider: "Zendesk",
    blurb: "Read support tickets and draft answers",
    can: [
      { text: "Read tickets and customers", kind: "read" },
      { text: "Update tickets and add notes", kind: "write" },
      { text: "Reply to customers or delete", kind: "ask" },
    ],
  },
  intercom: {
    provider: "Intercom",
    blurb: "Read conversations and contacts, and draft replies",
    can: [
      { text: "Read conversations and contacts", kind: "read" },
      { text: "Tag and update contacts", kind: "write" },
      { text: "Reply to customers or close", kind: "ask" },
    ],
  },
  stripe: {
    provider: "Stripe",
    blurb: "See payments, customers and subscriptions",
    can: [
      { text: "Read payments, customers and invoices", kind: "read" },
      { text: "Create customers and draft invoices", kind: "write" },
      { text: "Charge, refund or cancel", kind: "ask" },
    ],
  },
  google_maps: {
    provider: "Google",
    blurb: "Find places, phone numbers, hours and directions",
    can: [
      { text: "Search places and read details", kind: "read" },
      { text: "Get directions and travel times", kind: "read" },
    ],
  },
};

/** The apps shown before the backend answers (and in the demo), in the catalog's order: the
 *  backend's own list, exported with the marketplace (`polly_backend.marketplace.export`). */
export const APP_NAMES: readonly [string, string][] = (catalog.apps as { slug: string; name: string }[]).map((a) => [a.slug, a.name]);

/**
 * Brand marks in `public/logos/`. Gmail, Notion, Slack, Drive and Composio come from slice-ai's
 * Mac app; Linear (recoloured to its brand #5E6AD2), Gemini and Daytona from logos.composio.dev;
 * Google Cloud from Google's product icons (gstatic). The marketplace's other apps (Outlook to Exa, and Teams to Maps)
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
  microsoft_teams: "./logos/microsoft_teams.svg",
  dropbox: "./logos/dropbox.svg",
  one_drive: "./logos/one_drive.svg",
  googleslides: "./logos/googleslides.svg",
  excel: "./logos/excel.svg",
  confluence: "./logos/confluence.svg",
  clickup: "./logos/clickup.svg",
  monday: "./logos/monday.svg",
  gitlab: "./logos/gitlab.svg",
  instagram: "./logos/instagram.svg",
  salesforce: "./logos/salesforce.svg",
  zendesk: "./logos/zendesk.svg",
  intercom: "./logos/intercom.svg",
  stripe: "./logos/stripe.svg",
  google_maps: "./logos/google_maps.svg",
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
