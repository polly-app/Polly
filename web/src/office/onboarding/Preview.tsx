// The office as it is being set up, beside the steps: your badge, the people (new hires come in
// tinted), the harness, the apps and the rules. A picture only: nothing in it takes focus.

import { useEffect, useRef, useState } from "react";
import { HarnessLogo } from "../agents/HarnessLogo";
import { Banner } from "../agents/banner/Banner";
import type { HarnessSetup, HarnessStatus } from "../agents/types";
import { AppIcon } from "../apps/appIcons";
import type { App } from "../apps/types";
import { AUTO } from "../harness/HarnessForm";
import { Face } from "../hub/Face";
import type { Template } from "../marketplace/types";
import type { Draft } from "./Onboarding";
import type { Step } from "./plan";
import type { OfficeStaff } from "./staff";
import { PixelCanvas } from "../../overlay/notch/PixelCanvas";
import { drawMascot, MASCOT } from "../../overlay/notch/pixels";
import { permsLine, useMacPermissions } from "../settings/macPermissions";

function useClock(timeZone: string): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: timeZone || undefined }).format(now);
  } catch {
    return "";
  }
}

const zoneCity = (tz: string): string => tz.split("/").pop()?.replace(/_/g, " ") ?? "";

export function Preview({
  draft,
  call,
  work,
  staff,
  hired,
  templates,
  step,
  harness,
  setup,
  linked,
  companionOn,
}: {
  draft: Draft;
  call: string;
  work: string;
  staff: OfficeStaff;
  hired: Record<string, string>;
  templates: Template[];
  step: Step;
  harness: HarnessStatus | null;
  setup: HarnessSetup | null;
  linked: App[];
  companionOn: boolean | null;
}) {
  const perms = useMacPermissions();
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      return "";
    }
  })();
  const clock = useClock(tz);
  // The part the step is about comes into view.
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.querySelector("[data-focus]")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [step]);
  // People already here, then the ones ticked (tinted until hired).
  const people = [...(staff.chief ? [{ ...staff.chief, name: "Chief" }] : []), ...staff.hq];
  const fresh = draft.picked
    .filter((id) => !staff.hiredTemplates.has(id))
    .map((id) => templates.find((t) => t.id === id))
    .filter((t): t is Template => !!t);
  const studioCount = staff.studios.reduce((n, s) => n + s.people.length, 0);
  const total = people.length + studioCount + fresh.length;
  const rules = draft.rules.split("\n").map((l) => l.trim()).filter(Boolean);
  const model = setup && setup.model !== AUTO ? (setup.models?.find((m) => m.value === setup.model)?.name ?? setup.model) : "Auto model";

  return (
    <aside className="onb-preview" ref={root} aria-label="Your office, as you answer" inert>
      <div className="onb-badge" data-focus={step === "you" || step === "look" || undefined}>
        <Banner banner={{ color: "purple", pattern: "dither" }} seed={draft.name || "polly"} cell={4} className="onb-badge-art" />
        <span className="onb-badge-hole" aria-hidden />
        <span className="onb-badge-face">
          <Face avatar={draft.avatar} size="xxl" alive />
        </span>
        <div className="onb-badge-id">
          <b>{draft.name.trim() || "Your name"}</b>
          <span>{["Owner", work].filter(Boolean).join(" · ")}</span>
          <small>
            {call && call !== draft.name.trim() ? `Agents call you ${call}` : "Polly HQ"}
            {clock && ` · ${clock}${tz ? ` ${zoneCity(tz)}` : ""}`}
          </small>
        </div>
      </div>

      <section className="onb-pv" data-focus={step === "team" || step === "focus" || undefined}>
        <header>
          <span>Your people</span>
          <span>{total}</span>
        </header>
        <div className="onb-pv-faces">
          {people.map((p) => (
            <span key={p.id} className="onb-pv-face" title={p.name}>
              <Face avatar={p.avatar} size="lg" />
              <small>{p.name}</small>
            </span>
          ))}
          {fresh.map((t) => (
            <span key={t.id} className="onb-pv-face is-new" title={`${t.name}, ${t.title}`} data-hired={hired[t.id] ? true : undefined}>
              <Face avatar={t.look} size="lg" banner={{ color: t.accent, pattern: t.pattern }} seed={t.id} />
              <small>{t.name}</small>
            </span>
          ))}
        </div>
        {staff.studios.length > 0 && (
          <div className="onb-pv-studios">
            {staff.studios.map((s) => (
              <span key={s.id}>
                <span className="onb-pv-mini">
                  {s.people.slice(0, 3).map((p) => (
                    <Face key={p.id} avatar={p.avatar} size="xs" />
                  ))}
                </span>
                {s.name} · {s.people.length}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="onb-pv" data-focus={step === "harness" || undefined}>
        <header>
          <span>Runs on</span>
        </header>
        {harness ? (
          <p className="onb-pv-line">
            <HarnessLogo id={harness.id} name={harness.name} size={20} />
            <b>{harness.name}</b>
            <span>
              {model} · {setup?.effort && setup.effort !== AUTO ? `${setup.effort} effort` : "Auto effort"}
            </span>
          </p>
        ) : (
          <p className="onb-pv-empty">Choose a harness</p>
        )}
      </section>

      <section className="onb-pv" data-focus={step === "apps" || undefined}>
        <header>
          <span>Apps</span>
          {linked.length > 0 && <span>{linked.length}</span>}
        </header>
        {linked.length ? (
          <div className="onb-pv-apps">
            {linked.slice(0, 10).map((a) => (
              <AppIcon key={a.slug} slug={a.slug} name={a.name} size="sm" />
            ))}
          </div>
        ) : (
          <p className="onb-pv-empty">None connected yet</p>
        )}
      </section>

      <section className="onb-pv" data-focus={step === "rules" || undefined}>
        <header>
          <span>House rules</span>
          {rules.length > 0 && <span>{rules.length}</span>}
        </header>
        {rules.length ? (
          <ul className="onb-pv-rules">
            {rules.slice(0, 3).map((r) => (
              <li key={r}>{r}</li>
            ))}
            {rules.length > 3 && <li className="is-more">and {rules.length - 3} more</li>}
          </ul>
        ) : (
          <p className="onb-pv-empty">No rules yet</p>
        )}
      </section>

      <section className="onb-pv" data-focus={step === "companion" || undefined}>
        <header>
          <span>In the notch</span>
        </header>
        <p className="onb-pv-line onb-pv-notch" data-on={companionOn || undefined}>
          <i className="onb-pv-island">
            <PixelCanvas w={MASCOT.w} h={MASCOT.h} cell={1} running={false} tag={companionOn ? "on" : "off"} draw={(p, t) => drawMascot(p, companionOn ? "speaking" : "idle", t)} />
          </i>
          <b>{companionOn ? "Polly is on" : "Polly is off"}</b>
          <span>{companionOn ? `Control + Fn · ${permsLine(perms.perms)}` : companionOn === null ? "In the Mac app" : "Turn it on any time"}</span>
        </p>
      </section>
    </aside>
  );
}
