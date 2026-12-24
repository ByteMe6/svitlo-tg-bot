// Екрани бота, етапи 4 і 7 (ТЗ §4–§6, §8, §9, §9.15–9.17): меню, графіки,
// адреси, FSM, /status, /deviations, /share, /queues, deep-link'и §5.1,
// inline-режим §6.7, групи §6.8. FSM — через users.state_json (без
// @grammyjs FSM). Усі відповіді без звуку (§4.2.3); один екран = ≤2
// повідомлення (§4.2.1); у групах — лише команди зі списку §6.8.

import {
  InlineKeyboard,
  InlineQueryResultBuilder,
  InputFile,
  type Bot,
  type Context,
} from 'grammy';
import { renderKyivDayImage, renderKyivStatusCard } from '../notify/channel-image.js';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { fingerprintRanges, type QueueId, type DaySchedule } from '../model/types.js';
import { KyivDirectory } from '../sources/kyiv-directory.js';
import { parseKyivInlineQuery, pickBestHouse } from './kyiv-inline.js';
import {
  fetchKyivGroup,
  fetchKyivHouses,
  fetchKyivStreets,
  kyivGroupKey,
  type KyivAddressItem,
} from '../sources/kyiv-yasno.js';
import { dateKyiv, hhmmKyiv, addDays } from '../core/time.js';
import type { AddressMatch } from '../protocol/index.js';
import type { AddressReason, RepairKind } from '../sources/zoe-repairs.js';

