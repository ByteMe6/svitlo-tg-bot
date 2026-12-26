// RU-каталог текстів — повне дзеркало texts.ts (етап 7, крок 4; ТЗ §12).
// Набір експортів ідентичний UA-каталогу, тому locale.getT() приводить цей
// модуль до typeof uk. Переписано під Київ згідно з «Рішенням замовника №2»
// (PLAN.md, Етап 14): джерело графіків — Yasno / ДТЕК «Київські
// електромережі». Оригінальні ЗОЕ-тексти збережено в backup/zoe-2026-12-21/
// (тег git: zoe-texts-backup-2026-12-21).

import type { QueueId, TimeRange } from '../model/types.js';
import { labelDisplay, type GroupSettings, type Settings } from './settings.js';
import { fromMinutes, fmtRanges, escHtml } from './format.js';

/** Екранування legacy-Markdown для підстановок у текстах. */
export function escMd(s: string): string {
  return s.replace(/([_*[\]`])/g, '\\$1');
}

// --- §9.0 вибір мови ---------------------------------------------------------
export const LANG_PICK = 'Оберіть мову / Выберите язык';
export const LANG_DONE: Record<'uk' | 'ru', string> = { uk: 'Готово 🇺🇦', ru: 'Готово 🇷🇺' };
/** §9.11.5: екран мови з «/lang» і «☰ Ещё». */
export const LANG_SCREEN = '🌐 Оберіть мову / Выберите язык';

// --- §9.1 /start (три повідомлення) -------------------------------------------
export const START_1 = `Привет! 👋 Я CheckEnergy, слежу за графиками отключений света (ГПВ) в
Киеве.

Как только Yasno меняет график, сообщаю, что именно изменилось для ваших
очередей: что отменили, а что добавили.

Напоминаю перед отключением и перед тем, как свет должен вернуться.

Утром присылаю график на день, а в воскресенье — итоги недели.

Нахожу очередь по адресу: просто напишите улицу и номер дома. Можно
сохранить несколько адресов: дом, родители, работа.

Подсказываю, почему нет света: график, плановые работы или авария, и до
какого времени.

Могу держать закреплённый статус «есть свет или нет», который обновляется
сам.

Кнопка «📊 Расписание» возле поля ввода открывает график на сутки для всех
очередей.

*С чего начать:* напишите свой адрес, например Хрещатик 22 — и я
автоматически найду вашу очередь.`;

export const START_2 = 'Меню внизу экрана 👇 Полная справка: /help';

/** /menu: главную клавиатуру можно «потерять» — команда показывает её снова. */
export const MENU_HINT = 'Главное меню — под экраном 👇';

/** Етап 10 (ТЗ §11.3): супровідний текст web_app-кнопки постера. */
export const POSTER_OPEN =
  'Нажмите «Открыть», чтобы посмотреть лист A4 и распечатать его.';

export function startQueuesLine(queues: QueueId[]): string {
  return `Сейчас у вас сохранены очереди: ${queues.join(', ')}.`;
}

export function startRepeatLine(
  queues: QueueId[],
  addresses: { label: string; city: string; street: string; house: string }[],
): string {
  const addrs = addresses
    .map((a) => `${labelDisplay(a.label, 'ru')}: ${a.city}, ${a.street}, ${a.house}`)
    .join(' · ');
  return `Ваши очереди: ${queues.join(', ')}${addrs ? ` · ${addrs}` : ''}\nНажмите на очередь ниже, чтобы добавить или убрать её.`;
}

export const START_3_TAIL = `Готово: напишу, как только график изменится. В 08:00 буду присылать график на день.
Напомнить перед отключением?`;

export const SWITCH_NOTE = `Свет могут выключить или дать на полчаса раньше или позже —
из-за переключений питания.`;

// --- §9.2 заголовки-«подписи» (окреме перше повідомлення, без звуку) -----------
export const SIGNATURES = {
  check: '💡 Проверить сейчас',
  today: '📅 График сегодня',
  tomorrow: '📆 График на завтра',
} as const;

// --- §9.3 график сегодня ------------------------------------------------------
export function todayHeader(dateHuman: string, updated: string | null): string {
  const u = updated ? ` · обновлено ${updated}` : '';
  return `Сегодня, ${dateHuman}${u}`;
}

export function todayNoOutage(dateHuman: string, quietDays: boolean): string {
  const quiet = quietDays
    ? `\n\nХорошая новость — свет должен быть весь день. Я напишу, если график появится.`
    : '';
  return `🟢 Сегодня, ${dateHuman}: отключений по графику нет.${quiet}`;
}

// --- §9.4 график на завтра (немає офіційного) ------------------------------------
export function tomorrowHeader(dateHuman: string): string {
  return `📆 Завтра, ${dateHuman}`;
}

// --- HTML-варіанти заголовків графіка (parse_mode: 'HTML') ---------------------
export function todayHeaderHtml(dateHuman: string, updated: string | null): string {
  const u = updated ? ` · <i>обновлено ${updated}</i>` : '';
  return `<b>Сегодня, ${dateHuman}</b>${u}`;
}

export function tomorrowHeaderHtml(dateHuman: string, updated: string | null = null): string {
  const u = updated ? ` · <i>обновлено ${updated}</i>` : '';
  return `<b>📆 Завтра, ${dateHuman}</b>${u}`;
}

export const SWITCH_NOTE_HTML = `<i>${SWITCH_NOTE}</i>`;

export function tomorrowNone(
  todayHadOutage: boolean,
  stats: { per10: number; modalStart: string | null; modalEnd: string | null } | null,
): string {
  const head = `Официального графика ещё нет. Yasno обычно публикует его накануне, и я
сразу пришлю.`;
  if (!todayHadOutage) {
    return `${head}\nСегодня отключений не было, так что завтра тоже могут не выключать.`;
  }
  if (!stats) {
    return `${head}\nСегодня действуют отключения, так что завтра они тоже вероятны.`;
  }
  const modal =
    stats.modalStart && stats.modalEnd
      ? `\nЧаще всего свет выключают с ${stats.modalStart} до ${stats.modalEnd}.`
      : '';
  return `${head}\nСегодня действуют отключения, так что завтра они тоже вероятны: по истории так
было примерно в ${stats.per10} случаях из 10.${modal}`;
}

// --- графік ще не опублікований (заголовок §9.4) ---------------------------------
export const SCHEDULE_MISSING = `Официального графика ещё нет. Yasno обычно публикует его накануне, и
я сразу пришлю.`;

// --- §9.5 перевірити зараз ------------------------------------------------------
export function checkHeader(nowHhmm: string, updated: string | null): string {
  const u = updated ? `График Yasno обновлён в ${updated}` : 'График Yasno только что обновлён';
  return `Сейчас ${nowHhmm}.\n${u}`;
}

export const CHECK_POWER_FOOTER = `Света нет, хотя по графику должен быть? Нажмите «❌ Нет света»:
запишу это как отклонение от графика.`;

export function checkOutageGiveLight(untilHhmm: string): string {
  return `Свет должны дать к ${untilHhmm}. Из-за переключений бывает на полчаса раньше
или позже.`;
}

export function checkSoonNote(startHhmm: string): string {
  return `⏰ Отключение по графику в ${startHhmm}, но свет могут выключить на полчаса
раньше или позже.`;
}

// --- §9.6/§9.7.3 мої адреси ------------------------------------------------------
export const ADDRESSES_EMPTY = `📍 Мои адреса

Пока нет сохранённых адресов. Напишите улицу и номер дома, например:

Хрещатик 22 или Європейського союзу 53`;

export const ADDRESSES_ADD_HINT =
  'Чтобы добавить ещё один адрес, просто напишите его, например Хрещатик 22.';

export const HOUSE_NOT_IN_LISTS =
  '⚠️ Этого дома нет в списках Yasno, очередь может быть неточной.';

// --- §9.7.1 картка: ремонтів немає ---------------------------------------------------
export const NO_REPAIRS = 'Аварий и ремонтов в этом доме по данным Yasno сейчас нет.';

// --- §9.7.1 підказки картки (переноси рядків — як у ТЗ) ------------------------------
export const NOT_EXACT_NOTE =
  'Точного номера нет в списке, показываю очереди для дома с таким же\nномером.';
export const SAVE_HINT =
  '🔔 Сохраните адрес, и я сам напишу, когда изменится график или ДТЕК внесёт\nаварию или ремонт в этом доме.';
export const NEARBY_HINT =
  '🔔 Нашёл ближайшее название в списках Yasno. Проверьте улицу: если это не ваш\nадрес, нажмите «Это не мой адрес».';

// --- §9.7.2 адресу збережено -------------------------------------------------------
export function savedText(
  label: string,
  city: string,
  street: string,
  house: string,
  queues: QueueId[],
): string {
  return `✅ Адрес сохранён как ${label}: ${city}, ${street}, ${house}
Вы следите за очередями: ${queues.join(', ')}

Название будет появляться в уведомлениях, чтобы было видно, где отключат свет.
Выберите другое, если нужно 👇
Если Yasno перенесёт адрес в другую очередь, я сам обновлю подписку.`;
}

// --- §9.8 пошук: кілька збігів / не знайдено -------------------------------------------
export const PICK_STREETS = 'Нашёл несколько улиц, выберите свою 👇';

export const NOT_FOUND = `❌ Не нашёл такой адрес.

Проверьте написание или отправьте в формате: улица и номер дома.
Например: Хрещатик 22 или Європейського союзу 53.`;

// --- Етап 14: київський пошук адреси (Yasno / ДТЕК) --------------------------------
/** Вулицю обрано — просимо номер будинку. */
export const KYIV_ASK_HOUSE = 'Теперь напишите номер дома 👇';
/** Кілька будинків за запитом — кнопки вибору. */
export const KYIV_PICK_HOUSE = 'Нашёл несколько домов, выберите свой 👇';
/** Номер не знайдено на цій вулиці (стан лишаємо — можна виправити). */
export const KYIV_HOUSE_NOT_FOUND =
  '❌ На этой улице нет такого дома. Попробуйте другой номер или напишите название улицы заново.';
/** Адреси немає в довіднику ДТЕК (API повертає 404). */
export const KYIV_NOT_FOUND = `❌ Не нашёл такой адрес в справочнике ДТЕК «Київські електромережі».

Проверьте название улицы и номер дома, например: Хрещатик 22.`;
/** Адресу збережено; чергу визначено автоматично за адресою. */
export const KYIV_SAVED = (
  label: string,
  street: string,
  house: string,
  group: string,
): string =>
  `✅ Адрес сохранён как ${label}: Київ, ${street}, ${house}
Ваша очередь: ${group} — определяется автоматически по адресу.`;
/** Замість сітки черг: у Києві черга прив'язана до адреси. */
export const KYIV_QUEUES_HINT = `В Киеве очередь не выбирается вручную — она определяется автоматически по вашему адресу.

Чтобы узнать свою очередь, напишите улицу и номер дома, например: Хрещатик 22.`;
/** API ДТЕК недоступне — чесна відповідь замість «не знайшов». */
export const KYIV_API_ERROR =
  '⚠️ Сейчас не удалось проверить адреса — сервер ДТЕК временно не отвечает. Попробуйте чуть позже.';

// --- §8.3 ліміт 10, перейменування ------------------------------------------------------
export const LIMIT_10 = 'Можно сохранить до 10 адресов. Удалите один в «📍 Мои адреса».';

export const CUSTOM_LABEL_PROMPT = 'Напишите название для этого адреса (до 32 символов):';
export const RENAME_PROMPT = 'Напишите новое название для этого адреса (до 32 символов):';
export const LABEL_SAVED = (label: string): string => `✅ Готово: адрес теперь «${label}».`;
export const RENAME_FAILED = '⚠️ Не удалось сохранить название — этого адреса уже не существует. Обновите список адресов.';

// --- §9.9 чому немає світла ---------------------------------------------------------------
export const WHY_OUTAGE = (untilHhmm: string, queue: QueueId): string =>
  `🔴 Сейчас отключение по графику ГПВ (очередь ${queue}) до ${untilHhmm}.`;

export const WHY_POWER = `🟢 По графику и по данным Yasno свет сейчас должен быть. Если его нет,
вероятно, это свежая авария, о которой ещё нет официальной информации. Как только она
появится, я напишу.`;

export const WHY_NO_ADDRESS = `🔦 Чтобы я подсказал, почему нет света и до какого времени, сохраните
свой адрес: напишите улицу и номер дома, например Хрещатик 22.`;

// --- §9.9/§9.7.1 ремонт/аварія (дані ЗОЕ-контуру лишились; для Києва — Yasno) ------
/** «Данные Yasno о ремонтах обновлены в {16:12}.» — підвал екрана §9.9. */
export const WHY_REPAIRS_UPDATED = (hhmm: string): string =>
  `Данные Yasno о ремонтах обновлены в ${hhmm}.`;
/** Блок «ремонт/авария» §9.9: kind — «плановые»/«срочные»/«аварийные». */
export const WHY_REPAIR = (kind: string, untilHhmm: string): string =>
  `🛠 По вашему адресу ${kind} работы ДТЕК до ${untilHhmm}.\nСвета не будет независимо от графика очереди.`;
/** Рядок ремонту в картке адреси §9.7.1. */
export const CARD_REPAIR = (kind: string, untilHhmm: string): string =>
  `🛠 По вашему адресу ${kind} работы ДТЕК до ${untilHhmm}.`;

// --- §9.18 позначки «світло є/немає» ---------------------------------------------------------
export const DEVIATION_NO_POWER = (queue: QueueId, hhmm: string): string =>
  `Записал: в очереди ${queue} света нет с ${hhmm}. Если свет вернётся —
нажмите «✅ Свет есть», и я учту это в статистике.`;

export const DEVIATION_POWER_BACK = (queue: QueueId, hhmm: string): string =>
  `Записал: в очереди ${queue} свет есть (${hhmm}). Спасибо!`;

export const DEVIATION_DUP = 'Уже записал. Спасибо!';

// --- §9.14 не зрозумів ---------------------------------------------------------------------------
export const NOT_UNDERSTOOD = `Не понял сообщение 🙂

📍 Чтобы узнать очередь, напишите адрес с номером дома: Хрещатик 22
💡 📅 📆 Графики: кнопки меню внизу
✉️ Написать разработчику: «Обратная связь»

Всё, что я умею: /help`;

// --- §7.1 підказка без черг ---------------------------------------------------------------------------
export const NO_QUEUES_HINT = 'Выберите очередь или отправьте адрес';

// --- §6.3 сітка черг --------------------------------------------------------------------------------------
export const QUEUE_PICK = 'Выберите вашу очередь(-и):';

// --- §8.5 перенос адреси між чергами ---------------------------------------------------------------------------
export function transferText(
  label: string,
  city: string,
  street: string,
  house: string,
  oldQueue: string,
  newQueue: QueueId,
): string {
  return `🔁 Адрес обновился

${labelDisplay(label, 'ru')}: ${city}, ${street}, ${house}
Очередь была ${oldQueue}, стала ${newQueue}. Подписку уже обновил.`;
}

// --- §9.11.3 зворотній зв'язок ------------------------------------------------------------------------------
export const FEEDBACK_PROMPT = `✉️ Напишите ваше сообщение, и оно будет передано разработчику.
Можете описать проблему, предложить идею или просто оставить отзыв.

Отправьте текст или снимок экрана ниже 👇`;
export const FEEDBACK_DONE = 'Спасибо! Передал разработчику.';

// --- §9.12 підтримати -----------------------------------------------------------------------------------------
export const SUPPORT_TEXT = `👋 О проекте

Проект независимый и некоммерческий: без рекламы и платных функций.

Если бот вам помогает и хочется сказать «спасибо», проект можно поддержать
💛 Все деньги пойдут на развитие бота и оплату сервера. Это совсем
добровольно: все функции одинаковые для всех.

Поддержать можно звёздами Telegram ⭐ — прямо в чате, без карты и реквизитов:
выберите сумму кнопкой ниже.

Не менее ценно рассказать о боте соседям: /share`;

// --- §9.13 /help (жирні підзаголовки — одинарні * у Markdown) ------------------------------------------------------
export function helpText(botUsername: string): string {
  return `📖 Как пользоваться ботом

*Уведомления*
Я регулярно проверяю графики Yasno. Когда график для ваших очередей меняется,
присылаю: ✅ что отменили, 🔴 что добавили. Без изменений ничего не пишу.

*Кнопки меню*
💡 Проверить сейчас: должен ли быть свет прямо сейчас
📅 График сегодня и 📆 на завтра: расписание ваших очередей (на завтра официальный
или честная оценка, если графика ещё нет)
📍 Мои адреса: сохранённые адреса с названиями (дом, родители, работа), их очереди
🔦 Почему нет света?: график, плановые ремонтные работы или авария по вашим
адресам и до какого времени
🔔 Настройки: ⚙️ мои очереди, напоминания за 10–60 мин, тихий режим ночью,
утренний график, «свет вернётся», недельный итог, закреплённый статус
☰ Ещё: 📊 статистика часов без света, 🤝 поделиться с соседями, ❓ справка,
✉️ обратная связь, 🌐 язык

*Поиск по адресу*
Напишите улицу и номер: Хрещатик 22, Європейського союзу 53. Кнопка
«Сохранить адрес» запомнит его с названием, которое видно в уведомлениях. Можно
сохранить до 10 адресов. Если Yasno перенесёт адрес в другую очередь, я сам
обновлю подписку. Если адреса нет в списках Yasno, возможно, дом не
отключают по графикам.

*Закреплённый статус*
/status закрепит сообщение «есть свет или нет» со следующим отключением, и я
буду обновлять его сам.

*Света нет, а по графику он должен быть*
Нажмите «❌ Нет света», о возвращении света подскажут отметки соседей.
/deviations покажет все такие случаи за месяц и составит текст жалобы в ДТЕК
или НКРЕКП.

*Расписание*
Кнопка «📊 Расписание» возле поля ввода: циферблат суток, что изменилось в
последнем обновлении, все очереди сразу и поиск адреса.
🗺 Карта: дома Киева с очередями, у кого сейчас есть свет, а у кого нет, и
кто рядом в вашей очереди.

*Чат дома или ОСББ*
Проще всего: кнопка «🏠 В чат дома» в /share, и очереди уже будут выбраны.
Или добавьте меня в группу, и администратор командой /queues 5.2 6.1 выберет
очереди. Я буду писать в чат об изменениях графика, а /status закрепит там живой
статус.

*Поделиться*
/share: приглашение для соседей, бот в чат дома и 🖨 объявление с QR-кодом
для подъезда. @${escMd(botUsername)} 5.2 или @${escMd(botUsername)} Хрещатик 22 в
любом чате пришлёт график очереди.

🌐 *Мова / Язык:* /lang
⌨️ *Главное меню пропало?* /menu — показать клавиатуру снова

Данные: графики отключений Yasno — ДТЕК «Київські електромережі» (yasno.ua)

👥 *Света нет, а по графику он должен быть?*
Нажмите «❌ Нет света» под ответом «💡 Проверить сейчас» или
«🔦 Почему нет света?». Когда то же отметят несколько соседей с вашей
очереди, я спрошу остальных и скажу, когда свет начнёт возвращаться.`;
}

// --- §9.15 /status (закріплений живий статус) -----------------------------------------------------------
export const STATUS_EMPTY = '📌 Пока нет закреплённого статуса.';

/**
 * §9.15: повідомлення закріпленого статусу (RU-варіант; тип StatusArgs —
 * у texts.ts, типи тут не дублюються).
 */
export function statusText(a: {
  status: import('./format.js').NowStatus;
  queue: QueueId;
  label: string | null;
  todayRanges: TimeRange[];
  tomorrowRanges: TimeRange[] | null;
  updated: string | null;
}): string {
  const lines: string[] = [];
  if (a.status.kind === 'outage') {
    lines.push(`🔴 Света нет · до ${fromMinutes(a.status.untilMin)}`);
  } else if (a.status.next) {
    lines.push(`🟢 Свет есть · отключат в ${fromMinutes(a.status.next.startMin)}`);
  } else {
    lines.push('🟢 Свет есть · до конца дня отключений нет');
  }
  lines.push('');
  lines.push(
    a.label
      ? `${labelDisplay(a.label, 'ru')} · Очередь ${a.queue}`
      : `Очередь ${a.queue}`,
  );
  lines.push('');
  lines.push('📅 Сегодня');
  lines.push(
    a.todayRanges.length > 0
      ? `🔴 без света ${fmtRanges(a.todayRanges)}`
      : '🟢 отключений нет',
  );
  lines.push('');
  if (a.tomorrowRanges === null) {
    lines.push('📅 Завтра: графика ещё нет');
  } else if (a.tomorrowRanges.length > 0) {
    lines.push('📅 Завтра');
    lines.push(`🔴 без света ${fmtRanges(a.tomorrowRanges)}`);
  } else {
    lines.push('📅 Завтра: 🟢 отключений нет');
  }
  lines.push('');
  lines.push(a.updated ? `Обновлено ${a.updated} · Yasno` : 'Обновляется автоматически');
  return lines.join('\n');
}

/** HTML-вариант статуса (закреплённый статус / статус-картинка). */
export function statusTextHtml(a: {
  status: import('./format.js').NowStatus;
  queue: QueueId;
  label: string | null;
  todayRanges: TimeRange[];
  tomorrowRanges: TimeRange[] | null;
  updated: string | null;
}): string {
  const lines: string[] = [];
  if (a.status.kind === 'outage') {
    lines.push(`🔴 <b>Света нет</b> · до ${fromMinutes(a.status.untilMin)}`);
  } else if (a.status.next) {
    lines.push(`🟢 <b>Свет есть</b> · отключат в ${fromMinutes(a.status.next.startMin)}`);
  } else {
    lines.push('🟢 <b>Свет есть</b> · до конца дня отключений нет');
  }
  lines.push('');
  lines.push(
    '<i>' +
      (a.label
        ? `${escHtml(labelDisplay(a.label, 'ru'))} · Очередь ${escHtml(a.queue)}`
        : `Очередь ${escHtml(a.queue)}`) +
      '</i>',
  );
  lines.push('');
  lines.push('📅 <b>Сегодня</b>');
  lines.push(
    a.todayRanges.length > 0
      ? `<blockquote>🔴 без света <b>${escHtml(fmtRanges(a.todayRanges))}</b></blockquote>`
      : '<blockquote>🟢 отключений нет</blockquote>',
  );
  lines.push('');
  if (a.tomorrowRanges === null) {
    lines.push('📅 <b>Завтра:</b> графика ещё нет');
  } else if (a.tomorrowRanges.length > 0) {
    lines.push('📅 <b>Завтра</b>');
    lines.push(
      `<blockquote>🔴 без света <b>${escHtml(fmtRanges(a.tomorrowRanges))}</b></blockquote>`,
    );
  } else {
    lines.push('📅 <b>Завтра:</b> 🟢 отключений нет');
  }
  lines.push('');
  lines.push(
    '<i>' +
      (a.updated ? `Обновлено ${escHtml(a.updated)} · Yasno` : 'Обновляется автоматически') +
      '</i>',
  );
  return lines.join('\n');
}

// --- §9.16 /deviations (журнал відхилень; тип DeviationItem — у texts.ts) --------------
import type { DeviationItem } from './texts.js';

/** §9.16: кнопка «скласти звернення» під журналом відхилень. */
export const APPEAL_BUTTON = '📄 Составить обращение';

/** §8.3: автоназвание сохранённого адреса и подтверждение сохранения. */
export function ADDRESS_N(n: number): string {
  return `📍 Адрес ${n}`;
}
export const ADDRESS_SAVED = 'Адрес сохранён';
export const ADDRESS_DELETED = 'Удалено';

export const DEVIATIONS_EMPTY = `📋 Пока нет записанных отклонений от графика.

Когда света нет, хотя по графику Yasno он должен быть, достаточно нажать
«❌ Нет света» под «💡 Проверить сейчас». Я запишу время, а отметки соседей
подскажут, когда свет вернулся у них. Из этих записей можно составить жалобу
в ДТЕК или НКРЕКП.`;

/** §9.16: список отклонений за 30 днів (RU-варіант). */
export function deviationsText(items: DeviationItem[]): string {
  const rows = items.map((d) => {
    const time = d.end ? `${d.at}–${d.end}` : d.at;
    const place = d.place ? ` · ${d.place}` : '';
    return `- ${time} · Очередь ${d.queue}${place} (по графику должен быть свет)`;
  });
  return `📋 Отклонения от графика за последние 30 дней:\n\n${rows.join('\n')}`;
}

/** §9.16: текст звернення до ДТЕК/НКРЕКП (RU-варіант). */
export function appealText(
  address: string,
  queue: string,
  rows: string[],
): string {
  return `Обращение по поводу отключений по графику

Адрес: ${address}
Очередь: ${queue}
Зафиксированные отклонения (30 дней):
${rows.join('\n')}

Прошу проверить соблюдение графика ГПВ и дать разъяснение.`;
}

// --- §9.17 /queues (черги чату) ---------------------------------------------------------------------------
export const QUEUES_NOT_ADMIN = 'Изменять очереди может только администратор чата.';

export function queuesDoneText(queues: QueueId[]): string {
  return `Готово. Очереди этого чата: ${queues.join(', ')}.
Я буду писать сюда об изменениях графика, а /status закрепит живой статус.`;
}

/** §9.17: підказка формату, якщо /queues без аргументів. */
export const QUEUES_FORMAT_HINT =
  'Формат: /queues 5.2 6.1 — перечислите очереди этого чата через пробел.';

// --- Рішення №4.6: отчёты «А у вас?» (соседские подтверждения отключений) ---
export function REPORTS_ASK_TITLE(queue: string): string {
  return `👀 Очередь ${queue}: соседи сообщают, что света нет. А у вас?`;
}
export const REPORTS_ASK_BODY =
  'Если у вас тоже нет света — нажмите ❌. Если свет уже вернулся — ✅.';
export const REPORTS_BTN_NO = '❌ Нет света';
export const REPORTS_BTN_ON = '✅ Свет есть';
export const REPORTS_BTN_MUTE = '🔇 Больше не спрашивать меня';
export const REPORTS_THANKS =
  'Спасибо, записали! Когда соседи из вашей очереди подтвердят, сообщим о возвращении света.';
export const REPORTS_MUTE_DONE = 'Хорошо, больше не будем спрашивать.';

// --- §6.7 inline-режим (карточки черги/будинку) ------------------------------------------------------------------
export const INLINE_SUBSCRIBE = 'Подписаться';
export const INLINE_SUBSCRIBE_ADDRESS = 'Подписаться на адрес';

/** §6.7: заголовок картки черги. */
export function inlineQueueTitle(queue: QueueId): string {
  return `Очередь ${queue}`;
}

/** §6.7: опис картки черги «сьогодні: …». */
export function inlineQueueDesc(ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `сегодня: ${fmtRanges(ranges)}`
    : 'сегодня: отключений нет';
}

/** §6.7: опис картки будинку (вулиця, будинок · черга · години). */
export function inlineBuildingDesc(
  street: string,
  house: string,
  queue: QueueId,
  ranges: TimeRange[],
): string {
  const head = `${street}, ${house} · Очередь ${queue}`;
  return ranges.length > 0
    ? `${head} ·сегодня: ${fmtRanges(ranges)}`
    : `${head} ·сегодня: отключений нет`;
}

// --- Задача №3.3 (inline под Киев): группы Yasno и адреса ---------------------
export const KYIV_INLINE_OPEN = 'Открыть бота';

export function kyivInlineGroupTitle(group: string): string {
  return `Группа ${group}`;
}

export function kyivInlineScheduleDesc(ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `сегодня: ${fmtRanges(ranges)}`
    : 'сегодня: отключений нет';
}

export function kyivInlineAddressTitle(street: string, house: string, group: string): string {
  return `${street}, ${house} · группа ${group}`;
}


/** Підпис-підзаголовок inline-картки: «сьогодні · оновлено HH:MM». */
export function inlineTodayLabel(updated: string | null): string {
  return `сегодня${updated ? ` · обновлено ${updated}` : ''}`;
}

/** HTML-картка графіка для inline-режиму (caption / текст повідомлення). */
export function inlineScheduleHtml(
  title: string,
  subtitle: string | null,
  ranges: TimeRange[],
): string {
  const head = `${ranges.length > 0 ? '🔴' : '🟢'} <b>${escHtml(title)}</b>`;
  const body =
    ranges.length > 0
      ? `<blockquote>🔴 без світла <b>${escHtml(fmtRanges(ranges))}</b></blockquote>`
      : '<blockquote>🟢 отключений нет</blockquote>';
  return [head, ...(subtitle ? [`<i>${escHtml(subtitle)}</i>`] : []), '', body].join('\n');
}

export const KYIV_INLINE_NO_GROUP = 'адрес не найден в справочнике ДТЭК';

// --- §6.8 «У чат будинку» -----------------------------------------------------------------------------------------
export const HOME_CHAT_PICK = '🏠 Выберите чат дома:';

/** §6.8: користувача ще немає в жодній групі з ботом — пропонуємо додати. */
export function homeChatAdd(botUsername: string): string {
  return `Пока нет чатов, где я есть. Добавьте меня в группу своего дома: https://t.me/${botUsername}?startgroup — и кто-то из администраторов выполнит /queues.`;
}

// --- §9.11.1 статистика --------------------------------------------------------------------------------------------
export type ActualStatLine = {
  queue: string;
  actualMinutes: number;
  scheduledMinutes: number;
};

function fmtMins(mins: number): string {
  const h = Math.floor(Math.max(0, mins) / 60);
  const m = Math.max(0, mins) % 60;
  if (h > 0 && m > 0) return `${h} ч ${m} мин`;
  if (h > 0) return `${h} ч`;
  return `${m} мин`;
}

export function statsText(
  queues: QueueId[],
  hours7: number,
  hours30: number,
  actual: ActualStatLine[] = [],
): string {
  const base = `📊 Статистика отключений для ваших очередей:
Очереди: ${queues.join(', ')}

За последние 7 дней: ~${hours7.toFixed(1)} ч отключений
За последние 30 дней: ~${hours30.toFixed(1)} ч отключений
Среднее в день: ~${(hours30 / 30).toFixed(1)} ч`;
  if (actual.length === 0) return base;
  const lines = actual.map(
    (a) => `${a.queue}: ${fmtMins(a.actualMinutes)} (по графику ${fmtMins(a.scheduledMinutes)})`,
  );
  return `${base}\n\nФактически сегодня (по отчётам соседей):\n${lines.join('\n')}`;
}

// --- §9.11.4 /share (поділитися) ------------------------------------------------------------------------------------
export function shareText(queue: QueueId): string {
  return `🤝 Расскажите соседям об отключениях

Чем больше людей в доме получают уведомления, тем меньше вопросов «а свет
будет?» в чате 💛

📨 Отправить график: карточка очереди ${queue} в любой чат, с кнопкой подписки.
🏠 В чат дома: бот сам будет писать в чат об изменениях графика, очереди уже
будут выбраны.
🖨 Объявление для подъезда: лист A4 с QR-кодом. Откройте, нажмите
«Печать» и повесьте у входа или у лифта. Можно сделать и для другого
дома: родителей, друзей.
📤 Соседям: личное приглашение в Telegram.`;
}

/** §9.11.4: текст для «📤 Соседям» (personal share URL). */
export function shareNeighborsText(botUsername: string): string {
  return `Присоединяйтесь к боту с графиками отключений света: https://t.me/${botUsername}`;
}

// --- §10.9 «соседи повідомляють, що світла немає» ----------------------------------------------------------------------
export function neighborAlert(
  queue: QueueId,
  count: number,
  street: string | null,
  otherQueues: QueueId[] | null,
): string {
  const blocks: string[] = [
    `👥 Очередь ${queue}: соседи сообщают, что света нет`,
    '',
    `За полчаса об этом написали ${count} человек, хотя по графику свет должен быть.\nДТЕК об этом ещё не сообщал.`,
  ];
  if (street) {
    blocks.push('', `Чаще всего: ${street}.`);
  }
  if (otherQueues && otherQueues.length > 0) {
    blocks.push(
      '',
      `То же самое сейчас сообщают из других очередей: ${otherQueues.join(', ')}. Похоже на аварийное отключение.`,
    );
  }
  blocks.push('', 'А у вас?');
  return blocks.join('\n');
}

// --- §10.14 подяка після відповіді на питання сусідів -------------------------------------------------------------------
export const THANKS_SHORT = 'Спасибо за ответ! Это действительно помогает.';

export const THANKS_EXTENDED = `Спасибо за ответ! Это действительно помогает.
Лучшая благодарность боту: рассказать о нём соседям. Чем больше людей из
вашей очереди, тем быстрее я узнаю об отключении вне графика.`;

// --- §10.1 кнопки під змінами графіка ------------------------------------------------------------------------------------
export const CHANGE_SHARE = '📤 Предупредить соседей';
export const CHANGE_HOME = '🏠 В чат дома';

// --- §5.1 deep-link `site`: короткий екран «що вміє бот» ------------------------------------------------------------------
/** Текст для `?start=site` (інтерпретація, зазначено в HANDOFF). */
export const SITE_SCREEN = `👋 Я — «Свет Киева ⚡».

Показываю очереди отключений ГПВ Киева, напоминаю перед отключением и
сообщаю, что именно изменилось в графике Yasno.

Выберите, что дальше 👇`;

// --- Тимчасові заглушки екранів етапів 8–11 -------------------------------------------------------------------------------
export const NOT_READY = '🚧 Эта функция появится в одном из следующих обновлений.';

// --- §11.2 «Карта» (етап 9): WebApp-кнопка з головного меню --------------------------------------------------------------

/** Підказка перед WebApp-кнопкою «🗺 Карта». */
export const MAP_OPEN =
  '🗺 Карта отключений — интерактивная карта ГПВ Киева:\n' +
  'очереди на сегодня, таймлайн дня и дома поблизости.';
/** Підпис WebApp-кнопки. */
export const MAP_OPEN_BTN = '🗺 Открыть карту';

// --- §9.10–9.10.3 Налаштування (етап 6) ---------------------------------------------------------------------------

/** Значення рядка «⏰ Напоминание перед отключением» (§9.10/§9.10.1). */
export function fmtReminderOffsets(offsets: number[]): string {
  if (offsets.length === 0) return 'выключено';
  return [...offsets].sort((a, b) => a - b).map((o) => `за ${o} мин`).join(', ');
}

/** Значення рядка «🌙 Тихий режим» (§9.10): `00:00–06:00` або «выключено». */
export function fmtQuiet(s: Pick<Settings, 'quietFrom' | 'quietTo'>): string {
  if (!s.quietFrom || !s.quietTo) return 'выключено';
  return `${s.quietFrom}–${s.quietTo}`;
}

/** Значення рядка «🔔 Звук об изменениях графика» (§9.10). */
export function fmtSoundMode(mode: Settings['soundMode']): string {
  if (mode === 'all') return 'все изменения';
  if (mode === 'important') return 'только важное';
  return 'выключено';
}

/** Значення рядка «💡 Свет вернётся» (§9.10/§9.10.1). */
export function fmtReturnReminder(s: Pick<Settings, 'returnReminder' | 'returnOffset'>): string {
  return s.returnReminder ? `за ${s.returnOffset} мин` : 'выключено';
}

/** Значення рядка «🎨 Вид графика» (§9.10/§9.10.3). */
export function fmtScheduleView(view: Settings['scheduleView']): string {
  if (view === 2) return 'часы без света и со светом';
  if (view === 3) return 'цепочка дня';
  return 'только часы без света';
}

/** «включено/выключено» для булевих рядків (§9.10). */
export function fmtOnOff(v: boolean): string {
  return v ? 'включено' : 'выключено';
}

/** §9.10: головний екран «🔔 Настройки» (одне повідомлення з сіткою §6.2). */
export const SET_SEC_NOTIFY = '🔔 Уведомления';
export const SET_SEC_SCHEDULE = '🎨 График';
export const SET_SEC_GROUPS = '👥 Группы';
export const SET_SEC_OTHER = '⚙️ Прочее';
export const SET_SCHEDULE_IMAGE = 'Картинка графика';
export type SettingsSection = 'main' | 'notify' | 'schedule' | 'other';
export function settingsText(s: Settings, section: SettingsSection = 'main'): string {
  if (section === 'notify') {
    return `🔔 Уведомления

⏰ Напоминание перед отключением: ${fmtReminderOffsets(s.reminderOffsets)}
🌙 Тихий режим: ${fmtQuiet(s)}
☀️ Утренний график: ${fmtOnOff(s.morningBrief)}
📭 Сообщения в дни без отключений: ${fmtOnOff(s.quietDays)}
💡 Свет вернётся: ${fmtReturnReminder(s)}
📊 Итоги недели в воскресенье: ${fmtOnOff(s.weeklySummary)}
📌 Статус в закреплённом сообщении: ${fmtOnOff(s.pinnedStatus)}
🖼 Картинка в закреплённом статусе: ${fmtOnOff(s.pinnedImage)}
🔔 Звук об изменениях графика: ${fmtSoundMode(s.soundMode)}

Нажмите кнопки, чтобы изменить.`;
  }
  if (section === 'schedule') {
    return `🎨 График

🖼 Картинка графика: ${fmtOnOff(s.scheduleImage)}
🎨 Вид графика: ${fmtScheduleView(s.scheduleView)}
👥 Вопрос «есть ли у вас свет», когда соседи сообщают об отключениях: ${fmtOnOff(s.neighborQuestions)}
📤 Кнопки «Предупредить соседей» и «В чат дома» под изменениями графика: ${fmtOnOff(s.changeButtons)}
🧹 Удалять из чата устаревшие изменения графика: ${fmtOnOff(s.cleanupOldChanges)}

Нажмите кнопки, чтобы изменить.`;
  }
  if (section === 'other') {
    return `⚙️ Прочее

🌐 Язык: выберите кнопкой ниже.
📍 Свои очереди и адреса — в меню бота («Мои адреса»).

Нажмите кнопки, чтобы изменить.`;
  }
  return `🔔 Настройки

Выберите раздел — внутри только нужные переключатели:
🔔 Уведомления
🎨 График
👥 Группы
⚙️ Прочее`;
}

// --- §9.10 «👥 Группы»: отдельные настройки групп (chat_state) ------------------------

/** Заголовок раздела настроек групп. */
export const GROUPS_TITLE = '👥 Группы';
/** Экран списка групп. */
export const GROUPS_SCREEN = `👥 Группы

Здесь — настройки групп, где я работаю: закреплять ли статус и показывать ли
его картинкой-графиком.

Выберите группу 👇`;
/** Список пуст (бот ещё не видел ни одной группы). */
export const GROUPS_EMPTY = `👥 Группы

Пока я не знаю ни одной группы. Добавьте бота в чат дома или отправьте там
/status — и группа появится здесь.`;
/** Название группы без заголовка. */
export const GROUP_FALLBACK_TITLE = (chatId: string | number): string => `Группа ${chatId}`;
/** Переключатель статуса группы. */
export const GROUP_SET_PINNED_STATUS = 'Статус в закреплённом сообщении';
/** Переключатель картинки статуса группы. */
export const GROUP_SET_PINNED_IMAGE = 'Картинка в закреплённом статусе';
/** Время первого ежедневного оповещения группы. */
export const GROUP_SET_FIRST_TIME = 'Первое оповещение';
/** Переключатель отдельных сообщений об изменениях графика в группе. */
export const GROUP_SET_NOTIFY_CHANGES = 'Оповещать об изменениях графика';
export const OFF_WORD = 'выключено';

/** Первое ежедневное оповещение группы: заголовок + строки групп. */
export function groupMorningText(
  dateHuman: string,
  updated: string | null,
  lines: string[],
): string {
  return `☀️ График на ${dateHuman}${updated ? ` · обновлено ${updated}` : ''}\n\n${lines.join('\n')}`;
}

/** Строка графика группы для группового оповещения. */
export function groupRangesLine(group: string, ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `🔴 Группа ${group}: ${fmtRanges(ranges)}`
    : `🟢 Группа ${group}: без отключений`;
}

/** Экран настроек одной группы. */
export function groupSettingsText(
  title: string,
  chatId: number,
  gs: GroupSettings,
): string {
  return `👥 ${title}

ID чата: ${chatId}

📌 Статус в закреплённом сообщении: ${fmtOnOff(gs.pinnedStatus)}
🖼 Картинка в закреплённом статусе: ${fmtOnOff(gs.pinnedImage)}
⏰ Первое оповещение ежедневно: ${gs.firstNotifyTime ?? OFF_WORD}
📣 Оповещать об изменениях графика отдельными сообщениями: ${fmtOnOff(gs.notifyChanges)}

Закреплённый статус обновляется без новых сообщений. Первое оповещение и
изменения графика — отдельные сообщения (можно отключить). Нажмите кнопки, чтобы изменить.`;
}

/** §9.10.1: екран «⏰ Напоминания». */
export function remindersText(s: Settings): string {
  return `⏰ Напоминания

⏰ Перед отключением: ${fmtReminderOffsets(s.reminderOffsets)}
💡 Перед тем, как свет должен вернуться: ${fmtReturnReminder(s)}

Нажмите кнопку, чтобы включить или выключить. Можно выбрать несколько: например,
за 30 мин, чтобы успеть вернуться домой, и за 10 мин.`;
}

/** Заголовки PNG-картинок графіка (картка/денна діаграма). */
export const IMG_TITLE_TODAY = 'График отключений на сегодня';
export const IMG_TITLE_TOMORROW = 'График отключений на завтра';

/** §9.10.2: экран «🌙 Тихий режим» — показывает текущий диапазон. */
export function quietText(s: Pick<Settings, 'quietFrom' | 'quietTo'>): string {
  return `🌙 Тихий режим

В эти часы уведомления будут приходить без звука. Выберите, с какого и до какого
часа действует тихий режим.

Сейчас: ${fmtQuiet(s)}`;
}

/** §9.10.2: экран выбора часа начала или окончания тихого режима. */
export function quietPickText(
  kind: 'from' | 'to',
  s: Pick<Settings, 'quietFrom' | 'quietTo'>,
): string {
  const what =
    kind === 'from'
      ? 'Выберите час, с которого начинается тихий режим:'
      : 'Выберите час, когда тихий режим заканчивается:';
  return `🌙 Тихий режим

${what}

Сейчас: ${fmtQuiet(s)}`;
}

/**
 * §9.10.3: екран «🎨 Вид графика». Приклади трьох виглядів — статичний
 * текст з ТЗ (форматування реального графіка — §7.2, не змінюємо зараз).
 */
export function viewText(view: Settings['scheduleView']): string {
  return `🎨 Вид графика

Выберите, как показывать график в сообщениях. Пример одного дня в каждом
виде:

1. Только часы без света (стандартный)
🔴 Очередь 1.1: без света 07:00 – 12:00, 16:00 – 21:00 (всего 10 ч)

2. Часы без света и со светом
🔴 Очередь 1.1: без света 07:00 – 12:00, 16:00 – 21:00 (всего 10 ч)
🟢 свет есть: 00:00 – 07:00, 12:00 – 16:00, 21:00 – 24:00

3. Цепочка дня
Очередь 1.1 · 10 ч без света
💡 до 07:00
🔴 07:00 – 12:00 · 💡 до 16:00
🔴 16:00 – 21:00 · 💡 до конца дня

Сейчас: ${fmtScheduleView(view)}. Изменить можно в любое время здесь или в
«🔔 Настройки».`;
}

// --- §10.1 сповіщення про зміну графіка (тип ChangeVariant — у texts.ts) ----------
import type { ChangeVariant } from './texts.js';

export function scheduleChangeText(opts: {
  variant: ChangeVariant;
  queueTitle: string;
  updatedHhmm: string;
  removedHhmmRange: string;
  addedHhmmRange: string;
  nowWithoutLight: string;
}): string {
  const t = escHtml(opts.queueTitle);
  const u = escHtml(opts.updatedHhmm);
  const removed = escHtml(opts.removedHhmmRange);
  const added = escHtml(opts.addedHhmmRange);
  const now = escHtml(opts.nowWithoutLight);
  const sub = `<i>${t} · обновлено ${u}</i>`;
  const quote = (label: string, body: string): string[] =>
    body ? [`${label}`, `<blockquote>${body}</blockquote>`] : [];
  switch (opts.variant) {
    case 'removed': {
      const lines = [
        '✅ <b>График изменился — отключение отменили</b>',
        '',
        sub,
        '',
        ...quote('✅ <b>Отменили</b>', removed),
      ];
      if (now) lines.push('', ...quote('🔴 <b>Теперь без света</b>', now));
      return lines.join('\n');
    }
    case 'added': {
      const lines = [
        '🔴 <b>График изменился — добавили отключение</b>',
        '',
        sub,
        '',
        ...quote('🔴 <b>Добавили</b>', added),
      ];
      if (now) lines.push('', ...quote('🔴 <b>Теперь без света</b>', now));
      return lines.join('\n');
    }
    case 'tomorrow':
      return [
        '📆 <b>Появился график на завтра</b>',
        '',
        sub,
        '',
        ...quote('🔴 <b>без света</b>', added),
      ].join('\n');
    case 'cancelled':
      return [
        '✅ <b>Отключение на сегодня отменили</b>',
        '',
        sub,
        '',
        'По графику Yasno сегодня отключений больше нет.',
      ].join('\n');
    default: {
      const lines = [
        '🔔 <b>График изменился</b>',
        '',
        sub,
        '',
        ...quote('✅ <b>Отменили</b>', removed),
      ];
      if (added) lines.push('', ...quote('🔴 <b>Добавили</b>', added));
      if (now) lines.push('', ...quote('🔴 <b>Теперь без света</b>', now));
      return lines.join('\n');
    }
  }
}

// --- §10.2 нагадування перед відключенням ─────────────────────────────────────
export function reminderText(queueTitle: string, ranges: string, offset: number, tomorrow: boolean): string {
  if (offset === 0) {
    return `⏰ Отключение по графику сейчас\n${queueTitle}: ${ranges}${tomorrow ? ' завтра' : ''}`;
  }
  if (tomorrow) {
    return `⏰ Через ${offset} мин отключение\n${queueTitle}: ${ranges} завтра`;
  }
  return `⏰ Через ${offset} мин отключение\n${queueTitle}: ${ranges}`;
}

// --- §10.3 «Світло повернеться» ──────────────────────────────────────────────
export function returnText(queueTitle: string, offset: number, endHhmm: string, immediately: boolean): string {
  if (immediately) {
    return `💡 ${queueTitle}: свет должен вернуться по графику сейчас\nОтключение по графику до ${endHhmm}.`;
  }
  return `💡 ${queueTitle}: через ${offset} мин свет должен вернуться\nОтключение по графику до ${endHhmm}.`;
}

// --- §10.4 ранковий графік (08:00) ───────────────────────────────────────────
export function morningText(opts: {
  dateHuman: string;
  updatedLabel: string | null;
  queueLines: string[]; // '🔴 Очередь …: без света …'
}): string {
  const lines: string[] = ['☀️ Доброе утро! График на сегодня'];
  lines.push(opts.updatedLabel ? `${opts.dateHuman} · обновлено ${opts.updatedLabel}` : opts.dateHuman);
  lines.push('');
  if (opts.queueLines.length === 0) {
    lines.push('🟢 Отключений по графику сегодня нет.', 'Хорошего дня!');
  } else {
    lines.push(...opts.queueLines, '', SWITCH_NOTE);
  }
  return lines.join('\n');
}

// --- §10.5 тижневий підсумок (неділя 20:00) ──────────────────────────────────
export function weeklyText(opts: {
  rangeHuman: string; // «7 декабря – 13 декабря»
  blocks: string[];   // множина блоків на чергу
}): string {
  return `📊 Итоги недели · ${opts.rangeHuman}\n\n${opts.blocks.join('\n')}`;
}

export function weeklyBlockText(opts: {
  queueTitle: string;
  thisWeekHours: string;
  lastWeekHours: string | null; // null = минулого тижня не было
  daysWithOutage: number;
  totalDays: number;
}): string {
  if (opts.thisWeekHours === '0') {
    return `🟢 ${opts.queueTitle}: отключений по графику не было.`;
  }
  const lastWeek =
    opts.lastWeekHours === null ? '(на прошлой неделе не было)' : `(на прошлой неделе ${opts.lastWeekHours} ч)`;
  return `${opts.queueTitle}: ${opts.thisWeekHours} ч без света ${lastWeek}\nДней с отключениями: ${opts.daysWithOutage} из ${opts.totalDays}.`;
}

// --- §10.6 день без відключень ────────────────────────────────────────────────
export const QUIET_DAY_TEXT = `📭 Сегодня отключений по графику не предусмотрено.
Если Yasno опубликует график — сразу напишу.`;

// --- §10.8 попередження про ремонти/аварії ДТЕК ────────────────────────────────
export function repairPlannedText(opts: {
  label: string;
  address: string;
  dateHuman: string;
  fromHhmm: string;
  toHhmm: string;
}): string {
  return `🛠 Завтра плановые работы ДТЕК

${opts.label}: ${opts.address}
Завтра, ${opts.dateHuman}, с ${opts.fromHhmm} до ${opts.toHhmm} света не будет из-за плановых работ.
Это дополнительно к графику ГПВ.`;
}

export function repairUrgentText(opts: {
  kind: 'urgent' | 'emergency';
  label: string;
  address: string;
  toHhmm: string;
}): string {
  const kind = opts.kind === 'emergency' ? 'аварию' : 'срочные работы';
  return `⚡ Авария по вашему адресу

${opts.label}: ${opts.address}
ДТЕК сообщает про ${kind} до ${opts.toHhmm}.`;
}

// --- Етап 14: централізація inline-рядків (кнопки, слова екранів) -------------
// RU-дзеркало секції texts.ts: той самий набір ключів і MenuAction.

/** Дія кнопки(reply-)меню §4.3; див. MENU_ACTIONS. */
export type MenuAction =
  | 'check'
  | 'today'
  | 'tomorrow'
  | 'addresses'
  | 'why'
  | 'more'
  | 'support'
  | 'settings'
  | 'map'
  | 'stub';

// --- Підписи кнопок головного меню (§4.3; check/today/tomorrow — SIGNATURES) --
export const MENU_BTN_ADDRESSES = '📍 Мои адреса';
export const MENU_BTN_MAP = '🗺 Карта';
export const MENU_BTN_SETTINGS = '🔔 Настройки';
export const MENU_BTN_SUPPORT = '💛 Поддержать';
export const WHY_TITLE = '🔦 Почему нет света?';
export const MORE_TITLE = '☰ Ещё';

/** §4.3: підпис → дія головного меню (RU). Набір дій ідентичний UA-каталогу. */
export const MENU_ACTIONS: Record<string, MenuAction> = {
  [SIGNATURES.check]: 'check',
  [SIGNATURES.today]: 'today',
  [SIGNATURES.tomorrow]: 'tomorrow',
  [MENU_BTN_ADDRESSES]: 'addresses',
  [WHY_TITLE]: 'why',
  [MENU_BTN_MAP]: 'map',
  [MENU_BTN_SETTINGS]: 'settings',
  [MORE_TITLE]: 'more',
  [MENU_BTN_SUPPORT]: 'support',
};

// --- §9.1: швидкі нагадування на екрані /start --------------------------------
export const REM_PICK_30 = '⏰ 30 мин';
export const REM_PICK_10 = '⏰ 10 мин';
export const REM_PICK_NONE = 'Не нужно';

// --- §5.1: підтвердження підписки на черги -------------------------------------
export function queuesAddedLine(qs: QueueId[]): string {
  return `✅ Очереди ${qs.join(', ')} добавлены.`;
}

/** Киевский режим: подтверждение выбора группы для чата. */
export function kyivGroupsAddedLine(groups: string[]): string {
  return `✅ Группы ${groups.join(', ')} добавлены.`;
}

/** Подсказка, если в группе включили закреплённый статус без выбранной группы. */
export function GROUP_NEED_QUEUES(title: string): string {
  return `Чтобы закрепить статус в группе «${title}», отправьте в ней /queues 20.1 (номер вашей группы).`;
}

// --- §9.11.4 / §4.4: кнопки екрана «поділитися» та списку адрес ----------------
export const POSTER_BTN = '🖨 Объявление для подъезда';
export const SEND_CHAT_BTN = '📨 Отправить график в чат';
export const NEIGHBORS_BTN = '📤 Соседям';
export const HOME_CHAT_BTN = '🏠 В чат дома';
export const CHANNEL_BTN = '📢 Канал с графиком всех очередей';
export const KYIV_CHANNEL_BTN = '📢 Канал с графиком всех групп';
export const SUPPORT_BTN = '💛 Поддержать проект';

// --- §9.2: слова екрана «перевірити зараз» --------------------------------------
export const POWER_ON = 'Свет есть';
export const NEXT_OUTAGE = 'Следующее отключение';
export const NO_MORE_TODAY = 'По графику сегодня больше отключений нет';
export const NO_LIGHT_UNTIL = 'Света нет до';
export const LIGHT_UNTIL_SUFFIX = (hhmm: string): string => `, дальше свет до ${hhmm}`;
export const NO_OUTAGES_REST = ', дальше по графику без отключений до конца дня';

// --- Загальні короткі слова ------------------------------------------------------
export const UPDATED_WORD = 'обновлено';
export const ADDRESSES_TITLE = '📍 Мои адреса';
export const WORD_QUEUE = 'очередь';
export const YOUR_QUEUE = 'Ваша очередь';
export const TODAY_BY_SCHEDULE = 'Сегодня по графику:';
export const ANSWER_DONE = 'Готово';
/** Коротке «отключений нет» (напр., у сповіщенні про зміну графіка). */
export const NO_OUTAGES_SHORT = 'отключений нет';

// --- §8.3: швидкі назви збереженої адреси ----------------------------------------
export const LBL_HOME = 'Дом';
export const LBL_PARENTS = 'Родители';
export const LBL_WORK = 'Работа';
export const LBL_DACHA = 'Дача';
export const LBL_CUSTOM = 'Своё название';

// --- §9.16: примітка «по графику должно было быть светло» у зверненні ------------
export const APPEAL_NOTE = '(по графику должно было быть светло)';

// --- §6.8: помилка надсилання картки в чат будинку -------------------------------
export const SEND_FAILED_CHAT = 'Не удалось отправить — проверьте, что бот в этом чате.';

/** §6.8: фолбек-назва групи без заголовка («Чат» однаковою в UK та RU). */
export const CHAT_FALLBACK = (chatId: string | number): string => `Чат ${chatId}`;

// --- §9.5/§10.14: кнопки «немає світла / світло є» --------------------------------
export const NO_POWER_BTN = '❌ Нет света';
export const POWER_ON_BTN = '✅ Свет есть';

// --- §9.9/§9.7.1: типи робіт (ZOЕ-спадок; для Києва — ДТЕК) -----------------------
export const REPAIR_PLANNED = 'плановые';
export const REPAIR_URGENT = 'срочные';
export const REPAIR_EMERGENCY = 'аварийные';

// --- Кнопки клавіатур (keyboards.ts) ----------------------------------------------
export const BTN_DELETE = '🗑 Удалить';
export const BTN_SAVE = '💾 Сохранить адрес';
export const BTN_NOT_MINE = '🚫 Это не мой адрес';
export const TRY_WHY_BTN = '🔦 Попробовать «Почему нет света?»';
export const MORE_STAT = '📊 Статистика';
export const MORE_SHARE = '🤝 Поделиться';
export const MORE_HELP = '❓ Справка';
export const MORE_FEEDBACK = '✉️ Обратная связь';
/** Кнопка «Разработчик» в меню «Ещё». */
export const MORE_DEVELOPER = '👨‍💻 Разработчик — @Samedy_y';
/**
 * Справка о разработчике и проекте (HTML-разметка; экранирование не нужно —
 * в тексте нет специальных символов HTML).
 */
export const MORE_DEVELOPER_TEXT = `👨‍💻 <b>Разработчик — @Samedy_y</b>

💬 Telegram: <a href="https://t.me/Samedy_y">@Samedy_y</a>
🌐 Сайт: <a href="https://samedy.xyz/">samedy.xyz</a>
💻 GitHub: <a href="https://github.com/ByteMe6">github.com/ByteMe6</a>

<b>О проекте</b>
«Свет» — Telegram-бот, который следит за графиками отключений ГПВ: напоминает
перед отключением, сообщает, что именно изменилось в графике, держит
закреплённый статус «есть свет или нет» и показывает карту отключений.

График для Запорожья: <a href="https://t.me/CheckEnergyZPBot">@CheckEnergyZPBot</a>, сайт <a href="https://checkenergy.zp.ua">checkenergy.zp.ua</a>.

Вопросы и предложения — @Samedy_y 🤝`;
/** Донат звёздами: сумма в кнопке. */
export const DONATE_STARS = [25, 50, 100, 250];
export function DONATE_BTN(stars: number): string {
  return `⭐ ${stars}`;
}
export const DONATE_TITLE = 'Поддержка проекта';
export function DONATE_THANKS(stars: number): string {
  return `Спасибо за поддержку! ⭐ ${stars} звёзд уже в развитии бота.`;
}
export const DONATE_DESC = 'Спасибо! Все звёзды пойдут на развитие бота и оплату сервера.';
export const LANG_BTN = '🌐 Мова / Язык';
export const BACK_BTN = '⬅️ Назад';
export const UNIT_MIN = 'мин';
export const QUIET_OFF_BTN = 'Выключить тихий режим';
export const QUIET_FROM_LABEL = 'С';
export const QUIET_TO_LABEL = 'До';

// --- §6.2: підписи кнопок сітки налаштувань ---------------------------------------
export const SET_QUEUES = '⚙️ Мои очереди';
export const SET_REMINDERS = '⏰ Напоминания';
export const SET_QUIET = '🌙 Тихий режим';
export const SET_MORNING = 'Утренний график';
export const SET_QUIET_DAYS = 'Тихие дни';
export const SET_RETURN = 'Свет вернётся';
export const SET_WEEKLY = 'Итоги недели';
export const SET_PINNED = 'Статус в закрепе';
/** Переключатель картинки в закреплённом статусе (§9.15). */
export const SET_PINNED_IMAGE = 'Картинка в закреплённом статусе';
export const SET_SOUND = 'Звук';
export const SET_CLEANUP = 'Старые изменения';
export const SET_NEIGHBORS = 'Вопросы от соседей';
export const SET_CHANGE_BTNS = 'Кнопки «Предупредить соседей»';
export const SET_VIEW = '🎨 Вид графика';

// --- §6.4: кнопки «у момент», коли світло має повернутися ---------------------------
export const REM_AT_MOMENT = '💡✅ В момент, когда свет должен вернуться';
export const REM_AT_MOMENT_OFF = '💡 В момент, когда свет должен вернуться';

// --- Задача 5.1: /help із вкладками (RU-дзеркало ключів texts.ts) ---------------
// id розділів — у texts.ts (HELP_SECTION_IDS у help-sections.ts).

/** Головний экран вкладок /help. */
export const HELP_TABS_MAIN: Record<'uk' | 'ru', string> = {
  uk: `📖 Довідка

Я стежу за графіками відключень світла (ГПВ) у Києві: повідомляю про зміни
графіка Yasno, нагадую перед відключенням і поверненням світла, знаходжу
чергу за адресою, підказую, чому немає світла, веду статистику годин без
світла і вмію писати в чат будинку.

Оберіть розділ 👇`,
  ru: `📖 Справка

Я слежу за графиками отключений света (ГПВ) в Киеве: сообщаю об изменениях
графика Yasno, напоминаю перед отключением и возвращением света, нахожу
очередь по адресу, подсказываю, почему нет света, веду статистику часов без
света и умею писать в чат дома.

Выберите раздел 👇`,
};

/** Назви вкладок розділів довідки за id. */
export const HELP_TABS_SECTION_TITLES: Record<'uk' | 'ru', Record<string, string>> = {
  uk: {
    notifications: 'Сповіщення',
    menu: 'Кнопки меню',
    search: 'Пошук за адресою',
    pinned: 'Закріплений статус',
    deviations: 'Світла немає поза графіком',
    schedule: 'Розклад і карта',
    chat: 'Чат будинку',
    share: 'Поділитися',
    language: 'Мова і меню',
  },
  ru: {
    notifications: 'Уведомления',
    menu: 'Кнопки меню',
    search: 'Поиск по адресу',
    pinned: 'Закреплённый статус',
    deviations: 'Света нет вне графика',
    schedule: 'Расписание и карта',
    chat: 'Чат дома',
    share: 'Поделиться',
    language: 'Язык и меню',
  },
};

/** Тіла розділів довідки за id. */
export const HELP_TABS_SECTION_BODIES: Record<'uk' | 'ru', Record<string, string>> = {
  uk: {
    notifications: `Я регулярно перевіряю графіки Yasno. Коли графік для ваших черг змінюється, надсилаю: ✅ що скасували, 🔴 що додали. Без змін нічого не пишу.

Нагадування перед відключенням і перед поверненням світла, ранковий графік на день, тижневий підсумок у неділю — усе це вмикається в «🔔 Налаштування». Там же — тихий режим уночі (сповіщення без звуку), звук про зміни графіка й прибирання застарілих змін з чату.`,
    menu: `Кнопки меню внизу екрана:

💡 Перевірити зараз — чи має бути світло саме зараз
📅 Графік сьогодні і 📆 на завтра — розклад ваших черг (на завтра офіційний або чесна оцінка, якщо графіка ще немає)
📍 Мої адреси — збережені адреси з назвами (дім, батьки, робота) і їх черги
🔦 Чому немає світла? — графік, планові роботи чи аварія за вашими адресами і до котрого
🔔 Налаштування — нагадування, тихий режим, ранковий графік, вигляд графіка
☰ Ще — 📊 статистика, 🤝 поділитися, ❓ довідка, ✉️ зворотний зв'язок, 🌐 мова`,
    search: `Напишіть вулицю і номер будинку, наприклад: Хрещатик 22 — і я знайду вашу чергу.

Кнопка «Зберегти адресу» запам'ятає її з назвою (дім, батьки, робота), яку буде видно у сповіщеннях. Можна зберегти до 10 адрес.

Якщо Yasno перенесе адресу в іншу чергу, я сам оновлю підписку. Якщо адреси немає в списках Yasno — можливо, ваш будинок не вимикають за графіками.`,
    pinned: `/status закріпить у чаті повідомлення «є світло чи ні» з наступним відключенням — і я оновлюватиму його сам: світло є, о котрій вимкнуть, що на завтра.

Закріплений статус можна ввімкнути й у «🔔 Налаштування» (рядок «Статус у закріпі») — тоді він оновлюється автоматично, без команди. Працює і в особистому чаті, і в групі будинку.`,
    deviations: `Світла немає, хоча за графіком має бути? Натисніть «❌ Немає світла» під «💡 Перевірити зараз» або «🔦 Чому немає світла?» — я запишу час.

Коли те саме позначать кілька сусідів з вашої черги, я спитаю решту і скажу, коли світло почне повертатися.

/deviations покаже всі такі випадки за місяць і складе текст скарги до ДТЕК чи НКРЕКП.`,
    schedule: `Кнопка «📊 Розклад» біля поля вводу: циферблат доби, що змінилось в останньому оновленні, усі черги одразу і пошук адреси.

🗺 Карта: будинки Києва з чергами — у кого зараз є світло, а в кого ні, і хто поруч на вашій черзі.

Графік на завтра Yasno зазвичай публікує напередодні — я одразу надішлю, а до того дам чесну оцінку за історією відключень.`,
    chat: `Найпростіше: кнопка «🏠 У чат будинку» в /share — і черги вже будуть обрані.

Або додайте мене в групу будинку, і адміністратор командою /queues 5.2 6.1 обере черги. Я писатиму в чат про зміни графіка, а /status закріпить там живий статус.

Змінювати черги чату може лише адміністратор.`,
    share: `/share — запрошення для сусідів, бот у чат будинку і 🖨 оголошення з QR-кодом для під'їзду.

Так само працює згадка в будь-якому чаті: @ім'я_бота 5.2 або @ім'я_бота Хрещатик 22 надішле графік черги (точний нік — у /share).

Що більше людей з вашої черги користуються ботом, то швидше я дізнаюся про відключення поза графіком.`,
    language: `🌐 Мова: /lang — можна змінити будь-коли, усі тексти бота одразу переключаться на обрану мову.

⌨️ Головне меню зникло? /menu — показати клавіатуру знову.

Дані: графіки відключень Yasno — ДТЕК «Київські електромережі» (yasno.ua).`,
  },
  ru: {
    notifications: `Я регулярно проверяю графики Yasno. Когда график для ваших очередей меняется, присылаю: ✅ что отменили, 🔴 что добавили. Без изменений ничего не пишу.

Напоминания перед отключением и перед возвращением света, утренний график на день, итоги недели в воскресенье — всё это включается в «🔔 Настройки». Там же — тихий режим ночью (уведомления без звука), звук об изменениях графика и удаление устаревших изменений из чата.`,
    menu: `Кнопки меню внизу экрана:

💡 Проверить сейчас — должен ли быть свет прямо сейчас
📅 График сегодня и 📆 на завтра — расписание ваших очередей (на завтра официальный или честная оценка, если графика ещё нет)
📍 Мои адреса — сохранённые адреса с названиями (дом, родители, работа) и их очереди
🔦 Почему нет света? — график, плановые работы или авария по вашим адресам и до какого времени
🔔 Настройки — напоминания, тихий режим, утренний график, вид графика
☰ Ещё — 📊 статистика, 🤝 поделиться, ❓ справка, ✉️ обратная связь, 🌐 язык`,
    search: `Напишите улицу и номер дома, например: Хрещатик 22 — и я найду вашу очередь.

Кнопка «Сохранить адрес» запомнит её с названием (дом, родители, работа), которое будет видно в уведомлениях. Можно сохранить до 10 адресов.

Если Yasno перенесёт адрес в другую очередь, я сам обновлю подписку. Если адреса нет в списках Yasno — возможно, ваш дом не отключают по графикам.`,
    pinned: `/status закрепит в чате сообщение «есть свет или нет» со следующим отключением — и я буду обновлять его сам: свет есть, во сколько отключат, что на завтра.

Закреплённый статус можно включить и в «🔔 Настройки» (строка «Статус в закрепе») — тогда он обновляется автоматически, без команды. Работает и в личном чате, и в группе дома.`,
    deviations: `Света нет, хотя по графику должен быть? Нажмите «❌ Нет света» под «💡 Проверить сейчас» или «🔦 Почему нет света?» — я запишу время.

Когда то же отметят несколько соседей с вашей очереди, я спрошу остальных и скажу, когда свет начнёт возвращаться.

/deviations покажет все такие случаи за месяц и составит текст жалобы в ДТЕК или НКРЕКП.`,
    schedule: `Кнопка «📊 Расписание» возле поля ввода: циферблат суток, что изменилось в последнем обновлении, все очереди сразу и поиск адреса.

🗺 Карта: дома Киева с очередями — у кого сейчас есть свет, а у кого нет, и кто рядом в вашей очереди.

График на завтра Yasno обычно публикует накануне — я сразу пришлю, а до того дам честную оценку по истории отключений.`,
    chat: `Проще всего: кнопка «🏠 В чат дома» в /share — и очереди уже будут выбраны.

Или добавьте меня в группу дома, и администратор командой /queues 5.2 6.1 выберет очереди. Я буду писать в чат об изменениях графика, а /status закрепит там живой статус.

Изменять очереди чата может только администратор.`,
    share: `/share — приглашение для соседей, бот в чат дома и 🖨 объявление с QR-кодом для подъезда.

Так же работает упоминание в любом чате: @имя_бота 5.2 или @имя_бота Хрещатик 22 пришлёт график очереди (точный ник — в /share).

Чем больше людей из вашей очереди пользуются ботом, тем быстрее я узнаю об отключении вне графика.`,
    language: `🌐 Язык: /lang — можно изменить в любое время, все тексты бота сразу переключатся на выбранный язык.

⌨️ Главное меню пропало? /menu — показать клавиатуру снова.

Данные: графики отключений Yasno — ДТЕК «Київські електромережі» (yasno.ua).`,
  },
};
