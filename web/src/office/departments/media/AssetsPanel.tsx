// The editor's left panel: what the piece is made of, as folders, with a search over them.
//
//   Files            the rendered file and its cover, each with a download
//   In this video    the media and words the composition uses (from the render report), by kind;
//                    a row selects its clip on the timeline and moves to its start
//   Sizes            (posters) the other posters made for the same brief; a row opens one
//   From the brief   the files the job started from
//   Versions         every version with its state; a row shows that version

import { type ReactNode, useMemo, useState } from "react";
import { useDepartments } from "../departmentStore";
import { deptUi } from "../deptUi";
import { ItemPicture } from "../ItemPicture";
import { MEDIA_STATE_WORD } from "../interior/mediaScreen";
import type { Department, Item, MediaGroup, RenderReport } from "../types";
import { clock, groupOf, type Work } from "../work";
import { Icon, type IconName } from "../editors/icons";
import { downloadPart, exportName } from "./exportFile";

type Props = {
  dept: Department;
  work: Work;
  item: Item;
  group: MediaGroup;
  report: RenderReport | null;
  shownIndex: number;
  onVersion(index: number): void;
  /** An element of the composition picked: select its clip, and move to `at` (its start). */
  onPickElement(id: string, at: number | null): void;
};

type Kind = { word: string; icon: IconName; tags: RegExp };
const KINDS: Kind[] = [
  { word: "Footage", icon: "film", tags: /^video$/ },
  { word: "Images", icon: "image", tags: /^(img|picture|svg|canvas|image)$/ },
  { word: "Sound", icon: "volume", tags: /^audio$/ },
  { word: "Words", icon: "text", tags: /.*/ },
];

