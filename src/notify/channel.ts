// Автопостинг у публічний канал Києва @checkEnergy_Kyiv (задача 2, рішення
// замовника; адаптація ТЗ §10.15 під 60 груп Yasno). Напрямок даних — лише
// назовні: публікуємо/редагуємо/пінаємо, з каналу нічого не читаємо.
//
// Пости: живий на сьогодні (редагується при змінах, §10.15.1), вечірній на
// завтра (§10.15.5), тижневий підсумок щонеділі після 20:00 (§10.15.6).
// Ідемпотентність — app_state: `channel:day:{date}`, `channel:tomorrow:{date}`,
// `channel:week:{from}`, `channel:pinned`, `channel:chg:{date}` (лічильник
// змін для тижневого підсумку). Технічні правила §10.15.7: дебаунс редагувань,
// ігнор «message is not modified», 48h-правило, пін живого поста, throttle
// помилки прав адміна (channel_no_rights — раз на годину).

import { InlineKeyboard, InputFile, type Bot } from 'grammy';
import { hydrateFiles } from '@grammyjs/files';
import type { Pool } from 'pg';
import { fingerprintRanges } from '../model/types.js';
import { dateKyiv, hhmmKyiv, addDays } from '../core/time.js';
import { logger } from '../logger.js';
import { getAppState, setAppState } from '../storage/notifications.js';
import { loadDaySchedule, loadHistoryDays } from '../storage/schedules.js';
import {
  formatKyivDayPost,
  formatWeeklySummary,
  formatChangeLogText,
  computeWeeklyStats,
  diffKyivSchedules,
  pushChangeLog,
  type ChangeLogEntry,
  type GroupSchedules,
} from './channel-post.js';
import { renderKyivDayImage } from './channel-image.js';

/** Версія формату тексту поста: зміна → примусове перередагування наявного поста. */
const POST_TEXT_VERSION = 't3';
const postFp = (r: Record<string, unknown>): string =>
  `${POST_TEXT_VERSION}|${fingerprintRanges(r as never)}`;

/** Довжина видимого тексту поста без HTML-тегів (ліміт caption — 1024). */
function visibleLen(s: string): number {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .length;
}
import { formatDateHuman } from '../bot/format.js';

/** Стан поста дня/завтра в app_state. */
type DayPostState = {
  msgId: number;
  fingerprint: string;
  ranges: GroupSchedules;
  updatedAtHhmm: string | null;
  changeLog: ChangeLogEntry[];
  createdAt: string; // ISO — для 48h-правила (§10.15.7)
  /** Повідомлення з картинкою-графіком під постом (немає — ще не надіслано). */
  imgMsgId?: number;
  /** Відбиток даних, за якими намальована картинка. */
  imgFp?: string;
  /** true — текст+картинка одним повідомленням (photo з caption). */
  combined?: boolean;
}

export interface ChannelPublisherDeps {
  pool: Pool;
  bot: Bot;
  /** '-100…' — id каналу; порожньо — публікатор не запускається. */
  channelId: string;
  botUsername: string;
  channelUrl: string;
  /** Якщо задано — кнопка «🗺 Мапа відключень» веде на webapp. */
  webappBaseUrl: string;
  /** Інтервал опитування БД, мс (дебаунс 20с виконують сам тіки). */
  intervalMs?: number;
}

/** Вечірній пост на завтра — не раніше 18:00 (Europe/Kyiv). */
const TOMORROW_POST_FROM = '18:00';
/** Тижневий підсумок — щонеділі не раніше 20:00. */
const WEEKLY_POST_FROM = '20:00';
/** Пост старший за 48 год не редагуємо — створюємо новий (§10.15.7). */
const POST_MAX_AGE_MS = 48 * 3600_000;
/** Логуємо channel_no_rights не частіше ніж раз на годину (§10.15.7). */
const RIGHTS_ERR_THROTTLE_MS = 3600_000;

export class KyivChannelPublisher {
  private readonly deps: ChannelPublisherDeps;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private lastRightsErrAt = 0;

