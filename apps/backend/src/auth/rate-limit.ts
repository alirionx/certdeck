/**
 * FR-AUTH-10: at most `max` failed logins per IP + username within `windowMs`, in memory and per
 * replica. Successful logins reset the counter.
 */
export class LoginLimiter {
  private failures = new Map<string, number[]>();

  constructor(
    private readonly max = 10,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  private key(ip: string, username: string): string {
    return `${ip}|${username.toLowerCase()}`;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }

  /** Seconds until the next attempt is allowed, or 0. */
  blockedFor(ip: string, username: string): number {
    const list = this.recent(this.key(ip, username));
    if (list.length < this.max) return 0;
    return Math.ceil((list[0]! + this.windowMs - this.now()) / 1000);
  }

  fail(ip: string, username: string): void {
    const k = this.key(ip, username);
    this.failures.set(k, [...this.recent(k), this.now()]);
    // Bound memory use under attack: drop the oldest keys.
    if (this.failures.size > 50_000) {
      for (const old of [...this.failures.keys()].slice(0, 10_000)) this.failures.delete(old);
    }
  }

  succeed(ip: string, username: string): void {
    this.failures.delete(this.key(ip, username));
  }
}
