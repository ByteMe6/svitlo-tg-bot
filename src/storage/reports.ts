// Сховище сусідських звітів «А у вас?» (рішення замовника №4, п. 4.6):
// запис звіту (з дедуплікацією — не частіше ніж раз на 30 хв на
// user+queue+kind), читання свіжих звітів черги, кількість користувачів
// черги та вибірка звітів для статистики фактичних відключень.

import type { Pool } from 'pg';

export type ReportKind = 'outage' | 'power_on';

export type NewReport = {
  userId: number;
  chatId: number | null;
  queue: string; // ключ Yasno 'N.M' або '' якщо невідомо
  addressId: number | null;
  kind: ReportKind;
  /** Для тестів; у проді завжди now(). */
  at?: Date;
};

export type ReportRow = {
  userId: number;
  chatId: number | null;
  queue: string;
  addressId: number | null;
  kind: ReportKind;
  at: Date;
};

export const DEDUP_WINDOW_MIN = 30;

/** Вставити звіт; false — якщо такий самий user+queue+kind вже був за 30 хв. */
export async function insertReport(pool: Pool, report: NewReport): Promise<boolean> {
  const dup = await pool.query(
    `SELECT 1 FROM reports
      WHERE user_id = $1 AND queue = $2 AND kind = $3
        AND at > now() - ($4::int * interval '1 minute')
      LIMIT 1`,
    [report.userId, report.queue, report.kind, DEDUP_WINDOW_MIN],
  );
  if (dup.rows.length > 0) return false;

  await pool.query(
    `INSERT INTO reports (user_id, chat_id, queue, address_id, kind, at)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6, now()))`,
    [report.userId, report.chatId, report.queue, report.addressId, report.kind, report.at ?? null],
  );
  return true;
}

/** Свіжі звіти черги за останні sinceMin хвилин (новіші — першими). */
export async function recentReports(pool: Pool, queue: string, sinceMin: number): Promise<ReportRow[]> {
  const { rows } = await pool.query(
    `SELECT user_id, chat_id, queue, address_id, kind, at FROM reports
      WHERE queue = $1 AND at > now() - ($2::int * interval '1 minute')
      ORDER BY at DESC`,
    [queue, sinceMin],
  );
  return rows.map(mapReportRow);
}

/** Кількість користувачів, у яких ця черга у settings_json.queues. */
export async function queueUserCount(pool: Pool, queue: string): Promise<number> {
  const ids = await listQueueUserIds(pool, queue);
  return ids.length;
}

/** ID користувачів черги (settings_json.queues — масив рядків). */
export async function listQueueUserIds(pool: Pool, queue: string): Promise<number[]> {
  const { rows } = await pool.query(`SELECT user_id, settings_json FROM users`);
  const out: number[] = [];
  for (const r of rows as { user_id: string | number; settings_json: unknown }[]) {
    const settings = (r.settings_json ?? {}) as { queues?: unknown };
    const queues = Array.isArray(settings.queues) ? settings.queues : [];
    if (queues.includes(queue)) out.push(Number(r.user_id));
  }
  return out;
}

/** Звіти черги за період [fromIso, toIso] — для статистики фактичних відключень. */
export async function loadReportsForStats(
  pool: Pool,
  queue: string,
  fromIso: string,
  toIso: string,
): Promise<ReportRow[]> {
  const { rows } = await pool.query(
    `SELECT user_id, chat_id, queue, address_id, kind, at FROM reports
      WHERE queue = $1 AND at >= $2 AND at <= $3
      ORDER BY at ASC`,
    [queue, fromIso, toIso],
  );
  return rows.map(mapReportRow);
}

function mapReportRow(r: {
  user_id: string | number;
  chat_id: string | number | null;
  queue: string;
  address_id: string | number | null;
  kind: string;
  at: Date | string;
}): ReportRow {
  return {
    userId: Number(r.user_id),
    chatId: r.chat_id === null ? null : Number(r.chat_id),
    queue: r.queue,
    addressId: r.address_id === null ? null : Number(r.address_id),
    kind: r.kind === 'power_on' ? 'power_on' : 'outage',
    at: r.at instanceof Date ? r.at : new Date(r.at),
  };
}