/** Підпис типу робіт для §9.9/§9.7.1 (ТЗ §9: «планові»/«термінові»/«аварійні»; RU — ТЗ §12). */
function repairKindLabel(kind: RepairKind, lang: 'uk' | 'ru' = 'uk'): string {
  const t = getT(lang);
  return kind === 'planned'
    ? t.REPAIR_PLANNED
    : kind === 'urgent'
      ? t.REPAIR_URGENT
      : t.REPAIR_EMERGENCY;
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
// Рішення №4.6: сусідські звіти «А у вас?».
import { askNeighborsIfConfirmed, estimateActualOutageMinutes } from '../notify/reports.js';
import { insertReport, loadReportsForStats } from '../storage/reports.js';
// Рішення №5.1: довідка зі вкладками.
import {
  helpScreen,
  HELP_CB_MAIN,
  HELP_CB_OPEN,
  HELP_MAIN_ID,
} from './help-sections.js';
import {
  getAppState,
  getChatState,
  setAppState,
  setChatState,
} from '../storage/notifications.js';
import {
  loadSettings,
  loadGroupSettings,
  GROUP_FIRST_NOTIFY_TIMES,
  labelDisplay,
  mergedQueues,
  queueTitle,
  type GroupSettings,
} from './settings.js';
import { posterPageUrl } from '../poster.js';
import type { ScheduleService } from './schedule-service.js';
import {
  computeOutageStats,
  currentStatus,
  formatNoOutageLine,
  formatOutageLine,
  formatOutageLineHtml,
  formatNoOutageLineHtml,
  formatDateHuman,
  fromMinutes,
  fmtRanges,
  escHtml,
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
  groupListKb,
  groupSettingsKb,
  langPickKb,
  langSwitchKb,
  mainMenu,
  moreKb,
  notFoundKb,
  parseGroupCallback,
  parseLabelCallback,
  pickKb,
  queueGridKb,
  quietKb,
  quietPickKb,
  remindersKb,
  savedLabelKb,
  settingsKb,
  settingsSectionOf,
  type SettingsKbSection,
  supportKb,
  viewKb,
} from './keyboards.js';

export type BotDeps = {
  pool: Pool;
  config: Config;
  schedules: ScheduleService;
  repairs?: import('../sources/zoe-repairs.js').RepairsCache;
  /** Задача №3.3: спільний кешований довідник ДТЕК (inline). */
  kyivDirectory?: KyivDirectory;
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
  /** Етап 14 (kyiv): вибір вулиці з кількох збігів ДТЕК. */
  | { mode: 'kyivStreetPick'; streets: KyivAddressItem[]; pendingHouse?: string }
  /** Етап 14 (kyiv): очікуємо номер будинку на обраній вулиці. */
  | { mode: 'kyivHouse'; streetId: number; street: string }
  /** Етап 14 (kyiv): вибір будинку з кількох збігів ДТЕК. */
  | { mode: 'kyivHousePick'; streetId: number; street: string; houses: KyivAddressItem[] }
  | null;

const INDEX_TTL_MS = 5 * 60_000;

/** Таймаут запитів до API ДТЕК «Київські електромережі» (Етап 14). */
const KYIV_TIMEOUT_MS = 10_000;

/** Усі 12 черг ГПВ (§2.1) — для перевірки payload/аргументів. */
const ALL_QUEUES: QueueId[] = [
  '1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
];

/** §6.8: у групах обробляємо лише ці команди (решта — мовчки ігнорується). */
const GROUP_COMMANDS = new Set(['start', 'status', 'queues', 'help']);

/** Тип статті для inline-відповідей (grammy не ре-експортує його напряму). */
type InlineArticle = ReturnType<ReturnType<typeof InlineQueryResultBuilder.article>['text']>;
type InlinePhoto = ReturnType<typeof InlineQueryResultBuilder.photo>;
type InlineCard = InlineArticle | InlinePhoto;

type KnownGroup = { title: string; at: string };

/**
 * Прибрати дублікати відомих груп за назвою (Telegram при підвищенні бота
 * до адміна переводить групу в супергрупу з новим id — у knownGroups
 * лишаються обидва записи). Залишаємо свіжіший; при рівному часі —
 * супергрупу (-100…).
 */
export function dedupeKnownGroups(raw: Record<string, KnownGroup>): Record<string, { title: string; at: string }> {
  const out: Record<string, { title: string; at: string }> = {};
  const byTitle = new Map<string, string>();
  for (const [id, g] of Object.entries(raw)) {
    const norm = (g?.title ?? '').trim().toLowerCase();
    if (!norm) {
      out[id] = g;
      continue;
    }
    const prevId = byTitle.get(norm);
    if (!prevId) {
      byTitle.set(norm, id);
      out[id] = g;
      continue;
    }
    const prev = out[prevId]!;
    const newer =
      (g.at ?? '') > (prev.at ?? '') ||
      ((g.at ?? '') === (prev.at ?? '') && id.startsWith('-100') && !prevId.startsWith('-100'));
    if (newer) {
      delete out[prevId];
      out[id] = g;
      byTitle.set(norm, id);
    }
  }
  return out;
}

export function registerHandlers(bot: Bot, deps: BotDeps): void {
  const { pool, config, schedules, repairs } = deps;
  /** Етап 14: київський режим — адреси через API Yasno/ДТЕК, без сітки черг. */
  const kyivMode = config.ADDRESS_MODE === 'kyiv';
  // Задача №3.3: довідник ДТЕК для inline (спільний з API; фолбек — свій).
  const kyivDirectory =
    deps.kyivDirectory ??
    (kyivMode ? new KyivDirectory({ timeoutMs: KYIV_TIMEOUT_MS }) : null);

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
    // При підвищенні до адміна Telegram може перевести групу в супергрупу
    // (новий id) — прибираємо дублікат за назвою.
    await setAppState(pool, 'knownGroups', dedupeKnownGroups(groups));
  }

  // --- «👥 Групи»: налаштування груп (chat_state) ---------------------------------------

  /** Відомі групи (app_state 'knownGroups'). */
  async function knownGroups(): Promise<Record<string, { title: string; at: string }>> {
    return dedupeKnownGroups(
      (await getAppState<Record<string, { title: string; at: string }>>(pool, 'knownGroups')) ?? {},
    );
  }

  /** Налаштування групи (chat_state: chat_id = id групи, key = 'settings'). */
  async function groupSettingsOf(chatId: number): Promise<GroupSettings> {
    return loadGroupSettings(await getChatState(pool, chatId, 'settings'));
  }

  /** Зберегти налаштування групи. */
  async function saveGroupSettings(chatId: number, gs: GroupSettings): Promise<void> {
    await setChatState(pool, chatId, 'settings', gs);
  }

  /** Редагуємо поточне повідомлення; якщо не вийде — надсилаємо нове. */
  async function editOrReply(
    ctx: Context,
    text: string,
    markup?: InlineKeyboard,
  ): Promise<void> {
    const extra = markup ? { reply_markup: markup } : undefined;
    try {
      await ctx.editMessageText(text, extra);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Текст не змінився — нове повідомлення не потрібне.
      if (/message is not modified/i.test(msg)) return;
      logger.debug({ err: msg }, 'редагування екрана не вдалося');
    }
    await reply(ctx, text, extra);
  }

  /** Екран «👥 Групи» — список відомих груп. */
  async function screenGroups(ctx: Context): Promise<void> {
    const lang = await langOf(ctx);
    const t = getT(lang);
    const groups = await knownGroups();
    const entries = Object.entries(groups).sort((a, b) =>
      (b[1].at ?? '').localeCompare(a[1].at ?? ''),
    );
    if (entries.length === 0) {
      await editOrReply(ctx, t.GROUPS_EMPTY);
      return;
    }
    const list = entries.map(([chatId, g]) => ({
      chatId,
      title: g.title || t.GROUP_FALLBACK_TITLE(chatId),
    }));
    await editOrReply(ctx, t.GROUPS_SCREEN, groupListKb(list, lang));
  }

  /** Екран налаштувань однієї групи. */
  async function screenGroupSettings(ctx: Context, chatId: number): Promise<void> {
    const lang = await langOf(ctx);
    const t = getT(lang);
    const groups = await knownGroups();
    const g = groups[String(chatId)];
    const title = g?.title || t.GROUP_FALLBACK_TITLE(String(chatId));
    const stored = await getChatState(pool, chatId, 'settings');
    let gs = loadGroupSettings(stored);
    // Нова група: мову беремо з мови того, хто відкрив налаштування.
    if (!stored) {
      gs = { ...gs, lang: lang === 'ru' ? 'ru' : 'uk' };
      await saveGroupSettings(chatId, gs);
    }
    await editOrReply(
      ctx,
      t.groupSettingsText(title, chatId, gs),
      groupSettingsKb(chatId, gs, lang),
    );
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

  // --- Етап 14: київський пошук адреси (Yasno / ДТЕК «Київські електромережі») -----

  /** Кнопки вибору вулиці: `kyivs:<i>` — індекс у списку (не id!). */
  function kyivStreetsKb(streets: KyivAddressItem[]): InlineKeyboard {
    const kb = new InlineKeyboard();
    streets.forEach((s, i) => kb.text(s.value, `kyivs:${i}`).row());
    return kb;
  }

  /** Кнопки вибору будинку: `kyivh:<i>`. */
  function kyivHousesKb(houses: KyivAddressItem[]): InlineKeyboard {
    const kb = new InlineKeyboard();
    houses.forEach((h, i) => kb.text(h.value, `kyivh:${i}`).row());
    return kb;
  }

  /** Вулицю обрано — запитуємо номер будинку (FSM → kyivHouse). */
  async function kyivAskHouse(ctx: Context, streetId: number, street: string): Promise<void> {
    await setState(pool, ctx.from!.id, { mode: 'kyivHouse', streetId, street });
    await reply(ctx, getT(await langOf(ctx)).KYIV_ASK_HOUSE);
  }

  /** Фінал: група адреси з API ДТЕК → збереження адреси + графік на сьогодні. */
  async function kyivFinish(
    ctx: Context,
    streetId: number,
    street: string,
    h: KyivAddressItem,
  ): Promise<void> {
    const t = getT(await langOf(ctx));
    let ref;
    try {
      ref = kyivDirectory
        ? await kyivDirectory.group(streetId, h.id)
        : await fetchKyivGroup(streetId, h.id, { timeoutMs: KYIV_TIMEOUT_MS });
    } catch (err) {
      logger.warn({ err: String(err), streetId, houseId: h.id }, 'kyiv group API error');
      await setState(pool, ctx.from!.id, null);
      await reply(ctx, t.KYIV_API_ERROR);
      return;
    }
    if (!ref) {
      // 404 від ДТЕК — адреси немає в довіднику; чесно кажемо і виходимо.
      await setState(pool, ctx.from!.id, null);
      await reply(ctx, t.KYIV_NOT_FOUND);
      return;
    }
    await kyivSaveAddress(ctx, street, h.value, kyivGroupKey(ref));
  }

  /** Зберегти київську адресу з автоматичною чергою + графік на сьогодні. */
  async function kyivSaveAddress(
    ctx: Context,
    street: string,
    house: string,
    groupKey: string,
  ): Promise<void> {
    const userId = ctx.from!.id;
    const lang = await langOf(ctx);
    const t = getT(lang);
    const existing = await listUserAddresses(pool, userId);
    if (existing.length >= 10) {
      await reply(ctx, t.LIMIT_10);
      return;
    }
    const n = await nextAddressNumber(pool, userId);
    const label = t.ADDRESS_N(n);
    await saveUserAddress(pool, {
      userId,
      label,
      city: 'Київ',
      street,
      house,
      queue: groupKey,
      exact: true,
    });
    await setState(pool, userId, null);
    // Підтвердження + графік на сьогодні для знайденої черги (§9.3).
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const day = await schedules.today();
    const updated = schedules.updatedLabel(day);
    const lines = [t.KYIV_SAVED(label, street, house, groupKey)];
    if (day) {
      const body = dayBody(day, { queues: [groupKey], addresses: [] }, {
        view: settings.scheduleView,
        quietDays: settings.quietDays,
        header: t.todayHeaderHtml(formatDateHuman(day.date, lang), updated),
        lang,
        html: true,
      });
      if (body !== t.SCHEDULE_MISSING) lines.push(body);
    }
    await reply(ctx, lines.join('\n\n'), { parse_mode: 'HTML' });
  }

  /** Пошук вулиць у довіднику ДТЕК за вільним текстом (§8, київський режим). */
  async function kyivStreetSearch(ctx: Context, rawQuery: string): Promise<void> {
    const t = getT(await langOf(ctx));
    // ДТЕК streets не приймає номер будинку в query (повертає []): відрізаємо
    // «Хрещатик 22» → вулиця «Хрещатик», будинок «22» (як у /api/address/search).
    const m = /^(.*?)[\s,]+(\d[\w/.-]*)$/.exec(rawQuery.trim());
    const query = (m?.[1] ?? rawQuery).trim() || rawQuery.trim();
    const house = (m?.[2] ?? '').trim();
    let streets: KyivAddressItem[];
    try {
      streets = kyivDirectory
        ? await kyivDirectory.streets(query)
        : await fetchKyivStreets(query, { timeoutMs: KYIV_TIMEOUT_MS });
    } catch (err) {
      logger.warn({ err: String(err), query }, 'kyiv streets API error');
      await reply(ctx, t.KYIV_API_ERROR);
      return;
    }
    if (streets.length === 0) {
      await setState(pool, ctx.from!.id, null);
      await reply(ctx, t.KYIV_NOT_FOUND);
      return;
    }
    if (streets.length === 1) {
      const s = streets[0]!;
      if (house) await kyivHouseQuery(ctx, s.id, s.value, house);
      else await kyivAskHouse(ctx, s.id, s.value);
      return;
    }
    const shown = streets.slice(0, 10);
    await setState(pool, ctx.from!.id, {
      mode: 'kyivStreetPick',
      streets: shown,
      pendingHouse: house || undefined,
    });
    const lines = [t.PICK_STREETS];
    if (streets.length > shown.length) lines.push(t.LIMIT_10);
    await reply(ctx, lines.join('\n\n'), { reply_markup: kyivStreetsKb(shown) });
  }

  /** Номер будинку на обраній вулиці (FSM kyivHouse → збереження). */
  async function kyivHouseQuery(
    ctx: Context,
    streetId: number,
    street: string,
    query: string,
  ): Promise<void> {
    const t = getT(await langOf(ctx));
    let houses: KyivAddressItem[];
    try {
      houses = kyivDirectory
        ? await kyivDirectory.houses(streetId, query)
        : await fetchKyivHouses(streetId, query, { timeoutMs: KYIV_TIMEOUT_MS });
    } catch (err) {
      logger.warn({ err: String(err), streetId, query }, 'kyiv houses API error');
      await reply(ctx, t.KYIV_API_ERROR);
      return;
    }
    if (houses.length === 0) {
      // Стан лишаємо — користувач може виправити номер або назву вулиці.
      await reply(ctx, t.KYIV_HOUSE_NOT_FOUND);
      return;
    }
    if (houses.length === 1) {
      await kyivFinish(ctx, streetId, street, houses[0]!);
      return;
    }
    const shown = houses.slice(0, 10);
    await setState(pool, ctx.from!.id, {
      mode: 'kyivHousePick',
      streetId,
      street,
      houses: shown,
    });
    const lines = [t.KYIV_PICK_HOUSE];
    if (houses.length > shown.length) lines.push(t.LIMIT_10);
    await reply(ctx, lines.join('\n\n'), { reply_markup: kyivHousesKb(shown) });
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
    opts: {
      view: 1 | 2 | 3;
      quietDays: boolean;
      header: string;
      lang?: 'uk' | 'ru';
      html?: boolean;
    },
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
        blocks.push(
          opts.html ? formatNoOutageLineHtml(title, lang) : formatNoOutageLine(title, lang),
        );
        continue;
      }
      anyOutage = true;
      const line = opts.html
        ? formatOutageLineHtml(title, ranges, opts.view, lang)
        : formatOutageLine(title, ranges, opts.view, lang);
      if (line) blocks.push(line);
    }
    if (!anyOutage) {
      return t.todayNoOutage(formatDateHuman(day.date, lang), opts.quietDays);
    }
    const parts = [
      opts.header,
      blocks.join('\n\n'),
      opts.html ? t.SWITCH_NOTE_HTML : t.SWITCH_NOTE,
    ];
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
    await reply(ctx, t.START_2, { reply_markup: mainMenu(lang, { kyiv: kyivMode }) });

    if (queues.length === 0 && addresses.length === 0) {
      // Етап 14 (kyiv): черга прив'язана до адреси — START_1 уже просить
      // написати адресу; сітка черг не показується.
      if (kyivMode) return;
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
      const head = t.todayHeaderHtml(formatDateHuman(day.date, lang), updated);
      const body = dayBody(day, { queues, addresses }, {
        view: settings.scheduleView,
        quietDays: settings.quietDays,
        header: head,
        lang,
        html: true,
      });
      if (body !== t.SCHEDULE_MISSING) lines.push(body);
    }
    lines.push(t.START_3_TAIL);

    const kb = new InlineKeyboard()
      .text(t.REM_PICK_30, 'rem:30')
      .text(t.REM_PICK_10, 'rem:10')
      .text(t.REM_PICK_NONE, 'rem:none');
    await reply(ctx, lines.join('\n\n'), { reply_markup: kb, parse_mode: 'HTML' });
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

  /** §5.1: черги з payload (`5.2`, `5.2-6.1`); [] — не черги.
   *  Етап 14 (kyiv): приймаємо лише ключі Yasno з підгрупою .1 ('1.1'…'60.1'). */
  function queuesFromPayload(payload: string): QueueId[] {
    if (kyivMode) {
      const found = [...new Set(payload.match(/\d{1,3}\.\d{1,2}/g) ?? [])];
      return found.filter((q) => /^\d{1,3}\.1$/.test(q)) as QueueId[];
    }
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
    const lines = [t.queuesAddedLine(qs)];
    if (day) {
      const body = dayBody(day, { queues: merged, addresses }, {
        view: settings.scheduleView,
        quietDays: settings.quietDays,
        header: t.todayHeaderHtml(formatDateHuman(day.date, settings.lang ?? 'uk'), updated),
        lang: settings.lang ?? 'uk',
        html: true,
      });
      if (body !== t.SCHEDULE_MISSING) lines.push(body);
    }
    await reply(ctx, lines.join('\n\n'), { parse_mode: 'HTML' });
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
        .text(t.SIGNATURES.today, 'site:today')
        .row()
        .text(t.MENU_BTN_ADDRESSES, 'site:addresses')
        .row()
        .text(t.MENU_BTN_SETTINGS, 'site:settings');
      await reply(ctx, t.SITE_SCREEN, { reply_markup: kb });
      return;
    }
    if (payload === 'poster' || payload === 'channel') {
      // §5.1: вітання + сітка черг (§6.3); канал — ще й пропозиція адреси.
      // Етап 14 (kyiv): без сітки — чекаємо адресу текстом.
      await reply(ctx, t.START_1, { parse_mode: 'Markdown' });
      await reply(ctx, t.START_2, { reply_markup: mainMenu(lang, { kyiv: kyivMode }) });
      if (kyivMode) return;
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
    // Етап 14 (kyiv): шукаємо вулицю в довіднику ДТЕК (номер будинку
    // з payload відкидаємо — його спитаємо окремо).
    if (kyivMode) {
      const streetPart = payload.replace(/\s*\d[\w/.-]*\s*$/, '').trim() || payload;
      await kyivStreetSearch(ctx, streetPart);
      return;
    }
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
        reply_markup: mainMenu(lang, { kyiv: kyivMode }),
      });
      const user = await getUser(pool, ctx.from.id);
      const settings = loadSettings(user?.settings);
      const addresses = await listUserAddresses(pool, ctx.from.id);
      const queues = mergedQueues(settings.queues, addresses.map((a) => a.queue));
      // Етап 14 (kyiv): без сітки черг — START_1 уже просить адресу.
      if (queues.length === 0 && addresses.length === 0 && !kyivMode) {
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
    // Рішення №5.1: вкладки замість «стіни тексту».
    const { text, keyboard } = helpScreen(HELP_MAIN_ID, lang);
    await reply(ctx, text, { reply_markup: keyboard });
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
    await reply(ctx, getT(lang).MENU_HINT, { reply_markup: mainMenu(lang, { kyiv: kyivMode }) });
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
    const todayRanges = day?.ranges[queue] ?? [];
    const status = currentStatus(nowMin, todayRanges);
    const tomorrow = await schedules.tomorrow();
    return getT(lang).statusTextHtml({
      status,
      queue,
      label,
      todayRanges,
      tomorrowRanges: tomorrow ? tomorrow.ranges[queue] ?? [] : null,
      updated: schedules.updatedLabel(day),
    });
  }

  /**
   * Картинка-графік для закріпленого статусу (§9.15) + її фінгерпринт
   * (engine перемальовуєме картинку, лише коли фінгерпринт змінився).
   */
  async function statusImage(
    queue: QueueId,
    label: string | null,
    lang: 'uk' | 'ru' = 'uk',
  ): Promise<{ png: Buffer; fp: string }> {
    const t = getT(lang);
    const day = await schedules.today();
    const updated = schedules.updatedLabel(day);
    const ranges = day?.ranges[queue] ?? [];
    const date = day?.date ?? dateKyiv();
    const subtitle = [
      formatDateHuman(date, lang),
      updated ? `${t.UPDATED_WORD} ${updated}` : null,
    ]
      .filter((x): x is string => !!x)
      .join(' · ');
    const png = renderKyivStatusCard({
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
    const fp = `v2|${queue}|${fingerprintRanges({ [queue]: ranges })}|${updated ?? ''}|${date}`;
    return { png, fp };
  }

  /** Статус картинкою в довільний чат (підпис — текст статусу ≤1024). */
  async function sendStatusPhotoTo(
    chatId: number,
    queue: QueueId,
    label: string | null,
    lang: 'uk' | 'ru',
    caption: string,
  ): Promise<{ msgId: number; fp: string }> {
    const { png, fp } = await statusImage(queue, label, lang);
    const file = new InputFile(png, `status-${queue}.png`);
    if (caption.replace(/<[^>]*>/g, '').length <= 1024) {
      const msg = await bot.api.sendPhoto(chatId, file, {
        ...SILENT,
        caption,
        parse_mode: 'HTML',
      });
      return { msgId: msg.message_id, fp };
    }
    // Довгий текст — окремим повідомленням (підпис у caption не вміститься).
    const msg = await bot.api.sendPhoto(chatId, file, SILENT);
    await bot.api.sendMessage(chatId, caption, { ...SILENT, parse_mode: 'HTML' });
    return { msgId: msg.message_id, fp };
  }

  /** Відпинити попереднє закріплене повідомлення статусу (best-effort). */
  async function unpinTrackedStatusFor(chatId: number): Promise<void> {
    const oldId = await getChatState<number>(pool, chatId, 'statusMsg');
    if (!oldId) return;
    try {
      await bot.api.unpinChatMessage(chatId, oldId);
    } catch (err) {
      logger.debug({ err: String(err) }, 'unpinChatMessage пропущено');
    }
  }

  /** Прибрати закріплене повідомлення-картинку (перемикач картинки вимкнено). */
  async function dropTrackedPhoto(chatId: number): Promise<void> {
    const isImage = await getChatState<string>(pool, chatId, 'statusImage');
    if (isImage !== '1') return;
    const msgId = await getChatState<number>(pool, chatId, 'statusMsg');
    if (msgId) {
      await bot.api.deleteMessage(chatId, msgId).catch(() => undefined);
    }
    await setChatState(pool, chatId, 'statusMsg', null);
    await setChatState(pool, chatId, 'statusImage', '0');
    await setChatState(pool, chatId, 'statusImageFp', null);
  }

  /** Надіслати (та за потреби закріпити) статус у чат — спільне для /status
   *  і перемикачів у налаштуваннях. Повертає false, якщо немає цілі. */
  async function publishStatus(
    chatId: number,
    target: { queue: QueueId; label: string | null },
    lang: 'uk' | 'ru',
    opts: { pinnedStatus: boolean; pinnedImage: boolean; invokerId: number; isGroup: boolean },
  ): Promise<void> {
    const text = await statusBody(target.queue, target.label, lang);
    if (opts.pinnedStatus) await unpinTrackedStatusFor(chatId);
    let msgId: number | null = null;
    let imageFp: string | null = null;
    let useImage = opts.pinnedStatus && opts.pinnedImage;
    if (useImage) {
      try {
        const photo = await sendStatusPhotoTo(chatId, target.queue, target.label, lang, text);
        msgId = photo.msgId;
        imageFp = photo.fp;
      } catch (err) {
        logger.warn({ err: String(err) }, 'картинка статусу: не надіслано');
        useImage = false;
      }
    }
    if (msgId === null) {
      const msg = await bot.api.sendMessage(chatId, text, { ...SILENT, parse_mode: 'HTML' });
      msgId = msg.message_id;
    }
    if (!opts.pinnedStatus) {
      await setChatState(pool, chatId, 'statusMsg', null);
      return;
    }
    await setChatState(pool, chatId, 'statusMsg', msgId);
    await setChatState(pool, chatId, 'statusQueue', target.queue);
    await setChatState(pool, chatId, 'statusLabel', target.label);
    await setChatState(pool, chatId, 'statusMsgBy', opts.invokerId);
    await setChatState(pool, chatId, 'statusImage', useImage ? '1' : '0');
    await setChatState(pool, chatId, 'statusImageFp', imageFp);
    await setChatState(pool, chatId, 'statusScope', opts.isGroup ? 'group' : 'private');
    try {
      await bot.api.pinChatMessage(chatId, msgId);
    } catch (err) {
      logger.debug({ err: String(err) }, 'pinChatMessage пропущено');
    }
  }

  /** Опублікувати закріплений статус у групі за її налаштуваннями. */
  async function publishGroupStatus(
    chatId: number,
    invokerId: number,
    override?: { pinnedImage?: boolean },
  ): Promise<boolean> {
    const queues = await getChatState<QueueId[]>(pool, chatId, 'queues');
    const queue = queues?.[0];
    if (!queue) return false;
    const gs = await groupSettingsOf(chatId);
    await publishStatus(
      chatId,
      { queue, label: null },
      gs.lang ?? 'uk',
      {
        pinnedStatus: gs.pinnedStatus,
        pinnedImage: override?.pinnedImage ?? gs.pinnedImage,
        invokerId,
        isGroup: true,
      },
    );
    return true;
  }

  bot.command('status', async (ctx) => {
    if (!chatAllowed(ctx) || !ctx.from || !ctx.chat) return;
    await ensureUser(pool, ctx.from.id);
    if (!isPrivate(ctx)) await trackGroup(ctx);
    const user = await getUser(pool, ctx.from.id);
    const userSettings = loadSettings(user?.settings);
    // У групі — налаштування групи (§9.15), у приватному — налаштування
    // користувача.
    const gs = isPrivate(ctx) ? null : await groupSettingsOf(ctx.chat.id);
    const lang: 'uk' | 'ru' = isPrivate(ctx)
      ? userSettings.lang ?? 'uk'
      : gs?.lang ?? 'uk';
    const pinnedStatus = isPrivate(ctx)
      ? userSettings.pinnedStatus
      : gs?.pinnedStatus ?? true;
    const pinnedImage = isPrivate(ctx) ? userSettings.pinnedImage : gs?.pinnedImage ?? true;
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
    await publishStatus(ctx.chat.id, target, lang, {
      pinnedStatus,
      pinnedImage,
      invokerId: ctx.from.id,
      isGroup: !isPrivate(ctx),
    });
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
    const posterLabel = t.POSTER_BTN;
    const posterRow = (kb: InlineKeyboard): InlineKeyboard => {
      if (posterUrl) kb.webApp(posterLabel, posterUrl);
      else kb.text(posterLabel, 'stub:poster');
      return kb;
    };
    if (!q) {
      // Постер не залежить від черги (QR → start=poster), тож кнопка є
      // навіть без виборів — інакше «🖨» зникає для нових користувачів.
      // Етап 14 (kyiv): замість сітки — підказка про адресу.
      if (kyivMode) {
        const kb = posterRow(new InlineKeyboard()).row();
        await reply(ctx, t.KYIV_QUEUES_HINT, { reply_markup: kb });
        return;
      }
      const kb = posterRow(queueGridKb(settings.queues)).row();
      await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: kb });
      return;
    }
    const shareUrl = neighborsShareUrl(lang);
    const kb = new InlineKeyboard()
      // §9.11.4: «надіслати графік у чат» — через inline-режим (§6.7).
      .switchInline(t.SEND_CHAT_BTN, q)
      .row()
      .url(t.NEIGHBORS_BTN, shareUrl)
      .text(t.HOME_CHAT_BTN, 'home:pick')
      .row();
    posterRow(kb);
    // Задача 2: у kyiv-режимі — реальне посилання на канал @checkEnergy_Kyiv
    // (URL-кнопка); у ЗОЕ-режимі лишаємо заглушку.
    if (kyivMode && config.CHANNEL_URL) {
      kb.row().url(t.KYIV_CHANNEL_BTN, config.CHANNEL_URL);
    } else {
      kb.row().text(t.CHANNEL_BTN, 'stub:channel');
    }
    // «Підтримати» — екран донату зірками (порожній SUPPORT_URL бота
    // Telegram відхиляв: «Text buttons are not allowed» — /share не працював).
    kb.row().text(t.SUPPORT_BTN, 'more:support');
    await reply(ctx, t.shareText(q), { reply_markup: kb });
  }

  bot.command('share', async (ctx) => {
    if (!isPrivate(ctx) || !ctx.from) return;
    await shareScreen(ctx);
  });

  // /map — відкрити екран «Карта» мінізастосунка (як кнопка 🗺 Карта в меню).
  async function screenMap(ctx: Context): Promise<void> {
    const t = getT(await langOf(ctx));
    // Рішення №4.7: у Києві мапа «за адресами».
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
  }

  bot.command('map', async (ctx) => {
    if (!isPrivate(ctx) || !ctx.from) return;
    await screenMap(ctx);
  });

  // --- /queues (§9.17): черги чату --------------------------------------------------------

  bot.command('queues', async (ctx) => {
    if (!chatAllowed(ctx) || !ctx.from || !ctx.chat) return;
    const t = getT(await langOf(ctx));
    if (isPrivate(ctx)) {
      // Етап 14/15: у приваті в Києві група визначається за адресою.
      await reply(ctx, kyivMode ? t.KYIV_QUEUES_HINT : t.QUEUES_NOT_ADMIN);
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
    // Київ: групи Yasno 'N.M' (1.1…60.1); ЗОЕ: 12 черг ГПВ.
    const validKeys: string[] = kyivMode
      ? Array.from({ length: 60 }, (_, i) => `${i + 1}.1`).concat(
          [2, 4].flatMap((n) => [`${n}.2`]),
        )
      : [...ALL_QUEUES];
    const found = [...new Set(args.match(/\d{1,2}\.\d/g) ?? [])];
    const qs = found.filter((q) => validKeys.includes(q));
    if (qs.length === 0) {
      const current = await getChatState<QueueId[]>(pool, ctx.chat.id, 'queues');
      await reply(
        ctx,
        current && current.length > 0
          ? kyivMode
            ? t.kyivGroupsAddedLine(current)
            : t.queuesDoneText(current)
          : t.QUEUES_FORMAT_HINT,
      );
      return;
    }
    await setChatState(pool, ctx.chat.id, 'queues', qs);
    await reply(ctx, kyivMode ? t.kyivGroupsAddedLine(qs) : t.queuesDoneText(qs));
  });

  // --- головне меню (§4.3, §9.2) ---------------------------------------------------------

  // §4.3: підпис → дія. Складаємо з каталогів обох мов (RU-карта містить
  // ті самі дії; '🗺 Карта' однакова в UK та RU).
  const MENU: Record<string, T.MenuAction> = {
    ...T.MENU_ACTIONS,
    ...getT('ru').MENU_ACTIONS,
  };

  async function screenCheck(ctx: Context): Promise<void> {
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    await reply(ctx, t.SIGNATURES.check);
    if (queues.length === 0) {
      // Етап 14 (kyiv): замість сітки — підказка про адресу.
      if (kyivMode) {
        await reply(ctx, t.KYIV_QUEUES_HINT);
        return;
      }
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
        blocks.push(
          st.next
            ? `${title}: 🟢 ${t.POWER_ON}. ${t.NEXT_OUTAGE} ${fromMinutes(st.next.startMin)}–${fromMinutes(st.next.endMin)}`
            : `${title}: 🟢 ${t.POWER_ON}. ${t.NO_MORE_TODAY}`,
        );
        if (st.next && isWithin30Min(nowMin, st.next.startMin)) {
          blocks.push(t.checkSoonNote(fromMinutes(st.next.startMin)));
        }
      } else {
        const until = fromMinutes(st.untilMin);
        let line = `${title}: 🔴 ${t.NO_LIGHT_UNTIL} ${until}`;
        if (st.lightUntilMin !== null && st.lightUntilMin < 1440) {
          line += t.LIGHT_UNTIL_SUFFIX(fromMinutes(st.lightUntilMin));
        } else if (st.lightUntilMin === 1440) {
          line += t.NO_OUTAGES_REST;
        }
        blocks.push(line);
        blocks.push(t.checkOutageGiveLight(until));
      }
    }
    if (anyPower) blocks.push(t.CHECK_POWER_FOOTER);
    await reply(ctx, blocks.join('\n\n'), { reply_markup: deviationKb(queues, lang) });
  }

  async function screenToday(ctx: Context): Promise<void> {
    // Рішення №6: без окремого повідомлення-«підпису» — графік одним повідомленням.
    await sendDayScreen(ctx, 'today');
  }

  async function screenTomorrow(ctx: Context): Promise<void> {
    await sendDayScreen(ctx, 'tomorrow');
  }

  /** Тіло екрана «сьогодні/завтра» (§9.3/§9.4) без заголовка-«підпису». */
  async function sendDayScreen(ctx: Context, which: 'today' | 'tomorrow'): Promise<void> {
    const { settings, addresses, queues } = await userQueues(ctx);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    if (queues.length === 0) {
      // Етап 14 (kyiv): замість сітки — підказка про адресу.
      if (kyivMode) {
        await reply(ctx, t.KYIV_QUEUES_HINT);
        return;
      }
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
        `${t.tomorrowHeaderHtml(formatDateHuman(date, lang))}\n\n${t.tomorrowNone(todayHadOutage, stats)}`,
        { parse_mode: 'HTML' },
      );
      return;
    }
    const updated = schedules.updatedLabel(dayForDate);
    const headerBase =
      which === 'today'
        ? t.todayHeaderHtml(formatDateHuman(dayForDate?.date ?? date, lang), updated)
        : t.tomorrowHeaderHtml(formatDateHuman(dayForDate?.date ?? date, lang), updated);
    const body = dayBody(dayForDate, { queues, addresses }, {
      view: settings.scheduleView,
      quietDays: settings.quietDays,
      header: headerBase,
      lang,
      html: true,
    });
    // Рішення №4.5/№6: у Києві картинка + текст одним повідомленням
    // (caption під фото); налаштування «Рисунок графіка» може вимкнути картинку.
    if (kyivMode && settings.scheduleImage && dayForDate && ctx.chat) {
      const ranges: Partial<Record<string, { start: string; end: string }[]>> = {};
      for (const q of queues) ranges[q] = dayForDate.ranges[q] ?? [];
      const title =
        (lang === 'ru' ? 'График отключений на ' : 'Графік відключень на ') +
        (which === 'today' ? (lang === 'ru' ? 'сегодня' : 'сьогодні') : 'завтра');
      const subtitle =
        formatDateHuman(dayForDate.date, lang) + (updated ? ` · ${t.UPDATED_WORD} ${updated}` : '');
      const rangeKeys = Object.keys(ranges);
      const singleQueue = rangeKeys.length === 1 ? rangeKeys[0] : undefined;
      const singleLabel = singleQueue
        ? addresses.find((a) => a.queue === singleQueue)?.label ?? null
        : null;
      const png = singleQueue
        ? renderKyivStatusCard({
            title,
            subtitle,
            queue: singleQueue,
            label: singleLabel ? labelDisplay(singleLabel, lang) : null,
            ranges: ranges[singleQueue] ?? [],
            lang,
          })
        : renderKyivDayImage({
            title,
            subtitle,
            ranges,
            nowHhmm: which === 'today' ? hhmmKyiv() : undefined,
          });
      const file = new InputFile(png, `schedule-${date}.png`);
      // Ліміт caption у Telegram — 1024 символи; якщо текст довший, шлемо
      // картинку без підпису й повний текст окремим повідомленням.
      if (body.replace(/<[^>]*>/g, '').length <= 1024) {
        await ctx.api
          .sendPhoto(ctx.chat.id, file, { ...SILENT, caption: body, parse_mode: 'HTML' })
          .catch((e: unknown) => logger.warn({ err: String(e) }, 'картинка графіка: не надіслано'));
        return;
      }
      await ctx.api
        .sendPhoto(ctx.chat.id, file, SILENT)
        .catch((e: unknown) => logger.warn({ err: String(e) }, 'картинка графіка: не надіслано'));
    }
    await reply(ctx, body, { parse_mode: 'HTML' });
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
    const lines = [t.ADDRESSES_TITLE, ''];
    for (const a of addresses) {
      lines.push(
        `${labelDisplay(a.label, lang)}: ${a.city}, ${a.street}, ${a.house} · ${t.WORD_QUEUE} ${a.queue ?? '—'}`,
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
    const blocks: string[] = [t.WHY_TITLE, ''];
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
    await reply(ctx, getT(lang).MORE_TITLE, {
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
      reply_markup: settingsKb(settings, settings.lang ?? 'uk', 'main'),
    });
  }

  /**
   * §6.2: будь-яка зміна опції редагує те саме повідомлення налаштувань
   * (текст + підписи кнопок), без нових повідомлень і без звуку.
   */
  async function redrawSettings(
    ctx: Context,
    userId: number,
    section: SettingsKbSection = 'main',
  ): Promise<void> {
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const t = getT(settings.lang ?? 'uk');
    await safeEdit(ctx, t.settingsText(settings, section), {
      reply_markup: settingsKb(settings, settings.lang ?? 'uk', section),
    });
  }

  /** §6.5: екран тихого режиму або (pick) — сітка вибору межі 00–23. */
  async function showQuietScreen(
    ctx: Context,
    userId: number,
    pick?: 'from' | 'to',
  ): Promise<void> {
    const user = await getUser(pool, userId);
    const settings = loadSettings(user?.settings);
    const lang = settings.lang ?? 'uk';
    const t = getT(lang);
    if (pick) {
      const cur = pick === 'from' ? settings.quietFrom : settings.quietTo;
      const active = cur ? Number(cur.slice(0, 2)) : NaN;
      await safeEdit(ctx, t.quietPickText(pick, settings), {
        reply_markup: quietPickKb(
          pick,
          Number.isInteger(active) ? active : null,
          lang,
        ),
      });
      return;
    }
    await safeEdit(ctx, t.quietText(settings), {
      reply_markup: quietKb(settings, lang),
    });
  }

  // Рішення №5.3: у чаті розробника (FEEDBACK_CHAT_ID) reply на копію
  // фідбеку — надсилаємо текст користувачу, який його написав.
  bot.on('message:text', async (ctx, next) => {
    if (config.FEEDBACK_CHAT_ID && ctx.chat?.id === config.FEEDBACK_CHAT_ID) {
      const replyTo = ctx.msg.reply_to_message?.message_id;
      const text = ctx.msg.text.trim();
      if (replyTo && text) {
        const userId = await getAppState<number>(pool, `fb:${replyTo}`);
        if (userId) {
          await ctx.api
            .sendMessage(
              userId,
              `💬 Відповідь розробника / Ответ разработчика:\n\n${text}`,
            )
            .then(() => logger.info({ userId }, 'відповідь розробника доставлена'))
            .catch((e: unknown) =>
              logger.warn({ err: String(e), userId }, 'відповідь розробнику не доставлена'),
            );
          return;
        }
        logger.warn({ replyTo }, 'фідбек-повідомлення без мапи — reply проігноровано');
      }
    }
    return next();
  });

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
          await screenMap(ctx);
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
          .then(async (m) => {
            // Рішення №5.3: відповідь розробника на це повідомлення
            // (reply) іде назад користувачу. Зберігаємо мапу msgId → userId.
            await setAppState(pool, `fb:${m.message_id}`, ctx.from.id);
          })
          .catch((e: unknown) =>
            logger.warn({ err: String(e) }, 'не вдалося надіслати фідбек розробнику'),
          );
      }
      return;
    }

    // Етап 14 (kyiv): стани київського пошуку адреси.
    if (state.mode === 'kyivHouse') {
      // Числове повідомлення — номер будинку; текст без цифр — нова вулиця.
      if (/\d/.test(text)) {
        await kyivHouseQuery(ctx, state.streetId, state.street, text);
      } else {
        await setState(pool, ctx.from.id, null);
        await kyivStreetSearch(ctx, text);
      }
      return;
    }
    if (state.mode === 'kyivStreetPick' || state.mode === 'kyivHousePick') {
      // Вільний текст під час вибору з кнопок — вважаємо новим запитом.
      await setState(pool, ctx.from.id, null);
      await kyivStreetSearch(ctx, text);
      return;
    }

    return next();
  });

  // --- пошук адреси вільним текстом (§8) ---------------------------------------------------

  bot.on('message:text', async (ctx, next) => {
    if (!isPrivate(ctx) || !ctx.from) return next();
    const text = ctx.msg.text.trim();
    // Етап 14 (kyiv): вільний текст — пошук вулиці в довіднику ДТЕК.
    if (kyivMode) {
      await kyivStreetSearch(ctx, text);
      return;
    }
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

    const lines: string[] = [];
    lines.push(`${m.exact ? '📍 ' : ''}${m.city}, ${m.street}, ${m.house}`);
    lines.push(`${t.YOUR_QUEUE}: ${m.queue}`);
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
      lines.push(t.TODAY_BY_SCHEDULE);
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

  // --- донат зірками ------------------------------------------------------------------

  /** Інвойс у зірках (XTR): provider_token порожній, сума — ціле число зіркових. */
  async function sendDonateInvoice(ctx: Context, stars: number): Promise<void> {
    const t = getT(await langOf(ctx));
    if (!ctx.chat?.id) return;
    try {
      await ctx.api.sendInvoice(
        ctx.chat.id,
        t.DONATE_TITLE,
        t.DONATE_DESC,
        `donate:${stars}`,
        'XTR',
        [{ label: `⭐ ${stars}`, amount: stars }],
      );
    } catch (err) {
      logger.warn({ err: String(err), stars }, 'sendInvoice (XTR) не вдалося');
    }
  }

  // Telegram обовʼязково чекає відповіді на pre-checkout — інакше оплата зірками скасовується.
  bot.on('pre_checkout_query', async (ctx) => {
    const payload = ctx.preCheckoutQuery?.invoice_payload ?? '';
    const ok = /^donate:\d+$/.test(payload);
    if (!ok) {
      logger.warn({ payload }, 'pre_checkout: невідомий payload');
      await ctx.answerPreCheckoutQuery(false, { error_message: 'Помилка платежу' }).catch(() => undefined);
      return;
    }
    await ctx.answerPreCheckoutQuery(true).catch((e: unknown) =>
      logger.warn({ err: String(e) }, 'answerPreCheckoutQuery'),
    );
  });

  bot.on('message:successful_payment', async (ctx) => {
    const msg = ctx.message;
    const stars = msg.successful_payment?.total_amount ?? 0;
    logger.info({ userId: ctx.from?.id, stars, currency: 'XTR' }, 'донат отримано');
    if (!ctx.from) return;
    const t = getT(await langOf(ctx));
    await reply(ctx, t.DONATE_THANKS(stars)).catch(() => undefined);
  });

  // --- callback-и ----------------------------------------------------------------------

  bot.on('callback_query:data', async (ctx, next) => {
    const data = ctx.callbackQuery?.data;
    if (!data || !ctx.from) return next();
    const userId = ctx.from.id;
    const answer = (text?: string) => ctx.answerCallbackQuery(text).catch(() => undefined);
    // Етап 7: мова користувача для всіх гілок-відповідей (§12 ТЗ).
    const lang = await langOf(ctx);
    const t = getT(lang);

    // Рішення №5.1: вкладки довідки.
    if (data === HELP_CB_MAIN || data.startsWith(HELP_CB_OPEN)) {
      await answer();
      const id = data.startsWith(HELP_CB_OPEN) ? data.slice(HELP_CB_OPEN.length) : HELP_MAIN_ID;
      const { text, keyboard } = helpScreen(id, lang);
      await safeEdit(ctx, text, { reply_markup: keyboard });
      return;
    }

    // Донат зірками Telegram (XTR): рахунок-інвойс у чаті, без картки й банка.
    const donate = /^donate:(\d+)$/.exec(data);
    if (donate) {
      await answer();
      await sendDonateInvoice(ctx, Number(donate[1]));
      return;
    }

    // Етап 14 (kyiv): вибір вулиці з кнопок ДТЕК-пошуку.
    if (data.startsWith('kyivs:')) {
      const state = await readState(ctx);
      if (!state || state.mode !== 'kyivStreetPick') return answer();
      const s = state.streets[Number(data.slice('kyivs:'.length))];
      if (!s) return answer();
      await answer();
      if (state.pendingHouse) await kyivHouseQuery(ctx, s.id, s.value, state.pendingHouse);
      else await kyivAskHouse(ctx, s.id, s.value);
      return;
    }

    // Етап 14 (kyiv): вибір будинку з кнопок → група → збереження.
    if (data.startsWith('kyivh:')) {
      const state = await readState(ctx);
      if (!state || state.mode !== 'kyivHousePick') return answer();
      const h = state.houses[Number(data.slice('kyivh:'.length))];
      if (!h) return answer();
      await answer();
      await kyivFinish(ctx, state.streetId, state.street, h);
      return;
    }

    // §6.3: перемикання черги — одразу зберігаємо, перемальовуємо сітку,
    // надсилаємо графік на сьогодні для нового набору.
    if (data.startsWith('q:')) {
      // Етап 14 (kyiv): черга не обирається вручну — старі сітки ігноруємо.
      if (kyivMode) {
        await answer();
        await reply(ctx, t.KYIV_QUEUES_HINT);
        return;
      }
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
        const header = t.todayHeaderHtml(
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
            html: true,
          }),
          { ...SILENT, parse_mode: 'HTML' },
        );
      }
      return;
    }

    // §9.1 msg3: нагадування перед відключенням.
    if (data.startsWith('rem:')) {
      const offsets = data === 'rem:30' ? [30] : data === 'rem:10' ? [10] : [];
      await patchSettings(pool, userId, { reminderOffsets: offsets });
      await answer(t.ANSWER_DONE);
      await dropKb(ctx);
      return;
    }

    // --- «👥 Групи»: налаштування окремої групи (chat_state) ---------------------------

    const gset = parseGroupCallback(data);
    if (gset) {
      await answer();
      if (gset.action === 'list') {
        await screenGroups(ctx);
        return;
      }
      if (gset.action === 'back') {
        await redrawSettings(ctx, userId, 'main');
        return;
      }
      if (gset.action === 'open') {
        await screenGroupSettings(ctx, gset.chatId);
        return;
      }
      const gs = await groupSettingsOf(gset.chatId);
      if (gset.action === 'time') {
        // Цикл годин першого оповіщення: 06:00…12:00 → вимкнено → 06:00…
        const times = GROUP_FIRST_NOTIFY_TIMES;
        const cur = gs.firstNotifyTime;
        const idx = cur === null ? -1 : times.indexOf(cur);
        const nextTime = idx === -1 ? times[0]! : idx === times.length - 1 ? null : times[idx + 1]!;
        await saveGroupSettings(gset.chatId, { ...gs, firstNotifyTime: nextTime });
        await screenGroupSettings(ctx, gset.chatId);
        return;
      }
      // Перемикач налаштування групи.
      const next: GroupSettings =
        gset.field === 'pinnedStatus'
          ? { ...gs, pinnedStatus: !gs.pinnedStatus }
          : gset.field === 'pinnedImage'
            ? { ...gs, pinnedImage: !gs.pinnedImage }
            : { ...gs, notifyChanges: !gs.notifyChanges };
      await saveGroupSettings(gset.chatId, next);
      if (gset.field === 'pinnedStatus' && !next.pinnedStatus) {
        // Статус у групі більше не оновлюється (§10.10); відпинаємо старий.
        await unpinTrackedStatusFor(gset.chatId);
        await setChatState(pool, gset.chatId, 'statusMsg', null);
      } else if (gset.field !== 'notifyChanges' && next.pinnedStatus) {
        // Увімкнено статус/змінено картинку — одразу надсилаємо й закріплюємо
        // (як /status), а не чекаємо ручної команди.
        const published = await publishGroupStatus(
          gset.chatId,
          userId,
          gset.field === 'pinnedImage' ? { pinnedImage: next.pinnedImage } : undefined,
        );
        if (!published) {
          const groups = await knownGroups();
          const title = groups[String(gset.chatId)]?.title || t.GROUP_FALLBACK_TITLE(String(gset.chatId));
          await reply(ctx, t.GROUP_NEED_QUEUES(title));
        }
      }
      await screenGroupSettings(ctx, gset.chatId);
      return;
    }

    // --- Етап 6: Налаштування (§6.2–6.6) ------------------------------------------------

    // §6.2: головна сітка налаштувань. Тогли/цикли редагують те саме
    // повідомлення; «Мои черги» — окреме нове повідомлення (§6.3).
    if (data.startsWith('set:')) {
      const item = data.slice(4);
      // Рішення №6: налаштування модульні — розділи notify / schedule / other.
      if (item.startsWith('sec:')) {
        const sec = item.slice(4);
        if (sec === 'groups') {
          // «👥 Групи» — окремі налаштування груп (список груп).
          await answer();
          await screenGroups(ctx);
          return;
        }
        if (sec === 'notify' || sec === 'schedule' || sec === 'other') {
          await answer();
          await redrawSettings(ctx, userId, sec);
          return;
        }
      }
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      switch (item) {
        case 'queues':
          // §6.3: окреме повідомлення з сіткою черг (не редагування).
          // Етап 14 (kyiv): замість сітки — підказка про адресу.
          await answer();
          if (kyivMode) {
            await reply(ctx, t.KYIV_QUEUES_HINT);
            return;
          }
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
          await showQuietScreen(ctx, userId);
          return;
        case 'view':
          await answer();
          await safeEdit(ctx, t.viewText(settings.scheduleView), {
            reply_markup: viewKb(settings.scheduleView, settings.lang ?? 'uk'),
          });
          return;
        case 'scheduleImage':
          await patchSettings(pool, userId, { scheduleImage: !settings.scheduleImage });
          break;
        case 'back':
          // §6.4/§6.5: «⬅️ Назад» редагує повідомлення назад у головний екран.
          await answer();
          await redrawSettings(ctx, userId, 'main');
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
          // автооновлення; увімкнено — одразу надсилаємо й закріплюємо.
          if (!next) {
            await unpinTrackedStatusFor(userId);
            await setChatState(pool, userId, 'statusMsg', null);
          } else {
            const target = await primaryQueue(ctx);
            if (target) {
              await publishStatus(userId, target, settings.lang ?? 'uk', {
                pinnedStatus: true,
                pinnedImage: settings.pinnedImage,
                invokerId: userId,
                isGroup: false,
              });
            } else {
              await reply(ctx, t.STATUS_EMPTY);
            }
          }
          break;
        }
        case 'pinnedImage': {
          // §9.15: картинка в закріпленому статусі (частково — у users/group,
          // потрібно враховувати ще не збережене значення settings.pinnedImage!).
          const next = !settings.pinnedImage;
          await patchSettings(pool, userId, { pinnedImage: next });
          if (settings.pinnedStatus) {
            const target = await primaryQueue(ctx);
            if (target) {
              await publishStatus(userId, target, settings.lang ?? 'uk', {
                pinnedStatus: true,
                pinnedImage: next,
                invokerId: userId,
                isGroup: false,
              });
            }
          }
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
      await redrawSettings(ctx, userId, settingsSectionOf(item));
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

    // §6.5: тихий режим — окремий вибір меж «З» і «До» (будь-яка година
    // 00–23), пресети, вимкнення. Старі `quiet:<h>` лишаємо сумісними
    // (початок h:00, кінець 06:00). Вибір повертає на екран тихого режиму.
    if (data.startsWith('quiet:')) {
      const arg = data.slice('quiet:'.length);
      const user = await getUser(pool, userId);
      const settings = loadSettings(user?.settings);
      const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
      const validHour = (h: number) => Number.isInteger(h) && h >= 0 && h <= 23;
      if (arg === 'off') {
        await patchSettings(pool, userId, { quietFrom: null, quietTo: null });
        await answer();
        await showQuietScreen(ctx, userId);
        return;
      }
      if (arg === 'pick:from' || arg === 'pick:to') {
        await answer();
        await showQuietScreen(ctx, userId, arg === 'pick:from' ? 'from' : 'to');
        return;
      }
      if (arg.startsWith('preset:')) {
        const m = /^(\d{1,2})-(\d{1,2})$/.exec(arg.slice('preset:'.length));
        const fromH = m ? Number(m[1]) : NaN;
        const toH = m ? Number(m[2]) : NaN;
        if (!validHour(fromH) || !validHour(toH)) return answer();
        await patchSettings(pool, userId, {
          quietFrom: hh(fromH),
          quietTo: hh(toH),
        });
        await answer();
        await showQuietScreen(ctx, userId);
        return;
      }
      if (arg.startsWith('from:') || arg.startsWith('to:')) {
        const [which, rawH] = arg.split(':');
        const h = Number(rawH);
        if (!validHour(h)) return answer();
        if (which === 'from') {
          await patchSettings(pool, userId, {
            quietFrom: hh(h),
            quietTo: settings.quietTo ?? '06:00',
          });
        } else {
          await patchSettings(pool, userId, {
            quietFrom: settings.quietFrom ?? '22:00',
            quietTo: hh(h),
          });
        }
        await answer();
        await showQuietScreen(ctx, userId);
        return;
      }
      // Сумісність зі старим форматом `quiet:<h>` — початок, кінець 06:00.
      const h = Number(arg);
      if (!validHour(h)) return answer();
      await patchSettings(pool, userId, {
        quietFrom: hh(h),
        quietTo: '06:00',
      });
      await answer();
      await showQuietScreen(ctx, userId);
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
      const labels: Record<'h' | 'p' | 'w' | 'd', string> = {
        h: t.LBL_HOME,
        p: t.LBL_PARENTS,
        w: t.LBL_WORK,
        d: t.LBL_DACHA,
      };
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
        const lines = [t.ADDRESSES_TITLE, ''];
        for (const a of addresses) {
          lines.push(
            `${labelDisplay(a.label, lang)}: ${a.city}, ${a.street}, ${a.house} · ${t.WORD_QUEUE} ${a.queue ?? '—'}`,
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
      // Рішення №4.6: звіт про відключення → за порогом 30 % користувачів
      // черги розсилаємо «👀 А у вас?» (не частіше 1 разу/год на чергу).
      if (kind === 'no_power') {
        await askNeighborsIfConfirmed(
          {
            bot: {
              api: {
                sendMessage: (chatId, text, extra) =>
                  ctx.api.sendMessage(chatId, text, extra as never),
              },
            },
            pool,
            isMuted: (id) => getAppState<boolean>(pool, `reports:mute:${id}`).then((v) => !!v),
          },
          q,
          userId,
          {
            askTitle: T.REPORTS_ASK_TITLE,
            askBody: T.REPORTS_ASK_BODY,
            btnNo: T.REPORTS_BTN_NO,
            btnOn: T.REPORTS_BTN_ON,
            btnMute: T.REPORTS_BTN_MUTE,
            callbackPrefix: 'nb2',
          },
        ).catch((e: unknown) => logger.warn({ err: String(e) }, 'звіти сусідів: помилка'));
      }
      return;
    }

    // Рішення №4.6: відповідь на запит «А у вас?» (розсилка з reports).
    if (data.startsWith('nb2:')) {
      const [, q, kindStr] = data.split(':');
      if (!q || !kindStr) return answer();
      if (kindStr === 'mute') {
        await setAppState(pool, `reports:mute:${userId}`, true);
        await answer(t.REPORTS_MUTE_DONE);
        return;
      }
      const kind = kindStr === 'outage' ? 'outage' : 'power_on';
      await insertReport(pool, { userId, chatId: null, queue: q, addressId: null, kind });
      await answer(t.REPORTS_THANKS);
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
        const { text, keyboard } = helpScreen(HELP_MAIN_ID, lang);
        await reply(ctx, text, { reply_markup: keyboard });
        return;
      }
      if (item === 'feedback') {
        await setState(pool, userId, { mode: 'feedback' });
        await answer();
        await reply(ctx, t.FEEDBACK_PROMPT);
        return;
      }
      if (item === 'support') {
        await answer();
        await reply(ctx, t.SUPPORT_TEXT, { reply_markup: supportKb(config.SUPPORT_URL, lang) });
        return;
      }
      if (item === 'lang') {
        await answer();
        await reply(ctx, t.LANG_SCREEN, { reply_markup: langSwitchKb() });
        return;
      }
      if (item === 'developer') {
        // §9.11: довідка про розробника й проєкт (HTML-розмітка).
        await answer();
        await reply(ctx, t.MORE_DEVELOPER_TEXT, { parse_mode: 'HTML' });
        return;
      }
      if (item === 'stat') {
        // §9.11.1: статистика відключень за 7/30 днів для ваших черг.
        const { settings, queues } = await userQueues(ctx);
        if (queues.length === 0) {
          // Етап 14 (kyiv): замість сітки — підказка про адресу.
          await answer();
          if (kyivMode) {
            await reply(ctx, t.KYIV_QUEUES_HINT);
            return;
          }
          await reply(ctx, t.NO_QUEUES_HINT, { reply_markup: queueGridKb(settings.queues) });
          return;
        }
        const today = dateKyiv();
        const [days7, days30] = await Promise.all([
          loadHistoryDays(pool, addDays(today, -7), addDays(today, -1)),
          loadHistoryDays(pool, addDays(today, -30), addDays(today, -1)),
        ]);
        // Рішення №4.6: фактичні відключення за сьогодні зі звітів «А у вас?»
        // (пари outage → power_on; незакритий outage рахуємо до кінця доби).
        const day = await schedules.today().catch(() => null);
        const start = new Date(`${today}T00:00:00`);
        const startIso = start.toISOString();
        const endIso = new Date(start.getTime() + 24 * 60 * 60_000).toISOString();
        const actual: { queue: string; actualMinutes: number; scheduledMinutes: number }[] = [];
        for (const q of queues) {
          const rows = await loadReportsForStats(pool, q, startIso, endIso).catch(() => []);
          if (rows.length === 0) continue;
          const est = estimateActualOutageMinutes(rows, day?.ranges[q] ?? [], startIso);
          actual.push({ queue: q, ...est });
        }
        await answer();
        await reply(
          ctx,
          t.statsText(
            queues,
            outageHoursForQueues(days7, queues),
            outageHoursForQueues(days30, queues),
            actual,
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
        return `- ${time} ${t.APPEAL_NOTE}`;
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
      const groups = await knownGroups();
      const entries = Object.entries(groups);
      if (entries.length === 0) {
        await reply(ctx, t.homeChatAdd(config.BOT_USERNAME));
        return;
      }
      const kb = new InlineKeyboard();
      for (const [chatId, g] of entries) {
        kb.text(g.title || t.CHAT_FALLBACK(chatId), `home:send:${chatId}`).row();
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
          .sendMessage(ctx.chat!.id, t.SEND_FAILED_CHAT)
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
          reply_markup: new InlineKeyboard().webApp(tt.POSTER_BTN, posterUrl),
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

  // Групи, куди додали бота, — одразу в список «Групи» налаштувань.
  bot.on('my_chat_member', async (ctx) => {
    const status = ctx.myChatMember?.new_chat_member?.status;
    if (status === 'member' || status === 'administrator') {
      await trackGroup(ctx).catch(() => undefined);
    }
  });

  // --- §6.7: inline-режим (картки черги/будинку) ---------------------------------------

  bot.on('inline_query', async (ctx) => {
    const query = (ctx.inlineQuery?.query ?? '').trim();
    if (!query) return;
    // Етап 7: мова користувача, що ввів запит (§6.7; типово 'uk').
    const lang = await langOf(ctx);
    const t = getT(lang);
    const day = await schedules.today().catch(() => null);
    const updated = schedules.updatedLabel(day);
    const user = await getUser(pool, ctx.from?.id ?? 0).catch(() => null);
    const settings = loadSettings(user?.settings);
    const chartBase = (config.WEBAPP_BASE_URL || '').replace(/\/$/, '');
    const withPhoto = settings.scheduleImage && chartBase.length > 0;
    const results: InlineCard[] = [];

    /** Картка inline: з картинкою (якщо увімкнено в налаштуваннях) або HTML-текст. */
    const pushCard = (opts: {
      id: string;
      title: string;
      desc: string;
      html: string;
      openUrl: string;
      btn: string;
      queue?: string;
    }): void => {
      const kb = new InlineKeyboard().url(opts.btn, opts.openUrl);
      if (withPhoto && opts.queue) {
        const photoUrl = `${chartBase}/api/inline-chart/${encodeURIComponent(opts.queue)}.jpg?lang=${lang}&v=${encodeURIComponent(`${day?.date ?? ''}-${updated ?? ''}`)}`;
        results.push(
          InlineQueryResultBuilder.photo(opts.id, photoUrl, {
            title: opts.title,
            description: opts.desc,
            caption: opts.html,
            parse_mode: 'HTML',
            reply_markup: kb,
          }),
        );
      } else {
        results.push(
          InlineQueryResultBuilder.article(opts.id, opts.title, {
            description: opts.desc,
            reply_markup: kb,
          }).text(opts.html, { parse_mode: 'HTML' }),
        );
      }
    };

    // Задача №3.3: київський inline — групи Yasno або адреса через довідник
    // ДТЕК (бюджет ≤3 мережевих запитів на холодний запит: вулиці → будинки → група).
    if (kyivMode) {
      try {
        const parsed = parseKyivInlineQuery(query);
        if (parsed?.kind === 'groups') {
          for (const g of parsed.groups.slice(0, 10)) {
            const ranges = day?.ranges[g] ?? [];
            const desc = t.kyivInlineScheduleDesc(ranges);
            const title = t.kyivInlineGroupTitle(g);
            pushCard({
              id: `g-${g}`,
              title,
              desc,
              html: t.inlineScheduleHtml(title, t.inlineTodayLabel(updated), ranges),
              openUrl: `https://t.me/${config.BOT_USERNAME}?start=${encodeURIComponent(g)}`,
              btn: t.KYIV_INLINE_OPEN,
              queue: g,
            });
          }
        } else if (parsed && kyivDirectory) {
          const streets = await kyivDirectory.streets(parsed.street).catch(() => []);
          if (streets.length > 0) {
            const wantedStreet = parsed.street.trim().toLowerCase();
            const st =
              streets.find((x) => x.value.trim().toLowerCase() === wantedStreet) ?? streets[0]!;
            const houseQuery = parsed.kind === 'address' ? parsed.house : '';
            const houses = await kyivDirectory.houses(st.id, houseQuery).catch(() => []);
            const best = pickBestHouse(houses, houseQuery);
            if (best) {
              const ref = await kyivDirectory.group(st.id, best.id).catch(() => null);
              const gk = ref ? kyivGroupKey(ref) : null;
              const title = t.kyivInlineAddressTitle(st.value, best.value, gk ?? '—');
              const openUrl = `https://t.me/${config.BOT_USERNAME}?start=${encodeURIComponent(`${st.value} ${best.value}`)}`;
              if (gk) {
                const ranges = day?.ranges[gk] ?? [];
                pushCard({
                  id: 'addr',
                  title,
                  desc: t.kyivInlineScheduleDesc(ranges),
                  html: t.inlineScheduleHtml(title, t.inlineTodayLabel(updated), ranges),
                  openUrl,
                  btn: t.KYIV_INLINE_OPEN,
                  queue: gk,
                });
              } else {
                const html = `<b>${escHtml(title)}</b>\n<i>${escHtml(t.KYIV_INLINE_NO_GROUP)}</i>`;
                results.push(
                  InlineQueryResultBuilder.article('addr', title, {
                    description: t.KYIV_INLINE_NO_GROUP,
                    reply_markup: new InlineKeyboard().url(t.KYIV_INLINE_OPEN, openUrl),
                  }).text(html, { parse_mode: 'HTML' }),
                );
              }
            }
          }
        }
      } catch (err) {
        logger.warn({ err: String(err) }, 'київський inline: помилка пошуку');
      }
      await ctx.answerInlineQuery(results, { cache_time: 60 }).catch(() => undefined);
      return;
    }

    // Запит-черга: `5.2` або кілька (`5.2-6.1`).
    const found = [...new Set(query.match(/\d\.\d/g) ?? [])];
    const qs = found.filter((q) => (ALL_QUEUES as string[]).includes(q)) as QueueId[];
    if (qs.length > 0 && qs.length === found.length) {
      for (const q of qs.slice(0, 10)) {
        const ranges = day?.ranges[q] ?? [];
        const title = t.inlineQueueTitle(q);
        pushCard({
          id: `q-${q}`,
          title,
          desc: t.inlineQueueDesc(ranges),
          html: t.inlineScheduleHtml(title, t.inlineTodayLabel(updated), ranges),
          openUrl: `https://t.me/${config.BOT_USERNAME}?start=${q}`,
          btn: t.INLINE_SUBSCRIBE,
          queue: q,
        });
      }
    } else {
      // Запит-адреса: вулиця + номер будинку (§6.7).
      const parsed = parseAddressQuery(query);
      if (parsed) {
        const index = await getIndex().catch(() => null);
        const matches = index ? index.lookup(parsed) : [];
        for (const [i, m] of matches.slice(0, 10).entries()) {
          const ranges = day?.ranges[m.queue] ?? [];
          const title = `${m.street}, ${m.house} · ${t.inlineQueueTitle(m.queue)}`;
          const desc = t.inlineBuildingDesc(m.street, m.house, m.queue, ranges);
          pushCard({
            id: `addr-${i}`,
            title,
            desc,
            html: t.inlineScheduleHtml(title, t.inlineTodayLabel(updated), ranges),
            openUrl: `https://t.me/${config.BOT_USERNAME}?start=${encodeURIComponent(`${m.street} ${m.house}`)}`,
            btn: t.INLINE_SUBSCRIBE_ADDRESS,
            queue: m.queue,
          });
        }
      }
    }
    // §6.7: без персональних даних; кеш 60 с, щоб не бʼяти в джерела.
    await ctx.answerInlineQuery(results, { cache_time: 60 }).catch(() => undefined);
  });

  // Прогрів кешу індексу адрес на старті: перший пошук не чекає навантаження
  // з БД і побудову (~20 мс + запит). Помилки ігноруємо — повтор на першому запиті.
  // Етап 14 (kyiv): індекс ЗОЕ не використовуємо — не гріємо.
  if (!kyivMode) void getIndex().catch(() => undefined);
}
