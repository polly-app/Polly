import { describe, expect, it } from "vitest";
import { hubKey } from "../../hub/hubKeys";
import { HUB_TABS, type HubTab } from "../../hub/hubUi";
import { tabletKey } from "../../interior/tabletKeys";
import { MAP_CODE, mapKey, type MapKeyInput, NEXT_NEED_CODE } from "../mapKeys";

const key = (code: string, patch: Partial<MapKeyInput> = {}) => mapKey({ code, modified: false, editable: false, open: false, onMap: false, prompt: null, ...patch });

describe("map keys", () => {
  it("G goes to whoever needs you next, with the tablet closed or open on any tab", () => {
    expect(key("KeyG")).toEqual({ kind: "next_need" });
    expect(key("KeyG", { open: true })).toEqual({ kind: "next_need" });
    expect(key("KeyG", { open: true, onMap: true })).toEqual({ kind: "next_need" });
    expect(key("KeyG", { prompt: "approval" })).toEqual({ kind: "next_need" });
  });

  it("M opens the map, and closes the tablet from the Map tab", () => {
    expect(key("KeyM")).toEqual({ kind: "open_map" });
    expect(key("KeyM", { open: true })).toEqual({ kind: "open_map" });
    expect(key("KeyM", { open: true, onMap: true })).toEqual({ kind: "close_map" });
  });

  it("never fires while typing in a text field", () => {
    for (const code of ["KeyG", "KeyM", "ArrowLeft", "Enter", "KeyY", "KeyN"]) {
      expect(key(code, { editable: true })).toBeNull();
      expect(key(code, { editable: true, open: true, onMap: true })).toBeNull();
      expect(key(code, { editable: true, prompt: "approval" })).toBeNull();
    }
  });

  it("never fires with Cmd, Ctrl or Option down", () => {
    for (const code of ["KeyG", "KeyM", "ArrowUp", "Enter", "KeyY"]) {
      expect(key(code, { modified: true })).toBeNull();
      expect(key(code, { modified: true, open: true, onMap: true, prompt: "approval" })).toBeNull();
    }
  });

  it("on the Map tab the arrows move and Enter goes", () => {
    const onMap = { open: true, onMap: true };
    expect(key("ArrowLeft", onMap)).toEqual({ kind: "move", dx: -1, dy: 0 });
    expect(key("ArrowRight", onMap)).toEqual({ kind: "move", dx: 1, dy: 0 });
    expect(key("ArrowUp", onMap)).toEqual({ kind: "move", dx: 0, dy: -1 });
    expect(key("ArrowDown", onMap)).toEqual({ kind: "move", dx: 0, dy: 1 });
    expect(key("Enter", onMap)).toEqual({ kind: "go" });
    expect(key("NumpadEnter", onMap)).toEqual({ kind: "go" });
  });

  it("leaves the arrows and Enter alone everywhere else", () => {
    for (const code of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"]) {
      expect(key(code)).toBeNull();
      expect(key(code, { open: true })).toBeNull();
    }
  });

  it("answers the arrival prompt only out in the world", () => {
    expect(key("KeyY", { prompt: "approval" })).toEqual({ kind: "prompt_allow" });
    expect(key("KeyN", { prompt: "approval" })).toEqual({ kind: "prompt_deny" });
    expect(key("Enter", { prompt: "approval" })).toEqual({ kind: "prompt_open" });
    // A question takes typed text: only Enter, which opens it in Needs you.
    expect(key("KeyY", { prompt: "question" })).toBeNull();
    expect(key("KeyN", { prompt: "question" })).toBeNull();
    expect(key("Enter", { prompt: "question" })).toEqual({ kind: "prompt_open" });
    // Inside the tablet, Needs you has its own keys.
    expect(key("KeyY", { prompt: "approval", open: true })).toBeNull();
    expect(key("Enter", { prompt: "approval", open: true })).toBeNull();
    // No prompt, no keys.
    expect(key("KeyY")).toBeNull();
    expect(key("KeyN")).toBeNull();
  });

  it("leaves every other key to the tablet and the world", () => {
    for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyC", "KeyV", "KeyH", "KeyP", "KeyE", "KeyT", "Tab", "Escape", "Digit1", "Digit4"]) {
      expect(key(code)).toBeNull();
      expect(key(code, { open: true, onMap: true })).toBeNull();
      expect(key(code, { prompt: "approval" })).toBeNull();
    }
  });
});

describe("no clash with the keys that already exist", () => {
  const CODES = [
    ...["A", "C", "D", "E", "G", "H", "M", "N", "P", "S", "T", "V", "W", "Y"].map((l) => `Key${l}`),
    ...["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", "NumpadEnter", "Escape", "Tab", "Space"],
    ...[1, 2, 3, 4, 5, 6].map((d) => `Digit${d}`),
  ];

  it("never takes a key the tablet handles in the same state", () => {
    const prompts: MapKeyInput["prompt"][] = [null, "approval", "question"];
    for (const code of CODES)
      for (const open of [false, true])
        for (const tab of HUB_TABS)
          for (const nearDesk of [false, true])
            for (const chatOpen of [false, true])
              for (const prompt of prompts) {
                const ours = mapKey({ code, modified: false, editable: false, open, onMap: open && tab === "map", prompt });
                if (!ours) continue;
                const theirs = hubKey({ code, modified: false, alt: false, editable: false, open, tab: tab as HubTab, chatOpen, nearDesk });
                expect(theirs, `${code} open=${open} tab=${tab}`).toEqual({ handled: false, action: null });
              }
  });

  it("does not use a walking, camera or HUD key", () => {
    // explore/input.ts and explore/Hud.tsx: W A S D, arrows, Shift, Space, C, V, H, P; agents: E.
    const world = ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight", "Space", "KeyC", "KeyV", "KeyH", "KeyP", "KeyE"];
    expect(world).not.toContain(NEXT_NEED_CODE);
    expect(world).not.toContain(MAP_CODE);
    // With the tablet closed the map takes nothing the world uses, prompt or not.
    for (const code of [...world, "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
      expect(key(code)).toBeNull();
      expect(key(code, { prompt: "approval" })).toBeNull();
    }
  });

  it("does not use a key of the lift's floor picker", () => {
    const entries = [0, 1, 2, 26, 27].map((level) => ({ level }) as never);
    for (const code of [NEXT_NEED_CODE, MAP_CODE, "KeyY", "KeyN"]) expect(tabletKey({ code }, entries, false)).toEqual({ action: null, handled: false });
  });
});
