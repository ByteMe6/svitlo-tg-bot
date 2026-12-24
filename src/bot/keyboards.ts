// Клавіатури (ТЗ §4.3, §6.3, §8, §9). Тільки конструктори — без логіки.
// Етап 7: всі конструктори приймають необов'язковий `lang` (за замовч. 'uk'),
// RU-підписи — за ТЗ §12.

import {
  InlineKeyboard,
  Keyboard,
} from 'grammy';
import type { QueueId } from '../model/types.js';
import type { SavedAddress } from '../storage/addresses.js';
import { labelDisplay, type GroupSettings, type Settings } from './settings.js';
import { getT } from './locale.js';
import { DONATE_STARS } from './texts.js';

/** Головне reply-меню: 3 ряди × 3 (ТЗ §4.3). Ніколи не змінюється (§4.2.2).
 *  «🗺 Карта» є і в київському режимі (інтерактивна карта за адресами). */
export function mainMenu(
  lang: 'uk' | 'ru' = 'uk',
  _opts?: { kyiv?: boolean },
): Keyboard {
  const t = getT(lang);
  return new Keyboard()
    .text(t.SIGNATURES.check).text(t.SIGNATURES.today).text(t.SIGNATURES.tomorrow)
    .row()
    .text(t.MENU_BTN_ADDRESSES).text(t.WHY_TITLE).text(t.MENU_BTN_MAP)
    .row()
    .text(t.MENU_BTN_SETTINGS).text(t.MORE_TITLE).text(t.MENU_BTN_SUPPORT)
    .resized()
    .persistent();
}

/** §9.0: вибір мови при першому запуску (назви мов однакові — без lang). */
export function langPickKb(): InlineKeyboard {
  return new InlineKeyboard().text('🇺🇦 Українська', 'lang:uk').text('🇷🇺 Русский', 'lang:ru');
}

/** §9.11.5: перемикання мови з «☰ Ще» (без прапорців, як в ТЗ). */
export function langSwitchKb(): InlineKeyboard {
  return new InlineKeyboard().text('Українська', 'lang:uk').text('Русский', 'lang:ru');
}

/** §6.3: сітка черг 6×2; обрана — `✅` перед номером. */
export function queueGridKb(selected: QueueId[]): InlineKeyboard {
  const all: QueueId[] = [
    '1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
  ];
  const kb = new InlineKeyboard();
  all.forEach((q, i) => {
    const mark = selected.includes(q) ? `✅ ${q}` : q;
    kb.text(mark, `q:${q}`);
    if (i % 2 === 1) kb.row();
  });
  return kb;
}

/**
 * §9.7.3/§4.4: рядок на адресу — [назва → перейменування, 🗑 Видалити].
 * Після списку (ТЗ §4.4): `[🔦 Чому немає світла?]`, `[📤 Сусідам,
 * 🏠 У чат будинку]` та `[🖨 Оголошення для під'їзду]` (web_app на /poster/).
 * URL передаються готовими — keyboards.ts лишається чистим конструктором
 * без знань про config.
 */
export function addressListKb(
  addresses: SavedAddress[],
  lang: 'uk' | 'ru' = 'uk',
  extra?: { shareUrl?: string; posterUrl?: string },
): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard();
  for (const a of addresses) {
    kb.text(labelDisplay(a.label, lang), `arename:${a.id}`).text(t.BTN_DELETE, `adel:${a.id}`).row();
  }
  kb.text(t.WHY_TITLE, 'why');
  if (extra?.shareUrl) {
    kb.url(t.NEIGHBORS_BTN, extra.shareUrl);
  }
  kb.text(t.HOME_CHAT_BTN, 'home:pick').row();
  if (extra?.posterUrl) {
    kb.webApp(t.POSTER_BTN, extra.posterUrl).row();
  }
  return kb;
}

/**
 * Парсинг callback-а з цілим id: `<prefix><id>` → id > 0 або null.
 * Захист від off-by-one зрізів (баг 17.12.2026: 'arename:'.slice(7) →
 * ':2' → NaN → тихий no-op перейменування).
 */
