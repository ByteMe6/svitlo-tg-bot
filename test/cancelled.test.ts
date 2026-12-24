// Скасовані інтервали (як в оригінальному боті): інтервал, що зник із
// графіка, потрапляє в cancelled; якщо повернувся — прибирається.
import { describe, it, expect } from 'vitest';
import type { Pool } from 'pg';
import { mergeCancelledRanges, saveDaySchedules } from '../src/storage/schedules.js';

const r = (start: string, end: string) => ({ start, end });

describe('mergeCancelledRanges', () => {
  it('додає інтервал, що зник із графіка', () => {
    const old = [r('13:00', '16:00'), r('16:00', '18:00'), r('22:00', '24:00')];
    const next = [r('13:00', '16:00'), r('22:00', '24:00')];
    expect(mergeCancelledRanges(old, next, [])).toEqual([r('16:00', '18:00')]);
  });

  it('зберігає вже скасований інтервал і прибирає той, що повернувся', () => {
    const old = [r('13:00', '16:00'), r('22:00', '24:00')];
    const next = [r('13:00', '16:00'), r('16:00', '18:00'), r('22:00', '24:00')];
    expect(mergeCancelledRanges(old, next, [r('16:00', '18:00')])).toEqual([]);
  });

  it('сортує скасовані за початком', () => {
    const old = [r('10:00', '11:00'), r('08:00', '09:00')];
    const next: ReturnType<typeof r>[] = [];
    expect(mergeCancelledRanges(old, next, []).map((x) => x.start)).toEqual(['08:00', '10:00']);
  });
});

describe('saveDaySchedules — batch-optimization', () => {
  it('один SELECT старих + один batch-UPSERT на день, cancelled зберігається', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const pool = {
      query: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM schedules WHERE date = ANY')) {
          return {
            rows: [
              {
                date: '2026-12-24',
                queue_id: '1.1',
                ranges_json: [r('13:00', '16:00'), r('16:00', '18:00')],
                cancelled_json: [],
              },
            ],
          };
        }
        return { rows: [] };
      },
    } as unknown as Pool;

    await saveDaySchedules(pool, [
      {
        date: '2026-12-24',
        updatedAt: '12:00',
        source: 'kyiv_yasno',
        fetchedAt: new Date(),
        ranges: {
          '1.1': [r('13:00', '16:00')],
          '2.1': [r('08:00', '09:00')],
        },
      },
    ]);

    expect(calls).toHaveLength(2);
    expect(calls[0]!.sql).toContain('SELECT date, queue_id');
    expect(calls[1]!.sql).toContain('unnest');
    const [date, queues, rangesJson, cancelledJson] = calls[1]!.params as [
      string,
      string[],
      string[],
      string[],
    ];
    expect(date).toBe('2026-12-24');
    expect(queues).toEqual(['1.1', '2.1']);
    expect(JSON.parse(rangesJson[0]!)).toEqual([r('13:00', '16:00')]);
    // 16:00–18:00 зникло → скасований; у 2.1 новий день — без скасованих.
    expect(JSON.parse(cancelledJson[0]!)).toEqual([r('16:00', '18:00')]);
    expect(JSON.parse(cancelledJson[1]!)).toEqual([]);
  });
});
