// Limits how many offices (and share links) one IP address can make: a counter per address and
// hour (`LIMIT#<scope>` / `HOUR#<n>`), added to atomically, that expires after two hours.

import type { Ports } from "./ports";

export const CREATES_PER_HOUR = 20;
const HOUR = 3_600_000;

/** True when one more creation is allowed now (and counts it). */
export async function takeCreate(ports: Ports, scope: string, now: number): Promise<boolean> {
  const n = await ports.store.add(`LIMIT#${scope}`, `HOUR#${Math.floor(now / HOUR)}`, 1, 2 * 3600);
  return n <= CREATES_PER_HOUR;
}