export function parseIdCallback(data: string, prefix: string): number | null {
  if (!data.startsWith(prefix)) return null;
  const id = Number(data.slice(prefix.length));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * §8.3: парсинг callback-а назви адреси `lbl:<id>:<kind>` → { id, kind }.
 * Витягнуто в чисту функцію ради регресійного тесту (баг: хибний
 * деструкторинг `[, , idStr, kind]` давав id=NaN і мовчазну відмову).
 */
export function parseLabelCallback(data: string): { id: number; kind: string } | null {
  const parts = data.split(':');
  if (parts.length !== 3 || parts[0] !== 'lbl') return null;
  const id = Number(parts[1]);
  if (!Number.isInteger(id) || id <= 0) return null;
  return { id, kind: parts[2]! };
}

/**
 * §8.3: назви після збереження адреси. Рядки `[📤 Сусідам][🏠 У чат будинку]`
 * і `[🖨 Оголошення для під'їзду]` — етапи 7/10 (share), поки відкладені.
 * RU-назви кнопок — ТЗ §12 (Дом/Родители/Работа/Дача/Своё название).
 */
export function savedLabelKb(addressId: number, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  return new InlineKeyboard()
    .text(t.LBL_HOME, `lbl:${addressId}:h`)
    .text(t.LBL_PARENTS, `lbl:${addressId}:p`)
    .row()
    .text(t.LBL_WORK, `lbl:${addressId}:w`)
    .text(t.LBL_DACHA, `lbl:${addressId}:d`)
    .row()
    .text(t.LBL_CUSTOM, `lbl:${addressId}:c`);
}

/** §8.2.2: кілька збігів — по одній кнопці на рядок. */
export function pickKb(
  matches: { city: string; street: string; house: string; queue: string }[],
): InlineKeyboard {
  const kb = new InlineKeyboard();
  matches.forEach((m, i) => {
    kb.text(`${m.city}, ${m.street}, ${m.house} → ${m.queue}`, `pick:${i}`).row();
  });
  return kb;
}

/** §9.7.1/§8.2.1: картка адреси. «Сусіди на карті» — етап 9. */
export function cardKb(matchIndex: number, exact: boolean, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard().text(t.BTN_SAVE, `save:${matchIndex}`);
  if (!exact) kb.row().text(t.BTN_NOT_MINE, 'notmine');
  return kb;
}

/** §8.2.3: не знайдено. */
export function notFoundKb(lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  return new InlineKeyboard().text(t.TRY_WHY_BTN, 'why');
}

/** §9.5: кнопки відхилень; для кількох черг — по ряду на чергу. */
export function deviationKb(queues: QueueId[], lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  const no = t.NO_POWER_BTN;
  const yes = t.POWER_ON_BTN;
  const kb = new InlineKeyboard();
  if (queues.length === 1) {
    const q = queues[0]!;
    kb.text(no, `dev:no:${q}`).text(yes, `dev:yes:${q}`);
    return kb;
  }
  for (const q of queues) {
    kb.text(`${no} ${q}`, `dev:no:${q}`).text(`${yes} ${q}`, `dev:yes:${q}`).row();
  }
  return kb;
}

/** §9.11: меню «☰ Ще» / «☰ Ещё». */
export function moreKb(supportUrl: string, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard()
    .text(t.MORE_STAT, 'more:stat')
    .text(t.MORE_SHARE, 'more:share')
    .row()
    .text(t.MORE_HELP, 'more:help')
    .text(t.MORE_FEEDBACK, 'more:feedback')
    .row()
    .text(t.LANG_BTN, 'more:lang')
    .row()
    // «Розробник» — callback (довідка про розробника й проєкт), не URL-кнопка.
    .text(t.MORE_DEVELOPER, 'more:developer');
  void supportUrl;
  return kb;
}

/** §9.12/§9.13: підтримка (URL-кнопка; без URL — кнопки немає). */
export function supportKb(supportUrl: string, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard | undefined {
  void supportUrl;
  const t = getT(lang);
  const kb = new InlineKeyboard();
  for (const s of DONATE_STARS) kb.text(t.DONATE_BTN(s), `donate:${s}`).row();
  return kb;
}

// --- Екран «🔔 Налаштування» (етап 6, ТЗ §6.2–6.6) ------------------------------------------------

/**
 * §6.2: підпис кнопки-перемикача. `✅` — після емодзі й перед назвою
 * (`☀️✅ Ранковий графік`); вимкнено — без `✅`, із суфіксом ` —`.
 */
function toggleLabel(emoji: string, name: string, on: boolean): string {
  return on ? `${emoji}✅ ${name}` : `${emoji} ${name} —`;
}

/**
 * §6.2: inline-сітка 10 рядів екрана налаштувань — ОДНО повідомлення,
 * зміни редагують те саме повідомлення. «⬅️ Назад» немає (§6.2).
 * RU-підписи — ТЗ §12 («все изменения», «включено», «Вид графика» тощо).
 */
export type SettingsKbSection = 'main' | 'notify' | 'schedule' | 'other';

export function settingsKb(
  s: Settings,
  lang: 'uk' | 'ru' = 'uk',
  section: SettingsKbSection = 'main',
): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard();
  if (section === 'notify') {
    return kb
      .text(t.SET_REMINDERS, 'set:reminders')
      .text(t.SET_QUIET, 'set:quiet')
      .row()
      .text(toggleLabel('☀️', t.SET_MORNING, s.morningBrief), 'set:morningBrief')
      .text(toggleLabel('📭', t.SET_QUIET_DAYS, s.quietDays), 'set:quietDays')
      .row()
      .text(`💡 ${t.SET_RETURN}: ${t.fmtReturnReminder(s)}`, 'set:return')
      .row()
      .text(toggleLabel('📊', t.SET_WEEKLY, s.weeklySummary), 'set:weeklySummary')
      .text(toggleLabel('📌', t.SET_PINNED, s.pinnedStatus), 'set:pinnedStatus')
      .row()
      .text(toggleLabel('🖼', t.SET_PINNED_IMAGE, s.pinnedImage), 'set:pinnedImage')
      .row()
      .text(`🔔 ${t.SET_SOUND}: ${t.fmtSoundMode(s.soundMode)}`, 'set:sound')
      .row()
      .text(t.BACK_BTN, 'set:back');
  }
  if (section === 'schedule') {
    return kb
      .text(toggleLabel('🖼', t.SET_SCHEDULE_IMAGE, s.scheduleImage), 'set:scheduleImage')
      .row()
      .text(t.SET_VIEW, 'set:view')
      .row()
      .text(toggleLabel('👥', t.SET_NEIGHBORS, s.neighborQuestions), 'set:neighborQuestions')
      .row()
      .text(toggleLabel('📤', t.SET_CHANGE_BTNS, s.changeButtons), 'set:changeButtons')
      .row()
      .text(toggleLabel('🧹', t.SET_CLEANUP, s.cleanupOldChanges), 'set:cleanupOldChanges')
      .row()
      .text(t.BACK_BTN, 'set:back');
  }
  if (section === 'other') {
    return kb
      .text(t.SET_QUEUES, 'set:queues')
      .row()
      .text(t.LANG_BTN, 'more:lang')
      .row()
      .text(t.BACK_BTN, 'set:back');
  }
  return kb
    .text(t.SET_SEC_NOTIFY, 'set:sec:notify')
    .text(t.SET_SEC_SCHEDULE, 'set:sec:schedule')
    .row()
    .text(t.SET_SEC_GROUPS, 'set:sec:groups')
    .text(t.SET_SEC_OTHER, 'set:sec:other')
    .row()
    .text(t.LANG_BTN, 'more:lang');
}

/** Розділ налаштувань, у якому живе перемикач (для перемальовки). */
export function settingsSectionOf(item: string): SettingsKbSection {
  if (
    [
      'reminders',
      'quiet',
      'morningBrief',
      'quietDays',
      'return',
      'weeklySummary',
      'pinnedStatus',
      'pinnedImage',
      'sound',
    ].includes(item)
  ) {
    return 'notify';
  }
  if (
    ['scheduleImage', 'view', 'neighborQuestions', 'changeButtons', 'cleanupOldChanges'].includes(item)
  ) {
    return 'schedule';
  }
  if (item === 'queues') return 'other';
  return 'main';
}

// --- «👥 Групи»: окремі налаштування груп (chat_state) --------------------------------

/** Поля налаштувань групи, які перемикаються кнопками. */
export type GroupSettingField = 'pinnedStatus' | 'pinnedImage' | 'notifyChanges';

/** Розбір callback-а налаштувань групи: `gset:list|open|toggle|back`. */
export type GroupCallback =
  | { action: 'list' }
  | { action: 'back' }
  | { action: 'open'; chatId: number }
  | { action: 'time'; chatId: number }
  | { action: 'toggle'; chatId: number; field: GroupSettingField };

/**
 * Розбір callback-а налаштувань групи. Callback має бути коротким (<64 байт),
 * тому id групи передається числом: `gset:toggle:-1001234567890:pinnedStatus`.
 */
export function parseGroupCallback(data: string): GroupCallback | null {
  if (!data.startsWith('gset:')) return null;
  const rest = data.slice('gset:'.length);
  if (rest === 'list') return { action: 'list' };
  if (rest === 'back') return { action: 'back' };
  const parts = rest.split(':');
  if (parts[0] === 'open' && parts.length === 2) {
    const chatId = Number(parts[1]);
    if (!Number.isInteger(chatId) || chatId === 0) return null;
    return { action: 'open', chatId };
  }
  if (parts[0] === 'time' && parts.length === 2) {
    const chatId = Number(parts[1]);
    if (!Number.isInteger(chatId) || chatId === 0) return null;
    return { action: 'time', chatId };
  }
  if (parts[0] === 'toggle' && parts.length === 3) {
    const chatId = Number(parts[1]);
    if (!Number.isInteger(chatId) || chatId === 0) return null;
    const field = parts[2];
    if (field !== 'pinnedStatus' && field !== 'pinnedImage' && field !== 'notifyChanges') {
      return null;
    }
    return { action: 'toggle', chatId, field };
  }
  return null;
}

/** Список відомих груп: кнопка на групу + «⬅️ Назад» до налаштувань. */
export function groupListKb(
  groups: { chatId: string; title: string }[],
  lang: 'uk' | 'ru' = 'uk',
): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard();
  for (const g of groups) {
    kb.text(g.title || t.GROUP_FALLBACK_TITLE(g.chatId), `gset:open:${g.chatId}`).row();
  }
  kb.text(t.BACK_BTN, 'set:back');
  return kb;
}

