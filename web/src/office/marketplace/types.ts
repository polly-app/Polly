// The marketplace on the wire (the backend's `marketplace/models.py`): ready-made agents set up by
// Polly, and what hiring one takes. `catalog.json` is the same data for the demo.

import type { Agent, AgentProfile, BannerColor, BannerPattern, ComputerAccess } from "../hub/contract";
import type { Timing } from "../schedules/types";

export type Group = "work" | "life";
export type Level = "read" | "write";

export type TemplateApp = { app: string; level: Level; why: string };
/** The timing may leave out defaults (`{ every: "weekdays", at: "08:00" }`). */
export type TemplateSchedule = { name: string; message: string; timing: Partial<Timing> & { every: Timing["every"] }; on: boolean };
export type StudioSeat = { kind: "ui-studio" | "media-studio"; title: string; makes: boolean; tools: string[] };

export type Template = {
  id: string;
  version: number;
  group: Group;
  category: string;
  name: string;
  title: string;
  look: string;
  accent: BannerColor;
  pattern: BannerPattern;
  profile: AgentProfile;
  apps: TemplateApp[];
  computer: ComputerAccess;
  starters: string[];
  schedules: TemplateSchedule[];
  harnessHint: "any" | "code";
  wantsFolder: boolean;
  studio: StudioSeat | null;
  where: string;
};

export type Category = { id: string; name: string; group: Group };
export type AppInfo = { slug: string; name: string; group: string };
export type Catalog = { templates: Template[]; categories: Category[]; apps?: AppInfo[] };

export type Hire = { name?: string; look?: string; harness?: string; folder?: string; apps?: string[]; schedules?: number[] };
export type Hired = { agent: Agent; toLink: string[]; schedules: number };
