// The references moodboard: pictures the user drops in, links with a note, other designs. Agents
// read them; any card can be dragged onto the canvas.

import { useRef, useState } from "react";
import type { Reference } from "../../../shared/design/types";
import { REF_MIME } from "../Canvas";
import { useCtl, useEditor } from "../store";
import { IconButton, TextField } from "./fields";
import { Icon } from "./icons";

export type DesignChoice = { id: string; name: string };

export function References({ designs }: { designs: DesignChoice[] }) {
  const ctl = useCtl();
  const refs = useEditor((s) => s.doc.references);
  const readOnly = useEditor((s) => s.readOnly);
  const [adding, setAdding] = useState<"link" | "design" | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="de-refs">
      <div className="de-panel-head">
        <span className="de-panel-title">References</span>
      </div>
      {!readOnly && (
        <div className="de-ref-add">
          <button type="button" className="de-btn is-small" onClick={() => file.current?.click()}>
            <Icon name="image" size={14} /> Picture
          </button>
          <button type="button" className="de-btn is-small" aria-pressed={adding === "link"} onClick={() => setAdding(adding === "link" ? null : "link")}>
            <Icon name="link" size={14} /> Link
          </button>
          <button type="button" className="de-btn is-small" aria-pressed={adding === "design"} onClick={() => setAdding(adding === "design" ? null : "design")}>
            <Icon name="design" size={14} /> Design
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              files.forEach((f) => void ctl.addImageReference(f));
            }}
          />
        </div>
      )}
      {adding === "link" && <LinkForm onDone={() => setAdding(null)} />}
      {adding === "design" && <DesignForm designs={designs} onDone={() => setAdding(null)} />}
      {!refs.length && !adding && <p className="de-empty">Gather what this design should feel like: pictures, links with a note, other designs. Agents read them before they start.</p>}
      <div className="de-ref-grid">
        {refs.map((r) => (
          <RefCard key={r.id} r={r} editing={editing === r.id} onEdit={() => setEditing(editing === r.id ? null : r.id)} readOnly={readOnly} />
        ))}
      </div>
    </div>
  );
}

function RefCard({ r, editing, onEdit, readOnly }: { r: Reference; editing: boolean; onEdit(): void; readOnly: boolean }) {
  const ctl = useCtl();
  useEditor((s) => s.assetsVersion);
  const host = (() => {
    try {
      return r.url ? new URL(r.url).host : "";
    } catch {
      return r.url ?? "";
    }
  })();
  return (
    <div
      className="de-ref"
      data-kind={r.kind}
      draggable={!readOnly}
      title="Drag onto the canvas"
      onDragStart={(e) => {
        e.dataTransfer.setData(REF_MIME, r.id);
        e.dataTransfer.effectAllowed = "copy";
      }}
    >
      {r.kind === "image" && r.asset ? (
        <div className="de-ref-pic" style={{ backgroundImage: `url("${ctl.assetUrl(r.asset)}")` }} />
      ) : (
        <div className="de-ref-mark">
          <Icon name={r.kind === "link" ? "link" : "design"} size={18} />
        </div>
      )}
      <div className="de-ref-text">
        <b>{r.title || (r.kind === "link" ? host : r.kind === "design" ? "Design" : "Picture")}</b>
        {r.kind === "link" && <span className="de-quiet">{host}</span>}
        {r.kind === "design" && <span className="de-quiet">design:{r.itemId}</span>}
        {r.note && !editing && <p>{r.note}</p>}
      </div>
      {!readOnly && (
        <span className="de-ref-acts">
          <IconButton icon="edit" title="Edit" size={14} onClick={onEdit} />
          <IconButton icon="trash" title="Remove" size={14} onClick={() => ctl.commit([{ op: "ref.remove", id: r.id }])} />
        </span>
      )}
      {editing && (
        <div className="de-ref-edit">
          <TextField value={r.title} placeholder="Title" onChange={(title) => ctl.commit([{ op: "ref.update", id: r.id, set: { title } }])} />
          <TextField value={r.note} placeholder="What to take from it" multiline onChange={(note) => ctl.commit([{ op: "ref.update", id: r.id, set: { note } }])} />
        </div>
      )}
    </div>
  );
}

function LinkForm({ onDone }: { onDone(): void }) {
  const ctl = useCtl();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const ok = /^https?:\/\/\S+\.\S+/.test(url.trim());
  return (
    <form
      className="de-ref-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        ctl.addReference({ kind: "link", url: url.trim(), title: title.trim(), note: note.trim() });
        onDone();
      }}
    >
      <input className="de-input" autoFocus placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="de-input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="de-input de-textarea" placeholder="What to take from it" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="de-form-actions">
        <button type="button" className="de-btn is-small" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="de-btn is-dark is-small" disabled={!ok}>
          <Icon name="plus" size={13} />
          Add link
        </button>
      </div>
    </form>
  );
}

function DesignForm({ designs, onDone }: { designs: DesignChoice[]; onDone(): void }) {
  const ctl = useCtl();
  const [value, setValue] = useState("");
  const typed = value.trim().replace(/^design:/, "").split("/")[0];
  return (
    <form
      className="de-ref-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!typed) return;
        const known = designs.find((d) => d.id === typed);
        ctl.addReference({ kind: "design", itemId: typed, title: known?.name ?? typed, note: "" });
        onDone();
      }}
    >
      {designs.length > 0 && (
        <div className="de-ref-choices">
          {designs.map((d) => (
            <button
              key={d.id}
              type="button"
              className="de-ref-choice"
              onClick={() => {
                ctl.addReference({ kind: "design", itemId: d.id, title: d.name, note: "" });
                onDone();
              }}
            >
              <Icon name="design" size={14} /> {d.name}
            </button>
          ))}
        </div>
      )}
      <input className="de-input" autoFocus={!designs.length} placeholder="Paste a design reference (design:…)" value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="de-form-actions">
        <button type="button" className="de-btn is-small" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="de-btn is-dark is-small" disabled={!typed}>
          <Icon name="plus" size={13} />
          Add design
        </button>
      </div>
    </form>
  );
}
