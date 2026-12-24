// Сповіщення (ТЗ §10): watcher 60с (20с у вікні 19:30–00:30), jitter ±3с,
// diff графіків, нагадування/повернення/ранковий/тижневий/тихий день,
// ремонтні попередження, сусідські питання (§10.9) та оновлення закріпленого
// статусу (§10.10). Ідемпотентність через sent_notifications (БД).

import { InlineKeyboard, InputFile, type Bot } from 'grammy';
import type { Pool } from 'pg';
import { pollOnce, type ChainSuccess } from '../core/chain.js';
import {
  QUEUE_IDS,
  type DaySchedule,
  type QueueId,
  type TimeRange,
} from '../model/types.js';
import { fingerprintRanges } from '../model/types.js';
import { dateKyiv, addDays, hhmmKyiv } from '../core/time.js';
import { logger } from '../logger.js';
import {
  getAppState,
  setAppState,
  getChatState,
  setChatState,
  hasSent,
  markSent,
  listChatIdsWithState,
} from '../storage/notifications.js';
import { saveDaySchedules } from '../storage/schedules.js';
import { listUserAddresses, type SavedAddress } from '../storage/addresses.js';
import { listAllUsers, getUser } from '../storage/users.js';
import { recentNoPowerUsers, topStreetForQueue } from '../storage/deviations.js';
import {
  loadSettings,
  loadGroupSettings,
  isGroupChatId,
  mergedQueues,
  queueTitle,
  labelDisplay,
  type Settings,
} from '../bot/settings.js';
import {
  formatOutageLine,
  fmtRanges,
  rangesMinutes,
  toMinutes,
  formatDateHuman,
  currentStatus,
} from '../bot/format.js';
// Етап 7: каталог текстів обираємо за мовою користувача (users.lang).
import * as T from '../bot/texts.js';
import { getT } from '../bot/locale.js';
import { renderKyivStatusCard } from './channel-image.js';
import {
  buildScheduleNotification,
  cardImage,
  dayImage,
  formatGroupMorningHtml,
  formatMorningHtml,
  formatNeighborAlertHtml,
  formatQuietDayHtml,
  formatReminderHtml,
  formatRepairPlannedHtml,
  formatRepairUrgentHtml,
  formatReturnHtml,
  formatWeeklyHtml,
  morningImageSpec,
  sendScheduleNotification,
} from './schedule-notice.js';
import {
  inQuietWindow,
  isQuietForSettings,
  morningAction,
  MORNING_FROM_HHMM,
} from './quiet-window.js';
export { inQuietWindow };
import type { Source } from '../sources/types.js';
import type { RepairsCache } from '../sources/zoe-repairs.js';

export type WatcherDeps = {
  pool: Pool;
  bot: Bot;
  sources: Source[];
  /** Етап 14: у kyiv-режимі ЗОЕ-ремонтів немає — сервіс не передається. */
  repairs?: RepairsCache;
  /** Етап 14: київський режим — черги-ключі Yasno замість 12 ЗОЕ. */
  kyivMode?: boolean;
  httpTimeoutMs: number;
  baseIntervalMs: number;
  hotIntervalMs: number;
  /** Границі гарячого вікна 'HH:MM' (перехід через північ підтримується). */
  hotFrom: string;
  hotTo: string;
};

type StoredDay = {
  updatedAt: string | null;
  ranges: Record<string, TimeRange[]>; // queue → ranges
  fingerprint: string;
};

function dayFingerprint(day: DaySchedule): string {
  return `${day.date}|${fingerprintRanges(day.ranges)}|${day.updatedAt ?? ''}`;
}

function sameRangeList(a: TimeRange[], b: TimeRange[]): boolean {
  if (a.length !== b.length) return false;
  const norm = (r: TimeRange) => `${r.start}-${r.end}`;
  const sa = [...a].map(norm).sort().join('|');
  const sb = [...b].map(norm).sort().join('|');
  return sa === sb;
}

function rangesEqual(a: TimeRange[], b: TimeRange[]): boolean {
  return sameRangeList(a, b);
}

/** Запис що день існує — fingerprint. */
async function getStoredDay(pool: Pool, date: string): Promise<StoredDay | null> {
  return getAppState<StoredDay>(pool, `schedule:${date}`);
}

async function setStoredDay(pool: Pool, date: string, day: DaySchedule): Promise<void> {
  const ranges: Record<string, TimeRange[]> = {};
  for (const [q, rs] of Object.entries(day.ranges)) {
    ranges[q] = rs ?? [];
  }
  await setAppState(pool, `schedule:${date}`, {
    updatedAt: day.updatedAt,
    ranges,
    fingerprint: dayFingerprint(day),
  });
}

function rangeString(ranges: TimeRange[]): string {
  return fmtRanges(ranges);
}

export class Watcher {
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private pendingExtra: number[] = [];
  private lastCheckAt = 0;

  constructor(private readonly deps: WatcherDeps) {}

