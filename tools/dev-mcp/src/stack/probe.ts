// Small HTTP checks for ready waits and port reuse.

export type Probe = { status: number; body: string };

/** GET `url`; null when nothing answers (refused, timeout). The body is cut to 4 KB. */
export async function probe(url: string, timeoutMs = 1500): Promise<Probe | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    const body = (await res.text()).slice(0, 4096);
    return { status: res.status, body };
  } catch {
    return null;
  }
}

/**
 * Polls `check` every `intervalMs` until it returns a value. Throws `timeoutMessage` after
 * `timeoutMs`, or the words `stop()` returns as soon as it returns any (a child that exited).
 */
export async function waitFor<T>(
  check: () => Promise<T | null>,
  opts: { timeoutMs: number; intervalMs?: number; timeoutMessage: string; stop?: () => string | null },
): Promise<T> {
  const deadline = Date.now() + opts.timeoutMs;
  for (;;) {
    const stopped = opts.stop?.();
    if (stopped) throw new Error(stopped);
    const v = await check();
    if (v !== null) return v;
    if (Date.now() > deadline) throw new Error(opts.timeoutMessage);
    await new Promise((r) => setTimeout(r, opts.intervalMs ?? 250));
  }
}
