// One design file, read-only and live, for the UI Studio's wall screen: loaded through the design
// API (the backend's, or the demo's), then kept current from the `design.ops` stream the editor
// also follows (`SyncState` puts batches in rev order; a gap or a batch that does not apply loads
// the file again). Changes are handed on at most a few times a second, so an agent at work does
// not redraw the screen per batch. Pictures load once each and bump `assetsVersion`.

import { useEffect, useMemo, useRef, useState } from "react";
import type { DesignDoc } from "../../../shared/design/types";
import { SyncState } from "../../design/sync";
import { designApiNow } from "../designs/DesignEditorHost";
import { useDepartments } from "../departmentStore";

/** A blank picture while an asset loads. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** The longest a change waits before it is handed on, ms. */
const THROTTLE_MS = 300;

export type DesignFileView = {
  doc: DesignDoc | null;
  /** The file could not be loaded (the backend is away, or the file is gone). */
  failed: boolean;
  /** An asset's picture URL (blank until loaded); a new function whenever a picture arrives. */
  assets: (asset: string) => string;
};

export function useDesignFile(deptId: string, itemId: string | null): DesignFileView {
  const { status } = useDepartments();
  const api = useMemo(() => designApiNow(), [status]);
  const [doc, setDoc] = useState<DesignDoc | null>(null);
  const [failed, setFailed] = useState(false);
  const [assetsVersion, setAssetsVersion] = useState(0);
  const urls = useRef(new Map<string, string>());
  const loading = useRef(new Set<string>());

  useEffect(() => {
    setDoc(null);
    setFailed(false);
    if (!api || !itemId) return;
    let live = true;
    let sync: SyncState | null = null;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    let shownAt = 0;
    let handTimer: ReturnType<typeof setTimeout> | undefined;
    const handOn = () => {
      clearTimeout(handTimer);
      const wait = shownAt + THROTTLE_MS - Date.now();
      const show = () => {
        if (!live || !sync) return;
        shownAt = Date.now();
        setDoc(sync.view);
      };
      if (wait <= 0) show();
      else handTimer = setTimeout(show, wait);
    };
    const load = () =>
      api.load(itemId).then(
        (file) => {
          if (!live) return;
          if (sync) sync.reset(file.doc, file.rev);
          else sync = new SyncState(file.doc, file.rev);
          setFailed(false);
          handOn();
        },
        () => live && setFailed(true),
      );
    const reload = () => {
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void load(), 400);
    };
    void load();
    const off = api.subscribe(
      (e) => {
        if (e.type !== "design.ops" || e.itemId !== itemId || !sync) return;
        const out = sync.remote(e);
        if (out.reload || sync.gap()) reload();
        else if (out.changed) handOn();
      },
      () => sync && reload(),
      () => undefined,
    );
    return () => {
      live = false;
      clearTimeout(reloadTimer);
      clearTimeout(handTimer);
      off();
    };
  }, [api, itemId]);

  const assets = useMemo(() => {
    void assetsVersion;
    return (asset: string): string => {
      const url = urls.current.get(asset);
      if (url) return url;
      if (asset && api && !loading.current.has(asset)) {
        loading.current.add(asset);
        api.assetUrl(deptId, asset).then(
          (u) => {
            urls.current.set(asset, u);
            setAssetsVersion((v) => v + 1);
          },
          () => loading.current.delete(asset),
        );
      }
      return BLANK;
    };
  }, [api, deptId, assetsVersion]);

  return { doc, failed, assets };
}
