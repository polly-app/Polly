// The browser storage the interior's small settings stores (amenityStore, deskStore) read and write,
// behind a narrow interface so tests can pass fakes.

/** The part of `Storage` the stores use. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

/** The browser's localStorage, or null when it is missing or blocked. */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
