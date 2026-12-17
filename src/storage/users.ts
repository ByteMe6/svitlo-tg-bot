// Рядки користувачів: мова, налаштування, FSM-стан (ТЗ §2.4).

import type { Pool } from 'pg';

export type UserRow = {
  id: number;
  lang: 'uk' | 'ru' | null;
  settings: unknown; // сирі settings_json
  state: unknown; // FSM state_json (або null)
};

export async function ensureUser(pool: Pool, userId: number): Promise<void> {
  await pool.query(
    `INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
}

export async function getUser(pool: Pool, userId: number): Promise<UserRow | null> {
  const { rows } = await pool.query(
    `SELECT user_id, lang, settings_json, state_json FROM users WHERE user_id = $1`,
    [userId],
  );
  const r = rows[0] as
    | { user_id: string; lang: string | null; settings_json: unknown; state_json: unknown }
    | undefined;
  if (!r) return null;
  return {
    id: Number(r.user_id),
    lang: r.lang === 'uk' || r.lang === 'ru' ? r.lang : null,
    settings: r.settings_json,
    state: r.state_json ?? null,
  };
}

export async function setUserLang(pool: Pool, userId: number, lang: 'uk' | 'ru'): Promise<void> {
  await pool.query(`UPDATE users SET lang = $2, updated_at = now() WHERE user_id = $1`, [
    userId,
    lang,
  ]);
}

/** Часткова зміна settings_json (злиття на рівні ключів у БД). */
export async function patchSettings(
  pool: Pool,
  userId: number,
  patch: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `UPDATE users SET settings_json = settings_json || $2::jsonb, updated_at = now()
      WHERE user_id = $1`,
    [userId, JSON.stringify(patch)],
  );
}

/** FSM-стан; null — очистити. */
export async function setState(pool: Pool, userId: number, state: unknown): Promise<void> {
  await pool.query(
    `UPDATE users SET state_json = $2::jsonb, updated_at = now() WHERE user_id = $1`,
    [userId, state === null ? 'null' : JSON.stringify(state)],
  );
}

/** Усі користувачі (для сповіщень): id + settings_json + lang. */
export async function listAllUsers(pool: Pool): Promise<{ id: number; settingsJson: unknown; lang: string | null }[]> {
  const { rows } = await pool.query(`SELECT user_id, settings_json, lang FROM users`);
  return rows.map((r: { user_id: string; settings_json: unknown; lang: string | null }) => ({
    id: Number(r.user_id),
    settingsJson: r.settings_json,
    lang: r.lang === 'uk' || r.lang === 'ru' ? r.lang : null,
  }));
}
