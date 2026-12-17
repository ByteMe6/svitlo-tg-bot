import { describe, expect, it } from 'vitest';
import { nextBackoffMs, pollOnce } from '../src/core/chain.js';
import type { Source } from '../src/sources/types.js';
import type { DaySchedule } from '../src/model/types.js';

const ok = (name: string, dates: string[]): Source => ({
  name,
  async fetch(): Promise<DaySchedule[]> {
    return dates.map((date) => ({
      date,
      updatedAt: null,
      ranges: {},
      source: name,
      fetchedAt: new Date('2026-12-14T00:00:00Z'),
    }));
  },
});

const fail = (name: string, message = 'HTTP 500'): Source => ({
  name,
  async fetch(): Promise<DaySchedule[]> {
    throw new Error(message);
  },
});

describe('pollOnce (ланцюг джерел, ТЗ §3.3)', () => {
  it('перше валідне джерело перемагає, порядок зберігається', async () => {
    const calls: string[] = [];
    const sources: Source[] = [
      {
        name: 'site',
        async fetch() {
          calls.push('site');
          throw new Error('403');
        },
      },
      ok('channel', ['2026-12-14']),
    ];
    const result = await pollOnce(sources, { timeoutMs: 1000, today: '2026-12-14' });
    expect(calls).toEqual(['site']);
    expect(result?.source).toBe('channel');
  });

  it('усі впали → null (викликач лишає попередній графік)', async () => {
    const result = await pollOnce([fail('a'), fail('b')], {
      timeoutMs: 1000,
      today: '2026-12-14',
    });
    expect(result).toBeNull();
  });

  it('порожній результат = джерело невдале, йдемо далі', async () => {
    const result = await pollOnce([ok('empty', []), ok('good', ['2026-12-15'])], {
      timeoutMs: 1000,
      today: '2026-12-14',
    });
    expect(result?.source).toBe('good');
  });
});

describe('nextBackoffMs (20с → 60с → 2хв → максимум 5хв)', () => {
  it('послідовність', () => {
    expect(nextBackoffMs(1)).toBe(20_000);
    expect(nextBackoffMs(2)).toBe(60_000);
    expect(nextBackoffMs(3)).toBe(120_000);
    expect(nextBackoffMs(4)).toBe(300_000);
    expect(nextBackoffMs(99)).toBe(300_000);
  });
});
