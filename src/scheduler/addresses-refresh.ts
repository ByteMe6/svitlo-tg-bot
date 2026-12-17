// Оновлення індексу адрес: 2 рази на добу (06:00, 18:00 — ТЗ §3.5).
// Кроки: CSV зі sheets → побудова індексу → заміна в БД → перерахунок
// збережених адрес → перенос між чергами + сповіщення (ТЗ §8.5).

import cron from 'node-cron';
import type { Pool } from 'pg';
import { logger } from '../logger.js';
import type { Notifier, QueueTransfer } from '../protocol/index.js';
import { fetchAllAddressSheets } from '../sources/addresses-sheets.js';
import {
  buildAddressIndex,
  buildIndexRows,
  recheckAddresses,
} from '../core/addresses.js';
import {
  listSavedAddresses,
  replaceIndex,
  updateAddressQueue,
} from '../storage/addresses.js';

export type RefreshSummary = {
  sheetRows: number;
  indexRows: number;
  inserted: number;
  skipped: number;
  conflicts: number;
  rechecked: number;
  transfers: QueueTransfer[];
};

export type RefreshDeps = {
  pool: Pool;
  timeoutMs: number;
  notifier: Notifier;
};

/** Один повний цикл оновлення індексу. Помилка, якщо не завантажилось нічого. */
export async function refreshAddressIndex(
  deps: RefreshDeps,
): Promise<RefreshSummary> {
  const sheetRows = await fetchAllAddressSheets(deps.timeoutMs, (queue, err) => {
    logger.warn({ queue, err: String(err) }, 'таблицю черги не завантажено');
  });
  if (sheetRows.length === 0) {
    throw new Error('жодну таблицю адрес не вдалося завантажити');
  }

  const built = buildIndexRows(sheetRows);
  for (const c of built.conflicts) {
    logger.warn(
      { street: c.streetNorm, house: c.houseNorm, kept: c.kept, dropped: c.dropped },
      'конфлікт індексу: одна адреса у двох чергах — лишено першу',
    );
  }
  const { inserted, skipped } = await replaceIndex(deps.pool, built.rows);
  logger.info(
    { sheetRows: sheetRows.length, indexRows: built.rows.length, inserted, skipped },
    'індекс адрес оновлено',
  );

  // Перерахунок збережених адрес + перенос між чергами (ТЗ §8.5).
  const index = buildAddressIndex(built.rows);
  const saved = await listSavedAddresses(deps.pool);
  const rechecks = recheckAddresses(saved, index);
  const transfers: QueueTransfer[] = [];
  for (const r of rechecks) {
    await updateAddressQueue(deps.pool, r.id, r.newQueue, r.newExact);
    if (r.queueChanged) {
      transfers.push({
        addressId: r.id,
        userId: r.userId,
        chatId: r.chatId,
        label: r.label,
        city: r.city,
        street: r.street,
        house: r.house,
        oldQueue: r.oldQueue ?? '',
        newQueue: r.newQueue,
        newExact: r.newExact,
      });
    }
  }
  if (transfers.length > 0) {
    await deps.notifier.notifyQueueTransfers(transfers);
  }

  return {
    sheetRows: sheetRows.length,
    indexRows: built.rows.length,
    inserted,
    skipped,
    conflicts: built.conflicts.length,
    rechecked: rechecks.length,
    transfers,
  };
}

/** Сполірування переносів: поки лог (реальні тексти §8.5 — етап 4). */
export function createLogNotifier(): Notifier {
  return {
    async notifyQueueTransfers(transfers: QueueTransfer[]): Promise<void> {
      for (const t of transfers) {
        logger.info(
          {
            addressId: t.addressId,
            userId: t.userId,
            chatId: t.chatId,
            label: t.label,
            street: t.street,
            house: t.house,
            oldQueue: t.oldQueue,
            newQueue: t.newQueue,
          },
          '🔁 адресу перенесено в іншу чергу (текст §8.5 — етап 4)',
        );
      }
    },
  };
}

/**
 * Запустити cron-оновлення (ТЗ §3.5: 2 рази на добу, напр. 06:00 і 18:00).
 * Повертає stop(). Початкове оновлення на старті робить викликач (index.ts).
 */
export function startAddressesRefresh(
  deps: RefreshDeps & { tz: string; times: string },
): () => void {
  const run = (): void => {
    refreshAddressIndex(deps)
      .then((s) =>
        logger.info(
          { inserted: s.inserted, transfers: s.transfers.length },
          'оновлення адрес завершено',
        ),
      )
      .catch((err) => logger.error({ err: String(err) }, 'оновлення адрес не вдалося'));
  };

  const tasks: cron.ScheduledTask[] = [];
  for (const raw of deps.times.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
    if (!m) {
      logger.warn({ time: raw }, 'ADDRESS_SHEETS_TIMES: хибний час, пропущено');
      continue;
    }
    tasks.push(
      cron.schedule(`${m[2]} ${m[1]} * * *`, run, { timezone: deps.tz }),
    );
  }
  logger.info({ times: deps.times }, 'cron оновлення адрес запущено');

  return () => {
    for (const t of tasks) t.stop();
  };
}
