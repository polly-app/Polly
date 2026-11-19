// Where an agent works: a folder of its own (the default), or a folder on this Mac the user
// chooses, such as a project or a repository. Used in an agent's setup, the hire form and
// Settings (where new agents work). Inside Polly's app "Choose…" opens the system folder picker;
// in a browser it takes a typed path. Recent folders are one click away.

import { type FormEvent, useState } from "react";
import { canPickFolder, folderName, pickFolder, revealFolder, shortPath } from "./folders";
import "./folders.css";

type Props = {
  /** The chosen folder, or "" for a folder of its own. */
  value: string;
  /** What "" is called here ("Its own folder", "A folder of their own"). */
  ownLabel: string;
  /** One line under the own-folder label. */
  ownHint: string;
  /** Folders chosen lately, newest first. */
  recent?: readonly string[];
  /** The folder to open in the Finder, when there is one to show. */
  revealPath?: string;
  /** Shown in the system picker. */
  prompt?: string;
  disabled?: boolean;
  /** Why it is disabled, shown under the field. */
  disabledNote?: string;
  /** Saves the choice; a rejection's message is shown under the field. */
  onChange(folder: string): Promise<unknown> | void;
};

const FOLDER_ICON = "M2.5 4.75A1.25 1.25 0 0 1 3.75 3.5h2.6l1.4 1.5h4.5a1.25 1.25 0 0 1 1.25 1.25v5A1.25 1.25 0 0 1 12.25 12.5h-8.5A1.25 1.25 0 0 1 2.5 11.25z";

export function FolderField({ value, ownLabel, ownHint, recent = [], revealPath, prompt, disabled = false, disabledNote, onChange }: Props) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const native = canPickFolder();
  const off = disabled || saving;
  const quick = recent.filter((f) => f !== value).slice(0, 4);

  const save = async (folder: string) => {
    setSaving(true);
    setProblem("");
    try {
      await onChange(folder);
      setTyping(false);
      setTyped("");
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That folder could not be used.");
    } finally {
      setSaving(false);
    }
  };

  const choose = async () => {
    if (!native) {
      setTyping((t) => !t);
      setTyped(value ? shortPath(value) : "");
      return;
    }
    const picked = await pickFolder(value || recent[0], prompt);
    if (picked && picked !== value) await save(picked);
  };

  const submitTyped = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (typed.trim()) void save(typed.trim());
  };

  return (
    <div className="fold" data-busy={saving || undefined}>
      <div className="fold-row">
        <span className="fold-ico" aria-hidden>
          <svg viewBox="0 0 16 16" width="16" height="16">
            <path d={FOLDER_ICON} />
          </svg>
        </span>
        <span className="fold-text">
          <b>{value ? folderName(value) : ownLabel}</b>
          <small title={value || undefined}>{value ? shortPath(value) : ownHint}</small>
        </span>
        {native && revealPath && (
          <button type="button" className="fold-icon" tabIndex={-1} title="Show in Finder" aria-label="Show in Finder" onClick={() => revealFolder(revealPath)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M6.5 3.5h-3v9h9v-3M9 3.5h3.5V7M12.5 3.5 7.5 8.5" />
            </svg>
          </button>
        )}
        <button type="button" className="fold-btn" tabIndex={-1} disabled={off} onClick={() => void choose()} aria-expanded={!native ? typing : undefined}>
          {saving ? "Saving…" : value ? "Change…" : "Choose…"}
        </button>
      </div>

      {typing && !native && (
        <form className="fold-type" onSubmit={submitTyped}>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="~/Developer/my-app"
            aria-label="Folder path"
            spellCheck={false}
            autoFocus
            disabled={off}
          />
          <button type="submit" className="fold-btn is-go" disabled={off || !typed.trim()}>
            Use folder
          </button>
        </form>
      )}

      {(value || quick.length > 0) && (
        <div className="fold-more">
          {quick.length > 0 && (
            <div className="fold-recent">
              <span>Recent</span>
              {quick.map((f) => (
                <button key={f} type="button" tabIndex={-1} title={shortPath(f)} disabled={off} onClick={() => void save(f)}>
                  {folderName(f)}
                </button>
              ))}
            </div>
          )}
          {value && (
            <button type="button" className="fold-link" tabIndex={-1} disabled={off} onClick={() => void save("")}>
              Use {ownLabel.toLowerCase()}
            </button>
          )}
        </div>
      )}

      {problem ? <p className="fold-note is-bad">{problem}</p> : disabled && disabledNote ? <p className="fold-note">{disabledNote}</p> : null}
    </div>
  );
}