  constructor(deps: ChannelPublisherDeps) {
    this.deps = deps;
    this.intervalMs = deps.intervalMs ?? 60_000;
    // Картинку в каналі оновлюємо новим файлом (editMessageMedia) — для цього
    // потрібен files-плагін grammY (вивантаження медіа при редагуванні).
    deps.bot.api.config.use(hydrateFiles(deps.bot.token));
  }

  start(): void {
    if (this.timer) return;
    void this.safeTick();
    this.timer = setInterval(() => void this.safeTick(), this.intervalMs);
    logger.info({ channelId: this.deps.channelId }, 'публікатор каналу запущено');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async safeTick(): Promise<void> {
    if (this.ticking) return; // повільний тік не паралелиться сам із собою
    this.ticking = true;
    try {
      const today = dateKyiv();
      await this.processDay(today);
      await this.processTomorrow(addDays(today, 1));
      await this.processWeekly(today);
    } catch (err) {
      logger.error({ err: String(err) }, 'channel tick: помилка');
    } finally {
      this.ticking = false;
    }
  }

  // --- Живий пост на сьогодні (§10.15.1–10.15.4) -----------------------------------

  private async processDay(today: string): Promise<void> {
    const key = `channel:day:${today}`;
    const state = await getAppState<DayPostState>(this.deps.pool, key);
    if (state) {
      await this.refreshPost(key, state, today, 'today', false);
      if (!state.combined) {
        await this.syncImage(key, state, today, 'today', state.ranges, state.updatedAtHhmm);
      }
      // Якщо учорашній пін зник/змінився — закріплюємо живий пост знову.
      const cur = await getAppState<DayPostState>(this.deps.pool, key);
      const pinned = await getAppState<number>(this.deps.pool, 'channel:pinned');
      if (cur && pinned !== cur.msgId) await this.pinFresh(cur.msgId);
      return;
    }
    const day = await loadDaySchedule(this.deps.pool, today);

    // Північ: вечірній пост на «сьогодні» стає живим — promote замість
    // створення дубля (§10.15.5: той самий пост далі редагується).
    const tmKey = `channel:tomorrow:${today}`;
    const tmState = await getAppState<DayPostState>(this.deps.pool, tmKey);
    if (tmState) {
      const ranges = day?.ranges ?? tmState.ranges;
      const updatedAtHhmm = day?.updatedAt ?? tmState.updatedAtHhmm;
      const fp = postFp(ranges);
      const text = formatKyivDayPost({
        dateIso: today,
        kind: 'today',
        updatedAtHhmm,
        ranges,
        changeLog: tmState.changeLog,
        changedGroups: diffKyivSchedules(tmState.ranges, ranges).map((d) => d.group),
        botUsername: this.deps.botUsername,
      html: true,
      });
      try {
        if (tmState.combined) {
          await this.editCombinedPost(tmState.msgId, text, today, ranges, updatedAtHhmm, 'today');
        } else {
          await this.deps.bot.api.editMessageText(this.deps.channelId, tmState.msgId, text, {
            reply_markup: this.keyboard(),
            parse_mode: 'HTML',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/message to edit not found|chat not found|message id not found/i.test(msg)) {
          // Пост видалено — чистимо стан, наступний тік створить новий живий пост.
          await setAppState(this.deps.pool, tmKey, null);
        } else {
          this.handleRightsError(err);
        }
        return;
      }
      await this.closePreviousDay(today);
      await this.pinFresh(tmState.msgId);
      await setAppState(this.deps.pool, key, {
        imgMsgId: tmState.imgMsgId,
        imgFp: tmState.combined
          ? `v2|${fingerprintRanges(ranges)}|${updatedAtHhmm ?? ''}|today`
          : tmState.imgFp,
        msgId: tmState.msgId,
        fingerprint: fp,
        ranges,
        updatedAtHhmm,
        changeLog: tmState.changeLog,
        createdAt: tmState.createdAt,
        ...(tmState.combined ? { combined: true } : {}),
      } satisfies DayPostState);
      await setAppState(this.deps.pool, tmKey, null);
      // Картка «на завтра» тепер «на сьогодні» — перемальовуємо тим самим постом.
      if (!tmState.combined) {
        await this.syncImage(
          key,
          (await getAppState<DayPostState>(this.deps.pool, key)) ?? tmState,
          today,
          'today',
          ranges,
          updatedAtHhmm,
        );
      }
      logger.info({ date: today }, 'вечірній пост promoted у живий');
      return;
    }

    if (!day) return; // графіка на сьогодні ще немає — пост не створюємо
    const text = formatKyivDayPost({
      dateIso: today,
      kind: 'today',
      updatedAtHhmm: day.updatedAt,
      ranges: day.ranges,
      botUsername: this.deps.botUsername,
    html: true,
    });
    await this.createPost(key, today, 'today', day.ranges, day.updatedAt, text);
  }

  // --- Вечірній пост на завтра (§10.15.5) --------------------------------------------

  private async processTomorrow(tomorrow: string): Promise<void> {
    const now = hhmmKyiv();
    if (now < TOMORROW_POST_FROM) return; // ще не вечір
    const day = await loadDaySchedule(this.deps.pool, tomorrow);
    if (!day) return; // графіка на завтра ще немає — без «немає даних»
    const key = `channel:tomorrow:${tomorrow}`;
    const state = await getAppState<DayPostState>(this.deps.pool, key);
    if (state) {
      await this.refreshPost(key, state, tomorrow, 'tomorrow', false);
      if (!state.combined) {
        await this.syncImage(key, state, tomorrow, 'tomorrow', state.ranges, state.updatedAtHhmm);
      }
      return;
    }
    const text = formatKyivDayPost({
      dateIso: tomorrow,
      kind: 'tomorrow',
      updatedAtHhmm: day.updatedAt,
      ranges: day.ranges,
      botUsername: this.deps.botUsername,
    html: true,
    });
    await this.createPost(key, tomorrow, 'tomorrow', day.ranges, day.updatedAt, text);
  }

  // --- Редагування існуючого поста при зміні графіка ---------------------------------

  private async refreshPost(
    key: string,
    state: DayPostState,
    dateIso: string,
    kind: 'today' | 'tomorrow',
    closed: boolean,
  ): Promise<void> {
    // 48h-правило (§10.15.7): старий пост закриваємо й чистимо стан —
    // новий створиться наступним тіком.
    const age = Date.now() - Date.parse(state.createdAt);
    if (age > POST_MAX_AGE_MS) {
      const closeText = formatKyivDayPost({
        dateIso,
        kind,
        updatedAtHhmm: state.updatedAtHhmm,
        ranges: state.ranges,
        changeLog: state.changeLog,
        closed: true,
        botUsername: this.deps.botUsername,
      html: true,
      });
      try {
        await this.deps.bot.api.editMessageText(this.deps.channelId, state.msgId, closeText, { parse_mode: 'HTML' });
      } catch {
        // Не вдалося закрити — не критично, стан все одно чистимо.
      }
      await this.dropImage(state);
      await setAppState(this.deps.pool, key, null);
      return;
    }
    const day = await loadDaySchedule(this.deps.pool, dateIso);
    if (!day) return;
    const fp = postFp(day.ranges);
    // Старі пости (текст + окрема картинка) один раз перезапускаємо як
    // одне повідомлення photo+caption.
    if (state.combined === undefined) {
      await this.migrateToCombined(key, state, dateIso, kind);
      return;
    }
    if (fp === state.fingerprint && !closed) return; // без змін — без редагувань

    const diff = diffKyivSchedules(state.ranges, day.ranges);
    const changeText = formatChangeLogText(diff);
    const changeLog = pushChangeLog(state.changeLog, hhmmKyiv(), changeText);
    const changedGroups = [...new Set(diff.map((d) => d.group))];
    const text = formatKyivDayPost({
      dateIso,
      kind,
      updatedAtHhmm: day.updatedAt,
      ranges: day.ranges,
      changedGroups,
      changeLog,
      closed,
      botUsername: this.deps.botUsername,
    html: true,
    });
    try {
      if (state.combined === true) {
        // Суміщений пост: усе в одному повідомленні; довгий текст (>1024)
        // не вміщується в caption — переходимо на пару текст+картинка.
        if (visibleLen(text) > 1024) {
          await this.migrateToLegacy(key, state, dateIso, kind, day.ranges, day.updatedAt, changeLog, fp);
          return;
        }
        await this.editCombinedPost(state.msgId, text, dateIso, day.ranges, day.updatedAt, kind);
      } else {
        await this.deps.bot.api.editMessageText(this.deps.channelId, state.msgId, text, { parse_mode: 'HTML' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // «message is not modified» (400) — ігнор, але стан оновлюємо (§10.15.7).
      if (/message is not modified/i.test(msg)) {
        await this.saveState(key, state.msgId, fp, day.ranges, day.updatedAt, changeLog);
        return;
      }
      if (/message to edit not found|chat not found|message id not found/i.test(msg)) {
        // Пост видалено — прибираємо стан, наступний тік створить новий.
        await setAppState(this.deps.pool, key, null);
        return;
      }
      this.handleRightsError(err);
      return;
    }
    await this.saveState(key, state.msgId, fp, day.ranges, day.updatedAt, changeLog);
    if (!state.combined) {
      await this.syncImage(key, state, dateIso, kind, day.ranges, day.updatedAt);
    }
    if (changeText) await this.bumpChangeCounter(dateIso);
  }

  // --- Створення нового поста ---------------------------------------------------------

  private async createPost(
    key: string,
    dateIso: string,
    kind: 'today' | 'tomorrow',
    ranges: GroupSchedules,
    updatedAtHhmm: string | null,
    text: string,
  ): Promise<void> {
    try {
      // Рішення замовника: текст і картинка — разом, одним повідомленням
      // (photo з caption), коли текст вміщується в ліміт 1024.
      const combined = visibleLen(text) <= 1024;
      let msgId: number;
      if (combined) {
        const png = this.renderPostImage(kind, dateIso, updatedAtHhmm, ranges);
        const m = await this.deps.bot.api.sendPhoto(
          this.deps.channelId,
          new InputFile(png, 'schedule.png'),
          { caption: text, reply_markup: this.keyboard(), parse_mode: 'HTML' },
        );
        msgId = m.message_id;
      } else {
        const m = await this.deps.bot.api.sendMessage(this.deps.channelId, text, {
          reply_markup: this.keyboard(),
          parse_mode: 'HTML',
        });
        msgId = m.message_id;
      }
      const msg = { message_id: msgId };
      await setAppState(
        this.deps.pool,
        key,
        {
          msgId: msg.message_id,
          fingerprint: postFp(ranges),
          ranges,
          updatedAtHhmm,
          changeLog: [],
          createdAt: new Date().toISOString(),
          combined,
          ...(combined
            ? { imgFp: `v2|${fingerprintRanges(ranges)}|${updatedAtHhmm ?? ''}|${kind}` }
            : {}),
        } satisfies DayPostState,
      );
      if (kind === 'today') {
        await this.closePreviousDay(dateIso);
        await this.pinFresh(msg.message_id);
      }
      logger.info({ date: dateIso, kind }, 'пост каналу опубліковано');
    } catch (err) {
      this.handleRightsError(err);
    }
  }

  // --- Закриття вчорашнього поста та пін (§10.15.3, §10.15.7) --------------------------

  private async closePreviousDay(today: string): Promise<void> {
    const prevDate = addDays(today, -1);
    const prevKey = `channel:day:${prevDate}`;
    const prev = await getAppState<DayPostState>(this.deps.pool, prevKey);
    if (!prev) return;
    const text = formatKyivDayPost({
      dateIso: prevDate,
      kind: 'today',
      updatedAtHhmm: prev.updatedAtHhmm,
      ranges: prev.ranges,
      changeLog: prev.changeLog,
      closed: true,
      botUsername: this.deps.botUsername,
    html: true,
    });
    try {
      if (prev.combined) {
        await this.deps.bot.api.editMessageCaption(this.deps.channelId, prev.msgId, {
          caption: visibleLen(text) <= 1024 ? text : text.slice(0, 1021) + '…',
          parse_mode: 'HTML',
        });
      } else {
        await this.deps.bot.api.editMessageText(this.deps.channelId, prev.msgId, text, { parse_mode: 'HTML' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/message is not modified/i.test(msg)) {
        logger.debug({ err: msg, prevKey }, 'закриття вчорашнього поста пропущено');
      }
    }
    if (!prev.combined) await this.dropImage(prev);
    await setAppState(this.deps.pool, prevKey, null);
  }

  private async pinFresh(msgId: number): Promise<void> {
    const pinned = await getAppState<number>(this.deps.pool, 'channel:pinned');
    if (pinned && pinned !== msgId) {
      // Старий пін міг бути вже видалений (міграція поста) — не даємо цій
      // помилці зірвати закріплення нового поста.
      await this.deps.bot.api
        .unpinChatMessage(this.deps.channelId, pinned)
        .catch(() => undefined);
    }
    try {
      await this.deps.bot.api.pinChatMessage(this.deps.channelId, msgId);
      await setAppState(this.deps.pool, 'channel:pinned', msgId);
    } catch (err) {
      // Пін — не критично: пост працює і без закріплення.
      this.handleRightsError(err);
    }
  }

  // --- Тижневий підсумок (§10.15.6) ----------------------------------------------------

  private async processWeekly(today: string): Promise<void> {
    const dow = new Date(`${today}T12:00:00`).getDay(); // 0 = неділя
    if (dow !== 0 || hhmmKyiv() < WEEKLY_POST_FROM) return;
    // Тиждень — понеділок–неділя; today = неділя цього тижня.
    const weekFrom = addDays(today, -((dow + 6) % 7));
    const weekTo = addDays(weekFrom, 6);
    const key = `channel:week:${weekFrom}`;
    const done = await getAppState<unknown>(this.deps.pool, key);
    if (done) return;

    const days = await loadHistoryDays(this.deps.pool, weekFrom, weekTo);
    if (days.length === 0) {
      // Немає історії за тиждень — не публікуємо «0 з 7 днів», відзначаємо тиждень.
      await setAppState(this.deps.pool, key, { skipped: true });
      return;
    }
    const prevDays = await loadHistoryDays(
      this.deps.pool,
      addDays(weekFrom, -7),
      addDays(weekFrom, -1),
    );
    const changesByDate: Record<string, number> = {};
    for (let i = 0; i < 7; i++) {
      const d = addDays(weekFrom, i);
      const n = await getAppState<number>(this.deps.pool, `channel:chg:${d}`);
      if (typeof n === 'number' && n > 0) changesByDate[d] = n;
    }
    const stats = computeWeeklyStats(days, prevDays, Object.keys(changesByDate).length > 0 ? changesByDate : null);
    const text = formatWeeklySummary(stats);
    try {
      await this.deps.bot.api.sendMessage(this.deps.channelId, text, {
        reply_markup: this.keyboard(),
      });
      await setAppState(this.deps.pool, key, { published: true });
      logger.info({ weekFrom, weekTo }, 'тижневий підсумок опубліковано');
    } catch (err) {
      this.handleRightsError(err);
    }
  }

  // --- Допоміжне ------------------------------------------------------------------------

  /**
   * Картинка-графік під постом (рішення №4, п. 4.5): немає — надсилаємо;
   * дані змінились — перемальовуємо тим самим повідомленням.
   */
  private async syncImage(
    key: string,
    state: DayPostState,
    dateIso: string,
    kind: 'today' | 'tomorrow',
    ranges: GroupSchedules,
    updatedAtHhmm: string | null,
  ): Promise<void> {
    const imgFp = `v2|${fingerprintRanges(ranges)}|${updatedAtHhmm ?? ''}|${kind}`;
    if (state.imgMsgId && state.imgFp === imgFp) return;
    const png = renderKyivDayImage({
      title: kind === 'today' ? 'Графік відключень на сьогодні' : 'Графік відключень на завтра',
      subtitle: formatDateHuman(dateIso) + (updatedAtHhmm ? ` · оновлено ${updatedAtHhmm}` : ''),
      ranges,
    });
    try {
      const file = new InputFile(png, 'schedule.png');
      if (state.imgMsgId) {
        await this.deps.bot.api.editMessageMedia(this.deps.channelId, state.imgMsgId, {
          type: 'photo',
          media: file,
        });
      } else {
        const m = await this.deps.bot.api.sendPhoto(this.deps.channelId, file, {
          disable_notification: true,
        });
        state.imgMsgId = m.message_id;
      }
      const cur = await getAppState<DayPostState>(this.deps.pool, key);
      if (cur) await setAppState(this.deps.pool, key, { ...cur, imgMsgId: state.imgMsgId, imgFp });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (state.imgMsgId && /message to edit not found|message id not found/i.test(msg)) {
        // Картинку видалив адмін — наступний тік надішле нову.
        const cur = await getAppState<DayPostState>(this.deps.pool, key);
        if (cur) await setAppState(this.deps.pool, key, { ...cur, imgMsgId: undefined, imgFp: undefined });
        return;
      }
      logger.warn({ err: msg }, 'картинка графіка: не вдалося оновити');
    }
  }

  /** Видалити картинку закритого поста (вона більше не оновлюється). */
  private async dropImage(state: DayPostState): Promise<void> {
    if (!state.imgMsgId) return;
    await this.deps.bot.api.deleteMessage(this.deps.channelId, state.imgMsgId).catch(() => undefined);
  }

  private async saveState(
    key: string,
    msgId: number,
    fingerprint: string,
    ranges: GroupSchedules,
    updatedAtHhmm: string | null,
    changeLog: ChangeLogEntry[],
  ): Promise<void> {
    const prev = await getAppState<DayPostState>(this.deps.pool, key);
    await setAppState(this.deps.pool, key, {
      imgMsgId: prev?.imgMsgId,
      imgFp: prev?.imgFp,
      msgId,
      fingerprint,
      ranges,
      updatedAtHhmm,
      changeLog,
      createdAt: prev?.createdAt ?? new Date().toISOString(),
      ...(prev?.combined !== undefined ? { combined: prev.combined } : {}),
    } satisfies DayPostState);
  }

  /** Картинка-графік для поста. */
  private renderPostImage(
    kind: 'today' | 'tomorrow',
    dateIso: string,
    updatedAtHhmm: string | null,
    ranges: GroupSchedules,
  ): Buffer {
    return renderKyivDayImage({
      title: kind === 'today' ? 'Графік відключень на сьогодні' : 'Графік відключень на завтра',
      subtitle: formatDateHuman(dateIso) + (updatedAtHhmm ? ` · оновлено ${updatedAtHhmm}` : ''),
      ranges,
    });
  }

  /** Відредагувати суміщений пост (photo+caption): картинка + підпис. */
  private async editCombinedPost(
    msgId: number,
    text: string,
    dateIso: string,
    ranges: GroupSchedules,
    updatedAtHhmm: string | null,
    kind: 'today' | 'tomorrow',
  ): Promise<void> {
    const png = this.renderPostImage(kind, dateIso, updatedAtHhmm, ranges);
    await this.deps.bot.api.editMessageMedia(
      this.deps.channelId,
      msgId,
      {
        type: 'photo',
        media: new InputFile(png, 'schedule.png'),
        caption: text,
        parse_mode: 'HTML',
      },
      { reply_markup: this.keyboard() },
    );
  }

  /** Разово перенести старий пост (текст+окрема картинка) в суміщений. */
  private async migrateToCombined(
    key: string,
    state: DayPostState,
    dateIso: string,
    kind: 'today' | 'tomorrow',
  ): Promise<void> {
    const day = await loadDaySchedule(this.deps.pool, dateIso);
    if (!day) return;
    const text = formatKyivDayPost({
      dateIso,
      kind,
      updatedAtHhmm: day.updatedAt,
      ranges: day.ranges,
      changeLog: state.changeLog,
      botUsername: this.deps.botUsername,
    html: true,
    });
    if (visibleLen(text) > 1024) {
      // Довгий текст — лишаємо пару текст+картинка назавжди.
      const cur = await getAppState<DayPostState>(this.deps.pool, key);
      if (cur) await setAppState(this.deps.pool, key, { ...cur, combined: false });
      return;
    }
    await this.deps.bot.api.deleteMessage(this.deps.channelId, state.msgId).catch(() => undefined);
    if (state.imgMsgId) {
      await this.deps.bot.api
        .deleteMessage(this.deps.channelId, state.imgMsgId)
        .catch(() => undefined);
    }
    await setAppState(this.deps.pool, key, null);
    await this.createPost(key, dateIso, kind, day.ranges, day.updatedAt, text);
  }

  /** Перехід суміщеного поста на пару текст+картинка (коли caption >1024). */
  private async migrateToLegacy(
    key: string,
    state: DayPostState,
    dateIso: string,
    kind: 'today' | 'tomorrow',
    ranges: GroupSchedules,
    updatedAtHhmm: string | null,
    changeLog: ChangeLogEntry[],
    fp: string,
  ): Promise<void> {
    await this.deps.bot.api.deleteMessage(this.deps.channelId, state.msgId).catch(() => undefined);
    const text = formatKyivDayPost({
      dateIso,
      kind,
      updatedAtHhmm,
      ranges,
      changeLog,
      botUsername: this.deps.botUsername,
    html: true,
    });
    const m = await this.deps.bot.api.sendMessage(this.deps.channelId, text, {
      reply_markup: this.keyboard(),
      parse_mode: 'HTML',
    });
    await setAppState(this.deps.pool, key, {
      msgId: m.message_id,
      fingerprint: fp,
      ranges,
      updatedAtHhmm,
      changeLog,
      createdAt: state.createdAt,
      combined: false,
    } satisfies DayPostState);
    if (kind === 'today') await this.pinFresh(m.message_id);
    const saved = await getAppState<DayPostState>(this.deps.pool, key);
    if (saved) await this.syncImage(key, saved, dateIso, kind, ranges, updatedAtHhmm);
  }

  /** Лічильник змін графіка на дату — для «змін за тиждень» у підсумку. */
  private async bumpChangeCounter(dateIso: string): Promise<void> {
    const key = `channel:chg:${dateIso}`;
    const n = await getAppState<number>(this.deps.pool, key);
    await setAppState(this.deps.pool, key, (typeof n === 'number' ? n : 0) + 1);
  }

  /**
   * Помилки прав/доступності: логуємо channel_no_rights не частіше ніж раз
   * на годину (§10.15.7), не ретраїмо агресивно — наступний тік спробує знову.
   */
  private handleRightsError(err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    if (/not enough rights|not an administrator|bot is not a member|chat not found|403/i.test(msg)) {
      const now = Date.now();
      if (now - this.lastRightsErrAt >= RIGHTS_ERR_THROTTLE_MS) {
        this.lastRightsErrAt = now;
        logger.error({ err: msg, channelId: this.deps.channelId }, 'channel_no_rights');
      }
      return;
    }
    logger.warn({ err: msg }, 'channel api: помилка');
  }

  /** URL-кнопки під постом (§10.15.4, київська адаптація). */
  private keyboard(): InlineKeyboard {
    const kb = new InlineKeyboard().url(
      '🔔 Сповіщення для свого будинку',
      `https://t.me/${this.deps.botUsername}?start=channel`,
    );
    const base = this.deps.webappBaseUrl.replace(/\/$/, '');
    if (base) kb.row().url('🗺 Мапа відключень', `${base}/webapp/?screen=map`);
    const shareText = '⚡ Графіки відключень світла — Київ. Оновлюються автоматично.';
    kb.row().url(
      '📤 Поділитися',
      `https://t.me/share/url?url=${encodeURIComponent(this.deps.channelUrl)}&text=${encodeURIComponent(shareText)}`,
    );
    return kb;
  }
}