/** Екран налаштувань однієї групи: перемикачі, час першого оповіщення + «⬅️ Назад». */
export function groupSettingsKb(
  chatId: number,
  gs: GroupSettings,
  lang: 'uk' | 'ru' = 'uk',
): InlineKeyboard {
  const t = getT(lang);
  return new InlineKeyboard()
    .text(
      toggleLabel('📌', t.GROUP_SET_PINNED_STATUS, gs.pinnedStatus),
      `gset:toggle:${chatId}:pinnedStatus`,
    )
    .row()
    .text(
      toggleLabel('🖼', t.GROUP_SET_PINNED_IMAGE, gs.pinnedImage),
      `gset:toggle:${chatId}:pinnedImage`,
    )
    .row()
    .text(
      `⏰ ${t.GROUP_SET_FIRST_TIME}: ${gs.firstNotifyTime ?? t.OFF_WORD}`,
      `gset:time:${chatId}`,
    )
    .row()
    .text(
      toggleLabel('📣', t.GROUP_SET_NOTIFY_CHANGES, gs.notifyChanges),
      `gset:toggle:${chatId}:notifyChanges`,
    )
    .row()
    .text(t.BACK_BTN, 'gset:list');
}

/**
 * §6.4: екран «⏰ Нагадування». ⏰ — мультивибір offsets перед відключенням;
 * 💡 — один offset перед поверненням (`retr:0` = «у момент»); повторний тап
 * 💡 вимикає нагадування про повернення. `⬅️ Назад` — назад у §9.10.
 */
