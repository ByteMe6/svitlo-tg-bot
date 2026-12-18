// Статистика для вкладки «Завтра» без графіка (ТЗ §11.1: гістограма
// «Як часто вимикали світло в кожну годину») та /api/stats (§13).
// Чиста логика поверх HistoryDay — тестується офлайн.

import type { QueueId, TimeRange } from '../model/types.js';
import type { HistoryDay } from '../storage/schedules.js';

/** 'HH:MM' → хвилини від початку доби; '24:00' → 1440. */
function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export type HourHistogram = {
  /** hours[h] = скільки днів із вибраних черг мали відключення в годину h. */
  hours: number[];
  /** Усього різних днів у вибірці. */
  days: number;
  /** Найчастіша година початку відключення (0..23) або null. */
  topStartHour: number | null;
};

/**
 * Гістограма вимкнень по годинах: для кожного дня та інтервалу позначаємо
 * години, які інтервал перекриває (перетин [start,end) з [h*60,(h+1)*60)).
 * `queues` порожньо/undefined → рахуємо по всех чергах дня.
 */
export function hourHistogram(
  history: HistoryDay[],
  queues?: QueueId[],
): HourHistogram {
  const hours = new Array<number>(24).fill(0);
  const startCounts = new Map<number, number>();
  const dates = new Set<string>();
  const wanted = queues && queues.length > 0 ? new Set<string>(queues) : null;

  for (const day of history) {
    dates.add(day.date);
    const covered = new Set<number>(); // години цього дня, що вже засвідчені
    for (const [qid, ranges] of Object.entries(day.ranges)) {
      if (wanted && !wanted.has(qid)) continue;
      for (const r of (ranges ?? []) as TimeRange[]) {
        const start = toMinutes(r.start);
        const end = Math.max(toMinutes(r.end), start + 1);
        for (let h = 0; h < 24; h++) {
          if (start < (h + 1) * 60 && end > h * 60) covered.add(h);
        }
        const startHour = Math.floor(start / 60) % 24;
        startCounts.set(startHour, (startCounts.get(startHour) ?? 0) + 1);
      }
    }
    for (const h of covered) hours[h] = (hours[h] ?? 0) + 1;
  }

  let topStartHour: number | null = null;
  let best = 0;
  for (const [h, c] of startCounts) {
    if (c > best || (c === best && topStartHour !== null && h < topStartHour)) {
      best = c;
      topStartHour = h;
    }
  }

  return { hours, days: dates.size, topStartHour };
}

/** 'HH:MM' з годин (08:00). */
export function hourLabel(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}
