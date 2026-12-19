// Модель даних (ТЗ §2). Тільки типи + константи — без логіки.

export const QUEUE_IDS = [
  '1.1', '1.2',
  '2.1', '2.2',
  '3.1', '3.2',
  '4.1', '4.2',
  '5.1', '5.2',
  '6.1', '6.2',
] as const;

export type QueueId = (typeof QUEUE_IDS)[number];

export function isQueueId(value: string): value is QueueId {
  return (QUEUE_IDS as readonly string[]).includes(value);
}

/** 'HH:MM'; end може бути '24:00' (ТЗ §2.2). */
export type TimeRange = { start: string; end: string };

/**
 * Графік на день. Відсутня черга в `ranges` = відключень немає
 * (порожній масив = світло весь день, ТЗ §2.2).
 */
export type DaySchedule = {
  /** 'YYYY-MM-DD' у Europe/Kyiv */
  date: string;
  /** 'HH:MM' з позначки «оновлено» у джерелі; null якщо немає */
  updatedAt: string | null;
  ranges: Partial<Record<QueueId, TimeRange[]>>;
  /** Інтервали, скасовані сьогодні (були в попередній версії графіка). */
  cancelled?: Partial<Record<QueueId, TimeRange[]>>;
  /** 'zoe_site' | 'zoe_channel' (ТЗ §2.2) */
  source: string;
  fetchedAt: Date;
};

/** Стабільний рядок для порівняння графіків (хеш/фінгерпринт, ТЗ §10.12). */
export function fingerprintRanges(ranges: Partial<Record<QueueId, TimeRange[]>>): string {
  const queues = Object.keys(ranges).sort();
  const parts = queues.map((q) => {
    const list = (ranges[q as QueueId] ?? [])
      .map((r) => `${r.start}-${r.end}`)
      .join(',');
    return `${q}=${list}`;
  });
  return parts.join(';');
}
