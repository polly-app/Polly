// The office's skills from the backend, read again whenever they change (`skills.updated`).

import { useCallback, useEffect, useState } from "react";
import { hubStore, useHub } from "../hub/hubStore";
import type { SkillInfo } from "./types";

export type SkillsState = {
  skills: SkillInfo[] | null;
  error: string;
  /** No backend (the built-in demo): skills need Polly's app. */
  demo: boolean;
  reload: () => void;
};

export function useSkills(): SkillsState {
  const { status } = useHub();
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const [error, setError] = useState("");
  const demo = status.source === "fake";
  const reload = useCallback(() => {
    if (demo) return;
    hubStore.request<SkillInfo[]>("GET", "/skills").then(
      (list) => {
        setSkills(Array.isArray(list) ? list : []);
        setError("");
      },
      (e: unknown) => setError(e instanceof Error ? e.message : "Skills could not be read."),
    );
  }, [demo]);
  useEffect(() => {
    if (status.source === "connecting" || demo) return;
    reload();
    return hubStore.onEvent((e) => {
      if (e.type === "skills.updated") reload();
    });
  }, [reload, status.source, demo]);
  return { skills, error, demo, reload };
}

/** A route's error in words. */
export function problemOf(e: unknown, fallback = "That did not save."): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
