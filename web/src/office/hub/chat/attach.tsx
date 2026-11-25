// Attaching files in a chat, shared by an agent's chat and a team's: the paperclip button, paste
// and drag-and-drop, the tray of what is attached above the text (uploaded straight away, so
// sending is quick), and the files in a sent message (pictures as thumbnails, the rest as cards
// that download on click).

import { type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { FileRef } from "../../agents/types";
import "./attach.css";

/** As the backend's `attachments.py`. */
export const FILE_LIMIT = 50 * 1024 * 1024;
export const MAX_FILES = 10;

export type Attached = {
  key: string;
  file: File;
  /** A local picture of an image, for the tray. */
  preview: string | null;
  state: "uploading" | "done" | "failed";
  ref: FileRef | null;
  error: string;
};

const isImage = (mime: string) => /^image\/(png|jpe?g|gif|webp|svg\+xml|heic|avif)$/i.test(mime);

export const sizeWords = (size: number): string =>
  size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${Math.round(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

/** A pasted picture has no useful name ("image.png"): give it the time it was pasted. */
function named(file: File): File {
  if (file.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(file.name)) return file;
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  const now = new Date();
  const t = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, "0")).join(".");
  return new File([file], `Pasted image ${t}.${ext}`, { type: file.type || "image/png" });
}

let counter = 0;

/**
 * The files attached to the message being written. `upload` sends one to the chat's backend and
 * gives back its reference; a message names the uploaded ones by `ids`.
 */
export function useAttachments(upload: ((file: File) => Promise<FileRef>) | null) {
  const [items, setItems] = useState<Attached[]>([]);
  const [notice, setNotice] = useState("");
  const live = useRef(items);
  live.current = items;
  // Previews are freed when the chat closes.
  useEffect(() => () => live.current.forEach((i) => i.preview && URL.revokeObjectURL(i.preview)), []);

  const patch = (key: string, change: Partial<Attached>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));

  const start = useCallback(
    (item: Attached) => {
      if (!upload) {
        patch(item.key, { state: "failed", error: "Attaching needs the office backend." });
        return;
      }
      upload(item.file).then(
        (ref) => patch(item.key, { state: "done", ref, error: "" }),
        (e: unknown) => patch(item.key, { state: "failed", error: e instanceof Error ? e.message : "Could not attach." }),
      );
    },
    [upload],
  );

  const add = useCallback(
    (files: readonly File[]) => {
      setNotice("");
      const room = MAX_FILES - live.current.length;
      const picked = files.slice(0, Math.max(0, room)).map(named);
      const notes: string[] = [];
      if (files.length > room) notes.push(`At most ${MAX_FILES} files on one message.`);
      const fresh: Attached[] = [];
      for (const file of picked) {
        if (file.size > FILE_LIMIT) {
          notes.push(`${file.name} is over ${FILE_LIMIT / 1024 / 1024} MB.`);
          continue;
        }
        if (file.size === 0) {
          notes.push(`${file.name} is empty.`);
          continue;
        }
        fresh.push({ key: `att-${++counter}`, file, preview: isImage(file.type) ? URL.createObjectURL(file) : null, state: "uploading", ref: null, error: "" });
      }
      if (notes.length) setNotice(notes.join(" "));
      if (!fresh.length) return;
      setItems((list) => [...list, ...fresh]);
      fresh.forEach(start);
    },
    [start],
  );

  const remove = (key: string) =>
    setItems((list) => {
      const gone = list.find((i) => i.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((i) => i.key !== key);
    });
  const retry = (key: string) => {
    const item = live.current.find((i) => i.key === key);
    if (!item) return;
    patch(key, { state: "uploading", error: "" });
    start(item);
  };
  /** After sending: the tray empties (the sent message shows the files). */
  const clear = () => {
    live.current.forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    setItems([]);
    setNotice("");
  };
  /** Back into the tray when sending failed. */
  const restore = (kept: Attached[]) => setItems(kept.map((i) => ({ ...i, preview: i.preview && isImage(i.file.type) ? URL.createObjectURL(i.file) : null })));

  const uploading = items.some((i) => i.state === "uploading");
  const ids = items.flatMap((i) => (i.state === "done" && i.ref ? [i.ref.id] : []));
  return { items, ids, uploading, notice, add, remove, retry, clear, restore };
}

export type Attachments = ReturnType<typeof useAttachments>;

/**
 * The files in a paste (pictures copied from anywhere, files copied in Finder). Cells copied from
 * a spreadsheet or text from a document also bring a picture of themselves: that paste is text.
 */
export function pastedFiles(e: { clipboardData: DataTransfer | null }): File[] {
  const files = Array.from(e.clipboardData?.files ?? []);
  if (!files.length) return [];
  const text = e.clipboardData?.getData("text/plain") ?? "";
  const pictureOfText = /[\n\t]/.test(text.trim()) && files.every((f) => f.type.startsWith("image/"));
  return pictureOfText ? [] : files;
}

/** Drag-and-drop onto `area`: whether files are over it, and the handlers to spread on it. */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  return {
    over,
    handlers: {
      onDragEnter: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      },
      onDragLeave: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(files);
      },
    },
  };
}

