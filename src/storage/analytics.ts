// Етап 10 (ТЗ §11.5.8): запис аналітичних подій. Публічний beacon
// POST /api/hit/poster пише сюди poster_print; решта подій сайту —
// пізніше (етап 12). Персональних даних не зберігаємо.

import type { Pool } from 'pg';

export type AnalyticsEvent = {
  /** Назва події: поки що лише 'poster_print' (§11.5.8). */
  event: string;
  /** Адреса з параметра `a` — обрізана до 80 символів, може бути порожньою. */
  a?: string;
  /** Черги через кому (валідовані). */
  q?: string;
  /** Джерело переходу (utm-like: tg_bot/poster/…). */
  u?: string;
  /** Як спрацював друк: 'button' | 'beforeprint'. */
  via?: string;
};

/** Обрізання довільного поля(beacon) до розумної довжини — від сміття. */
function clamp(s: unknown, max: number): string {
  return typeof s === 'string' ? s.slice(0, max) : '';
}

/**
 * Запис події. Помилки БД не кидаємо нагору: beacon — це метрика, а не
 * критичний шлях (клієнт уже отримав 204).
 */
export async function recordAnalytics(pool: Pool, e: AnalyticsEvent): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO analytics_events (event, a, q, u, via) VALUES ($1, $2, $3, $4, $5)`,
      [e.event, clamp(e.a, 80), clamp(e.q, 64), clamp(e.u, 32), clamp(e.via, 16)],
    );
  } catch {
    // метрику не варто того, щоб ламати сторінку
  }
}
