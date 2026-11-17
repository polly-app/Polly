// Limits how many offices one IP address can make: a tiny Durable Object per address that keeps
// the times of its recent creations. The free plan has no rate-limit binding to rely on, and this
// costs one request per creation.

import { DurableObject } from "cloudflare:workers";

export const CREATES_PER_HOUR = 20;
const HOUR = 3_600_000;

export class CreateLimit extends DurableObject<Env> {
  /** True when one more creation is allowed now (and counts it). */
  async take(now: number): Promise<boolean> {
    const times = ((await this.ctx.storage.get<number[]>("t")) ?? []).filter((t) => now - t < HOUR);
    if (times.length >= CREATES_PER_HOUR) return false;
    times.push(now);
    await this.ctx.storage.put("t", times);
    return true;
  }
}