/** Shown over the chat while files are dragged over it. */
export function DropVeil({ over, to }: { over: boolean; to: string }) {
  if (!over) return null;
  return (
    <div className="att-veil" aria-hidden>
      <div className="att-veil-card">
        <ClipGlyph size={22} />
        <b>Drop to attach</b>
        <span>Files go to {to} with your message</span>
      </div>
    </div>
  );
}

/** The paperclip: opens the file picker (the system's open panel in the Mac app). */
export function AttachButton({ onFiles, disabled, className = "att-btn" }: { onFiles: (files: File[]) => void; disabled?: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} tabIndex={-1} disabled={disabled} title="Attach files" aria-label="Attach files" onClick={() => input.current?.click()}>
        <ClipGlyph size={17} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

/** What is attached to the message being written. */
export function AttachTray({ att }: { att: Attachments }) {
  if (!att.items.length && !att.notice) return null;
  return (
    <div className="att-tray">
      {att.items.length > 0 && (
        <ul className="att-list">
          {att.items.map((i) => (
            <li key={i.key} className="att-item" data-state={i.state} data-kind={i.preview ? "image" : "file"} title={i.error || `${i.file.name} · ${sizeWords(i.file.size)}`}>
              {i.preview ? (
                <img className="att-thumb" src={i.preview} alt="" />
              ) : (
                <>
                  <FileBadge name={i.file.name} />
                  <span className="att-text">
                    <span className="att-name">{i.file.name}</span>
                    <span className="att-meta">{i.state === "failed" ? "Not attached" : i.state === "uploading" ? "Attaching…" : sizeWords(i.file.size)}</span>
                  </span>
                </>
              )}
              {i.state === "uploading" && <span className="att-busy" aria-label="Attaching" />}
              {i.state === "failed" && (
                <button type="button" className="att-retry" tabIndex={-1} onClick={() => att.retry(i.key)} title={`${i.error} Try again.`}>
                  Retry
                </button>
              )}
              <button type="button" className="att-x" tabIndex={-1} aria-label={`Remove ${i.file.name}`} onClick={() => att.remove(i.key)}>
                <svg viewBox="0 0 12 12" width="9" height="9" aria-hidden>
                  <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {att.notice && <p className="att-notice">{att.notice}</p>}
    </div>
  );
}

/**
 * The files of a sent message. `fetchFile` gets one by id with the chat's token (none in a demo
 * without a backend: the cards then only name the files).
 */
export function SentFiles({ files, fetchFile, align = "end" }: { files: readonly FileRef[]; fetchFile: ((id: string) => Promise<Blob>) | null; align?: "start" | "end" }) {
  if (!files.length) return null;
  const pictures = files.filter((f) => isImage(f.mime));
  const others = files.filter((f) => !isImage(f.mime));
  return (
    <div className="att-sent" data-align={align}>
      {pictures.length > 0 && (
        <div className="att-sent-pics" data-count={Math.min(pictures.length, 4)}>
          {pictures.map((f) => (
            <SentPicture key={f.id} file={f} fetchFile={fetchFile} />
          ))}
        </div>
      )}
      {others.map((f) => (
        <SentFile key={f.id} file={f} fetchFile={fetchFile} />
      ))}
    </div>
  );
}

function useBlobUrl(id: string, fetchFile: ((id: string) => Promise<Blob>) | null, eager: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [want, setWant] = useState(eager);
  useEffect(() => {
    if (!want || !fetchFile) return;
    let made: string | null = null;
    let gone = false;
    fetchFile(id).then(
      (blob) => {
        if (gone) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, fetchFile, want]);
  return { url, failed: failed || !fetchFile, load: () => setWant(true) };
}

function SentPicture({ file, fetchFile }: { file: FileRef; fetchFile: ((id: string) => Promise<Blob>) | null }) {
  const { url, failed } = useBlobUrl(file.id, fetchFile, true);
  const [big, setBig] = useState(false);
  if (failed && !url) return <SentFile file={file} fetchFile={null} />;
  return (
    <>
      <button type="button" className="att-pic" tabIndex={-1} onClick={() => url && setBig(true)} aria-label={`Open ${file.name}`} title={file.name}>
        {url ? <img src={url} alt={file.name} /> : <span className="att-pic-wait" />}
      </button>
      {big && url && (
        <div className="att-lightbox" role="dialog" aria-label={file.name} onClick={() => setBig(false)}>
          <img src={url} alt={file.name} />
        </div>
      )}
    </>
  );
}

function SentFile({ file, fetchFile }: { file: FileRef; fetchFile: ((id: string) => Promise<Blob>) | null }) {
  const [busy, setBusy] = useState(false);
  const save = () => {
    if (!fetchFile || busy) return;
    setBusy(true);
    fetchFile(file.id)
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      })
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return (
    <button type="button" className="att-card" tabIndex={-1} disabled={!fetchFile} onClick={save} title={fetchFile ? `Download ${file.name}` : file.name}>
      <FileBadge name={file.name} />
      <span className="att-text">
        <span className="att-name">{file.name}</span>
        <span className="att-meta">{busy ? "Downloading…" : `${kindOf(file.name)} · ${sizeWords(file.size)}`}</span>
      </span>
    </button>
  );
}

const KINDS: Record<string, string> = {
  pdf: "PDF",
  doc: "Word",
  docx: "Word",
  xls: "Excel",
  xlsx: "Excel",
  csv: "CSV",
  ppt: "PowerPoint",
  pptx: "PowerPoint",
  key: "Keynote",
  txt: "Text",
  md: "Markdown",
  json: "JSON",
  zip: "Zip",
  mp4: "Video",
  mov: "Video",
  webm: "Video",
  m4v: "Video",
  mp3: "Audio",
  wav: "Audio",
  m4a: "Audio",
  html: "HTML",
  svg: "SVG",
};
const extOf = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");
const kindOf = (name: string) => KINDS[extOf(name)] ?? (extOf(name) ? extOf(name).toUpperCase() : "File");
const TONE: Record<string, string> = { PDF: "red", Word: "blue", Excel: "green", CSV: "green", PowerPoint: "orange", Keynote: "blue", Video: "violet", Audio: "violet", Zip: "gray" };

/** A file's type, as a small tile with its extension. */
function FileBadge({ name }: { name: string }) {
  const ext = extOf(name).slice(0, 4) || "file";
  return (
    <span className="att-badge" data-tone={TONE[kindOf(name)] ?? "gray"} aria-hidden>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M6 3h8l4 4v14H6z" />
        <path d="M14 3v4h4" />
      </svg>
      <span>{ext}</span>
    </span>
  );
}

export function ClipGlyph({ size = 17 }: { size?: number }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.5 11.5l-8.1 8.1a5 5 0 0 1-7.1-7.1l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
    </svg>
  );
}
