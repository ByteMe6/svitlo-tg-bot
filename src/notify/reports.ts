// Логіка тригера «А у вас?» та статистики фактичних відключень
// (рішення замовника №4, п. 4.6; рішення №5 п. 2 — субагент reports).
//
// ГОЛОВНА ІНСТАНЦІЯ: підключає askNeighborsIfConfirmed у handlers.ts.
// Потрібні ключі текстів (texts.ts + texts-ru.ts, повний паритет):
//   - reportsAskTitle   : (queue: string) => string   — «👀 Черга {queue}: сусіди повідомляють, що світла немає… А у вас?»
//   - reportsAskBody    : string                       — короткий опис під заголовком (може бути '')
//   - reportsAskBtnNo   : string                       — «❌ Немає світла»
//   - reportsAskBtnOn   : string                       — «✅ Світло є»
//   - reportsAskBtnMute : string                       — «🔇 Більше не питати мене»
// Callback-префікс передається параметром (callbackPrefix): обробники
// `${prefix}:outage`, `${prefix}:power_on`, `${prefix}:mute` — у handlers.ts.

import type { Pool } from 'pg';
import type { TimeRange } from '../model/types.js';
import {
  insertReport,
  listQueueUserIds,
  queueUserCount,
  recentReports,
  loadReportsForStats,
  type NewReport,
  type ReportKind,
  type ReportRow,
} from '../storage/reports.js';
import { getAppState, setAppState } from '../storage/notifications.js';

/** Правило замовника: якщо про відключення повідомили ≥ thresholdPct % користувачів
 *  черги/будинку — сигнал достовірний. totalUsers ≤ 0 → false (ділення на нуль). */
export function shouldAskNeighbors(totalUsers: number, confirmations: number, thresholdPct = 30): boolean {
  if (totalUsers <= 0 || confirmations <= 0) return false;
  return (confirmations / totalUsers) * 100 >= thresholdPct;
}

export type OutageEstimate = {
  kind: 'outage' | 'power_on' | 'unknown';
  /** Частка голосів за переможний варіант (0…1); 0 — якщо голосів немає. */
  confidence: number;
};

/** Стан на зараз по останніх звітах у вікні windowMin хвилин — більшістю голосів.
 *  Голосуємо за унікальними користувачами (останній звіт кожного). */
export function currentOutageEstimated(
  reportRows: ReportRow[],
  windowMin: number,
  now: Date = new Date(),
): OutageEstimate {
  const since = now.getTime() - windowMin * 60_000;
  const lastByUser = new Map<number, ReportRow>();
  for (const r of reportRows) {
    const at = r.at instanceof Date ? r.at : new Date(r.at);
    if (at.getTime() < since) continue;
    const prev = lastByUser.get(r.userId);
    if (!prev || at > prev.at) lastByUser.set(r.userId, { ...r, at });
  }
  const votes = { outage: 0, power_on: 0 } as Record<ReportKind, number>;
  for (const r of lastByUser.values()) votes[r.kind] += 1;
  const total = votes.outage + votes.power_on;
  if (total === 0) return { kind: 'unknown', confidence: 0 };
  const kind: ReportKind = votes.outage >= votes.power_on ? 'outage' : 'power_on';
  return { kind, confidence: votes[kind] / total };
}

function minutesOfHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Перетин інтервалу [from, to) у хвилинах доби. */
function overlap(fromMin: number, toMin: number, startMin: number, endMin: number): number {
  return Math.max(0, Math.min(toMin, endMin) - Math.max(fromMin, startMin));
}

export type ActualOutageStats = {
  actualMinutes: number;
  scheduledMinutes: number;
  /** фактичне − графік («додаємо або віднімаємо фактичний час»). */
  delta: number;
};

/** Фактичний час відключення за добу dayStartIso: пари звітів
 *  «outage» → «power_on»; незакритий outage рахуємо до кінця доби.
 *  Конфліктні голоси (кілька користувачів) не агрегуємо — беремо хронологію
 *  всіх звітів черги як є (вирішує головна інстанція, що передати). */
export function estimateActualOutageMinutes(
  reportRows: ReportRow[],
  scheduleRanges: TimeRange[],
  dayStartIso: string,
): ActualOutageStats {
  const dayStart = new Date(dayStartIso).getTime();
  const dayEnd = dayStart + 24 * 60 * 60_000;

  const rows = reportRows
    .map((r) => ({ kind: r.kind, at: new Date(r.at).getTime() }))
    .filter((r) => r.at >= dayStart && r.at <= dayEnd)
    .sort((a, b) => a.at - b.at);

  let actual = 0;
  let openOutageFrom: number | null = null;
  for (const r of rows) {
    if (r.kind === 'outage') {
      if (openOutageFrom === null) openOutageFrom = r.at;
    } else if (openOutageFrom !== null) {
      actual += r.at - openOutageFrom;
      openOutageFrom = null;
    }
  }
  if (openOutageFrom !== null) actual += dayEnd - openOutageFrom;

  const scheduled = scheduleRanges.reduce(
    (sum, r) => sum + Math.max(0, minutesOfHHMM(r.end) - minutesOfHHMM(r.start)),
    0,
  );
  const actualMinutes = Math.round(actual / 60_000);
  return { actualMinutes, scheduledMinutes: scheduled, delta: actualMinutes - scheduled };
}

