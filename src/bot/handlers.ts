// Екрани бота, етапи 4 і 7 (ТЗ §4–§6, §8, §9, §9.15–9.17): меню, графіки,
// адреси, FSM, /status, /deviations, /share, /queues, deep-link'и §5.1,
// inline-режим §6.7, групи §6.8. FSM — через users.state_json (без
// @grammyjs FSM). Усі відповіді без звуку (§4.2.3); один екран = ≤2
// повідомлення (§4.2.1); у групах — лише команди зі списку §6.8.

import {
  InlineKeyboard,
  InlineQueryResultBuilder,
  type Bot,
  type Context,
} from 'grammy';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import type { QueueId, DaySchedule } from '../model/types.js';
import { dateKyiv, hhmmKyiv, addDays } from '../core/time.js';
import type { AddressMatch } from '../protocol/index.js';
import type { AddressReason, RepairKind } from '../sources/zoe-repairs.js';

/** Підпис типу робіт ЗОЕ для §9.9/§9.7.1 (ТЗ §9: «планові»/«термінові»/«аварійні»; RU — ТЗ §12). */
function repairKindLabel(kind: RepairKind, lang: 'uk' | 'ru' = 'uk'): string {
  if (lang === 'ru') {
    return kind === 'planned' ? 'плановые' : kind === 'urgent' ? 'срочные' : 'аварийные';
  }
  return kind === 'planned' ? 'планові' : kind === 'urgent' ? 'термінові' : 'аварійні';
}

/** Чи ще актуальний запис ЗОЕ (роботи не завершились). */
function reasonsFresh(r: AddressReason): boolean {
  if (!r.to) return true;
  const to = toMinutes(r.to);
  return toMinutes(hhmmKyiv()) < to;
}
import {
  buildAddressIndex,
  parseAddressQuery,
} from '../core/addresses.js';
import { logger } from '../logger.js';
import {
  deleteUserAddress,
  listUserAddresses,
  nextAddressNumber,
  renameUserAddress,
  saveUserAddress,
  type SavedAddress,
} from '../storage/addresses.js';
import { loadHistoryDays } from '../storage/schedules.js';
import {
  ensureUser,
  getUser,
  patchSettings,
  setState,
  setUserLang,
} from '../storage/users.js';
import {
  hasRecentDeviation,
  insertDeviation,
  listDeviations,
  type DeviationRow,
} from '../storage/deviations.js';
import {
  getAppState,
  getChatState,
  setAppState,
  setChatState,
} from '../storage/notifications.js';
import { loadSettings, labelDisplay, mergedQueues, queueTitle } from './settings.js';
import { posterPageUrl } from '../poster.js';
import type { ScheduleService } from './schedule-service.js';
import {
  computeOutageStats,
  currentStatus,
  formatNoOutageLine,
  formatOutageLine,
  formatDateHuman,
  fromMinutes,
  fmtRanges,
  isWithin30Min,
  outageHoursForQueues,
  toMinutes,
} from './format.js';
import * as T from './texts.js';
import { getT } from './locale.js';
import {
  addressListKb,
  cardKb,
  deviationKb,
  langPickKb,
  langSwitchKb,
  mainMenu,
  moreKb,
  notFoundKb,
  parseLabelCallback,
  pickKb,
  queueGridKb,
  quietKb,
  remindersKb,
  savedLabelKb,
  settingsKb,
  supportKb,
  viewKb,
} from './keyboards.js';

export type BotDeps = {
  pool: Pool;
  config: Config;
  schedules: ScheduleService;
  repairs?: import('../sources/zoe-repairs.js').RepairsCache;
};

/** FSM-стан користувача (users.state_json). */
type BotState =
  | { mode: 'pick'; matches: AddressMatch[] }
  | { mode: 'card'; matches: AddressMatch[]; index: number }
  | { mode: 'label'; addressId: number }
  | { mode: 'rename'; addressId: number }
  | { mode: 'feedback' }
  /** §5.1: deep-link payload, що чекає на вибір мови (§9.0). */
  | { mode: 'lang'; payload: string }
  | null;

const INDEX_TTL_MS = 5 * 60_000;

/** Усі 12 черг ГПВ (§2.1) — для перевірки payload/аргументів. */
const ALL_QUEUES: QueueId[] = [
  '1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
];

/** §6.8: у групах обробляємо лише ці команди (решта — мовчки ігнорується). */
const GROUP_COMMANDS = new Set(['start', 'status', 'queues', 'help']);

/** Тип статті для inline-відповідей (grammy не ре-експортує його напряму). */
type InlineArticle = ReturnType<ReturnType<typeof InlineQueryResultBuilder.article>['text']>;

