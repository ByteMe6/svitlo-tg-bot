// Етап 8 (ТЗ §13): rate limit 60 req/хв на користувача — чиста логіка.
import { describe, it, expect } from 'vitest';
import { RateLimiter } from '../src/api/rate-limit.js';

describe('RateLimiter (60 req/хв)', () => {
  it(' пропускає перші 60 запитів, 61-й — 429', () => {
    let now = 1_000_000;
    const rl = new RateLimiter({ limit: 60, windowMs: 60_000, now: () => now });
    for (let i = 0; i < 60; i++) {
      const r = rl.check('u1');
      expect(r.allowed).toBe(true);
    }
    const blocked = rl.check('u1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(60_000);
  });

  it('різні користувачі не зачіпають одне одного', () => {
    const rl = new RateLimiter({ limit: 2, windowMs: 60_000, now: () => 5 });
    expect(rl.check('a').allowed).toBe(true);
    expect(rl.check('a').allowed).toBe(true);
    expect(rl.check('a').allowed).toBe(false);
    expect(rl.check('b').allowed).toBe(true);
  });

  it('після закінчення вікна лічильник скидається', () => {
    let now = 0;
    const rl = new RateLimiter({ limit: 1, windowMs: 1_000, now: () => now });
    expect(rl.check('u').allowed).toBe(true);
    expect(rl.check('u').allowed).toBe(false);
    now = 1_500;
    expect(rl.check('u').allowed).toBe(true);
    expect(rl.check('u').allowed).toBe(false);
  });

  it('sweep прибирає прострочені вікна', () => {
    let now = 0;
    const rl = new RateLimiter({ limit: 5, windowMs: 100, now: () => now });
    rl.check('old');
    now = 120_000; // більше хвилини — sweep спрацює
    rl.check('new');
    // Прямий доступ приватний; перевіряємо поведінку: старий ключ свіжий.
    expect(rl.check('old').allowed).toBe(true);
  });
});
