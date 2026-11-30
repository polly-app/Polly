// A shared agent as a pass: its banner with a lanyard slot, its face, name and title, what it does,
// the apps it uses and what it carries (apps, skills, schedules), and below a perforation the
// stub with its link. The same pass shows in the share sheet (exactly what others will see), in
// "Add from link" (who the link brings) and, drawn by the Worker, on the link's web page.

import { Banner } from "../agents/banner/Banner";
import { AppIcon } from "../apps/appIcons";
import "../apps/apps.css";
import { Face } from "../hub/Face";
import type { Banner as BannerSpec } from "../hub/contract";
import "./sharing.css";

export type PassStub = { kind: "none"; text?: string } | { kind: "link"; link: string; fresh?: boolean } | { kind: "loading" };

type Props = {
  name: string;
  title: string;
  summary?: string;
  look: string;
  banner: BannerSpec;
  seed: string;
  apps: string[];
  skills: number;
  schedules: number;
  stub: PassStub;
  appName?: (slug: string) => string;
  /** A pass still being filled in (a link being read): shapes only. */
  ghost?: boolean;
};

const APPS_SHOWN = 5;

/** `https://d2xls5n65cxffj.cloudfront.net/a/xZYa8E6A…` as host and id, for the stub. */
function splitLink(link: string): { host: string; id: string } {
  try {
    const u = new URL(link);
    return { host: u.host, id: u.pathname.replace(/^\/a\//, "") };
  } catch {
    return { host: "", id: link };
  }
}

export function AgentPass({ name, title, summary, look, banner, seed, apps, skills, schedules, stub, appName = (s) => s, ghost = false }: Props) {
  const stats: [number, string, string][] = [
    [apps.length, "app", "apps"],
    [skills, "skill", "skills"],
    [schedules, "schedule", "schedules"],
  ];
  return (
    <article className="ps-pass" data-ghost={ghost || undefined} aria-label={ghost ? "Reading the link" : `${name}, ${title}`}>
      <div className="ps-pass-art">
        <Banner banner={banner} seed={seed} cell={4} />
        <span className="ps-pass-slot" aria-hidden />
      </div>
      <div className="ps-pass-face">{ghost || !look ? <span className="ps-pass-noface" aria-hidden /> : <Face avatar={look} size="xxl" banner={banner} seed={seed} />}</div>
      <div className="ps-pass-id">
        <b>{ghost ? <span className="ps-bar is-wide" /> : name}</b>
        <span>{ghost ? <span className="ps-bar" /> : title || "Agent"}</span>
        {!ghost && summary && <p>{summary}</p>}
      </div>
      {!ghost && apps.length > 0 && (
        <ul className="ps-pass-apps" aria-label="Apps">
          {apps.slice(0, APPS_SHOWN).map((slug) => (
            <li key={slug} title={appName(slug)}>
              <AppIcon slug={slug} name={appName(slug)} size="sm" />
            </li>
          ))}
          {apps.length > APPS_SHOWN && <li className="ps-pass-more">+{apps.length - APPS_SHOWN}</li>}
        </ul>
      )}
      <dl className="ps-pass-stats">
        {stats.map(([n, one, many]) => (
          <div key={one}>
            <dt>{n === 1 ? one : many}</dt>
            <dd>{ghost ? "–" : n}</dd>
          </div>
        ))}
      </dl>
      <div className="ps-pass-stub" data-kind={stub.kind} data-fresh={(stub.kind === "link" && stub.fresh) || undefined}>
        <span className="ps-pass-label">Share link</span>
        {stub.kind === "link" ? (
          <span className="ps-pass-link" title={stub.link}>
            <span>{splitLink(stub.link).host}/a/</span>
            <b>{splitLink(stub.link).id}</b>
          </span>
        ) : stub.kind === "loading" ? (
          <span className="ps-pass-link is-quiet">Making the link…</span>
        ) : (
          <span className="ps-pass-link is-quiet">{stub.text ?? "No link yet"}</span>
        )}
      </div>
    </article>
  );
}
