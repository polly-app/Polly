// "Add from link" in the Marketplace. Paste a share link (or arrive with one from the Mac app's
// `polly://agent/<id>`) and the agent's pass fills in beside it as soon as the link reads: who it
// is, its apps, skills and schedules. "Review and add" opens it in the hire sheet with everything
// it comes with; adding puts a copy in this office, on this office's own harness and apps.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TONES } from "../agents/banner/pattern";
import { useEscape } from "../hub/escape";
import { hubStore } from "../hub/hubStore";
import { HireSheet } from "../marketplace/HireSheet";
import type { Catalog } from "../marketplace/types";
import { useApps } from "../marketplace/useMarket";
import { AgentPass } from "./AgentPass";
import { type AddedShared, type OpenedShare, shareIdOf } from "./types";
import "../skills/skills.css";
import "./sharing.css";

type Props = { catalog: Catalog; link?: string; onClose: () => void };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function AddFromLink({ catalog, link: given = "", onClose }: Props) {
  const [link, setLink] = useState(given);
  const [opened, setOpened] = useState<OpenedShare | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const asked = useRef("");
  const apps = useApps();
  const appName = (slug: string) => apps[slug]?.name ?? catalog.apps?.find((a) => a.slug === slug)?.name ?? slug;
  useEscape(() => {
    if (!reviewing) onClose();
  });

  // Reads the link as soon as it looks like one: pasted, typed, or handed over by the app.
  useEffect(() => {
    const text = link.trim();
    const id = shareIdOf(text);
    if (!id) {
      setOpened(null);
      setProblem(text && text.length > 12 ? "That is not a Polly agent link. It looks like https://d2xls5n65cxffj.cloudfront.net/a/…" : "");
      return;
    }
    if (asked.current === id) return;
    asked.current = id;
    setProblem("");
    setOpened(null);
    setBusy(true);
    let live = true;
    let done = false;
    const t = window.setTimeout(() => {
      hubStore
        .request<OpenedShare>("POST", "/shared/open", { link: text })
        .then(
          (o) => {
            done = true;
            if (live) setOpened(o);
          },
          (e: unknown) => {
            done = true;
            asked.current = "";
            if (live) setProblem(e instanceof Error ? e.message : "The link could not be opened.");
          },
        )
        .finally(() => live && setBusy(false));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
      // Not read yet: the same link must be read again when it comes back.
      if (!done) asked.current = "";
      setBusy(false);
    };
  }, [link]);

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setLink(text.trim());
    } catch {
      setProblem("Polly could not read the clipboard. Paste with ⌘V instead.");
    }
  };

  if (opened && reviewing) {
    return (
      <HireSheet
        template={opened.template}
        catalog={catalog}
        onClose={onClose}
        shared={{
          instructions: opened.instructions,
          skills: opened.skills,
          droppedSchedules: opened.droppedSchedules,
          add: () => hubStore.request<AddedShared>("POST", "/shared/add", { link: opened.link }),
        }}
      />
    );
  }

  const t = opened?.template;
  const tint = TONES[t?.accent ?? "purple"]?.[1] ?? "#7d6ff5";
  const screen = typeof document === "undefined" ? null : document.querySelector(".hub-screen");
  const sheet = (
    <div className="mk-sheet-wrap" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sh-sheet" data-mode="add" role="dialog" aria-modal="true" aria-label="Add an agent from a link" style={{ ["--sh-tint" as string]: tint }} data-empty={!t || undefined}>
        <aside className="sh-stage">
          {t ? (
            <AgentPass
              key={opened!.id}
              name={t.name}
              title={t.title}
              summary={t.profile.summary}
              look={t.look}
              banner={{ color: t.accent, pattern: t.pattern }}
              seed={opened!.id}
              apps={t.apps.map((a) => a.app)}
              skills={opened!.skills.length}
              schedules={t.schedules.length}
              appName={appName}
              stub={{ kind: "link", link: opened!.link }}
            />
          ) : (
            <AgentPass name="" title="" look="" banner={{ color: "purple", pattern: "dither" }} seed="add" apps={[]} skills={0} schedules={0} stub={{ kind: "none", text: busy ? "Reading the link…" : "Waiting for a link" }} ghost />
          )}
          <p className="sh-stage-note">{t ? "Shared with a link. Polly has not checked it." : "Who the link brings shows here."}</p>
        </aside>

        <div className="sh-main">
          <header className="sh-head">
            <div>
              <span className="sh-kicker">
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden className="sh-glyph">
                  <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9" />
                </svg>
                Add from link
              </span>
              <h2>Add an agent someone shared</h2>
            </div>
            <button type="button" className="sh-close" tabIndex={-1} onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <p className="sh-lead">Paste the link. You'll see everything the agent comes with before it joins, and it uses your own apps and harness.</p>

          <div className="sh-paste" data-state={opened ? "ok" : problem ? "bad" : busy ? "busy" : undefined}>
            <input
              autoFocus
              value={link}
              spellCheck={false}
              placeholder="https://d2xls5n65cxffj.cloudfront.net/a/…"
              aria-label="Share link"
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && opened) setReviewing(true);
              }}
            />
            {!link.trim() ? (
              <button type="button" className="sh-btn" tabIndex={-1} onClick={() => void paste()}>
                Paste
              </button>
            ) : (
              <button type="button" className="sh-link-btn" tabIndex={-1} onClick={() => (setLink(""), (asked.current = ""))}>
                Clear
              </button>
            )}
          </div>
          {problem && (
            <p className="sh-problem" role="alert">
              {problem}
            </p>
          )}

          {t ? (
            <div className="sh-found">
              <span className="sh-kicker">Ready to review</span>
              <p>
                <b>{t.name}</b>
                {t.title ? `, ${t.title}` : ""}. {t.apps.length ? `Uses ${t.apps.map((a) => appName(a.app)).join(", ")}. ` : ""}
                {opened!.skills.length ? `Comes with ${plural(opened!.skills.length, "skill")}. ` : ""}
                {t.schedules.length ? `${plural(t.schedules.length, "schedule")}, paused until you switch them on.` : ""}
              </p>
            </div>
          ) : (
            <ol className="sh-how">
              <li>
                <b>Paste</b>
                <span>A link that starts with d2xls5n65cxffj.cloudfront.net/a/</span>
              </li>
              <li>
                <b>Review</b>
                <span>Its instructions, apps, skills and schedules, all shown first</span>
              </li>
              <li>
                <b>Add</b>
                <span>It joins your office; you connect your own apps when it asks</span>
              </li>
            </ol>
          )}

          <footer className="sh-foot">
            <div className="sh-foot-row">
              <span className="sh-grow" />
              <button type="button" className="sh-btn" tabIndex={-1} onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="sh-btn is-go" tabIndex={-1} disabled={!opened} onClick={() => setReviewing(true)}>
                {busy ? "Reading…" : "Review and add"}
              </button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
  return screen ? createPortal(sheet, screen) : sheet;
}