export function remindersKb(s: Settings, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  const unit = t.UNIT_MIN;
  const offs = [10, 20, 30, 60];
  const kb = new InlineKeyboard();
  for (const o of offs) {
    kb.text(s.reminderOffsets.includes(o) ? `⏰✅ ${o} ${unit}` : `⏰ ${o} ${unit}`, `remt:${o}`);
  }
  kb.row();
  for (const o of offs) {
    const on = s.returnReminder && s.returnOffset === o;
    kb.text(on ? `💡✅ ${o} ${unit}` : `💡 ${o} ${unit}`, `retr:${o}`);
  }
  kb.row();
  const atMoment = s.returnReminder && s.returnOffset === 0;
  kb.text(atMoment ? t.REM_AT_MOMENT : t.REM_AT_MOMENT_OFF, 'retr:0');
  kb.row();
  kb.text(t.BACK_BTN, 'set:back');
  return kb;
}

/** Тип межі тихого режиму для екранів вибору години. */
export type QuietPickKind = 'from' | 'to';

/** Пресети тихого режиму: [година-з, година-до]. */
export const QUIET_PRESETS: readonly [number, number][] = [
  [22, 6],
  [23, 7],
  [0, 6],
];

/**
 * §6.5: головний екран «🌙 Тихий режим». Окремо «З: …» і «До: …» (будь-яка
 * година 00–23), пресети та «Вимкнути тихий режим» (лише коли увімкнено).
 */
