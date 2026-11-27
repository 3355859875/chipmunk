/** Fixed-window counter kept in memory; enough for one server process. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private max: number, private windowMs: number) {}

  /** True while `key` is under its limit. Does not count anything. */
  allowed(key: string): boolean {
    const h = this.hits.get(key);
    return !h || h.resetAt <= Date.now() || h.count < this.max;
  }

  fail(key: string) {
    const t = Date.now(), h = this.hits.get(key);
    if (!h || h.resetAt <= t) this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
    else h.count++;
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }

  reset(key: string) { this.hits.delete(key); }
}
