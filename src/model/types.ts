// Модель даних (ТЗ §2). Тільки типи + константи — без логіки.

/**
 * 12 черг ГПВ ЗОЕ (§2.1). Це СПЕЦИФІЧНИЙ для ЗОЕ список: його використовують
 * сітка вибору черг, чекбокси постера та лічильники мапи. У київському режимі
 * (ADDRESS_MODE=kyiv) ключі — ключі 60 груп Yasno ('1.1'…'60.1'), тож цей
 * список там не використовується.
 */
export const QUEUE_IDS = [
  '1.1', '1.2',
  '2.1', '2.2',
  '3.1', '3.2',
  '4.1', '4.2',
  '5.1', '5.2',
  '6.1', '6.2',
] as const;

/**
 * Ідентифікатор «черги» в графіках. У ЗОЕ-режимі це один із 12 ключів
 * QUEUE_IDS; у київському — ключ групи Yasno ('1.1'…'60.1'). Уся логика
 * (БД, рушій, UI) key-ована рядками, тож обидва режими працюють
 * через один тип. Режими ніколи не одночасні (ADDRESS_MODE), тому колізії
 * '1.1'…'6.1' неможливі.
 */
export type QueueId = string;

/** Чи входить ключ у 12 черг ЗОЕ (валідація ЗОЕ-шляхів: пікер, постер, мапа). */
export function isQueueId(value: string): boolean {
  return (QUEUE_IDS as readonly string[]).includes(value);
}

/**
 * Ключ групи Yasno для Києва: 'N.M', де N — 1…60, M — підгрупа (зараз
 * завжди 1, але API допускає M>0). Використовується для валідації ключів
 * у київському режимі (API /api/schedule/:queue, розділення режимів).
 */
const KYIV_GROUP_RE = /^\d{1,3}\.\d{1,2}$/;

export function isKyivGroupKey(value: string): boolean {
  return KYIV_GROUP_RE.test(value);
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
