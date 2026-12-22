// Історія графіків (ТЗ §2.2 schedules): upsert отриманих днів + читання
// для карток/статистики. Історія не видаляється. Скасовані протягом дня
// інтервали тримаємо в cancelled_json (як в оригінальному боті).

import type { Pool } from 'pg';
import type { DaySchedule, QueueId, TimeRange } from '../model/types.js';
import { logger } from '../logger.js';

const rangeKey = (r: TimeRange): string => `${r.start}-${r.end}`;

/**
 * Оновити перелік скасованих інтервалів: додаємо ті, що були в старому
 * графіку й зникли в новому; прибираємо ті, що повернулися в новий графік.
 * Чиста функція — легко тестувати.
 */
export function mergeCancelledRanges(
  oldRanges: TimeRange[],
  newRanges: TimeRange[],
  oldCancelled: TimeRange[],
): TimeRange[] {
  const nextKeys = new Set(newRanges.map(rangeKey));
  const merged = new Map<string, TimeRange>();
  for (const r of oldCancelled) {
    if (!nextKeys.has(rangeKey(r))) merged.set(rangeKey(r), r);
  }
  const oldKeys = new Set(oldRanges.map(rangeKey));
  for (const r of oldRanges) {
    const k = rangeKey(r);
    if (!oldKeys.has(k)) continue;
    if (!nextKeys.has(k)) merged.set(k, r);
  }
  return [...merged.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** Upsert графіків на дні (по одному рядку на чергу). */
export async function saveDaySchedules(pool: Pool, days: DaySchedule[]): Promise<void> {
  for (const day of days) {
    for (const [queue, ranges] of Object.entries(day.ranges)) {
      try {
        const nextRanges = ranges ?? [];
        const prev = await pool.query(
          `SELECT ranges_json, cancelled_json FROM schedules WHERE date = $1 AND queue_id = $2`,
          [day.date, queue],
        );
        const prevRow = prev.rows[0] as
          | { ranges_json?: TimeRange[]; cancelled_json?: TimeRange[] }
          | undefined;
        const cancelled = mergeCancelledRanges(
          prevRow?.ranges_json ?? [],
          nextRanges,
          prevRow?.cancelled_json ?? [],
        );
        await pool.query(
          `INSERT INTO schedules (date, queue_id, ranges_json, cancelled_json, source, updated_at, fetched_at)
           VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, now())
           ON CONFLICT (date, queue_id) DO UPDATE
             SET ranges_json = EXCLUDED.ranges_json,
                 cancelled_json = EXCLUDED.cancelled_json,
                 source = EXCLUDED.source,
                 updated_at = EXCLUDED.updated_at,
                 fetched_at = now()`,
          [day.date, queue, JSON.stringify(nextRanges), JSON.stringify(cancelled), day.source, day.updatedAt],
        );
      } catch (err) {
        logger.error({ err: String(err), date: day.date, queue }, 'не вдалося зберегти графік');
      }
    }
  }
}

/**
 * Джерела, записи яких читаємо з таблиці schedules. null — усі (ЗОЕ-режим).
 * У kyiv-режимі — лише 'kyiv_yasno': у БД лишаються старі ЗОЕ-рядки
 * ('1.2'…'6.2' за ті самі дати), і без фільтра вони потрапляють у
 * київські графіки як неіснуючі «групи» (баг каналу 22.12.2026).
 */
let activeSources: string[] | null = null;

export function setScheduleSources(sources: string[] | null): void {
  activeSources = sources;
}

/** Цілий день (усі черги одним DaySchedule) або null. */
export async function loadDaySchedule(pool: Pool, date: string): Promise<DaySchedule | null> {
  const { rows } = await pool.query(
    `SELECT queue_id, ranges_json, cancelled_json, source, updated_at, fetched_at
       FROM schedules WHERE date = $1
       ${activeSources ? 'AND source = ANY($2)' : ''}`,
    activeSources ? [date, activeSources] : [date],
  );
  if (rows.length === 0) return null;
  const ranges: Partial<Record<QueueId, TimeRange[]>> = {};
  const cancelled: Partial<Record<QueueId, TimeRange[]>> = {};
  let source = '';
  let updatedAt: string | null = null;
  let fetchedAt = new Date(0);
  for (const r of rows as {
    queue_id: string;
    ranges_json: TimeRange[];
    cancelled_json?: TimeRange[];
    source: string;
    updated_at: string | null;
    fetched_at: Date;
  }[]) {
    const q = r.queue_id as QueueId;
    ranges[q] = r.ranges_json ?? [];
    if (r.cancelled_json && r.cancelled_json.length > 0) cancelled[q] = r.cancelled_json;
    source = r.source;
    updatedAt = r.updated_at ?? updatedAt;
    if (r.fetched_at > fetchedAt) fetchedAt = r.fetched_at;
  }
  return { date, ranges, cancelled, source, updatedAt, fetchedAt };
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
      WHERE date >= $1 AND date <= $2 ${activeSources ? 'AND source = ANY($3)' : ''}
      ORDER BY date`,
    activeSources ? [from, to, activeSources] : [from, to],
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