export function AssetsPanel({ work, item, group, report, shownIndex, onVersion, onPickElement }: Props) {
  const { data } = useDepartments();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const match = (s: string) => !q || s.toLowerCase().includes(q);
  const ready = item.state !== "making" && !!item.file;
  const format = work.job?.format;

  // The composition's elements (not its scenes), each once, sorted into kinds.
  const elements = useMemo(() => {
    if (!report) return [];
    const scenes = new Set(report.scenes.map((s) => s.id).filter(Boolean));
    const seen = new Map<string, { id: string; label: string; from: number; to: number; tag: string }>();
    for (const e of report.elements ?? []) if (!e.scene && !scenes.has(e.id)) seen.set(e.id, { id: e.id, label: e.label || e.id, from: e.from, to: e.to, tag: e.tag ?? "" });
    if (!seen.size) for (const s of report.scenes) for (const e of s.elements) if (!seen.has(e.id)) seen.set(e.id, { id: e.id, label: e.label || e.id, from: e.from ?? s.from, to: e.to ?? s.to, tag: e.tag ?? "" });
    return [...seen.values()].sort((a, b) => a.from - b.from);
  }, [report]);
  const byKind = KINDS.map((k, i) => ({ ...k, list: elements.filter((e) => k.tags.test(e.tag) && !KINDS.slice(0, i).some((o) => o.tags.test(e.tag)) && match(e.label)) })).filter((k) => k.list.length);

  // Posters: the other pieces of the same job (its sizes and options), newest version of each.
  const siblings = useMemo(() => {
    if (group !== "posters") return [];
    const best = new Map<string, Item>();
    for (const i of Object.values(data.items)) {
      if (i.jobId !== item.jobId || groupOf(i.kind) !== "posters" || i.archivedAt != null) continue;
      const seen = best.get(i.group || i.id);
      if (!seen || i.version > seen.version) best.set(i.group || i.id, i);
    }
    return [...best.values()].sort((a, b) => a.createdAt - b.createdAt);
  }, [data.items, item.jobId, group]);

  const inputs = (work.job?.inputs ?? []).filter((i) => match(i.name || i.ref));
  const mainName = exportName(item, "main", group === "posters" ? "image/svg" : "");
  const files = ready
    ? [
        { name: mainName, meta: group === "video" ? [format?.seconds ? clock(report?.duration || format.seconds) : "", report ? `${report.width}×${report.height}` : ""].filter(Boolean).join(" · ") : format ? `${format.width}×${format.height}` : "", icon: (group === "video" ? "film" : "poster") as IconName, part: "main" as const },
        ...(item.cover ? [{ name: exportName(item, "cover", "image/png").replace(/(-v\d+)\./, "$1-cover."), meta: "Cover still", icon: "image" as IconName, part: "cover" as const }] : []),
      ].filter((f) => match(f.name))
    : [];

  return (
    <aside className="mse-assets mse-card" aria-label="Assets">
      <header className="mse-assets-head">
        <h3>Assets</h3>
        <span className="mse-quiet">{group === "video" ? (report ? `${elements.length} in the video` : "") : `${siblings.length} ${siblings.length === 1 ? "size" : "sizes"}`}</span>
      </header>
      <label className="mse-search">
        <Icon name="search" size={15} />
        <input type="search" value={query} placeholder="Search" aria-label="Search assets" tabIndex={-1} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (e.currentTarget as HTMLInputElement).blur()} />
      </label>
      <div className="mse-assets-scroll">
        {files.length > 0 && (
          <Folder word="Files" count={files.length}>
            {files.map((f) => (
              <Row key={f.part} icon={f.icon} word={f.name} meta={f.meta} stacked action={{ icon: "download", word: `Download ${f.name}`, run: () => void downloadPart(item, f.part) }} />
            ))}
          </Folder>
        )}
        {byKind.map((k) => (
          <Folder key={k.word} word={k.word} count={k.list.length}>
            {k.list.map((e) => (
              <Row key={e.id} icon={k.icon} word={e.label} meta={`${clock(e.from, true)} – ${clock(e.to, true)}`} onClick={() => onPickElement(e.id, e.from)} tone={k.word} />
            ))}
          </Folder>
        ))}
        {siblings.length > 1 && (
          <Folder word="Sizes" count={siblings.length}>
            <div className="mse-sizes">
              {siblings.map((s) => {
                const f = data.jobs[s.jobId]?.format;
                return (
                  <button key={s.id} type="button" tabIndex={-1} className="mse-size" data-current={(s.group || s.id) === work.group || undefined} onClick={() => deptUi.openWork(s.group || s.id)} title={s.brief}>
                    <ItemPicture item={s} size="sm" />
                    <span>{f && f.width ? `${f.width}×${f.height}` : `v${s.version}`}</span>
                  </button>
                );
              })}
            </div>
          </Folder>
        )}
        {inputs.length > 0 && (
          <Folder word="From the brief" count={inputs.length}>
            {inputs.map((i) => (
              <Row key={`${i.source}:${i.ref}`} icon={i.source === "item" ? "layers" : "file"} word={i.name || i.ref} meta={i.source === "upload" ? "Your file" : i.source === "item" ? "Earlier piece" : "From an app"} />
            ))}
          </Folder>
        )}
        <Folder word="Versions" count={work.versions.length} open>
          {work.versions.map((v, i) => (
            <button key={v.id} type="button" tabIndex={-1} className="mse-version" data-current={i === shownIndex || undefined} onClick={() => onVersion(i)}>
              <span className="mse-version-pic">
                <ItemPicture item={v} size="sm" />
              </span>
              <span className="mse-version-text">
                <b>
                  Version {v.version}
                  {i === 0 && <span className="mse-quiet"> · newest</span>}
                </b>
                <span data-state={v.state}>{MEDIA_STATE_WORD[v.state]}</span>
              </span>
            </button>
          ))}
        </Folder>
        {!files.length && !byKind.length && q && <p className="mse-quiet mse-assets-none">Nothing matches “{query.trim()}”.</p>}
      </div>
      <footer className="mse-assets-foot">
        <Icon name="chat" size={14} />
        <span>{group === "video" ? "For new footage, images or music, ask the maker in chat." : "For new pictures, words or sizes, ask the maker in chat."}</span>
      </footer>
    </aside>
  );
}

function Folder({ word, count, open = true, children }: { word: string; count: number; open?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  return (
    <section className="mse-folder" data-open={shown || undefined}>
      <button type="button" tabIndex={-1} className="mse-folder-head" aria-expanded={shown} onClick={() => setShown(!shown)}>
        <span className="mse-folder-caret" aria-hidden>
          <Icon name="chevron" size={13} />
        </span>
        <Icon name="folder" size={15} />
        <span className="mse-folder-word">{word}</span>
        <span className="mse-quiet">{count}</span>
      </button>
      {shown && <div className="mse-folder-body">{children}</div>}
    </section>
  );
}

function Row({ icon, word, meta, onClick, action, tone, stacked }: { icon: IconName; word: string; meta?: string; onClick?(): void; action?: { icon: IconName; word: string; run(): void }; tone?: string; stacked?: boolean }) {
  return (
    <div className="mse-row" data-tone={tone} data-click={onClick ? true : undefined} data-stacked={stacked || undefined}>
      <button type="button" tabIndex={-1} className="mse-row-hit" onClick={onClick} disabled={!onClick} title={word}>
        <span className="mse-row-icon" aria-hidden>
          <Icon name={icon} size={14} />
        </span>
        <span className="mse-row-word">{word}</span>
        {meta && <span className="mse-row-meta">{meta}</span>}
      </button>
      {action && (
        <button type="button" tabIndex={-1} className="mse-row-action" aria-label={action.word} title={action.word} onClick={action.run}>
          <Icon name={action.icon} size={14} />
        </button>
      )}
    </div>
  );
}
