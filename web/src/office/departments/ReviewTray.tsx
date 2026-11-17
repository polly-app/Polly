// The review tray: what waits for the user in this department, oldest first. Picking one moves
// the canvas to its card. The same items show in Needs you, one line per job.

import type { Card } from "./canvasLayout";
import { ItemPicture } from "./ItemPicture";
import type { Job } from "./types";

export function ReviewTray({ entries, focus, onPick, makesWhat }: { entries: { job: Job; card: Card }[]; focus: string | null; onPick(group: string): void; makesWhat: string }) {
  return (
    <section className="dpt-rail-card dpt-tray" aria-label="Waiting for you">
      <h3>
        Waiting for you <span className="pf-count" data-zero={entries.length === 0 || undefined}>{entries.length}</span>
      </h3>
      {entries.length === 0 ? (
        <p className="dpt-quiet">Nothing to review. New {makesWhat} land here as soon as they are made.</p>
      ) : (
        <ul>
          {entries.slice(0, 8).map(({ job, card }) => (
            <li key={card.group}>
              <button type="button" tabIndex={-1} data-focused={card.group === focus || undefined} onClick={() => onPick(card.group)}>
                <ItemPicture item={card.newest} size="sm" />
                <span>
                  <b>{job.from.kind === "team" ? job.from.name || "A team" : "Yours"}</b>
                  <em>{card.newest.version > 1 ? `v${card.newest.version} · ` : ""}{job.brief}</em>
                </span>
              </button>
            </li>
          ))}
          {entries.length > 8 && <li className="dpt-quiet">and {entries.length - 8} more on the canvas</li>}
        </ul>
      )}
    </section>
  );
}
