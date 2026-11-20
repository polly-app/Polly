// The studio's own card on the canvas rail: who works here, the "teams may use without asking"
// setting, what can be added, and moving out of its tower.

import { useState } from "react";
import { appName } from "./appNames";
import { departmentStore, useDepartments } from "./departmentStore";
import { deptUi } from "./deptUi";
import { ResidentFace } from "./StudioCanvas";
import type { Department, DepartmentKind } from "./types";

export function StudioSide({ dept, kind }: { dept: Department; kind: DepartmentKind }) {
  const { data, busy } = useDepartments();
  const [removing, setRemoving] = useState(false);
  const teams = dept.settings.teamsWithoutAsking;
  const offersMotion = kind.tools.includes("render_motion");
  return (
    <section className="dpt-rail-card dpt-side" aria-label={`About the ${dept.name}`}>
      <h3>In the {dept.name}</h3>
      <ul className="dpt-people">
        {kind.residents.map((r, i) => (
          <li key={r.name}>
            <ResidentFace agentId={dept.residentIds[i] ?? ""} name={r.name} />
            <span>
              <b>{r.name}</b> {r.title}
            </span>
          </li>
        ))}
      </ul>
      <label className="dpt-switch">
        <input
          type="checkbox"
          tabIndex={-1}
          checked={teams}
          disabled={!!busy[`${dept.id}:settings`]}
          onChange={(e) => void departmentStore.setTeamsWithoutAsking(dept.id, e.target.checked)}
        />
        <span className="dpt-switch-track" aria-hidden />
        <span>
          <b>Teams may use without asking</b>
          <em>{teams ? "A team Lead's job starts at once." : "A team Lead's job waits for your yes in Needs you."}</em>
        </span>
      </label>
      {kind.allowedApps.length > 0 && (
        <p className="dpt-quiet">
          Apps: {kind.allowedApps.map((a) => `${appName(a.app)} (${a.level === "write" ? "can change" : "can read"})`).join(", ")}, when you have connected them.
        </p>
      )}
      {offersMotion && !data.motion && <p className="dpt-quiet">Motion graphics: install raea on this Mac and the studio can render short videos too.</p>}
      {offersMotion && data.motion && <p className="dpt-quiet">Motion graphics: raea is installed, so the studio can render short videos.</p>}
      {!kind.builtIn &&
        (removing ? (
        <div className="dpt-confirm" role="alertdialog" aria-label={`Remove the ${dept.name}?`}>
          <p>
            Move the {dept.name} out? {kind.residents.map((r) => r.name).join(" and ")} stop and leave the staff, open jobs are cancelled, and the tower is free again. The files stay in your Polly folder.
          </p>
          <div className="dpt-actions">
            <button
              type="button"
              className="pf-btn pf-danger"
              disabled={!!busy[dept.id]}
              onClick={async () => {
                if (await departmentStore.remove(dept.id)) deptUi.open({ kind: "build", plotId: dept.plotId });
              }}
            >
              {busy[dept.id] ? "Moving out…" : "Move it out"}
            </button>
            <button type="button" className="dpt-link" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="dpt-link dpt-remove" tabIndex={-1} onClick={() => setRemoving(true)}>
          Move out of this tower…
        </button>
        ))}
    </section>
  );
}