export type ReportsTexts = {
  /** Заголовок запиту «А у вас?» для черги queue. */
  askTitle: (queue: string) => string;
  /** Додатковий текст під заголовком (може бути ''). */
  askBody: string;
  btnNo: string;
  btnOn: string;
  btnMute: string;
  /** Префікс callback_data: обробляються `${prefix}:outage|power_on|mute`. */
  callbackPrefix: string;
};

export type AskNeighborsDeps = {
  bot: {
    api: {
      sendMessage: (
        chatId: number,
        text: string,
        extra?: { reply_markup?: unknown },
      ) => Promise<unknown>;
    };
  };
  pool: Pool;
  /** Перевизначити кількість користувачів черги (інакше — queueUserCount). */
  totalUsers?: number;
  /** Вікно, у якому рахуємо підтвердження, хв (типово 30 — вікно дедуплікації). */
  windowMin?: number;
  /** Поріг % (типово 30 — правило замовника). */
  thresholdPct?: number;
  /** Перевірка «користувач вимкнув запити» (app_state reports:mute:{id}). */
  isMuted?: (userId: number) => Promise<boolean>;
  /** Для тестів; у проді now(). */
  now?: Date;
};

/** Головний хелпер: вставити звіт (kind outage), порахувати підтвердження,
 *  і якщо поріг досягнуто й цю чергу ще не питали цю годину (app_state
 *  `reports:asked:{queue}:{date-hour}`) — розіслати «👀 А у вас?» усім
 *  користувачам черги. Тексти — із texts.ts/texts-ru.ts (ReportsTexts). */
export async function askNeighborsIfConfirmed(
  deps: AskNeighborsDeps,
  queue: string,
  reporterUserId: number,
  texts: ReportsTexts,
): Promise<void> {
  const report: NewReport = { userId: reporterUserId, chatId: null, queue, addressId: null, kind: 'outage' };
  const inserted = await insertReport(deps.pool, report);
  if (!inserted) return; // дедуплікація: той самий користувач вже повідомляв

  const now = deps.now ?? new Date();
  const windowMin = deps.windowMin ?? 30;
  const rows = await recentReports(deps.pool, queue, windowMin);

  // Підтвердження — унікальні користувачі з останнім звітом 'outage' у вікні.
  const lastByUser = new Map<number, ReportRow>();
  for (const r of rows) {
    const prev = lastByUser.get(r.userId);
    if (!prev || r.at > prev.at) lastByUser.set(r.userId, r);
  }
  const confirmations = [...lastByUser.values()].filter((r) => r.kind === 'outage').length;

  const totalUsers = deps.totalUsers ?? (await queueUserCount(deps.pool, queue));
  if (!shouldAskNeighbors(totalUsers, confirmations, deps.thresholdPct)) return;

  // Не частіше ніж раз на годину на чергу (app_state).
  const hourKey = `reports:asked:${queue}:${now.toISOString().slice(0, 13)}`;
  const asked = await getAppState<boolean>(deps.pool, hourKey);
  if (asked) return;
  await setAppState(deps.pool, hourKey, true);

  // Усі користувачі черги, крім того, хто звітував.
  const ids = await listQueueUserIds(deps.pool, queue);
  const text = texts.askBody ? `${texts.askTitle(queue)}\n\n${texts.askBody}` : texts.askTitle(queue);
  const replyMarkup = {
    inline_keyboard: [
      [
        { text: texts.btnNo, callback_data: `${texts.callbackPrefix}:outage` },
        { text: texts.btnOn, callback_data: `${texts.callbackPrefix}:power_on` },
      ],
      [{ text: texts.btnMute, callback_data: `${texts.callbackPrefix}:mute` }],
    ],
  };
  for (const id of ids) {
    if (id === reporterUserId) continue;
    if (deps.isMuted && (await deps.isMuted(id).catch(() => false))) continue;
    try {
      await deps.bot.api.sendMessage(id, text, { reply_markup: replyMarkup });
    } catch {
      // ігноруємо індивідуальні збої (блокування, невідомий chat)
    }
  }
}


