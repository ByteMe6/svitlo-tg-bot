// Клавіатури (ТЗ §4.3, §6.3, §8, §9). Тільки конструктори — без логіки.
// Етап 7: всі конструктори приймають необов'язковий `lang` (за замовч. 'uk'),
// RU-підписи — за ТЗ §12.

import {
  InlineKeyboard,
  Keyboard,
} from 'grammy';
import type { QueueId } from '../model/types.js';
import type { SavedAddress } from '../storage/addresses.js';
import { labelDisplay, type Settings } from './settings.js';

/** Головне reply-меню: 3 ряди × 3 (ТЗ §4.3). Ніколи не змінюється (§4.2.2). */
export function mainMenu(lang: 'uk' | 'ru' = 'uk'): Keyboard {
  if (lang === 'ru') {
    return new Keyboard()
      .text('💡 Проверить сейчас').text('📅 График сегодня').text('📆 График на завтра')
      .row()
      .text('📍 Мои адреса').text('🔦 Почему нет света?').text('🗺 Карта')
      .row()
      .text('🔔 Настройки').text('☰ Ещё').text('💛 Поддержать')
      .resized()
      .persistent();
  }
  return new Keyboard()
    .text('💡 Перевірити зараз').text('📅 Графік сьогодні').text('📆 Графік на завтра')
    .row()
    .text('📍 Мої адреси').text('🔦 Чому немає світла?').text('🗺 Карта')
    .row()
    .text('🔔 Налаштування').text('☰ Ще').text('💛 Підтримати')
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
  const del = lang === 'ru' ? '🗑 Удалить' : '🗑 Видалити';
  const why = lang === 'ru' ? '🔦 Почему нет света?' : '🔦 Чому немає світла?';
  const kb = new InlineKeyboard();
  for (const a of addresses) {
    kb.text(labelDisplay(a.label, lang), `arename:${a.id}`).text(del, `adel:${a.id}`).row();
  }
  kb.text(why, 'why');
  if (extra?.shareUrl) {
    kb.url(lang === 'ru' ? '📤 Соседям' : '📤 Сусідам', extra.shareUrl);
  }
  kb.text(lang === 'ru' ? '🏠 В чат дома' : '🏠 У чат будинку', 'home:pick').row();
  if (extra?.posterUrl) {
    kb.webApp(lang === 'ru' ? "🖨 Объявление для подъезда" : "🖨 Оголошення для під'їзду", extra.posterUrl).row();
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
  const names =
    lang === 'ru'
      ? { h: 'Дом', p: 'Родители', w: 'Работа', d: 'Дача', c: 'Своё название' }
      : { h: 'Дім', p: 'Батьки', w: 'Робота', d: 'Дача', c: 'Своя назва' };
  return new InlineKeyboard()
    .text(names.h, `lbl:${addressId}:h`)
    .text(names.p, `lbl:${addressId}:p`)
    .row()
    .text(names.w, `lbl:${addressId}:w`)
    .text(names.d, `lbl:${addressId}:d`)
    .row()
    .text(names.c, `lbl:${addressId}:c`);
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
  const save = lang === 'ru' ? '💾 Сохранить адрес' : '💾 Зберегти адресу';
  const notmine = lang === 'ru' ? '🚫 Это не мой адрес' : '🚫 Це не моя адреса';
  const kb = new InlineKeyboard().text(save, `save:${matchIndex}`);
  if (!exact) kb.row().text(notmine, 'notmine');
  return kb;
}

/** §8.2.3: не знайдено. */
export function notFoundKb(lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const label =
    lang === 'ru' ? '🔦 Попробовать «Почему нет света?»' : '🔦 Спробувати «Чому немає світла?»';
  return new InlineKeyboard().text(label, 'why');
}

/** §9.5: кнопки відхилень; для кількох черг — по ряду на чергу. */
export function deviationKb(queues: QueueId[], lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const no = lang === 'ru' ? '❌ Нет света' : '❌ Немає світла';
  const yes = lang === 'ru' ? '✅ Свет есть' : '✅ Світло є';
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
  const stat = lang === 'ru' ? '📊 Статистика' : '📊 Статистика';
  const share = lang === 'ru' ? '🤝 Поделиться' : '🤝 Поділитися';
  const help = lang === 'ru' ? '❓ Справка' : '❓ Довідка';
  const feedback = lang === 'ru' ? "✉️ Обратная связь" : "✉️ Зворотній зв'язок";
  const kb = new InlineKeyboard()
    .text(stat, 'more:stat')
    .text(share, 'more:share')
    .row()
    .text(help, 'more:help')
    .text(feedback, 'more:feedback')
    .row()
    .text('🌐 Мова / Язык', 'more:lang');
  void supportUrl;
  return kb;
}

/** §9.12/§9.13: підтримка (URL-кнопка; без URL — кнопки немає). */
export function supportKb(supportUrl: string, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard | undefined {
  if (!supportUrl) return undefined;
  const label = lang === 'ru' ? '💛 Поддержать проект' : '💛 Підтримати проєкт';
  return new InlineKeyboard().url(label, supportUrl);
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
export function settingsKb(s: Settings, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const ru = lang === 'ru';
  const off = ru ? 'выключено' : 'вимкнено';
  const sound =
    s.soundMode === 'all'
      ? ru ? 'все изменения' : 'усі зміни'
      : s.soundMode === 'important'
        ? ru ? 'только важное' : 'лише важливе'
        : off;
  const unit = ru ? 'мин' : 'хв';
  const ret = s.returnReminder ? `за ${s.returnOffset} ${unit}` : off;
  return new InlineKeyboard()
    .text(ru ? '⚙️ Мои очереди' : '⚙️ Мої черги', 'set:queues')
    .row()
    .text(ru ? '⏰ Напоминания' : '⏰ Нагадування', 'set:reminders')
    .text('🌙 Тихий режим', 'set:quiet')
    .row()
    .text(toggleLabel('☀️', ru ? 'Утренний график' : 'Ранковий графік', s.morningBrief), 'set:morningBrief')
    .text(toggleLabel('📭', ru ? 'Тихие дни' : 'Спокійні дні', s.quietDays), 'set:quietDays')
    .row()
    .text(`💡 ${ru ? 'Свет вернётся' : 'Світло повернеться'}: ${ret}`, 'set:return')
    .row()
    .text(toggleLabel('📊', ru ? 'Итоги недели' : 'Тижневий підсумок', s.weeklySummary), 'set:weeklySummary')
    .text(toggleLabel('📌', ru ? 'Статус в закрепе' : 'Статус у закріпі', s.pinnedStatus), 'set:pinnedStatus')
    .row()
    .text(`🔔 ${ru ? 'Звук' : 'Звук'}: ${sound}`, 'set:sound')
    .text(toggleLabel('🧹', ru ? 'Старые изменения' : 'Старі зміни', s.cleanupOldChanges), 'set:cleanupOldChanges')
    .row()
    .text(toggleLabel('👥', ru ? 'Вопросы от соседей' : 'Питання від сусідів', s.neighborQuestions), 'set:neighborQuestions')
    .row()
    .text(toggleLabel('📤', ru ? 'Кнопки «Предупредить соседей»' : 'Кнопки «Попередити сусідів»', s.changeButtons), 'set:changeButtons')
    .row()
    .text(ru ? '🎨 Вид графика' : '🎨 Вигляд графіка', 'set:view')
    .row()
    .text('🌐 Мова / Язык', 'more:lang');
}

/**
 * §6.4: екран «⏰ Нагадування». ⏰ — мультивибір offsets перед відключенням;
 * 💡 — один offset перед поверненням (`retr:0` = «у момент»); повторний тап
 * 💡 вимикає нагадування про повернення. `⬅️ Назад` — назад у §9.10.
 */
export function remindersKb(s: Settings, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const ru = lang === 'ru';
  const unit = ru ? 'мин' : 'хв';
  const atMomentLabel = ru
    ? '💡✅ В момент, когда свет должен вернуться'
    : '💡✅ У момент, коли світло має повернутися';
  const atMomentLabelOff = ru
    ? '💡 В момент, когда свет должен вернуться'
    : '💡 У момент, коли світло має повернутися';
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
  kb.text(atMoment ? atMomentLabel : atMomentLabelOff, 'retr:0');
  kb.row();
  kb.text('⬅️ Назад', 'set:back');
  return kb;
}

/**
 * §6.5: екран «🌙 Тихий режим». Показані години — ПОЧАТОК (кінець завжди
 * 06:00). `Вимкнути тихий режим` — лише коли режим увімкнено.
 */
export function quietKb(enabled: boolean, lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const hours = [20, 21, 22, 23, 0, 1];
  const kb = new InlineKeyboard();
  hours.forEach((h, i) => {
    kb.text(`${String(h).padStart(2, '0')}:00`, `quiet:${h}`);
    if (i === hours.length - 1) kb.row();
  });
  if (enabled) {
    kb.text(lang === 'ru' ? 'Выключить тихий режим' : 'Вимкнути тихий режим', 'quiet:off').row();
  }
  kb.text('⬅️ Назад', 'set:back');
  return kb;
}

/** §6.6: вигляд графіка; `✅` перед номером поточного; «⬅️ Назад» немає.
 * RU-назви — ТЗ §12 («только часы без света», «цепочка дня»). */
export function viewKb(view: Settings['scheduleView'], lang: 'uk' | 'ru' = 'uk'): InlineKeyboard {
  const names: Record<'uk' | 'ru', Record<Settings['scheduleView'], string>> = {
    uk: {
      1: 'лише години без світла',
      2: 'години без світла і зі світлом',
      3: 'ланцюжок дня',
    },
    ru: {
      1: 'только часы без света',
      2: 'часы без света и со светом',
      3: 'цепочка дня',
    },
  };
  const kb = new InlineKeyboard();
  for (const v of [1, 2, 3] as const) {
    kb.text(`${v === view ? '✅ ' : ''}${v}. ${names[lang][v]}`, `view:${v}`);
    // newRow лише між кнопками — останній .row() створив би порожній рядок.
    if (v !== 3) kb.row();
  }
  return kb;
}
