// The design editor, full screen over the office, for the design file `deptUi.design` names. It
// picks the design API (the backend's, or the in-memory demo with no backend), hands the editor
// the item and its versions, and carries out the kit's actions for it: send back to the designer
// (a new version, which the editor then follows), approve, and opening another version.
//
// While it is open the world hears no keys (`deptUi.designKey`), the mouse is free, and walking
// is suspended.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { armMouseLook, exploreInput, releaseMouse } from "../../explore/input";
import { modeStore } from "../../explore/mode";
import { useHub } from "../../hub/hubStore";
import { createDesignApi, type DesignApi } from "../../design/designApi";
import { demoDesignApi } from "../../design/demoDesignApi";
import type { BackendInfo } from "../../agents/backend";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi, useDeptUi } from "../deptUi";
import { makerOf, versionsOf } from "./designFiles";
import "./designs.css";

const DesignEditor = lazy(() => import("../../design/DesignEditor").then((m) => ({ default: m.DesignEditor })));

let realApi: { info: BackendInfo; api: DesignApi } | null = null;

/** The design API for the store's current backend (one client per backend address). */
export function designApiNow(): DesignApi | null {
  const store = departmentStore.get();
  if (store.status === "demo") return demoDesignApi;
  const info = departmentStore.backend();
  if (!info) return null;
  if (!realApi || realApi.info !== info) realApi = { info, api: createDesignApi(info) };
  return realApi.api;
}

export function DesignEditorHost() {
  const { design } = useDeptUi();
  if (!design) return null;
  return <Host key={design.itemId} deptId={design.deptId} itemId={design.itemId} />;
}

function Host({ deptId, itemId }: { deptId: string; itemId: string }) {
  const { data, status } = useDepartments();
  const hub = useHub();
  const root = useRef<HTMLDivElement>(null);
  const dept = data.departments[deptId];
  const item = data.items[itemId];
  const kind = dept ? kindOf(data, dept) : undefined;
  const versions = useMemo(() => (item ? versionsOf(data.items, item) : []), [data.items, item]);
  const api = useMemo(() => designApiNow(), [status]);
  /** Set when the user sent this version back: the editor moves to the new version once it shows. */
  const [following, setFollowing] = useState<number | null>(null);

  // The world steps back while the editor is open.
  useEffect(() => {
    exploreInput.reset();
    exploreInput.suspended = true;
    releaseMouse(true);
    // The editor focuses itself when it mounts (its effect runs before this one); only take the
    // focus when it has not.
    if (!root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true });
    return () => {
      exploreInput.suspended = false;
      if (modeStore.get() === "explore" && !deptUi.get().fullScreen) armMouseLook();
    };
  }, []);

  // The file went away (its building was removed): close.
  useEffect(() => {
    if (status === "ready" || status === "demo") if (!dept || !item) deptUi.closeDesign();
  }, [dept, item, status]);

  // After a send back, open the new version as soon as it exists.
  useEffect(() => {
    if (following === null) return;
    const newest = versions[0];
    if (newest && newest.version > following) {
      setFollowing(null);
      deptUi.openDesign(deptId, newest.id);
    }
  }, [following, versions, deptId]);

  if (!dept || !item || !api) {
    return (
      <div className="dsn-host" ref={root} tabIndex={-1} role="dialog" aria-label="Design">
        <div className="dsn-host-wait">{status === "offline" ? "Polly's backend is not running, so the design cannot be opened." : "Opening the design…"}</div>
      </div>
    );
  }
  const maker = makerOf(dept, kind, item, (id) => hub.data.agents.find((a) => a.id === id)?.name, data.jobs[item.jobId]?.ownerId);

  return (
    <div
      className="dsn-host"
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-label={`Design: ${item.brief.split("\n")[0]}`}
      // Whatever the editor did not stop, the world does not hear.
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <Suspense fallback={<div className="dsn-host-wait">Opening the design…</div>}>
        <DesignEditor
          deptId={deptId}
          item={item}
          versions={versions}
          api={api}
          makerName={maker}
          actions={{
            async sendBack(text: string) {
              const was = versions[0]?.version ?? item.version;
              setFollowing(was);
              if (!(await departmentStore.comment(item.id, text))) setFollowing(null);
            },
            async approve() {
              await departmentStore.approve(item.id);
            },
            openVersion(id: string) {
              deptUi.openDesign(deptId, id);
            },
          }}
          onClose={() => deptUi.closeDesign()}
        />
      </Suspense>
    </div>
  );
}
