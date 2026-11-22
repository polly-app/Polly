// Sheets and pages opened over the tablet (the hire sheet, an agent's profile) close on Esc before
// the tablet does: the newest one takes Esc first. `Hub.tsx` asks `takeEscape` before its own keys.

import { useEffect, useRef } from "react";

const stack: (() => void)[] = [];

/** Closes the newest open sheet. False when none is open. */
export function takeEscape(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top();
  return true;
}

/** While `active`, Esc calls `onEscape` instead of closing the tablet. */
export function useEscape(onEscape: () => void, active = true): void {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const fn = () => latest.current();
    stack.push(fn);
    return () => {
      const i = stack.lastIndexOf(fn);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}
