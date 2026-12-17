// Історія графіків (ТЗ §2.2 schedules): upsert отриманих днів + читання
// для карток/статистики. Історія не видаляється.

import type { Pool } from 'pg';
import type { DaySchedule, QueueId, TimeRange } from '../model/types.js';
import { logger } from '../logger.js';

/** Upsert графіків на дні (по одному рядку на чергу). */
export async function saveDaySchedules(pool: Pool, days: DaySchedule[]): Promise<void> {
  for (const day of days) {
    for (const [queue, ranges] of Object.entries(day.ranges)) {
      try {
        await pool.query(
          `INSERT INTO schedules (date, queue_id, ranges_json, source, updated_at, fetched_at)
           VALUES ($1, $2, $3::jsonb, $4, $5, now())
           ON CONFLICT (date, queue_id) DO UPDATE
             SET ranges_json = EXCLUDED.ranges_json,
                 source = EXCLUDED.source,
                 updated_at = EXCLUDED.updated_at,
                 fetched_at = now()`,
          [day.date, queue, JSON.stringify(ranges ?? []), day.source, day.updatedAt],
        );
      } catch (err) {
        logger.error({ err: String(err), date: day.date, queue }, 'не вдалося зберегти графік');
      }
    }
  }
}

/** Цілий день (усі черги одним DaySchedule) або null. */
export async function loadDaySchedule(pool: Pool, date: string): Promise<DaySchedule | null> {
  const { rows } = await pool.query(
    `SELECT queue_id, ranges_json, source, updated_at, fetched_at
       FROM schedules WHERE date = $1`,
    [date],
  );
  if (rows.length === 0) return null;
  const ranges: Partial<Record<QueueId, TimeRange[]>> = {};
  let source = '';
  let updatedAt: string | null = null;
  let fetchedAt = new Date(0);
  for (const r of rows as {
    queue_id: string;
    ranges_json: TimeRange[];
    source: string;
    updated_at: string | null;
    fetched_at: Date;
  }[]) {
    ranges[r.queue_id as QueueId] = r.ranges_json ?? [];
    source = r.source;
    updatedAt = r.updated_at ?? updatedAt;
    if (r.fetched_at > fetchedAt) fetchedAt = r.fetched_at;
  }
  return { date, ranges, source, updatedAt, fetchedAt };
}

export type HistoryDay = {
  date: string;
  ranges: Partial<Record<QueueId, TimeRange[]>>;
};

/** Дні з історії [from, to] включно — для статистики §7.4/§9.11.1. */
export async function loadHistoryDays(
  pool: Pool,
  from: string,
  to: string,
): Promise<HistoryDay[]> {
  const { rows } = await pool.query(
    `SELECT date, queue_id, ranges_json FROM schedules
      WHERE date >= $1 AND date <= $2 ORDER BY date`,
    [from, to],
  );
  const byDate = new Map<string, Partial<Record<QueueId, TimeRange[]>>>();
  for (const r of rows as {
    date: unknown;
    queue_id: string;
    ranges_json: TimeRange[];
  }[]) {
    const d = r.date;
    const key = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
    const day = byDate.get(key) ?? {};
    day[r.queue_id as QueueId] = r.ranges_json ?? [];
    byDate.set(key, day);
  }
  return [...byDate.entries()].map(([date, ranges]) => ({ date, ranges }));
}