export function quietKb(
  s: Pick<Settings, 'quietFrom' | 'quietTo'>,
  lang: 'uk' | 'ru' = 'uk',
): InlineKeyboard {
  const t = getT(lang);
  const enabled = s.quietFrom !== null && s.quietTo !== null;
  const kb = new InlineKeyboard()
    .text(
      `${t.QUIET_FROM_LABEL}: ${s.quietFrom ?? '—'}`,
      'quiet:pick:from',
    )
    .text(
      `${t.QUIET_TO_LABEL}: ${s.quietTo ?? '—'}`,
      'quiet:pick:to',
    )
    .row();
  for (const [fromH, toH] of QUIET_PRESETS) {
    const from = `${String(fromH).padStart(2, '0')}:00`;
    const to = `${String(toH).padStart(2, '0')}:00`;
    const active = s.quietFrom === from && s.quietTo === to;
    const label = `${from}–${to}`;
    kb.text(active ? `✅ ${label}` : label, `quiet:preset:${fromH}-${toH}`);
  }
  kb.row();
  if (enabled) {
    kb.text(t.QUIET_OFF_BTN, 'quiet:off').row();
  }
  kb.text(t.BACK_BTN, 'set:back');
  return kb;
}

/**
 * §6.5: сітка 24 годин по 6 у рядку для вибору межі тихого режиму.
 * Активна (поточна) година позначена `✅`; вибір повертає на екран режиму.
 */
export function quietPickKb(
  kind: QuietPickKind,
  activeHour: number | null,
  lang: 'uk' | 'ru' = 'uk',
): InlineKeyboard {
  const t = getT(lang);
  const prefix = kind === 'from' ? 'quiet:from' : 'quiet:to';
  const kb = new InlineKeyboard();
  for (let h = 0; h < 24; h++) {
    const hh = `${String(h).padStart(2, '0')}:00`;
    kb.text(h === activeHour ? `✅ ${hh}` : hh, `${prefix}:${h}`);
    if (h % 6 === 5) kb.row();
  }
  kb.text(t.BACK_BTN, 'set:quiet');
  return kb;
}

/** §6.6: вигляд графіка; `✅` перед номером поточного; «⬅️ Назад» немає.
 * Назми виглядів — ті самі, що у fmtScheduleView (каталог текстів). */
export function viewKb(view: Settings['scheduleView'], lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const t = getT(lang);
  const kb = new InlineKeyboard();
  for (const v of [1, 2, 3] as const) {
    kb.text(`${v === view ? '✅ ' : ''}${v}. ${t.fmtScheduleView(v)}`, `view:${v}`);
    // newRow лише між кнопками — останній .row() створив би порожній рядок.
    if (v !== 3) kb.row();
  }
  return kb;
}
