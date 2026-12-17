// Доступ до графіків для екранів бота: спочатку БД, за відсутності —
// ланцюг джерел (§3.3) із записом в історію (§2.2). Кеш у памʼяті, щоб
// повторні натискання не бʼили в джерела щоразу.

import type { Pool } from 'pg';
import type { DaySchedule } from '../model/types.js';
import type { Source } from '../sources/types.js';
import { pollOnce } from '../core/chain.js';
import { loadDaySchedule, saveDaySchedules } from '../storage/schedules.js';
import { dateKyiv, hhmmKyiv, addDays } from '../core/time.js';
import { logger } from '../logger.js';

export type ScheduleService = {
  /** Сьогодні; null, якщо джерела ще не надали жодного дня. */
  today(): Promise<DaySchedule | null>;
  tomorrow(): Promise<DaySchedule | null>;
  /** 'HH:MM' для «оновлено» у заголовках (§4.2.5). */
  updatedLabel(day: DaySchedule | null): string | null;
};

const CACHE_MS = 60_000;

export function createScheduleService(deps: {
  pool: Pool;
  sources: Source[];
  timeoutMs: number;
}): ScheduleService {
  const cache = new Map<string, { day: DaySchedule | null; at: number }>();

  async function getDay(date: string): Promise<DaySchedule | null> {
    const hit = cache.get(date);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.day;

    let day = await loadDaySchedule(deps.pool, date);
    if (!day) {
      // Джерело повертає [сьогодні, завтра]; запитуємо відносно реальної доби.
      const result = await pollOnce(deps.sources, {
        timeoutMs: deps.timeoutMs,
        today: dateKyiv(),
      });
      if (result) {
        await saveDaySchedules(deps.pool, result.schedules);
        day =
          result.schedules.find((s) => s.date === date) ??
          (await loadDaySchedule(deps.pool, date));
      }
    }
    cache.set(date, { day, at: Date.now() });
    return day;
  }

  return {
    async today() {
      return getDay(dateKyiv());
    },
    async tomorrow() {
      return getDay(addDays(dateKyiv(), 1));
    },
    updatedLabel(day) {
      if (!day) return null;
      if (day.updatedAt) return day.updatedAt;
      return hhmmKyiv(day.fetchedAt);
    },
  };
}