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

/**
 * Upsert графіків на дні (по одному рядку на чергу). Оптимізовано для
 * watcher-тіка (60 груп щохвилини): один SELECT старих рядків на всі дати +
 * один batch-UPSERT на день. Незмінені рядки не перезаписуються (лише
 * fetched_at освіжається раз на 10 хв), тож немає 120 SQL-запитів/тік і
 * зайвого WAL. Помилки одного дня не валять інші дні.
 */
export async function saveDaySchedules(pool: Pool, days: DaySchedule[]): Promise<void> {
  if (days.length === 0) return;
  const dates = [...new Set(days.map((d) => d.date))];
  const prevByKey = new Map<
    string,
    { ranges: TimeRange[]; cancelled: TimeRange[] }
  >();
  try {
    const prev = await pool.query(
      `SELECT date, queue_id, ranges_json, cancelled_json
         FROM schedules WHERE date = ANY($1::date[])`,
      [dates],
    );
    for (const row of prev.rows as {
      date: string | Date;
      queue_id: string;
      ranges_json?: TimeRange[];
      cancelled_json?: TimeRange[];
    }[]) {
      const d =
        row.date instanceof Date ? row.date.toISOString().slice(0, 10) : String(row.date).slice(0, 10);
      prevByKey.set(`${d}|${row.queue_id}`, {
        ranges: row.ranges_json ?? [],
        cancelled: row.cancelled_json ?? [],
      });
    }
  } catch (err) {
    // Не змогли прочитати старі — mergeCancelled почне з порожніх, як і раніше.
    logger.error({ err: String(err) }, 'не вдалося прочитати попередні графіки');
  }

  for (const day of days) {
    const queues: string[] = [];
    const rangesJson: string[] = [];
    const cancelledJson: string[] = [];
    const sources: string[] = [];
    const updatedAts: (string | null)[] = [];
    for (const [queue, ranges] of Object.entries(day.ranges)) {
      const nextRanges = ranges ?? [];
      const key = `${day.date}|${queue}`;
      const prev = prevByKey.get(key);
      const cancelled = mergeCancelledRanges(
        prev?.ranges ?? [],
        nextRanges,
        prev?.cancelled ?? [],
      );
      queues.push(queue);
      rangesJson.push(JSON.stringify(nextRanges));
      cancelledJson.push(JSON.stringify(cancelled));
      sources.push(day.source);
      updatedAts.push(day.updatedAt ?? null);
    }
    if (queues.length === 0) continue;
    try {
      await pool.query(
        `INSERT INTO schedules (date, queue_id, ranges_json, cancelled_json, source, updated_at, fetched_at)
         SELECT $1::date, u.queue_id, u.ranges_json, u.cancelled_json, u.source, u.updated_at, now()
           FROM unnest($2::text[], $3::jsonb[], $4::jsonb[], $5::text[], $6::text[])
                AS u(queue_id, ranges_json, cancelled_json, source, updated_at)
         ON CONFLICT (date, queue_id) DO UPDATE
           SET ranges_json = EXCLUDED.ranges_json,
               cancelled_json = EXCLUDED.cancelled_json,
               source = EXCLUDED.source,
               updated_at = EXCLUDED.updated_at,
               fetched_at = now()
         WHERE schedules.ranges_json IS DISTINCT FROM EXCLUDED.ranges_json
            OR schedules.cancelled_json IS DISTINCT FROM EXCLUDED.cancelled_json
            OR schedules.source IS DISTINCT FROM EXCLUDED.source
            OR schedules.updated_at IS DISTINCT FROM EXCLUDED.updated_at
            OR schedules.fetched_at < now() - interval '10 minutes'`,
        [day.date, queues, rangesJson, cancelledJson, sources, updatedAts],
      );
    } catch (err) {
      logger.error({ err: String(err), date: day.date }, 'не вдалося зберегти графік');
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
