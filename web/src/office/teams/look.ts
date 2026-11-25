// How each person in a team chat looks: their character, banner and the colour of their name. A
// team agent is one of the tablet's agents (the real backend); in the demo, or for a person still
// on a proposal, the office picks a character from the id and name the same way it would.

import { useMemo } from "react";
import { bannerOf, TONES } from "../agents/banner/pattern";
import { useApps } from "../apps/appsStore";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent, Banner } from "../hub/contract";
import { useHub } from "../hub/hubStore";
import catalog from "../marketplace/catalog.json";
import { describe, timing as fullTiming } from "../schedules/timing";
import type { Timing } from "./types";

export type Look = { name: string; avatar: string; banner: Banner; colour: string; agent: Agent | null };

/** id (and a name for one the tablet does not know) to how they look. */
export function useLooks(): (id: string, name?: string) => Look {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  return useMemo(() => {
    const cache = new Map<string, Look>();
    return (id: string, name = "") => {
      const key = `${id}|${name}`;
      const hit = cache.get(key);
      if (hit) return hit;
      const known = data.agents.find((a) => a.id === id) ?? (id === "chief" ? data.agents.find((a) => a.role === "chief") : undefined) ?? null;
      const shell = known ?? ({ id, name, appearance: "", role: "member" } as Agent);
      const banner = bannerOf(shell);
      const look: Look = {
        name: known ? (known.role === "chief" ? "Chief of Staff" : known.name) : name,
        avatar: avatarOf(shell),
        banner,
        colour: TONES[banner.color][0],
        agent: known,
      };
      cache.set(key, look);
      return look;
    };
    // The look of an id changes only with the agents (and the characters they show as).
  }, [data.agents, avatarOf]);
}

/** Every app Polly offers, by slug: its name when the apps list has not loaded (the demo). */
const APP_NAMES = new Map((catalog.apps as { slug: string; name: string }[]).map((a) => [a.slug, a.name]));

/** App slug to its name and whether it is connected. */
export function useAppNames(): (slug: string) => { name: string; linked: boolean | null } {
  const apps = useApps();
  return useMemo(() => {
    const by = new Map(apps.apps.map((a) => [a.slug, a]));
    return (slug: string) => {
      const app = by.get(slug);
      if (app) return { name: app.name, linked: app.state === "linked" };
      return { name: APP_NAMES.get(slug) ?? slug.charAt(0).toUpperCase() + slug.slice(1), linked: null };
    };
  }, [apps.apps]);
}

/** "Every weekday at 10:00" for a routine's timing. */
export const sayTiming = (t: Timing): string => describe(fullTiming(t.every, { ...t, interval: t.interval ?? 1, at: t.at ?? null, days: t.days ?? [], dayOfMonth: t.dayOfMonth ?? null }));

/** "12:43", "Yesterday", "Mon", "3 Nov": when a post came, for the list. */
export function shortWhen(seconds: number, now = Date.now()): string {
  const d = new Date(seconds * 1000);
  const today = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(d)) / 86400000);
  if (days <= 0) return clock(seconds);
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** "12:43" in local time. */
export const clock = (seconds: number): string => {
  const d = new Date(seconds * 1000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** "Today", "Yesterday" or "Tuesday 25 November": the line between days in a chat. */
export function dayLabel(seconds: number, now = Date.now()): string {
  const d = new Date(seconds * 1000);
  const today = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}