  start(): void {
    this.stopped = false;
    this.scheduleNext(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private intervalMs(): number {
    const { hotFrom, hotTo, baseIntervalMs, hotIntervalMs } = this.deps;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const hot = (h: string): number => {
      const [hh, mm] = h.split(':').map(Number);
      return hh! * 60 + mm!;
    };
    const from = hot(hotFrom);
    const to = hot(hotTo);
    const inHot =
      from < to ? nowMin >= from && nowMin < to : nowMin >= from || nowMin < to;
    return inHot ? hotIntervalMs : baseIntervalMs;
  }

  private jitter(): number {
    return Math.round(Math.random() * 6000 - 3000); // ±3с
  }

  private scheduleNext(delayMs?: number): void {
    if (this.stopped) return;
    const base = delayMs ?? this.intervalMs();
    const extras = this.pendingExtra.filter((t) => t > Date.now()).sort((a, b) => a - b);
    const nextExtraDelay = extras.length > 0 ? extras[0]! - Date.now() : Infinity;
    const delay = Math.min(base, nextExtraDelay);
    // Додаткові перевірки (+60с/+3хв) — без jitter, щоб не було тіків через
    // 0.17с, коли негативний jitter з'їдає весь запас.
    const withJitter = nextExtraDelay >= base ? delay + this.jitter() : delay;
    this.timer = setTimeout(() => void this.tick(true), Math.max(0, withJitter));
  }

  private async tick(withExtraChecks: boolean): Promise<void> {
    if (this.stopped) return;
    try {
      const now = new Date();
      const today = dateKyiv(now);
      // Читання поточних графіків (оновлюємо БД)
      const result = await pollOnce(this.deps.sources, {
        timeoutMs: this.deps.httpTimeoutMs,
        today,
      });
      if (!result) {
        // Джерело тимчасово недоступне — закріплений статус усе одно
        // оновлюємо зі збереженого графіка (час «зараз», перебіг дня).
        // Наступний запуск — у finally нижче (раніше scheduleNext тут давав
        // подвійний таймер: при недоступному джерелі цикли множились → CPU 100%).
        const storedDays: DaySchedule[] = [];
        for (const d of [today, addDays(today, 1)]) {
          const st = await getStoredDay(this.deps.pool, d);
          if (!st) continue;
          storedDays.push({
            date: d,
            updatedAt: st.updatedAt,
            ranges: st.ranges,
            source: 'stored',
            fetchedAt: now,
          });
        }
        if (storedDays.length > 0) await this.refreshStatuses(storedDays, now, false);
        return;
      }
      await saveDaySchedules(this.deps.pool, result.schedules);
      this.lastCheckAt = Date.now();

      const bootDone = await getAppState<boolean>(this.deps.pool, 'boot_done');
      if (!bootDone) {
        // §10.11: перший запуск — лише записуємо відбиток, не надсилаємо.
        for (const day of result.schedules) await setStoredDay(this.deps.pool, day.date, day);
        await setAppState(this.deps.pool, 'boot_done', true);
        this.scheduleNext();
        return;
      }

      // --- Диф графіків (§10.1) ---
      let changeDetected = false;
      for (const day of result.schedules) {
        const stored = await getStoredDay(this.deps.pool, day.date);
        const newFp = dayFingerprint(day);
        if (stored && stored.fingerprint !== newFp) {
          changeDetected = true;
          await this.handleScheduleChange(day, stored, now);
        }
        await setStoredDay(this.deps.pool, day.date, day);
      }
      if (changeDetected && withExtraChecks) {
        // §10.12.1: дві додаткові перевірки через 60с і 3хв
        this.pendingExtra.push(Date.now() + 60_000, Date.now() + 180_000);
      }
      this.pendingExtra = this.pendingExtra.filter((t) => t > Date.now());

      // --- Нагадування/повернення/ранній блок/тижневий/тихий день (§10.2–10.7) ---
      const targets = await listAllUsers(this.deps.pool);
      await Promise.all(
        targets.map((t) =>
          this.handleChat(t, result.schedules, now, today).catch((err) =>
            logger.error({ err: String(err), userId: t.id }, 'обробка чату не вдалась'),
          ),
        ),
      );

      // --- Групи: перше щоденне оповіщення за графіком групи ---
      await this.handleGroupSchedules(result.schedules, now, today);

      // --- Ремонтні попередження (§10.8), не частіше ніж раз на 10 хв ---
      // Етап 14 (kyiv): ЗОЕ-ремонтів немає — пропускаємо без сервісу.
      if (this.deps.repairs) {
        const lastRepairs = await getAppState<number>(this.deps.pool, 'repairs_checked_at');
        if (!lastRepairs || Date.now() - lastRepairs > 10 * 60 * 1000) {
          await setAppState(this.deps.pool, 'repairs_checked_at', Date.now());
          await this.handleRepairs(result.schedules, now, today);
        }
      }

      // --- Сусідські питання (§10.9), не частіше ніж раз на 5 хв ---
      const lastNeighbor = await getAppState<number>(this.deps.pool, 'neighbor_checked_at');
      if (!lastNeighbor || Date.now() - lastNeighbor > 5 * 60 * 1000) {
        await setAppState(this.deps.pool, 'neighbor_checked_at', Date.now());
        await this.handleNeighborAlerts(result.schedules, now);
      }

      // --- Оновлення закріпленого статусу (§10.10) ---
      await this.refreshStatuses(result.schedules, now, changeDetected);
    } catch (err) {
      logger.error({ err: String(err) }, 'tick помилка');
    } finally {
      this.scheduleNext();
    }
  }

  // --- §10.1 ---
  private async handleScheduleChange(
    day: DaySchedule,
    stored: StoredDay,
    now: Date,
  ): Promise<void> {
    const today = dateKyiv(now);
    const tomorrow = addDays(today, 1);
    const updatedHhmm = day.updatedAt ?? hhmmKyiv(now);
    const changedQueues: QueueId[] = [];
    for (const queue of Object.keys(day.ranges) as QueueId[]) {
      const oldRanges = stored.ranges[queue] ?? [];
      const newRanges = day.ranges[queue] ?? [];
      if (!rangesEqual(oldRanges, newRanges)) changedQueues.push(queue);
    }
    if (changedQueues.length === 0) return;

    const targets = await listAllUsers(this.deps.pool);
    for (const target of targets) {
      const settings = loadSettings(target.settingsJson);
      if (!settings.notifyScheduleChanges) continue;
      const lang = settings.lang ?? 'uk';
      const t = getT(lang);
      const addresses = await listUserAddresses(this.deps.pool, target.id);
      const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
      for (const queue of changedQueues) {
        if (!queues.includes(queue)) continue;
        const oldRanges = stored.ranges[queue] ?? [];
        const newRanges = day.ranges[queue] ?? [];
        const removed = oldRanges.filter((r) => !newRanges.some((n) => sameRangeList([n], [r])));
        const added = newRanges.filter((r) => !oldRanges.some((o) => sameRangeList([o], [r])));
        const variant: T.ChangeVariant = this.changeVariant(day.date, today, oldRanges, newRanges, removed, added);
        const title = titleFor(queue, addresses, lang);
        const rangeKey = `${rangeString(removed)}|${rangeString(added)}`;

        // Ідемпотентність (chatId, type, date, queue, range, offset)
        if (await hasSent(this.deps.pool, target.id, 'schedule_change', day.date, queue, rangeKey, 0)) {
          continue;
        }

        const nowWithoutLight =
          variant === 'cancelled' || variant === 'tomorrow'
            ? ''
            : newRanges.length > 0
              ? rangeString(newRanges)
              : t.NO_OUTAGES_SHORT;
        const text = t.scheduleChangeText({
          variant,
          queueTitle: title,
          updatedHhmm,
          removedHhmmRange: rangeString(removed),
          addedHhmmRange: rangeString(added),
          nowWithoutLight,
        });
        if (!text) continue;

        const silent = this.isChangeSilent(variant, day, newRanges, now, settings, today);
        // §10.1: changeButtons=true — кнопки «попередити» під повідомленням.
        const kb = settings.changeButtons
          ? new InlineKeyboard().text(t.CHANGE_SHARE, 'more:share').text(t.CHANGE_HOME, 'home:pick')
          : undefined;
        // Картинка зміни (якщо увімкнено «Рисунок графіка»): картка черги з
        // актуальними інтервалами ПІСЛЯ зміни; для завтра — заголовок «на завтра».
        const image = settings.scheduleImage
          ? cardImage({
              lang,
              which: day.date === today ? 'today' : 'tomorrow',
              date: day.date,
              updated: updatedHhmm,
              queue,
              label: labelForQueue(queue, addresses, lang),
              ranges: newRanges,
            })
          : null;
        const notice = buildScheduleNotification({
          chatId: target.id,
          kind: 'schedule_change',
          html: text,
          image,
          keyboard: kb,
          silent,
        });
        try {
          const sent = await sendScheduleNotification(this.deps.bot.api, notice);
          await markSent(this.deps.pool, target.id, 'schedule_change', day.date, queue, rangeKey, 0);
          // cleanupOldChanges: видалити попереднє повідомлення за чергу
          if (settings.cleanupOldChanges) {
            const oldMsgId = await getChatState<number>(this.deps.pool, target.id, `last_change_message:${queue}`);
            if (oldMsgId) {
              await this.deps.bot.api.deleteMessage(target.id, oldMsgId).catch(() => undefined);
            }
          }
          await setChatState(this.deps.pool, target.id, `last_change_message:${queue}`, sent.messageId);
        } catch (err) {
          await this.handleSendError(target.id, err);
        }
      }
    }

    // --- Окремі повідомлення про зміни графіка в групи ---
    await this.handleGroupChange(day, stored, changedQueues, now, updatedHhmm);
  }

  /** Групи з обраними групами (chat_state 'queues') та їхні налаштування. */
  private async groupTargets(): Promise<
    { chatId: number; queues: QueueId[]; gs: ReturnType<typeof loadGroupSettings> }[]
  > {
    const ids = new Set<number>([
      ...(await listChatIdsWithState(this.deps.pool, 'settings')),
      ...(await listChatIdsWithState(this.deps.pool, 'queues')),
    ]);
    const out: { chatId: number; queues: QueueId[]; gs: ReturnType<typeof loadGroupSettings> }[] = [];
    for (const chatId of ids) {
      if (!isGroupChatId(chatId)) continue;
      const queues = await getChatState<QueueId[]>(this.deps.pool, chatId, 'queues');
      if (!queues || queues.length === 0) continue;
      const gs = loadGroupSettings(await getChatState(this.deps.pool, chatId, 'settings'));
      out.push({ chatId, queues, gs });
    }
    return out;
  }

  /** Перше щоденне оповіщення в групи (час із налаштувань групи, catch-up 4 год). */
  private async handleGroupSchedules(
    schedules: DaySchedule[],
    now: Date,
    today: string,
  ): Promise<void> {
    const targets = await this.groupTargets();
    const nowMin = toMinutes(hhmmKyiv(now));
    for (const { chatId, queues, gs } of targets) {
      if (!gs.firstNotifyTime) continue;
      const targetMin = toMinutes(gs.firstNotifyTime);
      if (nowMin < targetMin || nowMin >= targetMin + 240) continue;
      const qKey = queues.join(',');
      if (await hasSent(this.deps.pool, chatId, 'group_morning', today, qKey, '', 0)) continue;
      const lang = gs.lang ?? 'uk';
      const t = getT(lang);
      const todayDay = schedules.find((s) => s.date === today) ?? null;
      const updated = todayDay
        ? todayDay.updatedAt ?? hhmmKyiv(todayDay.fetchedAt)
        : null;
      const lines = queues.map((q) => t.groupRangesLine(q, todayDay?.ranges[q] ?? []));
      const dateHuman = formatDateHuman(today, lang);
      const html = formatGroupMorningHtml(lang, dateHuman, updated, lines);
      // Групам картинку додаємо завжди (без окремого перемикача): денна
      // діаграма всіх обраних груп чату; gs.pinnedImage стосується лише
      // закріпленого статусу, тож його не використовуємо.
      const image = todayDay
        ? dayImage({
            lang,
            which: 'today',
            date: today,
            updated,
            ranges: Object.fromEntries(queues.map((q) => [q, todayDay.ranges[q] ?? []])),
            nowHhmm: hhmmKyiv(now),
          })
        : null;
      const notice = buildScheduleNotification({
        chatId,
        kind: 'group_morning',
        html,
        image,
      });
      try {
        await sendScheduleNotification(this.deps.bot.api, notice);
        await markSent(this.deps.pool, chatId, 'group_morning', today, qKey, '', 0);
      } catch (err) {
        await this.handleSendError(chatId, err);
      }
    }
  }

  /** Окремі повідомлення про зміни графіка в групах (якщо notifyChanges). */
  private async handleGroupChange(
    day: DaySchedule,
    stored: StoredDay,
    changedQueues: QueueId[],
    now: Date,
    updatedHhmm: string,
  ): Promise<void> {
    if (changedQueues.length === 0) return;
    const today = dateKyiv(now);
    const targets = await this.groupTargets();
    for (const { chatId, queues, gs } of targets) {
      if (!gs.notifyChanges) continue;
      const lang = gs.lang ?? 'uk';
      const t = getT(lang);
      for (const queue of changedQueues) {
        if (!queues.includes(queue)) continue;
        const oldRanges = stored.ranges[queue] ?? [];
        const newRanges = day.ranges[queue] ?? [];
        const removed = oldRanges.filter((r) => !newRanges.some((n) => sameRangeList([n], [r])));
        const added = newRanges.filter((r) => !oldRanges.some((o) => sameRangeList([o], [r])));
        const variant: T.ChangeVariant = this.changeVariant(
          day.date,
          today,
          oldRanges,
          newRanges,
          removed,
          added,
        );
        const rangeKey = `${rangeString(removed)}|${rangeString(added)}`;
        if (
          await hasSent(this.deps.pool, chatId, 'schedule_change', day.date, queue, rangeKey, 0)
        ) {
          continue;
        }
        const nowWithoutLight =
          variant === 'cancelled' || variant === 'tomorrow'
            ? ''
            : newRanges.length > 0
              ? rangeString(newRanges)
              : t.NO_OUTAGES_SHORT;
        const text = t.scheduleChangeText({
          variant,
          queueTitle: t.kyivInlineGroupTitle(queue),
          updatedHhmm,
          removedHhmmRange: rangeString(removed),
          addedHhmmRange: rangeString(added),
          nowWithoutLight,
        });
        if (!text) continue;
        // Групові зміни: денна діаграма зі зміненою чергою (timeline дня
        // після зміни), картинку додаємо завжди — див. коментар у
        // handleGroupSchedules.
        const image = dayImage({
          lang,
          which: day.date === today ? 'today' : 'tomorrow',
          date: day.date,
          updated: updatedHhmm,
          ranges: { [queue]: newRanges },
          ...(day.date === today ? { nowHhmm: hhmmKyiv(now) } : {}),
        });
        const notice = buildScheduleNotification({
          chatId,
          kind: 'schedule_change',
          html: text,
          image,
        });
        try {
          await sendScheduleNotification(this.deps.bot.api, notice);
          await markSent(this.deps.pool, chatId, 'schedule_change', day.date, queue, rangeKey, 0);
        } catch (err) {
          await this.handleSendError(chatId, err);
        }
      }
    }
  }

  private changeVariant(
    date: string,
    today: string,
    oldRanges: TimeRange[],
    newRanges: TimeRange[],
    removed: TimeRange[],
    added: TimeRange[],
  ): T.ChangeVariant {
    if (date !== today && oldRanges.length === 0 && newRanges.length > 0) return 'tomorrow';
    if (date === today && oldRanges.length > 0 && newRanges.length === 0) return 'cancelled';
    if (removed.length > 0 && added.length === 0) return 'removed';
    if (added.length > 0 && removed.length === 0) return 'added';
    return 'main';
  }

  /** Чи має бути зміна без звуку (§10.1, §10.7). */
  private isChangeSilent(
    variant: T.ChangeVariant,
    day: DaySchedule,
    newRanges: TimeRange[],
    now: Date,
    settings: Settings,
    today: string,
  ): boolean {
    void variant;
    const quiet = isQuietForSettings(settings, hhmmKyiv(now));
    // Виняток §10.7: нове відключення у найближчі 3 год — зі звуком навіть у тихому режимі
    const urgent = newRanges.some((r) => {
      const start =
        toMinutes(r.start) + (day.date !== today ? 1440 : 0);
      const delta = start - toMinutes(hhmmKyiv(now));
      return delta >= -30 && delta < 180; // активне або через <3 год
    });
    if (settings.soundMode === 'off') return true;
    if (quiet) {
      if (urgent) return false;
      return true;
    }
    if (settings.soundMode === 'important' && !urgent) return true;
    return false;
  }

  // --- §10.2-10.7: нагадування/повернення/ранній/тижневий/тихий день ---
  private async handleChat(
    target: { id: number; settingsJson: unknown },
    schedules: DaySchedule[],
    now: Date,
    today: string,
  ): Promise<void> {
    const settings = loadSettings(target.settingsJson);
    const lang = settings.lang ?? 'uk';
    const addresses = await listUserAddresses(this.deps.pool, target.id);
    const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
    const nowHhmm = hhmmKyiv(now);
    const nowMin = toMinutes(nowHhmm);
    const quiet = isQuietForSettings(settings, nowHhmm);

    // --- Нагадування перед відключенням (§10.2) ---
    if (settings.reminderOffsets.length > 0 || settings.returnReminder) {
      for (const day of schedules) {
        const tomorrow = day.date !== today;
        const dayOffset = tomorrow ? 1440 : 0;
        for (const queue of queues) {
          const ranges = day.ranges[queue] ?? [];
          for (const r of ranges) {
            const startMin = toMinutes(r.start) + dayOffset;
            const endMin = toMinutes(r.end) + dayOffset;
            const timeToStart = startMin - nowMin;
            const title = titleFor(queue, addresses, lang);
            const rangeKey = `${r.start}-${r.end}`;

            // offsets
            for (const offset of settings.reminderOffsets) {
              if (offset === 0) {
                // «у момент» — пускаємо, коли зараз відключення/старт
                if (timeToStart >= -1 && timeToStart < 1) {
                  await this.sendReminder(target.id, settings, quiet, day, queue, r, offset, title, rangeKey, tomorrow);
                }
                continue;
              }
              if (timeToStart >= 1 && timeToStart <= offset) {
                await this.sendReminder(target.id, settings, quiet, day, queue, r, offset, title, rangeKey, tomorrow);
              }
            }
            // повернення (§10.3)
            if (settings.returnReminder) {
              const timeToEnd = endMin - nowMin;
              const offset = settings.returnOffset;
              if (offset === 0) {
                if (timeToEnd > 0 && timeToEnd < 1.5) {
                  await this.sendReturn(target.id, settings, quiet, day, queue, r, offset, title, rangeKey);
                }
              } else if (timeToEnd > 0 && timeToEnd <= offset) {
                await this.sendReturn(target.id, settings, quiet, day, queue, r, offset, title, rangeKey);
              }
            }
          }
        }
      }
    }

    // --- Ранковий графік (§10.4): як тільки з'явився графік на сьогодні ---
    // У тихому режимі не надсилаємо й не позначаємо надісланим — відкладаємо
    // до завершення тихого режиму (навіть якщо він закінчиться після 12:00).
    if (
      settings.morningBrief &&
      toMinutes(nowHhmm) >= toMinutes(MORNING_FROM_HHMM)
    ) {
      const alreadySent = await hasSent(this.deps.pool, target.id, 'morning', today, '', '', 0);
      if (!alreadySent) {
        const todaySchedule = schedules.find((s) => s.date === today) ?? null;
        const pendingQuiet =
          (await getChatState<string>(this.deps.pool, target.id, 'morning_pending')) === today;
        const action = morningAction({
          nowHhmm,
          hasSchedule: todaySchedule !== null,
          alreadySent,
          quiet,
          pendingQuiet,
        });
        if (action === 'defer') {
          if (!pendingQuiet) {
            await setChatState(this.deps.pool, target.id, 'morning_pending', today);
          }
        } else if (action === 'send') {
          await this.sendMorning(target.id, settings, addresses, queues, schedules, now, today);
          await setChatState(this.deps.pool, target.id, 'morning_pending', null);
        }
      }
    }

    // --- Тижневий підсумок (§10.5, неділя 20:00, catch-up 4 год) ---
    if (settings.weeklySummary && isSunday(now) && now.getHours() >= 20 && now.getHours() < 24) {
      const lastWeekly = await getChatState<string>(this.deps.pool, target.id, 'last_weekly_date');
      const thisWeekKey = weekKey(today);
      if (lastWeekly !== thisWeekKey) {
        await this.sendWeekly(target.id, settings, addresses, queues, today, now);
        await setChatState(this.deps.pool, target.id, 'last_weekly_date', thisWeekKey);
      }
    }

    // --- Тихий день (§10.6) ---
    if (settings.quietDays) {
      const todaySchedule = schedules.find((s) => s.date === today);
      const hasOutagesToday = todaySchedule
        ? queues.some((q) => (todaySchedule.ranges[q] ?? []).length > 0)
        : true;
      if (!hasOutagesToday && now.getHours() >= 6 && now.getHours() < 24) {
        if (!(await hasSent(this.deps.pool, target.id, 'quiet_day', today, '', '', 0))) {
          await this.sendQuietDay(target.id, lang);
          await markSent(this.deps.pool, target.id, 'quiet_day', today, '', '', 0);
        }
      }
    }
  }

  // --- §10.8 ремонти ---
  private async handleRepairs(schedules: DaySchedule[], now: Date, today: string): Promise<void> {
    const targets = await listAllUsers(this.deps.pool);
    for (const target of targets) {
      const settings = loadSettings(target.settingsJson);
      const lang = settings.lang ?? 'uk';
      const addresses = await listUserAddresses(this.deps.pool, target.id);
      if (addresses.length === 0) continue;
      for (const a of addresses) {
        const reason = await this.deps.repairs!.current(a.city, a.street, a.house).catch(() => null);
        if (!reason || !reason.type) continue;
        const isPlanned = reason.type === 'planned';
        // планові: напередодні ввечері після 18:00
        if (isPlanned && now.getHours() < 18) continue;
        const date = isPlanned ? addDays(today, 1) : today;
        const hash = `${a.id}:${reason.type}:${reason.to ?? ''}`;
        if (await getChatState<string>(this.deps.pool, target.id, `repair_hash:${a.id}`) === hash) continue;
        if (await hasSent(this.deps.pool, target.id, isPlanned ? 'repair_planned' : reason.type === 'emergency' ? 'repair_emergency' : 'repair_urgent', date, a.queue ?? '', `${a.id}:${reason.to ?? ''}`, 0)) {
          continue;
        }

        const label = labelDisplay(a.label, lang);
        const addressStr = `${a.city}, ${a.street}, ${a.house}`;
        const html = isPlanned
          ? formatRepairPlannedHtml(lang, {
              label,
              address: addressStr,
              dateHuman: formatDateHuman(date, lang),
              fromHhmm: '09:00',
              toHhmm: reason.to ?? '16:00',
            })
          : formatRepairUrgentHtml(lang, {
              kind: reason.type === 'emergency' ? 'emergency' : 'urgent',
              label,
              address: addressStr,
              toHhmm: reason.to ?? '16:00',
            });
        const silent = !isPlanned ? false : isQuietForSettings(settings, hhmmKyiv(now));
        const notice = buildScheduleNotification({
          chatId: target.id,
          kind: isPlanned
            ? 'repair_planned'
            : reason.type === 'emergency'
              ? 'repair_emergency'
              : 'repair_urgent',
          html,
          silent,
        });
        try {
          await sendScheduleNotification(this.deps.bot.api, notice);
          await markSent(
            this.deps.pool,
            target.id,
            isPlanned ? 'repair_planned' : reason.type === 'emergency' ? 'repair_emergency' : 'repair_urgent',
            date,
            a.queue ?? '',
            `${a.id}:${reason.to ?? ''}`,
            0,
          );
          await setChatState(this.deps.pool, target.id, `repair_hash:${a.id}`, hash);
        } catch (err) {
          await this.handleSendError(target.id, err);
        }
      }
    }
  }

  // --- §10.9: «сусіди повідомляють, що світла немає» ---------------------------------
  private async handleNeighborAlerts(schedules: DaySchedule[], now: Date): Promise<void> {
    const today = dateKyiv(now);
    const todayDay = schedules.find((s) => s.date === today) ?? null;
    const nowMin = toMinutes(hhmmKyiv(now));
    // Тригер: ≥5 різних користувачів черги натиснули «❌ Немає світла» за 30 хв,
    // хоча за графіком світло має бути. Перевірку ЗОЕ спрощено — не виконується
    // (аварійність оцінюється сигналами з інших черг; див. HANDOFF).
    const triggered: { queue: QueueId; count: number }[] = [];
    // Етап 14 (kyiv): замість 12 ЗОЕ-черг перебираємо ключі Yasno з графіка.
    const queueKeys: QueueId[] = this.deps.kyivMode
      ? ((Object.keys(todayDay?.ranges ?? {}) as QueueId[]))
      : [...QUEUE_IDS];
    for (const queue of queueKeys) {
      const users = await recentNoPowerUsers(this.deps.pool, queue, 30);
      if (users.length < 5) continue;
      const status = currentStatus(nowMin, todayDay?.ranges[queue] ?? []);
      if (status.kind !== 'power') continue;
      triggered.push({ queue, count: users.length });
    }
    if (triggered.length === 0) return;

    const targets = await listAllUsers(this.deps.pool);
    for (const { queue, count } of triggered) {
      // Не частіше 1 разу на 2 години на чергу (§10.9).
      const throttleKey = `neighborAlert:${queue}`;
      const last = await getAppState<number>(this.deps.pool, throttleKey);
      if (last && Date.now() - last < 2 * 60 * 60 * 1000) continue;
      const street = await topStreetForQueue(this.deps.pool, queue, 30);
      const others = triggered.filter((t) => t.queue !== queue).map((t) => t.queue);
      // Сигнали з інших черг = ознака аварії → термінове, надсилаємо й у тихий режим.
      const urgent = others.length > 0;
      for (const target of targets) {
        const settings = loadSettings(target.settingsJson);
        if (!settings.neighborQuestions) continue;
        const lang = settings.lang ?? 'uk';
        const t = getT(lang);
        const addresses = await listUserAddresses(this.deps.pool, target.id);
        const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
        if (!queues.includes(queue)) continue;
        // Текст і кнопки — мовою отримувача (кнопки ті самі, що на §9.5).
        const html = formatNeighborAlertHtml(lang, queue, count, street, urgent ? others : null);
        const kb = new InlineKeyboard()
          .text(t.NO_POWER_BTN, `nb:no:${queue}`)
          .text(t.POWER_ON_BTN, `nb:yes:${queue}`);
        const quiet = isQuietForSettings(settings, hhmmKyiv(now));
        // §10.9: не надсилати в тихий режим (окрім термінового).
        if (quiet && !urgent) continue;
        const notice = buildScheduleNotification({
          chatId: target.id,
          kind: 'neighbor_alert',
          html,
          keyboard: kb,
          silent: quiet || settings.soundMode === 'off',
        });
        try {
          await sendScheduleNotification(this.deps.bot.api, notice);
        } catch (err) {
          await this.handleSendError(target.id, err);
        }
      }
      await setAppState(this.deps.pool, throttleKey, Date.now());
    }
  }

  // --- §10.10: оновлення закріпленого статусу ----------------------------------------
  private lastStatusRefreshAt = 0;

  private async refreshStatuses(
    schedules: DaySchedule[],
    now: Date,
    changed: boolean,
  ): Promise<void> {
    // Щохвилини або одразу при зміні графіка (§10.10).
    if (!changed && Date.now() - this.lastStatusRefreshAt < 55_000) return;
    this.lastStatusRefreshAt = Date.now();
    const today = dateKyiv(now);
    const todayDay = schedules.find((s) => s.date === today) ?? null;
    const tomorrowDay = schedules.find((s) => s.date === addDays(today, 1)) ?? null;
    const nowMin = toMinutes(hhmmKyiv(now));
    const updated = todayDay ? todayDay.updatedAt ?? hhmmKyiv(todayDay.fetchedAt) : null;
    const chatIds = await listChatIdsWithState(this.deps.pool, 'statusMsg');
    for (const chatId of chatIds) {
      try {
        const msgId = await getChatState<number>(this.deps.pool, chatId, 'statusMsg');
        if (!msgId) continue;
        // У групі — налаштування групи (chat_state 'settings'); у приватному —
        // налаштування того, хто закріпив статус.
        const scope = await getChatState<string>(this.deps.pool, chatId, 'statusScope');
        const isGroup = scope ? scope === 'group' : isGroupChatId(chatId);
        let lang: 'uk' | 'ru' = 'uk';
        if (isGroup) {
          const gs = loadGroupSettings(
            await getChatState(this.deps.pool, chatId, 'settings'),
          );
          if (!gs.pinnedStatus) continue;
          lang = gs.lang ?? 'uk';
        } else {
          // «📌 Статус у закріпі» вимкнено тим, хто закріпив — не оновлюємо.
          // Мову беремо в того, хто закріпив (fallback — uk).
          const by = await getChatState<number>(this.deps.pool, chatId, 'statusMsgBy');
          if (by) {
            const user = await getUser(this.deps.pool, by);
            const userSettings = loadSettings(user?.settings);
            if (!userSettings.pinnedStatus) continue;
            if (userSettings.lang) lang = userSettings.lang;
          }
        }
        let queue = await getChatState<QueueId>(this.deps.pool, chatId, 'statusQueue');
        if (!queue) {
          const chatQueues = await getChatState<QueueId[]>(this.deps.pool, chatId, 'queues');
          queue = chatQueues?.[0] ?? null;
        }
        if (!queue) continue;
        const label = await getChatState<string>(this.deps.pool, chatId, 'statusLabel');
        const todayRanges = todayDay?.ranges[queue] ?? [];
        const text = getT(lang).statusTextHtml({
          status: currentStatus(nowMin, todayRanges),
          queue,
          label,
          todayRanges,
          tomorrowRanges: tomorrowDay ? tomorrowDay.ranges[queue] ?? [] : null,
          updated,
        });
        // Повідомлення-картинка (§9.15) — перемальовуємо, щоб пін показував
        // актуальний графік; звичайний текст — редагуємо.
        const isImage = (await getChatState<string>(this.deps.pool, chatId, 'statusImage')) === '1';
        if (isImage) {
          const ranges = todayDay?.ranges[queue] ?? [];
          // Фінгерпринт картинки: змінився графік → перемальовуємо, інакше
          // оновлюємо лише підпис (щоб не перезавантажувати PNG щохвилини).
          const fp = `v2|${queue}|${fingerprintRanges({ [queue]: ranges })}|${updated ?? ''}|${today}`;
          const prevFp = await getChatState<string>(this.deps.pool, chatId, 'statusImageFp');
          const visible = text.replace(/<[^>]*>/g, '').length;
          const fits = visible <= 1024;
          if (prevFp !== fp) {
            const png = this.renderStatusImage(queue, label, lang, today, updated, ranges);
            const file = new InputFile(png, 'status.png');
            await this.deps.bot.api.editMessageMedia(chatId, msgId, {
              type: 'photo',
              media: file,
              ...(fits ? { caption: text, parse_mode: 'HTML' as const } : {}),
            });
            await setChatState(this.deps.pool, chatId, 'statusImageFp', fp);
          } else if (fits) {
            await this.deps.bot.api.editMessageCaption(chatId, msgId, {
              caption: text,
              parse_mode: 'HTML',
            });
          }
        } else {
          await this.deps.bot.api.editMessageText(chatId, msgId, text, { parse_mode: 'HTML' });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        // Текст не змінився — Telegram error 400, ігноримо (§10.10).
        if (/message is not modified/i.test(msg)) continue;
        if (/message to edit not found|chat not found|bot was kicked|not enough rights|blocked/i.test(msg)) {
          // Повідомлення видалене або чат недоступний — прибираємо з відстеження,
          // пін не відновлюємо (§10.10).
          await setChatState(this.deps.pool, chatId, 'statusMsg', null);
          continue;
        }
        logger.debug({ err: msg, chatId }, 'оновлення статусу пропущено');
      }
    }
  }

  /** Картинка-графік для закріпленого статусу (§9.15). */
  private renderStatusImage(
    queue: QueueId,
    label: string | null,
    lang: 'uk' | 'ru',
    today: string,
    updated: string | null,
    ranges: TimeRange[],
  ): Buffer {
    const t = getT(lang);
    const subtitle = [
      formatDateHuman(today, lang),
      updated ? `${t.UPDATED_WORD} ${updated}` : null,
    ]
      .filter((x): x is string => !!x)
      .join(' · ');
    return renderKyivStatusCard({
      title:
        lang === 'ru'
          ? 'График отключений на сегодня'
          : 'Графік відключень на сьогодні',
      subtitle,
      queue,
      label: label ? labelDisplay(label, lang) : null,
      ranges,
      lang,
    });
  }

  private async sendReminder(
    chatId: number,
    settings: Settings,
    quiet: boolean,
    day: DaySchedule,
    queue: QueueId,
    range: TimeRange,
    offset: number,
    title: string,
    rangeKey: string,
    tomorrow: boolean,
  ): Promise<void> {
    const date = day.date;
    const type = 'reminder';
    if (await hasSent(this.deps.pool, chatId, type, date, queue, rangeKey, offset)) return;
    const html = formatReminderHtml(
      settings.lang ?? 'uk',
      title,
      rangeString([range]),
      offset,
      tomorrow,
    );
    const silent = quiet || settings.soundMode === 'off';
    const notice = buildScheduleNotification({ chatId, kind: 'reminder', html, silent });
    try {
      await sendScheduleNotification(this.deps.bot.api, notice);
      await markSent(this.deps.pool, chatId, type, date, queue, rangeKey, offset);
    } catch (err) {
      await this.handleSendError(chatId, err);
    }
  }

  private async sendReturn(
    chatId: number,
    settings: Settings,
    quiet: boolean,
    day: DaySchedule,
    queue: QueueId,
    range: TimeRange,
    offset: number,
    title: string,
    rangeKey: string,
  ): Promise<void> {
    const date = day.date;
    if (await hasSent(this.deps.pool, chatId, 'return', date, queue, rangeKey, offset)) return;
    const html = formatReturnHtml(
      settings.lang ?? 'uk',
      title,
      offset,
      range.end,
      offset === 0,
    );
    const silent = quiet || settings.soundMode === 'off';
    const notice = buildScheduleNotification({ chatId, kind: 'return', html, silent });
    try {
      await sendScheduleNotification(this.deps.bot.api, notice);
      await markSent(this.deps.pool, chatId, 'return', date, queue, rangeKey, offset);
    } catch (err) {
      await this.handleSendError(chatId, err);
    }
  }

  private async sendMorning(
    chatId: number,
    settings: Settings,
    addresses: SavedAddress[],
    queues: QueueId[],
    schedules: DaySchedule[],
    now: Date,
    today: string,
  ): Promise<void> {
    const lang = settings.lang ?? 'uk';
    const todaySchedule = schedules.find((s) => s.date === today);
    const dateHuman = formatDateHuman(today, lang);
    const updated = todaySchedule?.updatedAt ? todaySchedule.updatedAt : (todaySchedule ? hhmmKyiv(todaySchedule.fetchedAt) : null);
    const lines: string[] = [];
    for (const q of queues) {
      const ranges = todaySchedule?.ranges[q] ?? [];
      if (ranges.length === 0) continue;
      const title = titleFor(q, addresses, lang);
      const line = formatOutageLine(title, ranges, 1, lang);
      if (line) lines.push(line);
    }
    const html = formatMorningHtml(lang, { dateHuman, updatedLabel: updated, queueLines: lines });
    // Картинка до ранкового графіка: одна черга — картка, кілька — діаграма.
    const image = settings.scheduleImage
      ? morningImageSpec({
          lang,
          date: today,
          day: todaySchedule ?? null,
          updated,
          queues,
          labelFor: (q) => labelForQueue(q, addresses, lang),
          nowHhmm: hhmmKyiv(now),
        })
      : null;
    const silent = quietMuted(settings, now);
    const notice = buildScheduleNotification({
      chatId,
      kind: 'morning',
      html,
      image,
      silent,
    });
    try {
      await sendScheduleNotification(this.deps.bot.api, notice);
      await markSent(this.deps.pool, chatId, 'morning', today, '', '', 0);
    } catch (err) {
      await this.handleSendError(chatId, err);
    }
  }

  private async sendWeekly(
    chatId: number,
    settings: Settings,
    addresses: SavedAddress[],
    queues: QueueId[],
    today: string,
    now: Date,
  ): Promise<void> {
    const monday = addDays(today, -6);
    const weekDays: string[] = [];
    for (let i = -6; i <= 0; i++) weekDays.push(addDays(today, i));
    const prevDays: string[] = [];
    for (let i = -13; i <= -7; i++) prevDays.push(addDays(today, i));

    // години за тиждень (за історією БД — scoreDay)
    const { rows } = await this.deps.pool.query(
      `SELECT date, queue_id, ranges_json FROM schedules
        WHERE date = ANY($1::text[])`,
      [ [...weekDays, ...prevDays] ],
    );
    const byDay: Record<string, Record<string, TimeRange[]>> = {};
    for (const r of rows as { date: unknown; queue_id: string; ranges_json: TimeRange[] }[]) {
      const d = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10);
      const day = byDay[d] ?? {};
      day[r.queue_id] = r.ranges_json ?? [];
      byDay[d] = day;
    }

    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    const blocks: string[] = [];
    for (const q of queues) {
      let thisMin = 0;
      let lastMin = 0;
      let daysWithOutage = 0;
      for (const d of weekDays) {
        const ranges = byDay[d]?.[q] ?? [];
        if (ranges.length > 0) daysWithOutage += 1;
        thisMin += rangesMinutes(ranges);
      }
      for (const d of prevDays) {
        lastMin += rangesMinutes(byDay[d]?.[q] ?? []);
      }
      const thisHours = fmtHours(thisMin);
      const lastHours = fmtHours(lastMin);
      const title = titleFor(q, addresses, lang);
      blocks.push(
        t.weeklyBlockText({
          queueTitle: title,
          thisWeekHours: thisHours,
          lastWeekHours: lastMin === 0 ? null : lastHours,
          daysWithOutage,
          totalDays: weekDays.length,
        }),
      );
    }
    const rangeHuman = `${formatDateHuman(monday, lang)} – ${formatDateHuman(today, lang)}`;
    const html = formatWeeklyHtml(lang, { rangeHuman, blocks });
    const silent = quietMuted(settings, now);
    const notice = buildScheduleNotification({ chatId, kind: 'weekly', html, silent });
    try {
      await sendScheduleNotification(this.deps.bot.api, notice);
      await markSent(this.deps.pool, chatId, 'weekly', weekKey(today), '', '', 0);
    } catch (err) {
      await this.handleSendError(chatId, err);
    }
  }

  /** Тихий день (§10.6): HTML-сповіщення без звуку через спільний sender. */
  private async sendQuietDay(chatId: number, lang: 'uk' | 'ru'): Promise<void> {
    const notice = buildScheduleNotification({
      chatId,
      kind: 'quiet_day',
      html: formatQuietDayHtml(lang),
      silent: true,
    });
    try {
      await sendScheduleNotification(this.deps.bot.api, notice);
    } catch (err) {
      await this.handleSendError(chatId, err);
    }
  }

  private async handleSendError(chatId: number, err: unknown): Promise<void> {
    const msg = err instanceof Error ? err.message : String(err);
    if (/403|blocked|Forbidden/i.test(msg)) {
      await setChatState(this.deps.pool, chatId, 'blocked', Date.now()).catch(() => undefined);
      logger.warn({ chatId }, 'чат заблокував бота — сповіщення припинено');
    } else if (/429|Too Many Requests/i.test(msg)) {
      logger.warn({ chatId, err: msg }, '429 — рестраїт (сповіщення не надсилається)');
    } else {
      logger.error({ chatId, err: msg }, 'надсилання не вдалося');
    }
  }
}

function titleFor(queue: QueueId, addresses: SavedAddress[], lang: 'uk' | 'ru' = 'uk'): string {
  return queueTitle(queue, addresses, lang);
}

/** Підпис адреси для черги (для картки-картинки) або null. */
function labelForQueue(
  queue: QueueId,
  addresses: SavedAddress[],
  lang: 'uk' | 'ru' = 'uk',
): string | null {
  const addr = addresses.find((a) => a.queue === queue);
  return addr ? labelDisplay(addr.label, lang) : null;
}

function fmtHours(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (m === 0) return String(h);
  return `${h}.${String(m * 10 / 60).replace(/\.0$/, '')}`;
}

function quietMuted(settings: Settings, now: Date): boolean {
  return isQuietForSettings(settings, hhmmKyiv(now)) || settings.soundMode === 'off';
}

function isSunday(now: Date): boolean {
  return now.getDay() === 0;
}

function weekKey(dateStr: string): string {
  // ISO-тиждень (понеділок-неділя) за датою.
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}
