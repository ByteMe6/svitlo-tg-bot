// Rate limit HTTP API (ТЗ §13: 60 req/хв на користувача). Фіксоване вікно
// у памʼяті: один process, кілька сервісів не ділять БД — цього достатньо
// для одного инстанса бота (ТЗ §1.3). Чиста логіка з інʼєкцією «зараз».

export type RateLimitOpts = {
  /** Максимум запитів у вікні. */
  limit: number;
  /** Довжина вікна, мс. */
  windowMs: number;
  /** Поточний час (тести передають фіктивний). */
  now?: () => number;
};

type Bucket = { count: number; resetAt: number };

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private lastSweep = 0;

  constructor(opts: RateLimitOpts) {
    this.limit = opts.limit;
    this.windowMs = opts.windowMs;
    this.now = opts.now ?? (() => Date.now());
  }

  /**
   * Перевірити запит. Повертає `{allowed, retryAfterMs, remaining}`;
   * `retryAfterMs` > 0 лише коли відхилено (лічильник «429 + Retry-After»).
   */
  check(key: string): { allowed: boolean; retryAfterMs: number; remaining: number } {
    const now = this.now();
    this.sweep(now);
    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterMs: 0, remaining: this.limit - 1 };
    }
    bucket.count += 1;
    if (bucket.count > this.limit) {
      return {
        allowed: false,
        retryAfterMs: Math.max(0, bucket.resetAt - now),
        remaining: 0,
      };
    }
    return { allowed: true, retryAfterMs: 0, remaining: this.limit - bucket.count };
  }

  /** Прибрати прострочені вікна (раз на хвилину, щоб не витікати памʼяті). */
  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) this.buckets.delete(key);
    }
  }
}
