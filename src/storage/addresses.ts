// Зберігання адресного індексу та адрес користувачів (етап 3, ТЗ §3.5, §8).

import type { Pool } from 'pg';
import type { QueueId } from '../model/types.js';
import type { AddressIndexRow } from '../core/addresses.js';

const CHUNK = 500;

/** Завантажити весь індекс (маленький: кілька тисяч рядків). */
export async function loadIndexRows(pool: Pool): Promise<AddressIndexRow[]> {
  const { rows } = await pool.query(
    `SELECT street_norm, house_norm, queue, city, street_raw, house_raw
       FROM address_index`,
  );
  return rows.map((r: any) => ({
    streetNorm: String(r.street_norm),
    houseNorm: String(r.house_norm),
    queue: String(r.queue) as QueueId,
    city: String(r.city ?? 'Запоріжжя'),
    streetRaw: String(r.street_raw ?? ''),
    houseRaw: String(r.house_raw ?? ''),
  }));
}

/**
 * Повна заміна індексу в одній транзакції (читачі ніколи не бачать порожню
 * таблицю). Дублікати PK пропускаємо (ON CONFLICT DO NOTHING) — див.
 * conflicts із buildIndexRows.
 */
export async function replaceIndex(
  pool: Pool,
  rows: AddressIndexRow[],
): Promise<{ inserted: number; skipped: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM address_index');
    let inserted = 0;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const tuples = chunk.map((r, j) => {
        const b = j * 6;
        values.push(
          r.streetNorm,
          r.houseNorm,
          r.queue,
          r.city,
          r.streetRaw,
          r.houseRaw,
        );
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`;
      });
      const res = await client.query(
        `INSERT INTO address_index (street_norm, house_norm, queue, city, street_raw, house_raw)
         VALUES ${tuples.join(',')}
         ON CONFLICT (street_norm, house_norm) DO NOTHING`,
        values,
      );
      inserted += res.rowCount ?? 0;
    }
    await client.query('COMMIT');
    return { inserted, skipped: rows.length - inserted };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/** Збережена адреса користувача/чату (таблиця addresses, ТЗ §2.3). */
export type SavedAddress = {
  id: number;
  userId: number | null;
  chatId: number | null;
  label: string;
  city: string;
  street: string;
  house: string;
  queue: QueueId | null;
  exact: boolean;
};

export async function listSavedAddresses(pool: Pool): Promise<SavedAddress[]> {
  const { rows } = await pool.query(
    `SELECT id, user_id, chat_id, label, city, street, house, queue, exact
       FROM addresses`,
  );
  return rows.map((r: any) => ({
    id: Number(r.id),
    userId: r.user_id === null ? null : Number(r.user_id),
    chatId: r.chat_id === null ? null : Number(r.chat_id),
    label: String(r.label),
    city: String(r.city),
    street: String(r.street),
    house: String(r.house),
    queue: r.queue === null ? null : (String(r.queue) as QueueId),
    exact: Boolean(r.exact),
  }));
}

/** Адреси конкретного користувача (ТЗ §2.3; порядок за id). */
export async function listUserAddresses(
  pool: Pool,
  userId: number,
): Promise<SavedAddress[]> {
  const { rows } = await pool.query(
    `SELECT id, user_id, chat_id, label, city, street, house, queue, exact
       FROM addresses WHERE user_id = $1 ORDER BY id`,
    [userId],
  );
  return rows.map((r: any) => ({
    id: Number(r.id),
    userId: r.user_id === null ? null : Number(r.user_id),
    chatId: r.chat_id === null ? null : Number(r.chat_id),
    label: String(r.label),
    city: String(r.city),
    street: String(r.street),
    house: String(r.house),
    queue: r.queue === null ? null : (String(r.queue) as QueueId),
    exact: Boolean(r.exact),
  }));
}

/** Зберегти адресу користувача; повертає новий id. */
export async function saveUserAddress(
  pool: Pool,
  a: {
    userId: number;
    label: string;
    city: string;
    street: string;
    house: string;
    queue: QueueId;
    exact: boolean;
  },
): Promise<number> {
  const { rows } = await pool.query(
    `INSERT INTO addresses (user_id, label, city, street, house, queue, exact)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [a.userId, a.label, a.city, a.street, a.house, a.queue, a.exact],
  );
  return Number((rows[0] as { id: number }).id);
}

export async function deleteUserAddress(pool: Pool, id: number): Promise<void> {
  await pool.query('DELETE FROM addresses WHERE id = $1', [id]);
}

export async function renameUserAddress(
  pool: Pool,
  id: number,
  label: string,
): Promise<boolean> {
  // Повертає, чи рядок реально оновлено — хендлери ловлять no-op замість
  // «успіху» на порожньому UPDATE (баг 17.12: id=NaN → WHERE id=null).
  const { rowCount } = await pool.query(
    'UPDATE addresses SET label = $2 WHERE id = $1',
    [id, label],
  );
  return (rowCount ?? 0) > 0;
}

/** Наступний порядковий номер для автоназви «📍 Адреса N» (ТЗ §8.3). */
export async function nextAddressNumber(pool: Pool, userId: number): Promise<number> {
  const { rows } = await pool.query(
    'SELECT count(*)::int AS n FROM addresses WHERE user_id = $1',
    [userId],
  );
  return Number((rows[0] as { n: number }).n) + 1;
}

export async function updateAddressQueue(
  pool: Pool,
  id: number,
  queue: QueueId,
  exact: boolean,
): Promise<void> {
  await pool.query('UPDATE addresses SET queue = $2, exact = $3 WHERE id = $1', [
    id,
    queue,
    exact,
  ]);
}
