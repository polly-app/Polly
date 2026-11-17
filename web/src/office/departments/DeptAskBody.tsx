// A studio ask in Needs you: a team's job waiting for a yes, or new results ready for review. The
// buttons are the ask's own options (A, D and Enter work as on every ask); a review also shows its
// pictures, and "Open the canvas" opens the studio instead of answering.

import { useDepartments } from "./departmentStore";
import { departmentParts } from "./departmentState";
import { latestOf } from "./latest";
import { deptUi } from "./deptUi";
import { ItemPicture } from "./ItemPicture";
import { hubStore } from "../hub/hubStore";
import type { Approval } from "../hub/contract";
import { JOB_ASK, REVIEW_ASK } from "./types";

export function DeptAskBody({ need, selected, optionIndex }: { need: Approval; selected: boolean; optionIndex: number }) {
  const { data } = useDepartments();
  const jobId = need.id.startsWith(REVIEW_ASK) ? need.id.slice(REVIEW_ASK.length) : need.id.slice(JOB_ASK.length);
  const job = data.jobs[jobId];
  const items = job ? latestOf(departmentParts(data, job.departmentId).items.filter((i) => i.jobId === jobId)) : [];
  const review = need.id.startsWith(REVIEW_ASK);
  const firstAllow = need.options.findIndex((o) => o.kind === "allow");
  const firstDeny = need.options.findIndex((o) => o.kind === "deny");
  return (
    <div className="dpt-askbody">
      {need.detail && <p className="dpt-askbrief">“{need.detail}”</p>}
      {review && items.length > 0 && (
        <div className="dpt-askpics">
          {items.map((item) => (
            <ItemPicture key={item.id} item={item} size="sm" />
          ))}
        </div>
      )}
      <div className="hub-options">
        {need.options.map((o, k) => (
          <button
            key={o.id}
            type="button"
            tabIndex={-1}
            className={`hub-option is-${o.kind}`}
            data-focused={selected && k === optionIndex}
            onClick={() => {
              if (o.id === "open") {
                if (job) deptUi.open({ kind: "studio", deptId: job.departmentId });
                return;
              }
              void hubStore.resolve(need.id, o.id);
            }}
          >
            {o.label}
            {selected && k === firstAllow && <kbd className="hub-kbd">A</kbd>}
            {selected && k === firstDeny && <kbd className="hub-kbd">D</kbd>}
            {selected && o.id === "open" && k === optionIndex && <kbd className="hub-kbd">↵</kbd>}
          </button>
        ))}
      </div>
    </div>
  );
}
