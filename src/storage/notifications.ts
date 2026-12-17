// Стан сповіщень: app_state (глобальний, напр. fingerprint), chat_state
// (по чату, наприклад last_morning_date) і sent_notifications (ідемпотентність
// (chatId, type, date, queue, range, offset) — ТЗ §10).

import type { Pool } from 'pg';

export async function getAppState<T>(pool: Pool, key: string): Promise<T | null> {
  const { rows } = await pool.query(`SELECT value FROM app_state WHERE key = $1`, [key]);
  const v = rows[0]?.value;
  if (v === undefined || v === null) return null;
  return v as T;
}

export async function setAppState(pool: Pool, key: string, value: unknown): Promise<void> {
  await pool.query(
    `INSERT INTO app_state (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value ?? null)],
  );
}

export async function getChatState<T>(pool: Pool, chatId: number, key: string): Promise<T | null> {
  const { rows } = await pool.query(
    `SELECT value FROM chat_state WHERE chat_id = $1 AND key = $2`,
    [chatId, key],
  );
  const v = rows[0]?.value;
  if (v === undefined || v === null) return null;
  return v as T;
}

export async function setChatState(
  pool: Pool,
  chatId: number,
  key: string,
  value: unknown,
): Promise<void> {
  await pool.query(
    `INSERT INTO chat_state (chat_id, key, value, updated_at) VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (chat_id, key) DO UPDATE
         SET value = EXCLUDED.value, updated_at = now()`,
    [chatId, key, JSON.stringify(value ?? null)],
  );
}

/** §10.10: усі чати, у яких збережено значення для ключа (напр. 'statusMsg'). */
export async function listChatIdsWithState(pool: Pool, key: string): Promise<number[]> {
  const { rows } = await pool.query(`SELECT chat_id FROM chat_state WHERE key = $1`, [key]);
  return rows.map((r: { chat_id: string | number }) => Number(r.chat_id));
}

export type NotificationType =
  | 'schedule_change'
  | 'reminder'
  | 'return'
  | 'morning'
  | 'weekly'
  | 'quiet_day'
  | 'repair_planned'
  | 'repair_urgent'
  | 'repair_emergency';

export async function hasSent(
  pool: Pool,
  chatId: number,
  type: string,
  date: string,
  queue: string,
  range: string,
  offset: number,
): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM sent_notifications
      WHERE chat_id = $1 AND type = $2 AND date = $3 AND queue = $4 AND range = $5 AND offset_min = $6`,
    [chatId, type, date, queue, range, offset],
  );
  return rows.length > 0;
}

export async function markSent(
  pool: Pool,
  chatId: number,
  type: string,
  date: string,
  queue: string,
  range: string,
  offset: number,
): Promise<void> {
  await pool.query(
    `INSERT INTO sent_notifications (chat_id, type, date, queue, range, offset_min)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (chat_id, type, date, queue, range, offset_min) DO NOTHING`,
    [chatId, type, date, queue, range, offset],
  );
}

/** Читати ключі sent_notifications (для логування/перевірок). */
export async function listSentTypes(
  pool: Pool,
  chatId: number,
  sinceDate: string,
): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT type FROM sent_notifications WHERE chat_id = $1 AND date >= $2`,
    [chatId, sinceDate],
  );
  return rows.map((r: { type: string }) => r.type);
}
