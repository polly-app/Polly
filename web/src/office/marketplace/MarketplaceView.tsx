// The Marketplace tab: ready-made agents set up by Polly, by Work and Life and by category, with
// a search. A card opens the hire sheet; an agent already hired opens its profile instead. "Add
// from link" opens an agent someone shared, in the same sheet.

import { useEffect, useMemo, useState } from "react";
import { Banner } from "../agents/banner/Banner";
import { AppIcon } from "../apps/appIcons";
import "../apps/apps.css";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { HireSheet } from "./HireSheet";
import { chips, type Filter, matches, NO_FILTER, plural } from "./marketState";
import type { Group, Template } from "./types";
import { hiredFrom, useCatalog } from "./useMarket";
import { AddFromLink } from "../sharing/AddFromLink";
import { shareUi, usePendingShare } from "../sharing/shareUi";
import "./market.css";

const GROUPS: { id: Group | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "work", label: "Work" },
  { id: "life", label: "Life" },
];
const GROUP_LINE: Record<Group, string> = {
  work: "Engineers, designers, writers and marketers for what you're building.",
  life: "Help with your calendar, inbox, health, money, travel and home.",
};
const APPS_SHOWN = 3;

export function MarketplaceView() {
  const { data } = useHub();
  const catalog = useCatalog();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [hiring, setHiring] = useState<Template | null>(null);
  // "Add from link": open, with the link it came with (from the Mac app), if any.
  const [fromLink, setFromLink] = useState<{ link: string } | null>(null);
  const pending = usePendingShare();
  useEffect(() => {
    if (!pending) return;
    const link = shareUi.take();
    if (link) setFromLink({ link });
  }, [pending]);
  const appName = (slug: string) => catalog.apps?.find((a) => a.slug === slug)?.name ?? slug;
  const hired = useMemo(() => hiredFrom(data.agents), [data.agents]);

  const shown = catalog.templates.filter((t) => matches(t, filter, appName));
  const grouped = filter.group === "all" && !filter.category && !filter.query.trim();
  const sections: { id: string; title?: string; line?: string; items: Template[] }[] = grouped
    ? (["work", "life"] as Group[]).map((g) => ({ id: g, title: g === "work" ? "Work" : "Life", line: GROUP_LINE[g], items: shown.filter((t) => t.group === g) }))
    : [{ id: "results", items: shown }];

  return (
    <div className="mk">
      <Hero templates={catalog.templates} hiredCount={Object.keys(hired).length} />

      <div className="mk-tools" role="toolbar" aria-label="Filter the marketplace">
        <div className="mk-seg" role="radiogroup" aria-label="Kind">
          {GROUPS.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={filter.group === g.id} tabIndex={-1} onClick={() => setFilter({ ...filter, group: g.id, category: null })}>
              {g.label}
            </button>
          ))}
        </div>
        <label className="mk-search">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <input type="search" placeholder="Search by job, app or name" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
        </label>
        <button type="button" className="mk-btn" tabIndex={-1} onClick={() => setFromLink({ link: "" })} title="Add an agent someone shared with you">
          Add from link
        </button>
      </div>
      <div className="mk-chips" role="radiogroup" aria-label="Category">
        <button type="button" role="radio" className="mk-chip" aria-checked={filter.category === null} tabIndex={-1} onClick={() => setFilter({ ...filter, category: null })}>
          Everything
        </button>
        {chips(catalog.categories, catalog.templates, filter.group).map(({ category, count }) => (
          <button
            key={category.id}
            type="button"
            role="radio"
            className="mk-chip"
            aria-checked={filter.category === category.id}
            tabIndex={-1}
            onClick={() => setFilter({ ...filter, category: filter.category === category.id ? null : category.id })}
          >
            {category.name}
            <span>{count}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="mk-none">
          <b>No one matches “{filter.query.trim()}”.</b>
          <span>Try a job (“inbox”, “tests”), an app (“GitHub”), or ask the Chief of Staff to hire someone new.</span>
          <button type="button" className="mk-btn" tabIndex={-1} onClick={() => setFilter(NO_FILTER)}>
            Show everyone
          </button>
        </div>
      ) : (
        sections.map((section) => (
          <section key={section.id} className="mk-section" aria-label={section.title ?? "Results"}>
            {section.title && (
              <header className="mk-section-head">
                <div className="mk-section-text">
                  <h2>{section.title}</h2>
                  <p>{section.line}</p>
                </div>
                <span className="mk-section-count">{plural(section.items.length, "agent", "agents")}</span>
              </header>
            )}
            <ul className="mk-grid">
              {section.items.map((t) => (
                <li key={t.id}>
                  <TemplateCard template={t} hired={hired[t.id]?.length ?? 0} appName={appName} onOpen={() => setHiring(t)} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {hiring && <HireSheet template={hiring} catalog={catalog} onClose={() => setHiring(null)} />}
      {fromLink && <AddFromLink key={fromLink.link} catalog={catalog} link={fromLink.link} onClose={() => setFromLink(null)} />}
    </div>
  );
}

/** The top strip: a wide banner with a few faces from the catalog and what the place is. */
function Hero({ templates, hiredCount }: { templates: Template[]; hiredCount: number }) {
  const faces = templates.filter((_, i) => i % 3 === 0).slice(0, 6);
  return (
    <section className="mk-hero">
      <Banner className="mk-hero-banner" banner={{ color: "purple", pattern: "dither" }} seed="marketplace" cell={6} />
      <div className="mk-hero-text">
        <span className="mk-kicker">Made by Polly</span>
        <h2>Hire a ready-made agent</h2>
        <p>
          {templates.length} agents for work and life, each with its instructions, apps and schedules set up. Hire in a click; change anything on its
          profile later.
        </p>
        {hiredCount > 0 && <span className="mk-hero-note">{plural(hiredCount, "of them works", "of them work")} in your office</span>}
      </div>
      <ul className="mk-hero-faces" aria-hidden>
        {faces.map((t, i) => (
          <li key={t.id} style={{ ["--i" as string]: i }}>
            <Face avatar={t.look} size="xl" banner={{ color: t.accent, pattern: t.pattern }} seed={t.id} alive />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TemplateCard({ template: t, hired, appName, onOpen }: { template: Template; hired: number; appName: (slug: string) => string; onOpen: () => void }) {
  const [hover, setHover] = useState(false);
  const extra = t.apps.length - APPS_SHOWN;
  return (
    <article className="mk-card ag-hover" data-color={t.accent} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
      <button type="button" className="mk-card-hit" tabIndex={-1} onClick={onOpen} aria-label={`${t.name}, ${t.title}: see and hire`} />
      <div className="mk-card-top">
        <Banner className="mk-card-banner" banner={{ color: t.accent, pattern: t.pattern }} seed={t.id} cell={4} animate={hover} />
        {hired > 0 && <span className="mk-card-flag">In your office{hired > 1 ? ` · ${hired}` : ""}</span>}
        <Face avatar={t.look} size="xl" alive />
      </div>
      <div className="mk-card-body">
        <h3>
          {t.name}
          <span className="mk-role">{t.title}</span>
        </h3>
        <p>{t.profile.summary}</p>
      </div>
      <footer className="mk-card-foot">
        <span className="mk-card-apps" aria-label={`Uses ${t.apps.map((a) => appName(a.app)).join(", ")}`}>
          {t.apps.slice(0, APPS_SHOWN).map((a) => (
            <span key={a.app} title={`${appName(a.app)}: ${a.why}`}>
              <AppIcon slug={a.app} name={appName(a.app)} size="xs" />
            </span>
          ))}
          {extra > 0 && <span className="mk-more">+{extra}</span>}
        </span>
        {t.schedules.length > 0 && (
          <span className="mk-card-meta" title={t.schedules.map((r) => r.name).join(", ")}>
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
              <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
              <path d="M8 5v3.2l2 1.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            {plural(t.schedules.length, "schedule")}
          </span>
        )}
        {t.studio && <span className="mk-card-meta">{t.where.replace("Works in the ", "")}</span>}
        <span className="mk-card-go">{hired > 0 ? "Hire again" : "Hire"}</span>
      </footer>
    </article>
  );
}

/** The People tab's way in when the office is empty or someone new is wanted. */
export function OpenMarketplaceButton({ label = "Open the Marketplace" }: { label?: string }) {
  return (
    <button type="button" className="mk-btn is-go mk-open" tabIndex={-1} onClick={() => hubUi.setTab("market")}>
      {label}
    </button>
  );
}
