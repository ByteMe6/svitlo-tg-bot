// Спільні чисті хелпери для тихого режиму й ранкового графіка.
// Винесено з engine.ts, щоб ними користувалися і watcher, і тести без циклів.

import type { Settings } from '../bot/settings.js';
import { toMinutes } from '../bot/format.js';

/** Чи потрапляє цей час у тихий режим (ТЗ §10.7). */
export function inQuietWindow(nowHhmm: string, from: string, to: string): boolean {
  const now = toMinutes(nowHhmm);
  const start = toMinutes(from);
  const end = toMinutes(to);
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  // перехід через північ (23:00–07:00)
  return now >= start || now < end;
}

/**
 * Тихий режим для користувача: вимкнений, якщо не задані обидві межі.
 * За замовчуванням у налаштуваннях 00:00–06:00 (ТЗ §10.7).
 */
export function isQuietForSettings(
  settings: Pick<Settings, 'quietFrom' | 'quietTo'>,
  nowHhmm: string,
): boolean {
  if (!settings.quietFrom || !settings.quietTo) return false;
  return inQuietWindow(nowHhmm, settings.quietFrom, settings.quietTo);
}

/** Ранковий графік починаємо надсилати з 06:00 (як тільки з'явиться). */
export const MORNING_FROM_HHMM = '06:00';
/** Останній час звичайного catch-up для тих, хто не був у тихому режимі. */
export const MORNING_CATCHUP_TO_HHMM = '12:00';

export type MorningAction = 'send' | 'defer' | 'wait' | 'skip';

/**
 * Що робити з ранковим графіком на цьому тіку:
 * - scheduleAbsent      — графіка на сьогодні ще немає → wait;
 * - alreadySent         — вже надіслали → skip;
 * - before MORNING_FROM — ще не ранок → wait;
 * - quiet               — тихий режим → defer (надішлемо, коли закінчиться);
 * - pendingQuiet        — були відкладені через тихий режим → send у будь-який час;
 * - now < 12:00         — звичайне ранкове вікно → send;
 * - інакше              — день уже не ранковий → skip.
 */
export function morningAction(opts: {
  nowHhmm: string;
  hasSchedule: boolean;
  alreadySent: boolean;
  quiet: boolean;
  pendingQuiet: boolean;
}): MorningAction {
  if (!opts.hasSchedule) return 'wait';
  if (opts.alreadySent) return 'skip';
  const now = toMinutes(opts.nowHhmm);
  if (now < toMinutes(MORNING_FROM_HHMM)) return 'wait';
  if (opts.quiet) return 'defer';
  if (opts.pendingQuiet) return 'send';
  if (now < toMinutes(MORNING_CATCHUP_TO_HHMM)) return 'send';
  return 'skip';
}
