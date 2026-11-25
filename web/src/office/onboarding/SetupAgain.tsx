// The office setup opened again from Settings › You, over the office: the same sheet as on the
// title screen, on a dimmed backdrop. Esc or Close shuts it (Onboarding reads Esc); the tablet
// closes while it is open and the world's keys wait (the intro's key guard holds them).

import { useSyncExternalStore } from "react";
import { hubUi } from "../hub/hubUi";
import { introStore } from "../intro/introStore";
import { Onboarding } from "./Onboarding";

let open = false;
const listeners = new Set<() => void>();
const set = (next: boolean) => {
  if (next === open) return;
  open = next;
  introStore.setModal(next);
  listeners.forEach((l) => l());
};

export const setupAgain = {
  open() {
    hubUi.close();
    set(true);
  },
  close: () => set(false),
  isOpen: () => open,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export function SetupAgain() {
  const shown = useSyncExternalStore(setupAgain.subscribe, setupAgain.isOpen);
  if (!shown) return null;
  return (
    <div className="onb-again">
      <Onboarding onClose={setupAgain.close} />
    </div>
  );
}
