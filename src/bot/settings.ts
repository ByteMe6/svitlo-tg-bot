// Налаштування користувача/чату (ТЗ §2.4) та «мої черги» (§7.1).
// Значення зберігаються у users.settings_json поверх дефолтів.

import type { QueueId } from '../model/types.js';

export type SoundMode = 'all' | 'important' | 'off';

export type Settings = {
  lang: 'uk' | 'ru' | null;
  queues: QueueId[]; // явно обрані (§6.3); об'єднуються з чергами адрес
  reminderOffsets: number[]; // за замовч. [30]
  returnReminder: boolean;
  returnOffset: number;
  quietFrom: string | null;
  quietTo: string | null;
  soundMode: SoundMode;
  cleanupOldChanges: boolean;
  morningBrief: boolean;
  quietDays: boolean;
  weeklySummary: boolean;
  pinnedStatus: boolean;
  /** Картинка-графік у закріпленому статусі (§9.15). */
  pinnedImage: boolean;
  neighborQuestions: boolean;
  changeButtons: boolean;
  scheduleView: 1 | 2 | 3;
  notifyScheduleChanges: boolean;
  /** Рішення замовника: надсилати картинку-графік разом із текстом. */
  scheduleImage: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  lang: null,
  queues: [],
  reminderOffsets: [30],
  returnReminder: true,
  returnOffset: 10,
  quietFrom: '00:00',
  quietTo: '06:00',
  soundMode: 'all',
  cleanupOldChanges: true,
  morningBrief: true,
  quietDays: true,
  weeklySummary: true,
  pinnedStatus: true,
  pinnedImage: true,
  neighborQuestions: true,
  changeButtons: false,
  scheduleView: 1,
  notifyScheduleChanges: true,
  scheduleImage: true,
};

/**
 * Налаштування окремої групи (chat_state: chat_id = id групи, key = 'settings').
 * Це НЕ налаштування користувача — окремий тип, бо керується групою, а не
 * особистим акаунтом (див. loadGroupSettings).
 */
export type GroupSettings = {
  /** Закріплювати статус у групі та оновлювати його автоматично. */
  pinnedStatus: boolean;
  /** Надсилати статус картинкою-графіком. */
  pinnedImage: boolean;
  /** Мова статусів групи; null — типово 'uk'. */
  lang: 'uk' | 'ru' | null;
  /** Година першого щоденного оповіщення групи ('HH:MM'); null — вимкнено. */
  firstNotifyTime: string | null;
  /** Оповіщати про зміни графіка окремими повідомленнями в групу. */
  notifyChanges: boolean;
};

/** Доступні години першого оповіщення групи (цикл у налаштуваннях). */
export const GROUP_FIRST_NOTIFY_TIMES = [
  '06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00',
];

export const DEFAULT_GROUP_SETTINGS: GroupSettings = {
  pinnedStatus: true,
  pinnedImage: true,
  lang: null,
  firstNotifyTime: '08:00',
  notifyChanges: true,
};

/** Значення з JSON зливаються поверх дефолтів налаштувань групи. */
export function loadGroupSettings(json: unknown): GroupSettings {
  const out: GroupSettings = { ...DEFAULT_GROUP_SETTINGS };
  if (typeof json !== 'object' || json === null) return out;
  const src = json as Record<string, unknown>;
  if (typeof src.pinnedStatus === 'boolean') out.pinnedStatus = src.pinnedStatus;
  if (typeof src.pinnedImage === 'boolean') out.pinnedImage = src.pinnedImage;
  if (src.lang === 'uk' || src.lang === 'ru') out.lang = src.lang;
  if (typeof src.notifyChanges === 'boolean') out.notifyChanges = src.notifyChanges;
  // firstNotifyTime: null — вимкнено; інакше валідний 'HH:MM'.
  if (src.firstNotifyTime === null) out.firstNotifyTime = null;
  else if (
    typeof src.firstNotifyTime === 'string' &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(src.firstNotifyTime)
  ) {
    out.firstNotifyTime = src.firstNotifyTime;
  }
  return out;
}

/**
 * Telegram: id груп/супергруп від'ємні, приватних чатів — додатні.
 * Допомагає відрізнити приватний статус від групового (напр. в engine).
 */
export function isGroupChatId(chatId: number): boolean {
  return chatId < 0;
}

/** Значення з JSON зливаються поверх дефолтів (невідомі ключі ігноруються). */
export function loadSettings(json: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS, queues: [], reminderOffsets: [30] };
  if (typeof json !== 'object' || json === null) return out;
  const src = json as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = src[key];
    if (v === undefined) continue;
    if (Array.isArray(v) && Array.isArray(out[key])) {
      (out[key] as unknown[]) = v.filter(
        (x) => typeof x === typeof (out[key] as unknown[])[0],
      );
    } else if (typeof v === typeof out[key]) {
      (out[key] as unknown) = v;
    }
  }
  if (out.scheduleView !== 1 && out.scheduleView !== 2 && out.scheduleView !== 3) {
    out.scheduleView = 1;
  }
  if (out.soundMode !== 'all' && out.soundMode !== 'important' && out.soundMode !== 'off') {
    out.soundMode = 'all';
  }
  // Тихий режим: обидві межі — валідні 'HH:MM' (або обидві null = вимкнено).
  // Якщо ключів немає в JSON — лишаємо дефолт 00:00–06:00 (ТЗ §10.7);
  // явний null/часткові/невалідні значення вимикають режим.
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  const valid = (v: unknown): v is string => typeof v === 'string' && hhmm.test(v);
  if (src.quietFrom !== undefined || src.quietTo !== undefined) {
    if (valid(src.quietFrom) && valid(src.quietTo)) {
      out.quietFrom = src.quietFrom;
      out.quietTo = src.quietTo;
    } else {
      out.quietFrom = null;
      out.quietTo = null;
    }
  }
  return out;
}

/**
 * «Мої черги» = явно обрані ∪ черги збережених адрес, з дедуплікацією,
 * порядок зростання 1.1 … 6.2 (ТЗ §7.1).
 */
export function mergedQueues(
  explicit: QueueId[],
  addressQueues: (QueueId | null)[],
): QueueId[] {
  const set = new Set<QueueId>([...explicit, ...addressQueues.filter((q): q is QueueId => q !== null)]);
  return [...set].sort();
}

/**
 * «Черга 5.2 (🏠 Дім)» — якщо для черги є збережена адреса (§4.2.7).
 * `labelDisplay` додає 🏠 лише до стандартної назви «Дім» (§9.7.3);
 * `lang` — мова підпису (етап 7: RU «🏠 Дом»).
 */
export function labelDisplay(label: string, lang: 'uk' | 'ru' = 'uk'): string {
  if (label !== 'Дім' && label !== 'Дом') return label;
  return lang === 'ru' ? '🏠 Дом' : '🏠 Дім';
}

export function queueTitle(
  queue: QueueId,
  addresses: { queue: QueueId | null; label: string }[],
  lang: 'uk' | 'ru' = 'uk',
): string {
  const addr = addresses.find((a) => a.queue === queue);
  const word = lang === 'ru' ? 'Очередь' : 'Черга';
  return addr
    ? `${word} ${queue} (${labelDisplay(addr.label, lang)})`
    : `${word} ${queue}`;
}
