// Журнал відхилень від графіка (ТЗ §2.5 deviations): запис позначок
// «світло немає/є» з дедуплікацією 5 хвилин (§9.18).

import type { Pool } from 'pg';
import type { QueueId } from '../model/types.js';

export type DeviationKind = 'no_power' | 'power_back';

export async function insertDeviation(
  pool: Pool,
  userId: number,
  queue: QueueId,
  kind: DeviationKind,
  addressId?: number | null,
): Promise<void> {
  await pool.query(
    `INSERT INTO deviations (user_id, queue, kind, address_id, at)
     VALUES ($1, $2, $3, $4, now())`,
    [userId, queue, kind, addressId ?? null],
  );
}

/** Рядок журналу відхилень (§9.16). */
export type DeviationRow = {
  id: number;
  queue: QueueId;
  kind: DeviationKind;
  at: Date;
  street: string | null;
  house: string | null;
};

/** §9.16: записи користувача за N днів (новіші зверху). */
export async function listDeviations(
  pool: Pool,
  userId: number,
  days = 30,
): Promise<DeviationRow[]> {
  const { rows } = await pool.query(
    `SELECT d.id, d.queue, d.kind, d.at, a.street, a.house
       FROM deviations d
       LEFT JOIN addresses a ON a.id = d.address_id
      WHERE d.user_id = $1 AND d.at > now() - ($2 || ' days')::interval
      ORDER BY d.at DESC`,
    [userId, String(days)],
  );
  return rows.map((r: Record<string, unknown>) => ({
    id: r.id as number,
    queue: r.queue as QueueId,
    kind: r.kind as DeviationKind,
    at: r.at as Date,
    street: (r.street as string | null) ?? null,
    house: (r.house as string | null) ?? null,
  }));
}

/**
 * §10.9: унікальні користувачі, що натиснули «❌ Немає світла» з однієї черги
 * протягом останніх N хвилин (тригер сусідського сповіщення).
 */
export async function recentNoPowerUsers(
  pool: Pool,
  queue: QueueId,
  minutes = 30,
): Promise<number[]> {
  const { rows } = await pool.query(
    `SELECT DISTINCT user_id FROM deviations
      WHERE queue = $1 AND kind = 'no_power'
        AND at > now() - ($2 || ' minutes')::interval`,
    [queue, String(minutes)],
  );
  return rows.map((r: { user_id: number }) => r.user_id);
}

/** §10.9: найчастіша вулиця серед позначок «немає світла» за N хвилин. */
export async function topStreetForQueue(
  pool: Pool,
  queue: QueueId,
  minutes = 30,
): Promise<string | null> {
  const { rows } = await pool.query(
    `SELECT a.street, count(*)::int AS n
       FROM deviations d
       JOIN addresses a ON a.id = d.address_id
      WHERE d.queue = $1 AND d.kind = 'no_power'
        AND d.at > now() - ($2 || ' minutes')::interval
        AND a.street IS NOT NULL
      GROUP BY a.street
      ORDER BY n DESC
      LIMIT 1`,
    [queue, String(minutes)],
  );
  const r = rows[0] as { street: string } | undefined;
  return r?.street ?? null;
}

/** Чи є вже запис того ж типу за останні 5 хвилин (§9.18 дедуп). */
export async function hasRecentDeviation(
  pool: Pool,
  userId: number,
  queue: QueueId,
  kind: DeviationKind,
): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM deviations
      WHERE user_id = $1 AND queue = $2 AND kind = $3
        AND at > now() - interval '5 minutes'
      LIMIT 1`,
    [userId, queue, kind],
  );
  return rows.length > 0;
}