export function registerHandlers(bot: Bot, deps: BotDeps): void {
  const { pool, config, schedules, repairs } = deps;

  // Кеш індексу адрес (17к рядків — тримаємо 5 хв).
  let indexCache: { index: ReturnType<typeof buildAddressIndex>; at: number } | null = null;
  async function getIndex() {
    if (indexCache && Date.now() - indexCache.at < INDEX_TTL_MS) return indexCache.index;
    const { loadIndexRows } = await import('../storage/addresses.js');
    const rows = await loadIndexRows(pool);
    const index = buildAddressIndex(rows);
    indexCache = { index, at: Date.now() };
    return index;
  }

  // --- утиліти -----------------------------------------------------------------

  const SILENT = { disable_notification: true } as const;

  async function reply(
    ctx: Context,
    text: string,
    extra?: Record<string, unknown>,
  ) {
    return ctx.reply(text, { ...SILENT, ...extra });
  }

  async function safeEdit(ctx: Context, text: string, extra?: Record<string, unknown>): Promise<void> {
    try {
      // editMessageText не приймає disable_notification — лише текст + markup.
      await ctx.editMessageText(text, extra);
    } catch (err) {
      logger.debug({ err: String(err) }, 'editMessageText пропущено');
    }
  }

  async function dropKb(ctx: Context): Promise<void> {
    try {
      await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() });
    } catch {
      // повідомлення може бути вже видалене — не істотно
    }
  }

  function isPrivate(ctx: Context): boolean {
    return ctx.chat?.type === 'private';
  }

  /** §6.8: у групах пропускаємо лише команди зі списку; решта — мовчки. */
  function chatAllowed(ctx: Context): boolean {
    if (isPrivate(ctx)) return true;
    const t = ctx.chat?.type;
    if (t !== 'group' && t !== 'supergroup') return false;
    const m = ctx.msg?.text?.match(/^\/([A-Za-z]+)(@\w+)?/);
    return !!m && GROUP_COMMANDS.has(m[1]!.toLowerCase());
  }

  /** §6.8: запам'ятовуємо групу для списку «У чат будинку» (app_state). */
  async function trackGroup(ctx: Context): Promise<void> {
    if (!ctx.chat) return;
    const t = ctx.chat.type;
    if (t !== 'group' && t !== 'supergroup') return;
    const groups =
      (await getAppState<Record<string, { title: string; at: string }>>(
        pool,
        'knownGroups',
      )) ?? {};
    groups[String(ctx.chat.id)] = {
      title: ctx.chat.title ?? '',
      at: new Date().toISOString(),
    };
    await setAppState(pool, 'knownGroups', groups);
  }

  async function readState(ctx: Context): Promise<BotState> {
    const user = await getUser(pool, ctx.from?.id ?? 0);
    return (user?.state as BotState) ?? null;
  }

  /** Етап 7: мова користувача (users.lang; ще не обрано — типово 'uk'). */
  async function langOf(ctx: Context): Promise<'uk' | 'ru'> {
    const user = await getUser(pool, ctx.from?.id ?? 0);
    return loadSettings(user?.settings).lang ?? 'uk';
  }

  // --- блоки графіка -------------------------------------------------------------

  type QueueCtx = {
    queues: QueueId[];
    addresses: { queue: QueueId | null; label: string }[];
  };

  /** Тіло «графік на день» (§9.3): заголовок + блоки черг + примітка про 30 хв. */
  function dayBody(
    day: DaySchedule | null,
    qc: QueueCtx,
    opts: { view: 1 | 2 | 3; quietDays: boolean; header: string; lang?: 'uk' | 'ru' },
  ): string {
    const lang = opts.lang ?? 'uk';
    const t = getT(lang);
    if (!day) return t.SCHEDULE_MISSING;
    const blocks: string[] = [];
    let anyOutage = false;
    for (const q of qc.queues) {
      const ranges = day.ranges[q] ?? [];
      const title = queueTitle(q, qc.addresses, lang);
      if (ranges.length === 0) {
        blocks.push(formatNoOutageLine(title, lang));
        continue;
      }
      anyOutage = true;
      const line = formatOutageLine(title, ranges, opts.view, lang);
      if (line) blocks.push(line);
    }
    if (!anyOutage) {
      return t.todayNoOutage(formatDateHuman(day.date, lang), opts.quietDays);
    }
    const parts = [opts.header, blocks.join('\n\n'), t.SWITCH_NOTE];
    return parts.join('\n\n');
  }

  async function userQueues(ctx: Context): Promise<{ settings: ReturnType<typeof loadSettings>; addresses: SavedAddress[]; queues: QueueId[] }> {
    const userId = ctx.from!.id;
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const addresses = await listUserAddresses(pool, userId);
    const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
    return { settings, addresses, queues };
  }

  /**
   * Етап 10 (ТЗ §11.3): URL публічної сторінки постера для web_app-кнопок.
   * Адреса — перша з чергою (вона ж найімовірніша «домашня»); черга — її
   * черга, інакше перша з підписок. Порожньо, якщо WEBAPP_BASE_URL не задано.
   */
  function posterLinkFor(addresses: SavedAddress[], queues: QueueId[]): string {
    const base = config.WEBAPP_BASE_URL.replace(/\/$/, '');
    if (!base) return '';
    const a = addresses.find((x) => x.queue) ?? addresses[0] ?? null;
    const address = a ? `${a.city}, ${a.street}, ${a.house}` : null;
    const q: QueueId[] = a?.queue ? [a.queue] : queues.slice(0, 1);
    return posterPageUrl(base, address, q);
  }

  /** §9.11.4: personal share URL для «📤 Сусідам» (текст — з каталогу §9). */
  function neighborsShareUrl(lang: 'uk' | 'ru'): string {
    const text = getT(lang).shareNeighborsText(config.BOT_USERNAME);
    return `https://t.me/share/url?url=${encodeURIComponent(`https://t.me/${config.BOT_USERNAME}`)}&text=${encodeURIComponent(text)}`;
  }

  // --- /start (§9.0–9.1) -----------------------------------------------------------

  async function sendStartMessages(ctx: Context, skipGreeting: boolean): Promise<void> {
    const userId = ctx.from!.id;
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);

    if (!skipGreeting) {
      await reply(ctx, t.START_1, { parse_mode: 'Markdown' });
    }
    // Головне reply-меню (§4.3) — на повідомленні «Меню внизу екрана 👇».
    await reply(ctx, t.START_2, { reply_markup: mainMenu(lang) });

    if (queues.length === 0 && addresses.length === 0) {
      // Перший запуск: inline-сітка черг §6.3 (§9.1).
      await reply(ctx, t.QUEUE_PICK, { reply_markup: queueGridKb(settings.queues) });
      return;
    }

    const day = await schedules.today();
    const updated = schedules.updatedLabel(day);
    const first =
      addresses.length > 0
        ? t.startRepeatLine(queues, addresses)
        : t.startQueuesLine(queues);

    const lines = [first];
    if (day) {
      const head = t.todayHeader(formatDateHuman(day.date, lang), updated);
      const body = dayBody(day, { queues, addresses }, {
        view: settings.scheduleView,
        quietDays: settings.quietDays,
        header: head,
        lang,
      });
      if (body !== t.SCHEDULE_MISSING) lines.push(body);
    }
    lines.push(t.START_3_TAIL);

    const kb = new InlineKeyboard()
      .text(lang === 'ru' ? '⏰ 30 мин' : '⏰ 30 хв', 'rem:30')
      .text(lang === 'ru' ? '⏰ 10 мин' : '⏰ 10 хв', 'rem:10')
      .text(lang === 'ru' ? 'Не нужно' : 'Не треба', 'rem:none');
    await reply(ctx, lines.join('\n\n'), { reply_markup: kb });
  }

  // --- /start + deep-link payloads (§5.1) -------------------------------------------

  /** Сирі аргументи після /start[@bot] (можуть бути percent-encoded). */
  function startPayload(ctx: Context): string {
    const text = ctx.msg?.text ?? '';
    const m = text.match(/^\/start(?:@\w+)?\s+([\s\S]+)$/);
    if (!m) return '';
    let p = m[1]!.trim();
    try {
      p = decodeURIComponent(p);
    } catch {
      // не закодовано — беремо як є
    }
    return p.slice(0, 200);
  }

  /** §5.1: черги з payload (`5.2`, `5.2-6.1`); [] — не черги. */
  function queuesFromPayload(payload: string): QueueId[] {
    const found = [...new Set(payload.match(/\d\.\d/g) ?? [])];
    if (found.length === 0) return [];
    const valid = found.filter((q) => (ALL_QUEUES as string[]).includes(q));
    return valid.length === found.length ? (valid as QueueId[]) : [];
  }

  /** §5.1: підписка на черги + графік на сьогодні. */
  async function subscribeQueues(ctx: Context, qs: QueueId[]): Promise<void> {
    const userId = ctx.from!.id;
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const t = getT(settings.lang ?? 'uk');
    const merged = mergedQueues([...settings.queues, ...qs], []);
    await patchSettings(pool, userId, { queues: merged });
    const addresses = await listUserAddresses(pool, userId);
    const day = await schedules.today();
    const updated = schedules.updatedLabel(day);
    // Рядок-підтвердження — інтерпретація; ТЗ задає лише «підписати й
    // надіслати графік на сьогодні».
    const added = settings.lang === 'ru' ? 'добавлены' : 'додано';
    const lines = [`✅ Черги ${qs.join(', ')} ${added}.`];
    if (day) {
      const body = dayBody(day, { queues: merged, addresses }, {
        view: settings.scheduleView,
        quietDays: settings.quietDays,
        header: t.todayHeader(formatDateHuman(day.date, settings.lang ?? 'uk'), updated),
        lang: settings.lang ?? 'uk',
      });
      if (body !== t.SCHEDULE_MISSING) lines.push(body);
    }
    await reply(ctx, lines.join('\n\n'));
  }

  /** Маршрутизація payload'у §5.1; порожній = звичайний /start. */
  async function routeStart(ctx: Context, payload: string): Promise<void> {
    if (!payload) {
      await sendStartMessages(ctx, false);
      return;
    }
    await trackGroup(ctx);
    const lang = await langOf(ctx);
    const t = getT(lang);
    if (payload === 'home') {
      // §5.1: те саме, що /start, одразу з меню і графіком на сьогодні.
      await sendStartMessages(ctx, false);
      return;
    }
    if (payload === 'site') {
      const kb = new InlineKeyboard()
        .text(lang === 'ru' ? '📅 График сегодня' : '📅 Графік сьогодні', 'site:today')
        .row()
        .text(lang === 'ru' ? '📍 Мои адреса' : '📍 Мої адреси', 'site:addresses')
        .row()
        .text(lang === 'ru' ? '🔔 Настройки' : '🔔 Налаштування', 'site:settings');
      await reply(ctx, t.SITE_SCREEN, { reply_markup: kb });
      return;
    }
    if (payload === 'poster' || payload === 'channel') {
      // §5.1: вітання + сітка черг (§6.3); канал — ще й пропозиція адреси.
      await reply(ctx, t.START_1, { parse_mode: 'Markdown' });
      await reply(ctx, t.START_2, { reply_markup: mainMenu(lang) });
      const { settings } = await userQueues(ctx);
      let text = t.QUEUE_PICK;
      if (payload === 'channel') text += `\n\n${t.ADDRESSES_ADD_HINT}`;
      await reply(ctx, text, { reply_markup: queueGridKb(settings.queues) });
      return;
    }
    if (payload === 'why') {
      // Етап 8: «🔦 Чому немає світла?» з мінізастосунка — той самий екран,
      // що й у меню бота (ТЗ §11.1).
      await screenWhy(ctx);
      return;
    }
    const qs = queuesFromPayload(payload);
    if (qs.length > 0) {
      await subscribeQueues(ctx, qs);
      return;
    }
    // Перевірений charset §5.1, але невідомий payload = звичайний /start.
    if (/^[A-Za-z0-9._-]{1,64}$/.test(payload)) {
      await sendStartMessages(ctx, false);
      return;
    }
    // Адреса з inline-картки будинку (§5.1, §9.7.1).
    const parsed = parseAddressQuery(payload);
    if (!parsed) {
      await sendStartMessages(ctx, false);
      return;
    }
    const index = await getIndex();
    const matches = index.lookup(parsed);
    if (matches.length === 0) {
      await reply(ctx, t.NOT_FOUND, { reply_markup: notFoundKb(lang) });
      return;
    }
    if (matches.length === 1) {
      await showCard(ctx, matches, 0);
      return;
    }
    await setState(pool, ctx.from!.id, { mode: 'pick', matches });
    await reply(ctx, t.PICK_STREETS, { reply_markup: pickKb(matches) });
  }

  bot.command('start', async (ctx) => {
    if (!chatAllowed(ctx) || !ctx.from) return;
    await ensureUser(pool, ctx.from.id);
    const t = getT(await langOf(ctx));
    if (!isPrivate(ctx)) {
      // §6.8: у групі /start — коротка підказка про черги чату (§9.17).
      await trackGroup(ctx);
      await reply(ctx, t.QUEUES_FORMAT_HINT);
      return;
    }
    const user = await getUser(pool, ctx.from.id);
    const settings = loadSettings(user?.settings);
    if (!settings.lang) {
      // §9.0: спершу вибір мови, вітання — після вибору; deep-link чекає.
      const payload = startPayload(ctx);
      if (payload) await setState(pool, ctx.from.id, { mode: 'lang', payload });
      await reply(ctx, t.LANG_PICK, { reply_markup: langPickKb() });
      return;
    }
    await routeStart(ctx, startPayload(ctx));
  });

  // --- §9.0/§9.11.5 вибір мови -----------------------------------------------------

  bot.on('callback_query:data', async (ctx, next) => {
    const data = ctx.callbackQuery?.data;
    if (!data) return next();
    if (!data.startsWith('lang:')) return next();
    if (!ctx.from) return;
    const lang = data === 'lang:ru' ? 'ru' : 'uk';
    const t = getT(lang);
    await ensureUser(pool, ctx.from.id);
    await setUserLang(pool, ctx.from.id, lang);
    await patchSettings(pool, ctx.from.id, { lang });
    await ctx.answerCallbackQuery(t.LANG_DONE[lang]).catch(() => undefined);
    // Якщо це вибір із /start — редагуємо привітання і досилаємо решту (§9.0).
    // LANG_PICK однаковий в обох каталогах — порівняння працює для обох мов.
    const onStartScreen = ctx.callbackQuery.message?.text === t.LANG_PICK;
    if (onStartScreen && ctx.callbackQuery.message) {
      // §5.1: якщо /start мав deep-link payload — продовжуємо з нього.
      const st = await readState(ctx);
      if (st?.mode === 'lang') {
        await setState(pool, ctx.from.id, null);
        await routeStart(ctx, st.payload);
        return;
      }
      await safeEdit(ctx, t.START_1, { parse_mode: 'Markdown' });
      await ctx.api.sendMessage(ctx.chat!.id, t.START_2, {
        ...SILENT,
        reply_markup: mainMenu(lang),
      });
      const user = await getUser(pool, ctx.from.id);
      const settings = loadSettings(user?.settings);
      const addresses = await listUserAddresses(pool, ctx.from.id);
      const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
      if (queues.length === 0 && addresses.length === 0) {
        await ctx.api.sendMessage(
          ctx.chat!.id,
          t.QUEUE_PICK,
          { ...SILENT, reply_markup: queueGridKb(settings.queues) },
        );
      }
    }
  });

  // --- /help, /lang -----------------------------------------------------------------

  bot.command('help', async (ctx) => {
    if (!chatAllowed(ctx)) return;
    const lang = await langOf(ctx);
    await reply(ctx, getT(lang).helpText(config.BOT_USERNAME), {
      parse_mode: 'Markdown',
      reply_markup: supportKb(config.SUPPORT_URL, lang),
    });
  });

  bot.command('lang', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const t = getT(await langOf(ctx));
    await reply(ctx, t.LANG_SCREEN, { reply_markup: langSwitchKb() });
  });

  // --- /menu: знову показати головну клавіатуру ----------------------------------
  // Якщо reply-меню «зникло» (згорнулось в Telegram або його замінив інший
  // keyboard), команда повертає стандартну сітку §4.3.
  bot.command('menu', async (ctx) => {
    if (!isPrivate(ctx)) return;
    const lang = await langOf(ctx);
    await reply(ctx, getT(lang).MENU_HINT, { reply_markup: mainMenu(lang) });
  });

  // --- /status (§9.15): закріплений живий статус -------------------------------------

  /** Пріоритетна черга користувача: черга першої адреси, інакше перша обрана. */
  async function primaryQueue(
    ctx: Context,
  ): Promise<{ queue: QueueId; label: string | null } | null> {
    const userId = ctx.from?.id;
    if (!userId) return null;
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const addresses = await listUserAddresses(pool, userId);
    const withQueue = addresses.find((a) => a.queue);
    const merged = mergedQueues(settings.queues, addresses.map((a) => a.queue));
    const queue = withQueue?.queue ?? merged[0] ?? null;
    if (!queue) return null;
    return { queue, label: withQueue?.label ?? null };
  }

  /** §9.15: текст повідомлення статусу для черги. */
  async function statusBody(
    queue: QueueId,
    label: string | null,
    lang: 'uk' | 'ru' = 'uk',
  ): Promise<string> {
    const day = await schedules.today();
    const nowMin = toMinutes(hhmmKyiv());
    const status = currentStatus(nowMin, day?.ranges[queue] ?? []);
    const tomorrow = await schedules.tomorrow();
    return getT(lang).statusText({
      status,
      queue,
      label,
      tomorrowRanges: tomorrow ? tomorrow.ranges[queue] ?? [] : null,
      updated: schedules.updatedLabel(day),
    });
  }

  bot.command('status', async (ctx) => {
    if (!chatAllowed(ctx) || !ctx.from || !ctx.chat) return;
    await ensureUser(pool, ctx.from.id);
    if (!isPrivate(ctx)) await trackGroup(ctx);
    const lang = await langOf(ctx);
    // У групі — черги чату (§9.17); у приваті — пріоритетна черга користувача.
    let target: { queue: QueueId; label: string | null } | null = null;
    if (isPrivate(ctx)) {
      target = await primaryQueue(ctx);
    } else {
      const chatQueues = await getChatState<QueueId[]>(pool, ctx.chat.id, 'queues');
      if (chatQueues && chatQueues.length > 0) {
        target = { queue: chatQueues[0]!, label: null };
      }
    }
    if (!target) {
      await reply(ctx, getT(lang).STATUS_EMPTY);
      return;
    }
    const text = await statusBody(target.queue, target.label, lang);
    const msg = await reply(ctx, text);
    // §10.10: зберігаємо повідомлення статусу для автооновлення.
    // «📌 Статус у закріпі» вимкнено — не піммо і не оновлюємо автоматично.
    const user = await getUser(pool, ctx.from.id);
    const settings = loadSettings(user?.settings);
    if (settings.pinnedStatus) {
      await setChatState(pool, ctx.chat.id, 'statusMsg', msg.message_id);
      await setChatState(pool, ctx.chat.id, 'statusQueue', target.queue);
      await setChatState(pool, ctx.chat.id, 'statusLabel', target.label);
      await setChatState(pool, ctx.chat.id, 'statusMsgBy', ctx.from.id);
      if (!isPrivate(ctx)) {
        // §9.15: у групах — закріплюємо; якщо пін недоступний — повідомлення
        // все одно оновлюється (§10.10).
        try {
          await ctx.api.pinChatMessage(ctx.chat.id, msg.message_id);
        } catch (err) {
          logger.debug({ err: String(err) }, 'pinChatMessage пропущено');
        }
      }
    }
  });

  // --- /deviations (§9.16): журнал відхилень -------------------------------------------

  /** «немає світла» → «світло є» у пари; новіші зверху (§9.16). */
  function deviationItems(rows: DeviationRow[]): T.DeviationItem[] {
    const asc = [...rows].sort((a, b) => a.at.getTime() - b.at.getTime());
    const items: T.DeviationItem[] = [];
    const open = new Map<QueueId, T.DeviationItem>();
    const dayMonth = (d: Date) =>
      `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
    for (const r of asc) {
      if (r.kind === 'no_power') {
        const item: T.DeviationItem = {
          at: `${dayMonth(r.at)} ${hhmmKyiv(r.at)}`,
          end: null,
          queue: r.queue,
          place: r.street ? `${r.street}${r.house ? `, ${r.house}` : ''}` : null,
        };
        items.push(item);
        open.set(r.queue, item);
      } else {
        const item = open.get(r.queue);
        if (item) {
          item.end = hhmmKyiv(r.at);
          open.delete(r.queue);
        }
      }
    }
    return items.reverse();
  }

  bot.command('deviations', async (ctx) => {
    if (!isPrivate(ctx) || !ctx.from) return;
    const t = getT(await langOf(ctx));
    const rows = await listDeviations(pool, ctx.from.id, 30);
    if (rows.length === 0) {
      await reply(ctx, t.DEVIATIONS_EMPTY);
      return;
    }
    const items = deviationItems(rows);
    const kb = new InlineKeyboard().text(
      t.APPEAL_BUTTON,
      'appeal',
    );
    await reply(ctx, t.deviationsText(items), { reply_markup: kb });
  });

  // --- /share (§9.11.4): поділитися з сусідами -----------------------------------------

  async function shareScreen(ctx: Context): Promise<void> {
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    const q = queues[0];
    // Етап 10 (ТЗ §11.3): URL публічного постера; web_app-кнопка, або
    // текстова заглушка, якщо WEBAPP_BASE_URL не задано.
    const posterUrl = posterLinkFor(addresses, queues);
    const posterLabel =
      lang === 'ru' ? '🖨 Объявление для подъезда' : "🖨 Оголошення для під'їзду";
    const posterRow = (kb: InlineKeyboard): InlineKeyboard => {
      if (posterUrl) kb.webApp(posterLabel, posterUrl);
      else kb.text(posterLabel, 'stub:poster');
      return kb;
    };
    if (!q) {
      // Постер не залежить від черги (QR → start=poster), тож кнопка є
      // навіть без виборів — інакше «🖨» зникає для нових користувачів.
      const kb = posterRow(queueGridKb(settings.queues)).row();
      await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: kb });
      return;
    }
    const shareUrl = neighborsShareUrl(lang);
    const kb = new InlineKeyboard()
      // §9.11.4: «надіслати графік у чат» — через inline-режим (§6.7).
      .switchInline(lang === 'ru' ? '📨 Отправить график в чат' : '📨 Надіслати графік у чат', q)
      .row()
      .url(lang === 'ru' ? '📤 Соседям' : '📤 Сусідам', shareUrl)
      .text(lang === 'ru' ? '🏠 В чат дома' : '🏠 У чат будинку', 'home:pick')
      .row();
    posterRow(kb);
    kb.row()
      .text(
        lang === 'ru' ? '📢 Канал с графиком всех очередей' : '📢 Канал з графіком усіх черг',
        'stub:channel',
      )
      .row()
      .url(
        lang === 'ru' ? '💛 Поддержать проект' : '💛 Підтримати проєкт',
        config.SUPPORT_URL,
      );
    await reply(ctx, t.shareText(q), { reply_markup: kb });
  }

  bot.command('share', async (ctx) => {
    if (!isPrivate(ctx) || !ctx.from) return;
    await shareScreen(ctx);
  });

  // --- /queues (§9.17): черги чату --------------------------------------------------------

  bot.command('queues', async (ctx) => {
    if (!chatAllowed(ctx) || !ctx.from || !ctx.chat) return;
    const t = getT(await langOf(ctx));
    if (isPrivate(ctx)) {
      // §9.17 стосується чатів; у приваті — та сама підказка.
      await reply(ctx, t.QUEUES_NOT_ADMIN);
      return;
    }
    await ensureUser(pool, ctx.from.id);
    await trackGroup(ctx);
    // Змінювати черги може лише адміністратор (§9.17).
    let isAdmin = false;
    try {
      const member = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
      isAdmin = member.status === 'creator' || member.status === 'administrator';
    } catch {
      // не вдалося перевірити — вважаємо, що не адмін
    }
    if (!isAdmin) {
      await reply(ctx, t.QUEUES_NOT_ADMIN);
      return;
    }
    const text = ctx.msg?.text ?? '';
    const args = text.replace(/^\/queues(?:@\w+)?/, '');
    const found = [...new Set(args.match(/\d\.\d/g) ?? [])];
    const qs = found.filter((q) => (ALL_QUEUES as string[]).includes(q)) as QueueId[];
    if (qs.length === 0) {
      const current = await getChatState<QueueId[]>(pool, ctx.chat.id, 'queues');
      await reply(
        ctx,
        current && current.length > 0 ? t.queuesDoneText(current) : t.QUEUES_FORMAT_HINT,
      );
      return;
    }
    await setChatState(pool, ctx.chat.id, 'queues', qs);
    await reply(ctx, t.queuesDoneText(qs));
  });

  // --- головне меню (§4.3, §9.2) ---------------------------------------------------------

  const MENU: Record<string, 'check' | 'today' | 'tomorrow' | 'addresses' | 'why' | 'more' | 'support' | 'settings' | 'map' | 'stub'> = {
    '💡 Перевірити зараз': 'check',
    '📅 Графік сьогодні': 'today',
    '📆 Графік на завтра': 'tomorrow',
    '📍 Мої адреси': 'addresses',
    '🔦 Чому немає світла?': 'why',
    '🗺 Карта': 'map',
    '🔔 Налаштування': 'settings',
    '☰ Ще': 'more',
    '💛 Підтримати': 'support',
    // RU-підписи (§12 ТЗ): callback-дія від підпису не залежить.
    '💡 Проверить сейчас': 'check',
    '📅 График сегодня': 'today',
    '📆 График на завтра': 'tomorrow',
    '📍 Мои адреса': 'addresses',
    '🔦 Почему нет света?': 'why',
    '🔔 Настройки': 'settings',
    '☰ Ещё': 'more',
    '💛 Поддержать': 'support',
  };

  async function screenCheck(ctx: Context): Promise<void> {
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    await reply(ctx, t.SIGNATURES.check);
    if (queues.length === 0) {
      await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: queueGridKb(settings.queues) });
      return;
    }
    const day = await schedules.today();
    const nowMin = toMinutes(hhmmKyiv());
    const updated = schedules.updatedLabel(day);
    const blocks: string[] = [t.checkHeader(hhmmKyiv(), updated)];
    let anyPower = false;
    for (const q of queues) {
      const ranges = day?.ranges[q] ?? [];
      const title = queueTitle(q, addresses, lang);
      const st = currentStatus(nowMin, ranges);
      if (st.kind === 'power') {
        anyPower = true;
        const powerIs = lang === 'ru' ? 'Свет есть' : 'Світло є';
        const nextOut = lang === 'ru' ? 'Следующее отключение' : 'Наступне відключення';
        const noMore = lang === 'ru'
          ? 'По графику сегодня больше отключений нет'
          : 'За графіком сьогодні більше відключень немає';
        blocks.push(
          st.next
            ? `${title}: 🟢 ${powerIs}. ${nextOut} ${fromMinutes(st.next.startMin)}–${fromMinutes(st.next.endMin)}`
            : `${title}: 🟢 ${powerIs}. ${noMore}`,
        );
        if (st.next && isWithin30Min(nowMin, st.next.startMin)) {
          blocks.push(t.checkSoonNote(fromMinutes(st.next.startMin)));
        }
      } else {
        const until = fromMinutes(st.untilMin);
        const noLight = lang === 'ru' ? 'Света нет до' : 'Немає світла до';
        let line = `${title}: 🔴 ${noLight} ${until}`;
        if (st.lightUntilMin !== null && st.lightUntilMin < 1440) {
          line += lang === 'ru'
            ? `, дальше свет до ${fromMinutes(st.lightUntilMin)}`
            : `, далі світло до ${fromMinutes(st.lightUntilMin)}`;
        } else if (st.lightUntilMin === 1440) {
          line += lang === 'ru'
            ? ', дальше по графику без отключений до конца дня'
            : ', далі за графіком без відключень до кінця дня';
        }
        blocks.push(line);
        blocks.push(t.checkOutageGiveLight(until));
      }
    }
    if (anyPower) blocks.push(t.CHECK_POWER_FOOTER);
    await reply(ctx, blocks.join('\n\n'), { reply_markup: deviationKb(queues, lang) });
  }

  async function screenToday(ctx: Context): Promise<void> {
    const t = getT(await langOf(ctx));
    await reply(ctx, t.SIGNATURES.today);
    await sendDayScreen(ctx, 'today');
  }

  async function screenTomorrow(ctx: Context): Promise<void> {
    const t = getT(await langOf(ctx));
    await reply(ctx, t.SIGNATURES.tomorrow);
    await sendDayScreen(ctx, 'tomorrow');
  }

  /** Тіло екрана «сьогодні/завтра» (§9.3/§9.4) без заголовка-«підпису». */
  async function sendDayScreen(ctx: Context, which: 'today' | 'tomorrow'): Promise<void> {
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    if (queues.length === 0) {
      await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: queueGridKb(settings.queues) });
      return;
    }
    const date = which === 'today' ? dateKyiv() : addDays(dateKyiv(), 1);
    const dayForDate = which === 'today' ? await schedules.today() : await schedules.tomorrow();

    if (which === 'tomorrow' && !dayForDate) {
      // §9.4: офіційного графіка ще немає — чесна оцінка за історією.
      const todayDay = await schedules.today();
      const todayHadOutage = queues.some((q) => (todayDay?.ranges[q] ?? []).length > 0);
      const history = await loadHistoryDays(
        pool,
        addDays(dateKyiv(), -10),
        addDays(dateKyiv(), -1),
      );
      const stats = computeOutageStats(history);
      await reply(
        ctx,
        `${t.tomorrowHeader(formatDateHuman(date, lang))}\n\n${t.tomorrowNone(todayHadOutage, stats)}`,
      );
      return;
    }
    const updated = schedules.updatedLabel(dayForDate);
    const updatedWord = lang === 'ru' ? 'обновлено' : 'оновлено';
    const headerBase =
      which === 'today'
        ? t.todayHeader(formatDateHuman(dayForDate?.date ?? date, lang), updated)
        : `${t.tomorrowHeader(formatDateHuman(dayForDate?.date ?? date, lang))}${updated ? ` · ${updatedWord} ${updated}` : ''}`;
    const body = dayBody(dayForDate, { queues, addresses }, {
      view: settings.scheduleView,
      quietDays: settings.quietDays,
      header: headerBase,
      lang,
    });
    await reply(ctx, body);
  }

  async function screenAddresses(ctx: Context): Promise<void> {
    const userId = ctx.from!.id;
    const lang = await langOf(ctx);
    const t = getT(lang);
    const addresses = await listUserAddresses(pool, userId);
    if (addresses.length === 0) {
      await reply(ctx, t.ADDRESSES_EMPTY);
      return;
    }
    const head = lang === 'ru' ? '📍 Мои адреса' : '📍 Мої адреси';
    const queueWord = lang === 'ru' ? 'очередь' : 'черга';
    const lines = [head, ''];
    for (const a of addresses) {
      lines.push(
        `${labelDisplay(a.label, lang)}: ${a.city}, ${a.street}, ${a.house} · ${queueWord} ${a.queue ?? '—'}`,
      );
      if (!a.exact) lines.push(t.HOUSE_NOT_IN_LISTS);
      lines.push('');
    }
    lines.push(t.ADDRESSES_ADD_HINT);
    // Етап 10 (ТЗ §4.4): після списку — «📤 Сусідам» і web_app-кнопка
    // «🖨 Оголошення для під'їзду» на першу адресу з чергою.
    const posterUrl = posterLinkFor(addresses, []);
    await reply(ctx, lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd(), {
      reply_markup: addressListKb(addresses, lang, {
        shareUrl: neighborsShareUrl(lang),
        posterUrl: posterUrl || undefined,
      }),
    });
  }

  async function screenWhy(ctx: Context): Promise<void> {
    const userId = ctx.from!.id;
    const lang = await langOf(ctx);
    const t = getT(lang);
    const addresses = await listUserAddresses(pool, userId);
    if (addresses.length === 0) {
      await reply(ctx, t.WHY_NO_ADDRESS);
      return;
    }
    const day = await schedules.today();
    const nowMin = toMinutes(hhmmKyiv());
    // §9.9: заголовок «підпис» — частина того ж повідомлення.
    const head = lang === 'ru' ? '🔦 Почему нет света?' : '🔦 Чому немає світла?';
    const blocks: string[] = [head, ''];
    const queues: QueueId[] = [];
    let repairsFreshAt: Date | null = null;
    for (const a of addresses) {
      // §9.9: «📍 🏠 Дім: …»; у автоназві «📍 Адреса N» 📍 уже є — не дублюємо.
      const disp = labelDisplay(a.label, lang);
      blocks.push(`${disp.startsWith('📍') ? '' : '📍 '}${disp}: ${a.city}, ${a.street}, ${a.house}`);
      // §9.9 (етап 5): блок ремонту/аварії за даними ЗОЕ; сервіс ненадійний —
      // помилка/недоступність = просто без блоку (§3.4).
      const reason = repairs
        ? await repairs.current(a.city, a.street, a.house).catch(() => null)
        : null;
      if (reason && reasonsFresh(reason)) {
        // термінові/аварійні — показуємо завжди; планові — лише якщо тривають
        // зараз (to ще не минув).
        if (reason.type) {
          blocks.push(
            t.WHY_REPAIR(
              repairKindLabel(reason.type, lang),
              reason.to ?? '16:00',
            ),
          );
        }
        if (!repairsFreshAt || reason.fetchedAt > repairsFreshAt) repairsFreshAt = reason.fetchedAt;
      }
      const q = a.queue;
      if (!q) continue;
      queues.push(q);
      const st = currentStatus(nowMin, day?.ranges[q] ?? []);
      blocks.push(
        st.kind === 'outage'
          ? t.WHY_OUTAGE(fromMinutes(st.untilMin), q)
          : t.WHY_POWER,
      );
      blocks.push('');
    }
    if (repairsFreshAt) {
      blocks.push(t.WHY_REPAIRS_UPDATED(hhmmKyiv(repairsFreshAt)));
    }
    await reply(
      ctx,
      blocks.join('\n').trimEnd(),
      queues.length > 0 ? { reply_markup: deviationKb(queues, lang) } : undefined,
    );
  }

  async function screenMore(ctx: Context): Promise<void> {
    const lang = await langOf(ctx);
    await reply(ctx, lang === 'ru' ? '☰ Ещё' : '☰ Ще', {
      reply_markup: moreKb(config.SUPPORT_URL, lang),
    });
  }

  // --- Налаштування (§6.2, етап 6) ---------------------------------------------------------

  /** §6.2: екран — ОДНО повідомлення з текстом §9.10 і inline-сіткою 10 рядів. */
  async function screenSettings(ctx: Context): Promise<void> {
    const user = await getUser(pool, ctx.from!.id);
    const settings = loadSettings(user?.settings);
    const t = getT(settings.lang ?? 'uk');
    await reply(ctx, t.settingsText(settings), {
      reply_markup: settingsKb(settings, settings.lang ?? 'uk'),
    });
  }

  /**
   * §6.2: будь-яка зміна опції редагує те саме повідомлення налаштувань
   * (текст + підписи кнопок), без нових повідомлень і без звуку.
   */
  async function redrawSettings(ctx: Context, userId: number): Promise<void> {
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const t = getT(settings.lang ?? 'uk');
    await safeEdit(ctx, t.settingsText(settings), {
      reply_markup: settingsKb(settings, settings.lang ?? 'uk'),
    });
  }

  bot.on('message:text', async (ctx, next) => {
    if (!isPrivate(ctx) || !ctx.from) return next();
    const text = ctx.msg.text.trim();
    const action = MENU[text];
    if (action) {
      // Кнопка меню під час FSM-стану (напр., перейменування) — скидаємо стан,
      // інакше наступний вільний текст хибно спрацює як назва адреси.
      await setState(pool, ctx.from.id, null);
      const lang = await langOf(ctx);
      const t = getT(lang);
      switch (action) {
        case 'check':
          await screenCheck(ctx);
          return;
        case 'today':
          await screenToday(ctx);
          return;
        case 'tomorrow':
          await screenTomorrow(ctx);
          return;
        case 'addresses':
          await screenAddresses(ctx);
          return;
        case 'why':
          await screenWhy(ctx);
          return;
        case 'more':
          await screenMore(ctx);
          return;
        case 'support':
          await reply(ctx, t.SUPPORT_TEXT, {
            reply_markup: supportKb(config.SUPPORT_URL, lang),
          });
          return;
        case 'settings':
          await screenSettings(ctx);
          return;
        case 'map': {
          // §11.2: WebApp-кнопка на екран «Карта» мінізастосунка. Якщо
          // WEBAPP_BASE_URL не налаштовано — чесна заглушка.
          const base = config.WEBAPP_BASE_URL.replace(/\/$/, '');
          if (!base) {
            await reply(ctx, t.NOT_READY);
            return;
          }
          await reply(ctx, t.MAP_OPEN, {
            reply_markup: new InlineKeyboard().webApp(t.MAP_OPEN_BTN, `${base}/webapp/?screen=map`),
          });
          return;
        }
        case 'stub':
          await reply(ctx, t.NOT_READY);
          return;
      }
    }
    return next();
  });

  // --- FSM: назва адреси, перейменування, зворотній зв'язок ------------------------------

  bot.on('message:text', async (ctx, next) => {
    if (!isPrivate(ctx) || !ctx.from) return next();
    const state = await readState(ctx);
    const text = ctx.msg.text.trim();
    if (!state) return next();
    const t = getT(await langOf(ctx));

    if (state.mode === 'label' || state.mode === 'rename') {
      const label = text.slice(0, 32);
      if (!label) {
        await reply(ctx, state.mode === 'rename' ? t.RENAME_PROMPT : t.CUSTOM_LABEL_PROMPT);
        return;
      }
      // Якщо рядок не оновився (адресу видалено, хибний id) — не брехати
      // «Готово», а сказати правду і вийти зі стану.
      const ok = await renameUserAddress(pool, state.addressId, label);
      await setState(pool, ctx.from.id, null);
      if (!ok) {
        logger.warn(
          { userId: ctx.from.id, addressId: state.addressId, label },
          'перейменування: адресу не знайдено (no-op UPDATE)',
        );
        await reply(ctx, t.RENAME_FAILED);
        await screenAddresses(ctx);
        return;
      }
      await reply(ctx, t.LABEL_SAVED(label));
      await screenAddresses(ctx);
      return;
    }

    if (state.mode === 'feedback') {
      await setState(pool, ctx.from.id, null);
      logger.info({ userId: ctx.from.id, text }, 'зворотній звʼязок');
      await reply(ctx, t.FEEDBACK_DONE);
      // Копія розробнику (FEEDBACK_CHAT_ID у .env); помилки доставки не
      // показуємо користувачу — фідбек уже підтверджено.
      if (config.FEEDBACK_CHAT_ID) {
        const uname = ctx.from.username ? `@${ctx.from.username}` : '—';
        await ctx.api
          .sendMessage(
            config.FEEDBACK_CHAT_ID,
            `📬 Зворотній звʼязок від ${ctx.from.id} (${uname}):\n${text}`,
          )
          .catch((e: unknown) =>
            logger.warn({ err: String(e) }, 'не вдалося надіслати фідбек розробнику'),
          );
      }
      return;
    }

    return next();
  });

  // --- пошук адреси вільним текстом (§8) ---------------------------------------------------

  bot.on('message:text', async (ctx, next) => {
    if (!isPrivate(ctx) || !ctx.from) return next();
    const text = ctx.msg.text.trim();
    const parsed = parseAddressQuery(text);
    if (!parsed) return next(); // далі — §9.14 «не зрозумів»
    const lang = await langOf(ctx);
    const t = getT(lang);

    const index = await getIndex();
    const matches = index.lookup(parsed);
    if (matches.length === 0) {
      await setState(pool, ctx.from.id, null);
      await reply(ctx, t.NOT_FOUND, { reply_markup: notFoundKb(lang) });
      return;
    }
    if (matches.length === 1) {
      await showCard(ctx, matches, 0);
      return;
    }
    await setState(pool, ctx.from.id, { mode: 'pick', matches });
    await reply(ctx, t.PICK_STREETS, { reply_markup: pickKb(matches) });
  });

  // §9.14: не зрозумів.
  bot.on('message:text', async (ctx, next) => {
    if (!isPrivate(ctx) || !ctx.from) return next();
    await reply(ctx, getT(await langOf(ctx)).NOT_UNDERSTOOD);
  });

  /** Картка адреси (§9.7.1): показ + зберігання FSM-стану. */
  async function showCard(ctx: Context, matches: AddressMatch[], index: number): Promise<void> {
    const m = matches[index]!;
    const lang = await langOf(ctx);
    const t = getT(lang);
    await setState(pool, ctx.from!.id, { mode: 'card', matches, index });
    const day = await schedules.today();
    const ranges = day?.ranges[m.queue] ?? [];

    const yourQueue = lang === 'ru' ? 'Ваша очередь' : 'Ваша черга';
    const todayBySchedule = lang === 'ru' ? 'Сегодня по графику:' : 'Сьогодні за графіком:';
    const lines: string[] = [];
    lines.push(`${m.exact ? '📍 ' : ''}${m.city}, ${m.street}, ${m.house}`);
    lines.push(`${yourQueue}: ${m.queue}`);
    lines.push('');
    if (!m.exact) {
      lines.push(t.NOT_EXACT_NOTE);
      lines.push('');
    }
    // §9.7.1 (етап 5): рядок ремонту за даними ЗОЕ; сервіс ненадійний —
    // помилка/недоступність = «немає» (§3.4).
    const reason = repairs
      ? await repairs.current(m.city, m.street, m.house).catch(() => null)
      : null;
    lines.push(
      reason?.type && reasonsFresh(reason)
        ? t.CARD_REPAIR(repairKindLabel(reason.type, lang), reason.to ?? '16:00')
        : t.NO_REPAIRS,
    );
    lines.push('');
    if (day) {
      lines.push(todayBySchedule);
      lines.push(
        ranges.length > 0
          ? `🔴 ${m.queue}: ${fmtRanges(ranges)}`
          : formatNoOutageLine(m.queue, lang),
      );
      lines.push('');
    }
    lines.push(m.exact ? t.SAVE_HINT : t.NEARBY_HINT);
    await reply(ctx, lines.join('\n'), { reply_markup: cardKb(index, m.exact, lang) });
  }

  // --- callback-и ----------------------------------------------------------------------

  bot.on('callback_query:data', async (ctx, next) => {
    const data = ctx.callbackQuery?.data;
    if (!data || !ctx.from) return next();
    const userId = ctx.from.id;
    const answer = (text?: string) => ctx.answerCallbackQuery(text).catch(() => undefined);
    // Етап 7: мова користувача для всіх гілок-відповідей (§12 ТЗ).
    const lang = await langOf(ctx);
    const t = getT(lang);

    // §6.3: перемикання черги — одразу зберігаємо, перемальовуємо сітку,
    // надсилаємо графік на сьогодні для нового набору.
    if (data.startsWith('q:')) {
      const q = data.slice(2);
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      const nextQueues = settings.queues.includes(q as QueueId)
        ? settings.queues.filter((x) => x !== q)
        : [...settings.queues, q as QueueId];
      await patchSettings(pool, userId, { queues: nextQueues });
      await answer();
      try {
        await ctx.editMessageReplyMarkup({ reply_markup: queueGridKb(nextQueues) });
      } catch { /* message не редагується — не істотно */ }
      // Графік на сьогодні для нового набору черг (§6.3).
      const addresses = await listUserAddresses(pool, userId);
      const merged = mergedQueues(nextQueues, addresses.map((a) => a.queue));
      if (merged.length > 0) {
        const day = await schedules.today();
        const updated = schedules.updatedLabel(day);
        const header = t.todayHeader(
          formatDateHuman(day?.date ?? dateKyiv(), settings.lang ?? 'uk'),
          updated,
        );
        await ctx.api.sendMessage(
          ctx.chat!.id,
          dayBody(day, { queues: merged, addresses }, {
            view: settings.scheduleView,
            quietDays: settings.quietDays,
            header,
            lang: settings.lang ?? 'uk',
          }),
          SILENT,
        );
      }
      return;
    }

    // §9.1 msg3: нагадування перед відключенням.
    if (data.startsWith('rem:')) {
      const offsets = data === 'rem:30' ? [30] : data === 'rem:10' ? [10] : [];
      await patchSettings(pool, userId, { reminderOffsets: offsets });
      await answer('Готово');
      await dropKb(ctx);
      return;
    }

    // --- Етап 6: Налаштування (§6.2–6.6) ------------------------------------------------

    // §6.2: головна сітка налаштувань. Тогли/цикли редагують те саме
    // повідомлення; «Мої черги» — окреме нове повідомлення (§6.3).
    if (data.startsWith('set:')) {
      const item = data.slice(4);
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      switch (item) {
        case 'queues':
          // §6.3: окреме повідомлення з сіткою черг (не редагування).
          await answer();
          await reply(ctx, t.QUEUE_PICK, { reply_markup: queueGridKb(settings.queues) });
          return;
        case 'reminders':
          await answer();
          await safeEdit(ctx, t.remindersText(settings), {
            reply_markup: remindersKb(settings, settings.lang ?? 'uk'),
          });
          return;
        case 'quiet':
          await answer();
          await safeEdit(ctx, t.QUIET_TEXT, {
            reply_markup: quietKb(settings.quietFrom !== null, settings.lang ?? 'uk'),
          });
          return;
        case 'view':
          await answer();
          await safeEdit(ctx, t.viewText(settings.scheduleView), {
            reply_markup: viewKb(settings.scheduleView, settings.lang ?? 'uk'),
          });
          return;
        case 'back':
          // §6.4/§6.5: «⬅️ Назад» редагує повідомлення назад у §9.10.
          await answer();
          await redrawSettings(ctx, userId);
          return;
        case 'morningBrief':
          await patchSettings(pool, userId, { morningBrief: !settings.morningBrief });
          break;
        case 'quietDays':
          await patchSettings(pool, userId, { quietDays: !settings.quietDays });
          break;
        case 'weeklySummary':
          await patchSettings(pool, userId, { weeklySummary: !settings.weeklySummary });
          break;
        case 'pinnedStatus': {
          const next = !settings.pinnedStatus;
          await patchSettings(pool, userId, { pinnedStatus: next });
          // §10.10: вимкнено — прибираємо особисте повідомлення статусу з
          // автооновлення (у групах керує engine через statusMsgBy).
          if (!next) await setChatState(pool, userId, 'statusMsg', null);
          break;
        }
        case 'cleanupOldChanges':
          await patchSettings(pool, userId, { cleanupOldChanges: !settings.cleanupOldChanges });
          break;
        case 'neighborQuestions':
          await patchSettings(pool, userId, { neighborQuestions: !settings.neighborQuestions });
          break;
        case 'changeButtons':
          // Кнопки «Попередити сусідів»/«У чат будинку» — дії етапу 7.
          await patchSettings(pool, userId, { changeButtons: !settings.changeButtons });
          break;
        case 'sound': {
          // Цикл: усі зміни → лише важливе → вимкнено → усі зміни (§6.2).
          const nextMode =
            settings.soundMode === 'all'
              ? 'important'
              : settings.soundMode === 'important'
                ? 'off'
                : 'all';
          await patchSettings(pool, userId, { soundMode: nextMode });
          break;
        }
        case 'return': {
          // Цикл: за 10 → 20 → 30 → 60 → вимкнено → за 10 (§6.2).
          const offs = [10, 20, 30, 60];
          if (!settings.returnReminder) {
            await patchSettings(pool, userId, { returnReminder: true });
          } else {
            const i = offs.indexOf(settings.returnOffset);
            if (i === -1 || i === offs.length - 1) {
              await patchSettings(pool, userId, { returnReminder: false });
            } else {
              await patchSettings(pool, userId, { returnOffset: offs[i + 1]! });
            }
          }
          break;
        }
        default:
          return next();
      }
      await answer();
      await redrawSettings(ctx, userId);
      return;
    }

    // §6.4: ⏰ — мультивибір нагадувань перед відключенням; 💡 — один offset
    // перед поверненням (`retr:0` = «у момент»); повторний тап 💡 вимикає.
    if (data.startsWith('remt:') || data.startsWith('retr:')) {
      const off = Number(data.slice(data.indexOf(':') + 1));
      const valid = data.startsWith('remt:') ? [10, 20, 30, 60] : [0, 10, 20, 30, 60];
      if (!valid.includes(off)) return answer();
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      if (data.startsWith('remt:')) {
        const nextOffsets = settings.reminderOffsets.includes(off)
          ? settings.reminderOffsets.filter((o) => o !== off)
          : [...settings.reminderOffsets, off].sort((a, b) => a - b);
        await patchSettings(pool, userId, { reminderOffsets: nextOffsets });
      } else {
        const on = settings.returnReminder && settings.returnOffset === off;
        await patchSettings(pool, userId, { returnReminder: !on, returnOffset: off });
      }
      await answer();
      const fresh = loadSettings((await getUser(pool, userId))?.settings);
      await safeEdit(ctx, t.remindersText(fresh), {
        reply_markup: remindersKb(fresh, fresh.lang ?? 'uk'),
      });
      return;
    }

    // §6.5: години — ПОЧАТОК тихого режиму (кінець завжди 06:00). Вибір
    // години зберігає й повертає на екран налаштувань (§6.2).
    if (data.startsWith('quiet:')) {
      const arg = data.slice(6);
      if (arg === 'off') {
        await patchSettings(pool, userId, { quietFrom: null, quietTo: null });
      } else {
        const h = Number(arg);
        if (!Number.isInteger(h) || h < 0 || h > 23) return answer();
        await patchSettings(pool, userId, {
          quietFrom: `${String(h).padStart(2, '0')}:00`,
          quietTo: '06:00',
        });
      }
      await answer();
      await redrawSettings(ctx, userId);
      return;
    }

    // §6.6: вигляд графіка — зберігає й перемальовує екран §9.10.3.
    if (data.startsWith('view:')) {
      const v = Number(data.slice(5));
      if (v !== 1 && v !== 2 && v !== 3) return answer();
      await patchSettings(pool, userId, { scheduleView: v });
      await answer();
      await safeEdit(ctx, t.viewText(v as 1 | 2 | 3), {
        reply_markup: viewKb(v as 1 | 2 | 3),
      });
      return;
    }

    // §8.2.2: вибір із кількох збігів.
    if (data.startsWith('pick:')) {
      const state = await readState(ctx);
      if (!state || state.mode !== 'pick') return answer();
      const i = Number(data.slice(5));
      const m = state.matches[i];
      if (!m) return answer();
      await showCard(ctx, state.matches, i);
      return;
    }

    // §8.3: збереження адреси з картки.
    if (data.startsWith('save:')) {
      const state = await readState(ctx);
      if (!state || (state.mode !== 'card' && state.mode !== 'pick')) return answer();
      const i = Number(data.slice(5));
      const m = state.matches[i];
      if (!m) return answer();
      const existing = await listUserAddresses(pool, userId);
      if (existing.length >= 10) {
        await answer(t.LIMIT_10);
        return;
      }
      const n = await nextAddressNumber(pool, userId);
      const label = t.ADDRESS_N(n);
      const id = await saveUserAddress(pool, {
        userId,
        label,
        city: m.city,
        street: m.street,
        house: m.house,
        queue: m.queue,
        exact: m.exact,
      });
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      const queues = mergedQueues(settings.queues, [
        ...existing.map((a) => a.queue),
        m.queue,
      ]);
      await answer(t.ADDRESS_SAVED);
      await safeEdit(ctx, t.savedText(label, m.city, m.street, m.house, queues), {
        reply_markup: savedLabelKb(id, settings.lang ?? 'uk'),
      });
      await setState(pool, userId, null);
      return;
    }

    // §8.3: назва збереженої адреси.
    if (data.startsWith('lbl:')) {
      const parsed = parseLabelCallback(data);
      if (!parsed) return answer();
      const { id, kind } = parsed;
      const addresses = await listUserAddresses(pool, userId);
      const a = addresses.find((x) => x.id === id);
      if (!a) return answer();
      if (kind === 'c') {
        await setState(pool, userId, { mode: 'label', addressId: id });
        await answer();
        await reply(ctx, t.CUSTOM_LABEL_PROMPT);
        return;
      }
      const labels =
        (await langOf(ctx)) === 'ru'
          ? { h: 'Дом', p: 'Родители', w: 'Работа', d: 'Дача' }
          : { h: 'Дім', p: 'Батьки', w: 'Робота', d: 'Дача' };
      const label = labels[kind as 'h' | 'p' | 'w' | 'd'] ?? a.label;
      await renameUserAddress(pool, id, label);
      await answer();
      await dropKb(ctx);
      await reply(ctx, t.LABEL_SAVED(label));
      return;
    }

    // §9.7.3: видалення адреси (без підтвердження).
    if (data.startsWith('adel:')) {
      const id = Number(data.slice(5));
      await deleteUserAddress(pool, id);
      await answer(t.ADDRESS_DELETED);
      const addresses = await listUserAddresses(pool, userId);
      if (addresses.length === 0) {
        await safeEdit(ctx, t.ADDRESSES_EMPTY);
        await dropKb(ctx);
      } else {
        const lang = await langOf(ctx);
        const lines = [lang === 'ru' ? '📍 Мои адреса' : '📍 Мої адреси', ''];
        const queueWord = lang === 'ru' ? 'очередь' : 'черга';
        for (const a of addresses) {
          lines.push(
            `${labelDisplay(a.label, lang)}: ${a.city}, ${a.street}, ${a.house} · ${queueWord} ${a.queue ?? '—'}`,
          );
          if (!a.exact) lines.push(t.HOUSE_NOT_IN_LISTS);
          lines.push('');
        }
        lines.push(t.ADDRESSES_ADD_HINT);
        await safeEdit(ctx, lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd(), {
          reply_markup: addressListKb(addresses, lang),
        });
      }
      return;
    }

    // §9.7.3: перейменування. ВАЖЛИВО: 'arename:' — 8 символів, slice(7)
    // давав ':2' → NaN → тихий no-op (баг 17.12.2026).
    if (data.startsWith('arename:')) {
      const id = Number(data.slice('arename:'.length));
      if (!Number.isInteger(id) || id <= 0) return answer();
      await setState(pool, userId, { mode: 'rename', addressId: id });
      await answer();
      await reply(ctx, t.RENAME_PROMPT);
      return;
    }

    // §9.7.1: «Це не моя адреса» — прибираємо картку.
    if (data === 'notmine') {
      await setState(pool, userId, null);
      await answer();
      await dropKb(ctx);
      return;
    }

    // §9.9/§9.18: позначки відхилень.
    if (data.startsWith('dev:')) {
      const [, kindStr, q] = data.split(':');
      const kind = kindStr === 'no' ? 'no_power' : 'power_back';
      if (!q) return answer();
      const dup = await hasRecentDeviation(pool, userId, q as QueueId, kind);
      if (dup) {
        await answer(t.DEVIATION_DUP);
        return;
      }
      // §9.16: якщо для цієї черги є збережена адреса — прив'язуємо запис.
      const addresses = await listUserAddresses(pool, userId);
      const addr = addresses.find((a) => a.queue === q);
      await insertDeviation(pool, userId, q as QueueId, kind, addr?.id ?? null);
      await answer();
      const hhmm = hhmmKyiv();
      await reply(
        ctx,
        kind === 'no_power'
          ? t.DEVIATION_NO_POWER(q as QueueId, hhmm)
          : t.DEVIATION_POWER_BACK(q as QueueId, hhmm),
      );
      return;
    }

    // §10.9/§10.14: відповідь на питання сусідів («А у вас?»).
    if (data.startsWith('nb:')) {
      const [, kindStr, q] = data.split(':');
      const kind = kindStr === 'no' ? 'no_power' : 'power_back';
      if (!q) return answer();
      const dup = await hasRecentDeviation(pool, userId, q as QueueId, kind);
      if (!dup) {
        // Відхилення записуємо так само, як звичайну позначку (§9.18).
        const addresses = await listUserAddresses(pool, userId);
        const addr = addresses.find((a) => a.queue === q);
        await insertDeviation(pool, userId, q as QueueId, kind, addr?.id ?? null);
      }
      await answer();
      // §10.14: подяка без звуку й без кнопок; розширена — якщо за тиждень
      // уже є 2+ відповіді.
      const week = await listDeviations(pool, userId, 7);
      await reply(ctx, week.length >= 2 ? t.THANKS_EXTENDED : t.THANKS_SHORT);
      return;
    }

    // «Чому немає світла?» з інлайн-кнопок.
    if (data === 'why') {
      await answer();
      await screenWhy(ctx);
      return;
    }

    // «☰ Ще».
    if (data.startsWith('more:')) {
      const item = data.slice(5);
      if (item === 'help') {
        await answer();
        await reply(ctx, t.helpText(config.BOT_USERNAME), {
          parse_mode: 'Markdown',
          reply_markup: supportKb(config.SUPPORT_URL, lang),
        });
        return;
      }
      if (item === 'feedback') {
        await setState(pool, userId, { mode: 'feedback' });
        await answer();
        await reply(ctx, t.FEEDBACK_PROMPT);
        return;
      }
      if (item === 'lang') {
        await answer();
        await reply(ctx, t.LANG_SCREEN, { reply_markup: langSwitchKb() });
        return;
      }
      if (item === 'stat') {
        // §9.11.1: статистика відключень за 7/30 днів для ваших черг.
        const { settings, queues } = await userQueues(ctx);
        if (queues.length === 0) {
          await answer();
          await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: queueGridKb(settings.queues) });
          return;
        }
        const today = dateKyiv();
        const [days7, days30] = await Promise.all([
          loadHistoryDays(pool, addDays(today, -7), addDays(today, -1)),
          loadHistoryDays(pool, addDays(today, -30), addDays(today, -1)),
        ]);
        await answer();
        await reply(
          ctx,
          t.statsText(
            queues,
            outageHoursForQueues(days7, queues),
            outageHoursForQueues(days30, queues),
          ),
        );
        return;
      }
      if (item === 'share') {
        // §9.11.4: той самий екран, що й /share.
        await answer();
        await shareScreen(ctx);
        return;
      }
      await answer();
      await reply(ctx, t.NOT_READY);
      return;
    }

    // §9.16: «📄 Скласти звернення» — текст звернення до ЗОЕ/НКРЕКП.
    if (data === 'appeal') {
      const rows = await listDeviations(pool, userId, 30);
      const items = deviationItems(rows);
      const addresses = await listUserAddresses(pool, userId);
      const a = addresses.find((x) => x.queue) ?? addresses[0] ?? null;
      const queue = a?.queue ?? items[0]?.queue ?? '—';
      const appealRows = items.map((d) => {
        const time = d.end ? `${d.at}–${d.end}` : d.at;
        const note =
          lang === 'ru' ? '(по графику должно было быть светло)' : '(за графіком мало бути світло)';
        return `- ${time} ${note}`;
      });
      await answer();
      await reply(
        ctx,
        t.appealText(
          a ? `${a.city}, ${a.street}, ${a.house}` : '—',
          String(queue),
          appealRows,
        ),
      );
      return;
    }

    // §5.1 `site`: кнопки короткого екрана «що вміє бот».
    if (data.startsWith('site:')) {
      const item = data.slice(5);
      await answer();
      if (item === 'today') await screenToday(ctx);
      else if (item === 'addresses') await screenAddresses(ctx);
      else if (item === 'settings') await screenSettings(ctx);
      return;
    }

    // §6.8: «🏠 У чат будинку» — список груп, де є бот.
    if (data === 'home:pick') {
      await answer();
      const groups =
        (await getAppState<Record<string, { title: string }>>(pool, 'knownGroups')) ?? {};
      const entries = Object.entries(groups);
      if (entries.length === 0) {
        await reply(ctx, t.homeChatAdd(config.BOT_USERNAME));
        return;
      }
      const kb = new InlineKeyboard();
      for (const [chatId, g] of entries) {
        kb.text(g.title || `Чат ${chatId}`, `home:send:${chatId}`).row();
      }
      await reply(ctx, t.HOME_CHAT_PICK, { reply_markup: kb });
      return;
    }

    // §6.8: надіслати обраній групі картку з кнопкою підписки.
    if (data.startsWith('home:send:')) {
      const chatId = Number(data.slice('home:send:'.length));
      const { queues } = await userQueues(ctx);
      const q = queues[0];
      if (!q || !Number.isFinite(chatId)) {
        await answer();
        return;
      }
      const day = await schedules.today();
      const card = `${t.inlineQueueTitle(q)}\n${t.inlineQueueDesc(day?.ranges[q] ?? [])}`;
      const kb = new InlineKeyboard().url(
        t.INLINE_SUBSCRIBE,
        `https://t.me/${config.BOT_USERNAME}?start=${q}`,
      );
      await answer();
      try {
        await ctx.api.sendMessage(chatId, card, { reply_markup: kb });
      } catch (err) {
        logger.debug({ err: String(err) }, 'надсилання картки в групу пропущено');
        await ctx.api
          .sendMessage(
            ctx.chat!.id,
            lang === 'ru'
              ? 'Не удалось отправить — проверьте, что бот в этом чате.'
              : 'Не вдалося надіслати — перевірте, що бот у цьому чаті.',
          )
          .catch(() => undefined);
      }
      return;
    }

    // Етап 10 (ТЗ §11.3): постер — у старих повідомленнях кнопка ще
    // callback-на; відповідаємо web_app-кнопкою на публічну /poster/.
    if (data === 'stub:poster') {
      await answer();
      const lang = await langOf(ctx);
      const tt = getT(lang);
      const { addresses, queues } = await userQueues(ctx);
      const posterUrl = posterLinkFor(addresses, queues);
      if (posterUrl) {
        await reply(ctx, tt.POSTER_OPEN, {
          reply_markup: new InlineKeyboard().webApp(
            lang === 'ru' ? '🖨 Объявление для подъезда' : "🖨 Оголошення для під'їзду",
            posterUrl,
          ),
        });
      } else {
        await reply(ctx, tt.NOT_READY);
      }
      return;
    }

    // Етап 11: канал — поки заглушка.
    if (data === 'stub:channel') {
      await answer();
      await reply(ctx, t.NOT_READY);
      return;
    }

    return next();
  });

  // --- §6.7: inline-режим (картки черги/будинку) ---------------------------------------

  bot.on('inline_query', async (ctx) => {
    const query = (ctx.inlineQuery?.query ?? '').trim();
    if (!query) return;
    // Етап 7: мова користувача, що ввів запит (§6.7; типово 'uk').
    const t = getT(await langOf(ctx));
    const day = await schedules.today().catch(() => null);
    const results: InlineArticle[] = [];

    // Запит-черга: `5.2` або кілька (`5.2-6.1`).
    const found = [...new Set(query.match(/\d\.\d/g) ?? [])];
    const qs = found.filter((q) => (ALL_QUEUES as string[]).includes(q)) as QueueId[];
    if (qs.length > 0 && qs.length === found.length) {
      for (const q of qs.slice(0, 10)) {
        const desc = t.inlineQueueDesc(day?.ranges[q] ?? []);
        results.push(
          InlineQueryResultBuilder.article(`q-${q}`, t.inlineQueueTitle(q), {
            description: desc,
            reply_markup: new InlineKeyboard().url(
              t.INLINE_SUBSCRIBE,
              `https://t.me/${config.BOT_USERNAME}?start=${q}`,
            ),
          }).text(`${t.inlineQueueTitle(q)}\n${desc}`),
        );
      }
    } else {
      // Запит-адреса: вулиця + номер будинку (§6.7).
      const parsed = parseAddressQuery(query);
      if (parsed) {
        const index = await getIndex().catch(() => null);
        const matches = index ? index.lookup(parsed) : [];
        for (const [i, m] of matches.slice(0, 10).entries()) {
          const desc = t.inlineBuildingDesc(m.street, m.house, m.queue, day?.ranges[m.queue] ?? []);
          results.push(
            InlineQueryResultBuilder.article(`addr-${i}`, `${m.street}, ${m.house}`, {
              description: desc,
              reply_markup: new InlineKeyboard().url(
                t.INLINE_SUBSCRIBE_ADDRESS,
                `https://t.me/${config.BOT_USERNAME}?start=${encodeURIComponent(`${m.street} ${m.house}`)}`,
              ),
            }).text(desc),
          );
        }
      }
    }
    // §6.7: без персональних даних; кеш 60 с, щоб не бʼяти в джерела.
    await ctx.answerInlineQuery(results, { cache_time: 60 }).catch(() => undefined);
  });

  // Прогрів кешу індексу адрес на старті: перший пошук не чекає навантаження
  // з БД і побудову (~20 мс + запит). Помилки ігноруємо — повтор на першому запиті.
  void getIndex().catch(() => undefined);
}
