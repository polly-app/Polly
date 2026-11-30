// The dev hook's areas. Each feature folder registers a reader for what it shows, like
// `registerHubSlot`:
//
//   import { registerDevArea } from "../dev/areas";
//   registerDevArea("map", () => ({ going: mapUi.get().going }));
//
// The registry is a plain map with no other imports, so it costs the main chunk almost nothing
// and works before the hook loads. The hook reads it through `readArea` (see plain.ts).

export type DevAreaReader = () => unknown;

const readers = new Map<string, DevAreaReader>();

/** Adds (or replaces) an area. Returns the function that removes it again. */
export function registerDevArea(name: string, read: DevAreaReader): () => void {
  readers.set(name, read);
  return () => {
    if (readers.get(name) === read) readers.delete(name);
  };
}

/** The registered area names, sorted. */
export const devAreaNames = (): string[] => [...readers.keys()].sort();

/** The raw reader of an area, or undefined. */
export const devAreaReader = (name: string): DevAreaReader | undefined => readers.get(name);
