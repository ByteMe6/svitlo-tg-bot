// Каталог текстів бота (українська). Спершу — точні рядки ТЗ §9 для
// Запоріжжя (джерело — ЗОЕ); переписано під Київ згідно з «Рішенням
// замовника №2» (PLAN.md, Етап 14): джерело графіків — Yasno / ДТЕК
// «Київські електромережі». Оригінальні ЗОЕ-тексти збережено в
// backup/zoe-2026-12-21/ (тег git: zoe-texts-backup-2026-12-21).
// {…} — підстановки. Екранування для Markdown — escMd() на підстановках.

import type { QueueId, TimeRange } from '../model/types.js';
import { labelDisplay, type GroupSettings, type Settings } from './settings.js';
import { fromMinutes, fmtRanges, escHtml, currentOutageStatus, type NowStatus } from './format.js';

/** Екранування legacy-Markdown для підстановок у текстах. */
export function escMd(s: string): string {
  return s.replace(/([_*[\]`])/g, '\\$1');
}

// --- §9.0 вибір мови ---------------------------------------------------------
export const LANG_PICK = 'Оберіть мову / Выберите язык';
export const LANG_DONE: Record<'uk' | 'ru', string> = { uk: 'Готово 🇺🇦', ru: 'Готово 🇷🇺' };
/** §9.11.5: екран мови з «/lang» і «☰ Ще». */
export const LANG_SCREEN = '🌐 Оберіть мову / Выберите язык';

// --- §9.1 /start (три повідомлення) -------------------------------------------
export const START_1 = `Привіт! 👋 Я CheckEnergy, стежу за графіками відключень світла (ГПВ) у
Києві.

Щойно Yasno змінює графік, повідомляю, що саме змінилось для ваших черг: що
скасували, а що додали.

Нагадую перед відключенням і перед тим, як світло має повернутися.

Зранку надсилаю графік на день, а в неділю підсумок тижня.

Знаходжу чергу за адресою: просто напишіть вулицю і номер будинку. Можна
зберегти кілька адрес: дім, батьки, робота.

Підказую, чому немає світла: графік, планові роботи чи аварія, і до котрого.

Можу тримати закріплений статус «є світло чи ні», який оновлюється сам.

Кнопка «📊 Розклад» біля поля вводу відкриває графік на добу для всіх черг.

*З чого почати:* напишіть свою адресу, наприклад Хрещатик 22 — і я
автоматично знайду вашу чергу.`;

export const START_2 = 'Меню внизу екрана 👇 Повна довідка: /help';

/** /menu: головну клавітуру можна «втратити» — команда показує її знову. */
export const MENU_HINT = 'Головне меню — під екраном 👇';

/** Етап 10 (ТЗ §11.3): супровідний текст web_app-кнопки постера. */
export const POSTER_OPEN =
  "Натисніть «Відкрити», щоб переглянути аркуш A4 та роздрукувати його.";

export function startQueuesLine(queues: QueueId[]): string {
  return `Зараз у вас збережені черги: ${queues.join(', ')}.`;
}

export function startRepeatLine(
  queues: QueueId[],
  addresses: { label: string; city: string; street: string; house: string }[],
): string {
  const addrs = addresses
    .map((a) => `${labelDisplay(a.label)}: ${a.city}, ${a.street}, ${a.house}`)
    .join(' · ');
  return `Ваші черги: ${queues.join(', ')}${addrs ? ` · ${addrs}` : ''}\nНатисніть на чергу нижче, щоб додати або прибрати її.`;
}

export const START_3_TAIL = `Готово: напишу, щойно графік зміниться. О 08:00 надсилатиму графік на день.
Нагадати перед відключенням?`;

export const SWITCH_NOTE = `Світло можуть вимкнути чи дати на пів години раніше або пізніше —
через перемикання живлення.`;

// --- §9.2 заголовки-«підписи» (окреме перше повідомлення, без звуку) -----------
export const SIGNATURES = {
  check: '💡 Перевірити зараз',
  today: '📅 Графік сьогодні',
  tomorrow: '📆 Графік на завтра',
} as const;

// --- §9.3 графік сьогодні ------------------------------------------------------
export function todayHeader(dateHuman: string, updated: string | null): string {
  const u = updated ? ` · оновлено ${updated}` : '';
  return `Сьогодні, ${dateHuman}${u}`;
}

export function todayNoOutage(dateHuman: string, quietDays: boolean): string {
  const quiet = quietDays
    ? `\n\nГарна новина — світло має бути весь день. Я напишу, якщо графік з'явиться.`
    : '';
  return `🟢 Сьогодні, ${dateHuman}: відключень за графіком немає.${quiet}`;
}

// --- §9.4 графік на завтра (немає офіційного) ------------------------------------
export function tomorrowHeader(dateHuman: string): string {
  return `📆 Завтра, ${dateHuman}`;
}

// --- HTML-варіанти заголовків графіка (parse_mode: 'HTML') ---------------------
export function todayHeaderHtml(dateHuman: string, updated: string | null): string {
  const u = updated ? ` · <i>оновлено ${updated}</i>` : '';
  return `<b>Сьогодні, ${dateHuman}</b>${u}`;
}

export function tomorrowHeaderHtml(dateHuman: string, updated: string | null = null): string {
  const u = updated ? ` · <i>оновлено ${updated}</i>` : '';
  return `<b>📆 Завтра, ${dateHuman}</b>${u}`;
}

export const SWITCH_NOTE_HTML = `<i>${SWITCH_NOTE}</i>`;

export function tomorrowNone(
  todayHadOutage: boolean,
  stats: { per10: number; modalStart: string | null; modalEnd: string | null } | null,
): string {
  const head = `Офіційного графіка ще немає. Yasno зазвичай публікує його напередодні, і я
одразу надішлю.`;
  if (!todayHadOutage) {
    return `${head}\nСьогодні відключень не було, тож завтра теж можуть не вимкнути.`;
  }
  if (!stats) {
    return `${head}\nСьогодні діють відключення, тож завтра вони теж ймовірні.`;
  }
  const modal =
    stats.modalStart && stats.modalEnd
      ? `\nНайчастіше світло вимикають з ${stats.modalStart} до ${stats.modalEnd}.`
      : '';
  return `${head}\nСьогодні діють відключення, тож завтра вони теж ймовірні: за історією так
було приблизно у ${stats.per10} випадках з 10.${modal}`;
}

// --- графік ще не опублікований (заголовок §9.4) ---------------------------------
export const SCHEDULE_MISSING = `Офіційного графіка ще немає. Yasno зазвичай публікує його напередодні, і
я одразу надішлю.`;

// --- §9.5 перевірити зараз ------------------------------------------------------
export function checkHeader(nowHhmm: string, updated: string | null): string {
  const u = updated ? `Графік Yasno оновлено о ${updated}` : 'Графік Yasno щойно оновлено';
  return `Зараз ${nowHhmm}.\n${u}`;
}

export const CHECK_POWER_FOOTER = `Світла немає, хоча за графіком має бути? Натисніть «❌ Немає світла»:
запишу це як відхилення від графіка.`;

export function checkOutageGiveLight(untilHhmm: string): string {
  return `Світла мають дати о ${untilHhmm}. Через перемикання буває до пів години раніше або
пізніше.`;
}

export function checkSoonNote(startHhmm: string): string {
  return `⏰ Відключення за графіком о ${startHhmm}, але світло можуть вимкнути до пів
години раніше або пізніше.`;
}

// --- §9.6/§9.7.3 мої адреси ------------------------------------------------------
export const ADDRESSES_EMPTY = `📍 Мої адреси

Ще немає збережених адрес. Напишіть вулицю та номер будинку, наприклад:

Хрещатик 22 або Європейського союзу 53`;

export const ADDRESSES_ADD_HINT =
  'Щоб додати ще одну адресу, просто напишіть її, наприклад Хрещатик 22.';

export const HOUSE_NOT_IN_LISTS =
  '⚠️ Цього будинку немає в списках Yasno, черга може бути неточною.';

// --- §9.7.1 картка: ремонтів немає ---------------------------------------------------
export const NO_REPAIRS = 'Аварій і ремонтів на цьому будинку за даними Yasno зараз немає.';

// --- §9.7.1 підказки картки (переноси рядків — як у ТЗ) ------------------------------
export const NOT_EXACT_NOTE =
  'Точного номера немає у списку, показую черги для будинку з таким самим\nномером.';
export const SAVE_HINT =
  '🔔 Збережіть адресу, і я сам напишу, коли зміниться графік або ДТЕК внесе\nаварію чи ремонт на цьому будинку.';
export const NEARBY_HINT =
  '🔔 Знайшов найближчу назву у списках Yasno. Перевірте вулицю: якщо це не ваша\nадреса, натисніть «Це не моя адреса».';

// --- §9.7.2 адресу збережено -------------------------------------------------------
export function savedText(
  label: string,
  city: string,
  street: string,
  house: string,
  queues: QueueId[],
): string {
  return `✅ Адресу збережено як ${label}: ${city}, ${street}, ${house}
Ви стежите за чергами: ${queues.join(', ')}

Назва з'являтиметься у сповіщеннях, щоб було видно, де вимкнуть світло.
Оберіть іншу, якщо треба 👇
Якщо Yasno перенесе адресу в іншу чергу, я сам оновлю підписку.`;
}

// --- §9.8 пошук: кілька збігів / не знайдено -------------------------------------------
export const PICK_STREETS = 'Знайшов кілька вулиць, оберіть свою 👇';

export const NOT_FOUND = `❌ Не знайшов таку адресу.

Перевірте написання або надішліть у форматі: вулиця і номер будинку.
Наприклад: Хрещатик 22 або Європейського союзу 53.`;

// --- Етап 14: київський пошук адреси (Yasno / ДТЕК) --------------------------------
/** Вулицю обрано — просимо номер будинку. */
export const KYIV_ASK_HOUSE = 'Тепер напишіть номер будинку 👇';
/** Кілька будинків за запитом — кнопки вибору. */
export const KYIV_PICK_HOUSE = 'Знайшов кілька будинків, оберіть свій 👇';
/** Номер не знайдено на цій вулиці (стан лишаємо — можна виправити). */
export const KYIV_HOUSE_NOT_FOUND =
  '❌ На цій вулиці немає такого будинку. Спробуйте інший номер або напишіть назву вулиці заново.';
/** Адреси немає в довіднику ДТЕК (API повертає 404). */
export const KYIV_NOT_FOUND = `❌ Не знайшов таку адресу в довіднику ДТЕК «Київські електромережі».

Перевірте назву вулиці та номер будинку, наприклад: Хрещатик 22.`;
/** Адресу збережено; чергу визначено автоматично за адресою. */
export const KYIV_SAVED = (
  label: string,
  street: string,
  house: string,
  group: string,
): string =>
  `✅ Адресу збережено як ${label}: Київ, ${street}, ${house}
Ваша черга: ${group} — визначається автоматично за адресою.`;
/** Замість сітки черг: у Києві черга прив'язана до адреси. */
export const KYIV_QUEUES_HINT = `У Києві черга не обирається вручну — вона визначається автоматично за вашою адресою.

Щоб дізнатися свою чергу, напишіть вулицю та номер будинку, наприклад: Хрещатик 22.`;
/** API ДТЕК недоступне — чесна відповідь замість «не знайшов». */
export const KYIV_API_ERROR =
  '⚠️ Зараз не вдалося перевірити адреси — сервер ДТЕК тимчасово не відповідає. Спробуйте трохи пізніше.';

// --- §8.3 ліміт 10, перейменування ------------------------------------------------------
export const LIMIT_10 = 'Можна зберегти до 10 адрес. Видаліть одну в «📍 Мої адреси».';

export const CUSTOM_LABEL_PROMPT = 'Напишіть назву для цієї адреси (до 32 символів):';
export const RENAME_PROMPT = 'Напишіть нову назву для цієї адреси (до 32 символів):';
export const LABEL_SAVED = (label: string): string => `✅ Готово: адреса тепер «${label}».`;
export const RENAME_FAILED = '⚠️ Не вдалося зберегти назву — ця адреса вже не існує. Оновіть список адрес.';

// --- §9.9 чому немає світла ---------------------------------------------------------------
export const WHY_OUTAGE = (untilHhmm: string, queue: QueueId): string =>
  `🔴 Зараз відключення за графіком ГПВ (черга ${queue}) до ${untilHhmm}.`;

export const WHY_POWER = `🟢 За графіком і за даними Yasno світло зараз має бути. Якщо його немає,
ймовірно, це свіжа аварія, про яку ще немає офіційної інформації. Щойно вона
з'явиться, я напишу.`;

export const WHY_NO_ADDRESS = `🔦 Щоб я підказав, чому немає світла і до котрого, збережіть свою адресу:
напишіть вулицю і номер будинку, наприклад Хрещатик 22.`;

// --- §9.9/§9.7.1 ремонт/аварія (дані ЗОЕ-контуру лишилися; для Києва — Yasno) ------
/** «Дані Yasno про ремонти оновлено о {16:12}.» — підвал екрана §9.9. */
export const WHY_REPAIRS_UPDATED = (hhmm: string): string =>
  `Дані Yasno про ремонти оновлено о ${hhmm}.`;
/** Блок «ремонт/аварія» §9.9: kind — «планові»/«термінові»/«аварійні». */
export const WHY_REPAIR = (kind: string, untilHhmm: string): string =>
  `🛠 За вашою адресою ${kind} роботи ДТЕК до ${untilHhmm}.\nСвітла не буде незалежно від графіка черги.`;
/** Рядок ремонту в картці адреси §9.7.1. */
export const CARD_REPAIR = (kind: string, untilHhmm: string): string =>
  `🛠 За вашою адресою ${kind} роботи ДТЕК до ${untilHhmm}.`;

// --- §9.18 позначки «світло є/немає» ---------------------------------------------------------
export const DEVIATION_NO_POWER = (queue: QueueId, hhmm: string): string =>
  `Записав: у черзі ${queue} світла немає з ${hhmm}. Якщо світло повернеться —
натисніть «✅ Світло є», і я врахую це у статистиці.`;

export const DEVIATION_POWER_BACK = (queue: QueueId, hhmm: string): string =>
  `Записав: у черзі ${queue} світло є (${hhmm}). Дякую!`;

export const DEVIATION_DUP = 'Вже записав. Дякую!';

// --- §9.14 не зрозумів ---------------------------------------------------------------------------
export const NOT_UNDERSTOOD = `Не зрозумів повідомлення 🙂

📍 Щоб дізнатися чергу, напишіть адресу з номером будинку: Хрещатик 22
💡 📅 📆 Графіки: кнопки меню внизу
✉️ Написати розробнику: «Зворотній зв'язок»

Усе, що я вмію: /help`;

// --- §7.1 підказка без черг ---------------------------------------------------------------------------
export const NO_QUEUES_HINT = 'Оберіть чергу або надішліть адресу';

// --- §6.3 сітка черг --------------------------------------------------------------------------------------
export const QUEUE_PICK = 'Оберіть вашу чергу(-и):';

// --- §8.5 перенос адреси між чергами ---------------------------------------------------------------------------
export function transferText(
  label: string,
  city: string,
  street: string,
  house: string,
  oldQueue: string,
  newQueue: QueueId,
): string {
  return `🔁 Адреса оновилася

${labelDisplay(label)}: ${city}, ${street}, ${house}
Черга була ${oldQueue}, стала ${newQueue}. Підписку вже оновив.`;
}

// --- §9.11.3 зворотній зв'язок ------------------------------------------------------------------------------
export const FEEDBACK_PROMPT = `✉️ Напишіть ваше повідомлення, і воно буде передане розробнику.
Можете описати проблему, запропонувати ідею або просто залишити відгук.

Надішліть текст або знімок екрана нижче 👇`;
export const FEEDBACK_DONE = 'Дякую! Передав розробнику.';

// --- §9.12 підтримати -----------------------------------------------------------------------------------------
export const SUPPORT_TEXT = `👋 Про проєкт

Проєкт незалежний і некомерційний: без реклами та платних функцій.

Якщо бот вам допомагає і хочеться сказати «дякую», проєкт можна підтримати
💛 Усі гроші підуть на розвиток бота та оплату сервера. Це цілком
добровільно: усі функції однакові для всіх.

Підтримати можна зірками Telegram ⭐ — прямо в чаті, без картки й реквізитів:
оберіть суму кнопкою нижче.

Не менш цінно розповісти про бота сусідам: /share`;

// --- §9.13 /help (жирні підзаголовки — одинарні * у Markdown) ------------------------------------------------------
export function helpText(botUsername: string): string {
  return `📖 Як користуватися ботом

*Сповіщення*
Я регулярно перевіряю графіки Yasno. Коли графік для ваших черг змінюється,
надсилаю: ✅ що скасували, 🔴 що додали. Без змін нічого не пишу.

*Кнопки меню*
💡 Перевірити зараз: чи має бути світло саме зараз
📅 Графік сьогодні і 📆 на завтра: розклад ваших черг (на завтра офіційний
або чесна оцінка, якщо графіка ще немає)
📍 Мої адреси: збережені адреси з назвами (дім, батьки, робота), їх черги
🔦 Чому немає світла?: графік, планові ремонтні роботи чи аварія за вашими
адресами і до котрого
🔔 Налаштування: ⚙️ мої черги, нагадування за 10–60 хв, тихий режим уночі,
ранковий графік, «світло повернеться», тижневий підсумок, закріплений статус
☰ Ще: 📊 статистика годин без світла, 🤝 поділитися з сусідами, ❓ довідка,
✉️ зворотній зв'язок, 🌐 мова

*Пошук за адресою*
Напишіть вулицю і номер: Хрещатик 22, Європейського союзу 53. Кнопка
«Зберегти адресу» запам'ятає її з назвою, яку видно у сповіщеннях. Можна
зберегти до 10 адрес. Якщо Yasno перенесе адресу в іншу чергу, я сам
оновлю підписку. Якщо адреси немає в списках Yasno, можливо, будинок не
вимикають за графіками.

*Закріплений статус*
/status закріпить повідомлення «є світло чи ні» з наступним відключенням, і я
оновлюватиму його сам.

*Світла немає, а за графіком має бути*
Натисніть «❌ Немає світла», про повернення світла підкажуть позначки сусідів.
/deviations покаже всі такі випадки за місяць і складе текст скарги до ДТЕК
чи НКРЕКП.

*Розклад*
Кнопка «📊 Розклад» біля поля вводу: циферблат доби, що змінилось в
останньому оновленні, усі черги одразу і пошук адреси.
🗺 Карта: будинки Києва з чергами, у кого зараз є світло, а в кого ні, і
хто поруч на вашій черзі.

*Чат будинку чи ОСББ*
Найпростіше: кнопка «🏠 У чат будинку» в /share, і черги вже будуть обрані.
Або додайте мене в групу, і адміністратор командою /queues 5.2 6.1 обере
черги. Я писатиму в чат про зміни графіка, а /status закріпить там живий
статус.

*Поділитися*
/share: запрошення для сусідів, бот у чат будинку і 🖨 оголошення з QR-кодом
для під'їзду. @${escMd(botUsername)} 5.2 або @${escMd(botUsername)} Хрещатик 22 у
будь-якому чаті надішле графік черги.

🌐 *Мова / Язык:* /lang
⌨️ *Головне меню зникло?* /menu — показати клавіатуру знову

Дані: графіки відключень Yasno — ДТЕК «Київські електромережі» (yasno.ua)

👥 *Світла немає, а за графіком має бути?*
Натисніть «❌ Немає світла» під відповіддю «💡 Перевірити зараз» або
«🔦 Чому немає світла?». Коли те саме позначать кілька сусідів з вашої
черги, я спитаю решту і скажу, коли світло почне повертатися.`;
}

// --- §9.15 /status (закріплений живий статус) -----------------------------------------------------------
export const STATUS_EMPTY = '📌 Поки немає закріпленого статусу.';

export type StatusArgs = {
  /** 🔴 зараз відключення / 🟢 зараз світло (з format.currentStatus). */
  status: NowStatus;
  queue: QueueId;
  /** Назва адреси («Дім»); null — без адреси. */
  label: string | null;
  /** Інтервали сьогодні (для повного графіка в статусі). */
  todayRanges: TimeRange[];
  /** Інтервали завтра; null — графіка на завтра ще немає. */
  tomorrowRanges: TimeRange[] | null;
  /** 'HH:MM' оновлення графіка Yasno; null — невідомо. */
  updated: string | null;
};

/**
 * §9.15: повідомлення закріпленого статусу.
 * Рядок «Завтра» з графіком і підвал без часу — інтерпретація (ТЗ дає лише
 * варіант «Завтра: графіка ще немає»); зазначено в HANDOFF.
 */
export function statusText(a: StatusArgs): string {
  const lines: string[] = [];
  if (a.status.kind === 'outage') {
    lines.push(`🔴 Немає світла · до ${fromMinutes(a.status.untilMin)}`);
  } else if (a.status.next) {
    lines.push(`🟢 Світло є · вимкнуть о ${fromMinutes(a.status.next.startMin)}`);
  } else {
    lines.push('🟢 Світло є · до кінця дня відключень немає');
  }
  lines.push('');
  lines.push(
    a.label
      ? `${labelDisplay(a.label)} · Черга ${a.queue}`
      : `Черга ${a.queue}`,
  );
  lines.push('');
  lines.push('📅 Сьогодні');
  lines.push(
    a.todayRanges.length > 0
      ? `🔴 без світла ${fmtRanges(a.todayRanges)}`
      : '🟢 відключень немає',
  );
  lines.push('');
  if (a.tomorrowRanges === null) {
    lines.push('📅 Завтра: графіка ще немає');
  } else if (a.tomorrowRanges.length > 0) {
    lines.push('📅 Завтра');
    lines.push(`🔴 без світла ${fmtRanges(a.tomorrowRanges)}`);
  } else {
    lines.push('📅 Завтра: 🟢 відключень немає');
  }
  lines.push('');
  lines.push(a.updated ? `Оновлено ${a.updated} · Yasno` : 'Оновлюється автоматично');
  return lines.join('\n');
}

/** HTML-варіант статусу (закріплений статус / статус-картинка). */
export function statusTextHtml(a: StatusArgs): string {
  const lines: string[] = [];
  if (a.status.kind === 'outage') {
    lines.push(`🔴 <b>Немає світла</b> · до ${fromMinutes(a.status.untilMin)}`);
  } else if (a.status.next) {
    lines.push(`🟢 <b>Світло є</b> · вимкнуть о ${fromMinutes(a.status.next.startMin)}`);
  } else {
    lines.push('🟢 <b>Світло є</b> · до кінця дня відключень немає');
  }
  lines.push('');
  lines.push(
    '<i>' +
      (a.label
        ? `${escHtml(labelDisplay(a.label))} · Черга ${escHtml(a.queue)}`
        : `Черга ${escHtml(a.queue)}`) +
      '</i>',
  );
  lines.push('');
  lines.push('📅 <b>Сьогодні</b>');
  lines.push(
    a.todayRanges.length > 0
      ? `<blockquote>🔴 без світла <b>${escHtml(fmtRanges(a.todayRanges))}</b></blockquote>`
      : '<blockquote>🟢 відключень немає</blockquote>',
  );
  lines.push('');
  if (a.tomorrowRanges === null) {
    lines.push('📅 <b>Завтра:</b> графіка ще немає');
  } else if (a.tomorrowRanges.length > 0) {
    lines.push('📅 <b>Завтра</b>');
    lines.push(
      `<blockquote>🔴 без світла <b>${escHtml(fmtRanges(a.tomorrowRanges))}</b></blockquote>`,
    );
  } else {
    lines.push('📅 <b>Завтра:</b> 🟢 відключень немає');
  }
  lines.push('');
  lines.push(
    '<i>' +
      (a.updated ? `Оновлено ${escHtml(a.updated)} · Yasno` : 'Оновлюється автоматично') +
      '</i>',
  );
  return lines.join('\n');
}

// --- §9.16 /deviations (журнал відхилень) -----------------------------------------------------------------
/** §9.16: кнопка «скласти звернення» під журналом відхилень. */
export const APPEAL_BUTTON = '📄 Скласти звернення';

/** §8.3: автоназва збереженої адреси та підтвердження збереження. */
export function ADDRESS_N(n: number): string {
  return `📍 Адреса ${n}`;
}
export const ADDRESS_SAVED = 'Адресу збережено';
export const ADDRESS_DELETED = 'Видалено';

export const DEVIATIONS_EMPTY = `📋 Поки немає записаних відхилень від графіка.

Коли світла немає, хоча за графіком Yasno воно має бути, достатньо натиснути
«❌ Немає світла» під «💡 Перевірити зараз». Я запишу час, а позначки сусідів
підкажуть, коли світло повернулось у них. З цих записів можна скласти скаргу
до ДТЕК або НКРЕКП.`;

/** Елемент списку відхилень для екрана §9.16. */
export type DeviationItem = {
  /** '12.12 14:05' — час позначки «немає світла». */
  at: string;
  /** '16:40' — кінець, якщо згодом було «світло є»; інакше null. */
  end: string | null;
  queue: QueueId;
  /** 'вул. Товариська, 5' або null. */
  place: string | null;
};

/** §9.16: список відхилень за 30 днів (заголовок — інтерпретація, ТЗ
 * задає лише формат рядка звернення). */
export function deviationsText(items: DeviationItem[]): string {
  const rows = items.map((d) => {
    const time = d.end ? `${d.at}–${d.end}` : d.at;
    const place = d.place ? ` · ${d.place}` : '';
    return `- ${time} · Черга ${d.queue}${place} (за графіком мало бути світло)`;
  });
  return `📋 Відхилення від графіка за останні 30 днів:\n\n${rows.join('\n')}`;
}

/** §9.16: текст звернення до ДТЕК/НКРЕКП. */
export function appealText(
  address: string,
  queue: string,
  rows: string[],
): string {
  return `Звернення щодо відключень за графіком

Адреса: ${address}
Черга: ${queue}
Зафіксовані відхилення (30 днів):
${rows.join('\n')}

Прошу перевірити дотримання графіка ГПВ та надати роз'яснення.`;
}

// --- §9.17 /queues (черги чату) ---------------------------------------------------------------------------
export const QUEUES_NOT_ADMIN = 'Змінювати черги може лише адміністратор чату.';

export function queuesDoneText(queues: QueueId[]): string {
  return `Готово. Черги цього чату: ${queues.join(', ')}.
Я писатиму сюди про зміни графіка, а /status закріпить живий статус.`;
}

/** §9.17: підказка формату, якщо /queues без аргументів (інтерпретація —
 * ТЗ задає лише тексти «Готово» і «не адміністратор»). */
export const QUEUES_FORMAT_HINT =
  'Формат: /queues 5.2 6.1 — перелічіть черги цього чату через пробіл.';

// --- Рішення №4.6: звіти «А у вас?» (сусідські підтвердження відключень) ----
export function REPORTS_ASK_TITLE(queue: string): string {
  return `👀 Черга ${queue}: сусіди повідомляють, що світла немає. А у вас?`;
}
export const REPORTS_ASK_BODY =
  'Якщо у вас теж немає світла — натисніть ❌. Якщо світло вже повернулося — ✅.';
export const REPORTS_BTN_NO = '❌ Немає світла';
export const REPORTS_BTN_ON = '✅ Світло є';
export const REPORTS_BTN_MUTE = '🔇 Більше не питати мене';
export const REPORTS_THANKS =
  'Дякуємо, записали! Коли сусіди з вашої черги підтвердять, повідомимо про повернення світла.';
export const REPORTS_MUTE_DONE = 'Гаразд, більше не питатимемо.';

// --- §6.7 inline-режим (картки черги/будинку) ------------------------------------------------------------------
export const INLINE_SUBSCRIBE = 'Підписатися';
export const INLINE_SUBSCRIBE_ADDRESS = 'Підписатися на адресу';

/** §6.7: заголовок картки черги. */
export function inlineQueueTitle(queue: QueueId): string {
  return `Черга ${queue}`;
}

/** §6.7: опис картки черги «сьогодні: …». */
export function inlineQueueDesc(ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `сьогодні: ${fmtRanges(ranges)}`
    : 'сьогодні: відключень немає';
}

/** §6.7: опис картки будинку (вулиця, будинок · черга · години). */
export function inlineBuildingDesc(
  street: string,
  house: string,
  queue: QueueId,
  ranges: TimeRange[],
): string {
  const head = `${street}, ${house} · Черга ${queue}`;
  return ranges.length > 0
    ? `${head} ·сьогодні: ${fmtRanges(ranges)}`
    : `${head} ·сьогодні: відключень немає`;
}

// --- Задача №3.3 (inline під Київ): групи Yasno та адреси ---------------------
export const KYIV_INLINE_OPEN = 'Відкрити бота';

export function kyivInlineGroupTitle(group: string): string {
  return `Група ${group}`;
}

export function kyivInlineScheduleDesc(ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `сьогодні: ${fmtRanges(ranges)}`
    : 'сьогодні: відключень немає';
}

export function kyivInlineAddressTitle(street: string, house: string, group: string): string {
  return `${street}, ${house} · група ${group}`;
}


/** Підпис-підзаголовок inline-картки: «сьогодні · оновлено HH:MM». */
export function inlineTodayLabel(updated: string | null): string {
  return `сьогодні${updated ? ` · оновлено ${updated}` : ''}`;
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
      : '<blockquote>🟢 відключень немає</blockquote>';
  return [head, ...(subtitle ? [`<i>${escHtml(subtitle)}</i>`] : []), '', body].join('\n');
}

export const KYIV_INLINE_NO_GROUP = 'адресу не знайдено у довіднику ДТЕК';

// --- §6.8 «У чат будинку» -----------------------------------------------------------------------------------------
export const HOME_CHAT_PICK = '🏠 Оберіть чат будинку:';

/** §6.8: користувача ще немає в жодній групі з ботом — пропонуємо додати
 * (deep-link `?startgroup` — інтерпретація; ТЗ каже лише «deep-link на
 * додавання в групу»). */
export function homeChatAdd(botUsername: string): string {
  return `Ще немає чатів, де я є. Додайте мене в групу свого будинку: https://t.me/${botUsername}?startgroup — і хтось із адміністраторів виконає /queues.`;
}

// --- §9.11.1 статистика --------------------------------------------------------------------------------------------
/** Рядок фактичної статистики зі звітів «А у вас?» (рішення №4.6). */
export type ActualStatLine = {
  queue: string;
  actualMinutes: number;
  scheduledMinutes: number;
};

function fmtMins(mins: number): string {
  const h = Math.floor(Math.max(0, mins) / 60);
  const m = Math.max(0, mins) % 60;
  if (h > 0 && m > 0) return `${h} год ${m} хв`;
  if (h > 0) return `${h} год`;
  return `${m} хв`;
}

/** §9.11.1: екран статистики; години з одним знаком після коми (ТЗ).
 *  actual — фактичні відключення за сьогодні зі звітів сусідів (якщо є). */
export function statsText(
  queues: QueueId[],
  hours7: number,
  hours30: number,
  actual: ActualStatLine[] = [],
): string {
  const base = `📊 Статистика відключень для ваших черг:
Черги: ${queues.join(', ')}

За останні 7 днів: ~${hours7.toFixed(1)} год відключень
За останні 30 днів: ~${hours30.toFixed(1)} год відключень
Середнє на день: ~${(hours30 / 30).toFixed(1)} год`;
  if (actual.length === 0) return base;
  const lines = actual.map(
    (a) => `${a.queue}: ${fmtMins(a.actualMinutes)} (за графіком ${fmtMins(a.scheduledMinutes)})`,
  );
  return `${base}\n\nФактично сьогодні (за звітами сусідів):\n${lines.join('\n')}`;
}

// --- §9.11.4 /share (поділитися) ------------------------------------------------------------------------------------
export function shareText(queue: QueueId): string {
  return `🤝 Розкажіть сусідам про відключення

Що більше людей у будинку отримують сповіщення, то менше питань «а світло
буде?» у чаті 💛

📨 Надіслати графік: картка черги ${queue} в будь-який чат, з кнопкою підписки.
🏠 У чат будинку: бот сам писатиме в чат про зміни графіка, черги вже будуть
обрані.
🖨 Оголошення для під'їзду: аркуш A4 з QR-кодом. Відкрийте, натисніть
«Друкувати» й повісьте біля входу чи ліфта. Можна зробити й для іншого
будинку: батьків, друзів.
📤 Сусідам: особисте запрошення в Telegram.`;
}

/** §9.11.4: текст для «📤 Сусідам» (personal share URL). */
export function shareNeighborsText(botUsername: string): string {
  return `Приєднуйтесь до бота з графіками відключень світла: https://t.me/${botUsername}`;
}

// --- §10.9 «сусіди повідомляють, що світла немає» ----------------------------------------------------------------------
export function neighborAlert(
  queue: QueueId,
  count: number,
  street: string | null,
  otherQueues: QueueId[] | null,
): string {
  const blocks: string[] = [
    `👥 Черга ${queue}: сусіди повідомляють, що світла немає`,
    '',
    `За пів години про це написали ${count} людей, хоча за графіком світло має бути.\nДТЕК про це ще не повідомляв.`,
  ];
  if (street) {
    blocks.push('', `Найчастіше: ${street}.`);
  }
  if (otherQueues && otherQueues.length > 0) {
    blocks.push(
      '',
      `Те саме зараз повідомляють з інших черг: ${otherQueues.join(', ')}. Схоже на аварійне відключення.`,
    );
  }
  blocks.push('', 'А у вас?');
  return blocks.join('\n');
}

// --- §10.14 подяка після відповіді на питання сусідів -------------------------------------------------------------------
export const THANKS_SHORT = 'Дякуємо за відповідь! Це справді допомагає.';

export const THANKS_EXTENDED = `Дякуємо за відповідь! Це справді допомагає.
Найкраща подяка боту: розповісти про нього сусідам. Що більше людей з
вашої черги, то швидше я дізнаюся про відключення поза графіком.`;

// --- §10.1 кнопки під змінами графіка ------------------------------------------------------------------------------------
export const CHANGE_SHARE = '📤 Попередити сусідів';
export const CHANGE_HOME = '🏠 У чат будинку';

// --- §5.1 deep-link `site`: короткий екран «що вміє бот» ------------------------------------------------------------------
/** Текст для `?start=site` (ТЗ задає лише перелік кнопок; текст —
 * інтерпретація, зазначено в HANDOFF). */
export const SITE_SCREEN = `👋 Я — «Світло Києва ⚡».

Показую черги відключень ГПВ Києва, нагадую перед відключенням і
повідомляю, що саме змінилось у графіку Yasno.

Оберіть, що далі 👇`;

// --- Тимчасові заглушки екранів етапів 8–11 -------------------------------------------------------------------------------
export const NOT_READY = '🚧 Ця функція зʼявиться в одному з наступних оновлень.';

// --- §11.2 «Карта» (етап 9): WebApp-кнопка з головного меню --------------------------------------------------------------

/** Підказка перед WebApp-кнопкою «🗺 Карта». */
export const MAP_OPEN =
  '🗺 Карта відключень — інтерактивна мапа ГПВ Києва:\n' +
  'черги на сьогодні, таймлайн дня та будинки поблизу.';
/** Підпис WebApp-кнопки. */
export const MAP_OPEN_BTN = '🗺 Відкрити карту';

// --- §9.10–9.10.3 Налаштування (етап 6) ---------------------------------------------------------------------------

/** Значення рядка «⏰ Нагадування перед відключенням» (§9.10/§9.10.1). */
export function fmtReminderOffsets(offsets: number[]): string {
  if (offsets.length === 0) return 'вимкнено';
  return [...offsets].sort((a, b) => a - b).map((o) => `за ${o} хв`).join(', ');
}

/** Значення рядка «🌙 Тихий режим» (§9.10): `00:00–06:00` або «вимкнено». */
export function fmtQuiet(s: Pick<Settings, 'quietFrom' | 'quietTo'>): string {
  if (!s.quietFrom || !s.quietTo) return 'вимкнено';
  return `${s.quietFrom}–${s.quietTo}`;
}

/** Значення рядка «🔔 Звук про зміни графіка» (§9.10). */
export function fmtSoundMode(mode: Settings['soundMode']): string {
  if (mode === 'all') return 'усі зміни';
  if (mode === 'important') return 'лише важливе';
  return 'вимкнено';
}

/** Значення рядка «💡 Світло повернеться» (§9.10/§9.10.1). */
export function fmtReturnReminder(s: Pick<Settings, 'returnReminder' | 'returnOffset'>): string {
  return s.returnReminder ? `за ${s.returnOffset} хв` : 'вимкнено';
}

/** Значення рядка «🎨 Вигляд графіка» (§9.10/§9.10.3). */
export function fmtScheduleView(view: Settings['scheduleView']): string {
  if (view === 2) return 'години без світла і зі світлом';
  if (view === 3) return 'ланцюжок дня';
  return 'лише години без світла';
}

/** «увімкнено/вимкнено» для булевих рядків (§9.10). */
export function fmtOnOff(v: boolean): string {
  return v ? 'увімкнено' : 'вимкнено';
}

/** §9.10: головний екран «🔔 Налаштування» (одне повідомлення з сіткою §6.2). */
export const SET_SEC_NOTIFY = '🔔 Сповіщення';
export const SET_SEC_SCHEDULE = '🎨 Графік';
export const SET_SEC_GROUPS = '👥 Групи';
export const SET_SEC_OTHER = '⚙️ Інше';
export const SET_SCHEDULE_IMAGE = 'Рисунок графіка';
export type SettingsSection = 'main' | 'notify' | 'schedule' | 'other';
export function settingsText(s: Settings, section: SettingsSection = 'main'): string {
  if (section === 'notify') {
    return `🔔 Сповіщення

⏰ Нагадування перед відключенням: ${fmtReminderOffsets(s.reminderOffsets)}
🌙 Тихий режим: ${fmtQuiet(s)}
☀️ Ранковий графік: ${fmtOnOff(s.morningBrief)}
📭 Повідомлення в дні без відключень: ${fmtOnOff(s.quietDays)}
💡 Світло повернеться: ${fmtReturnReminder(s)}
📊 Тижневий підсумок у неділю: ${fmtOnOff(s.weeklySummary)}
📌 Статус у закріпленому повідомленні: ${fmtOnOff(s.pinnedStatus)}
🖼 Картинка в закріпленому статусі: ${fmtOnOff(s.pinnedImage)}
🔔 Звук про зміни графіка: ${fmtSoundMode(s.soundMode)}

Натисніть кнопки, щоб змінити.`;
  }
  if (section === 'schedule') {
    return `🎨 Графік

🖼 Рисунок графіка: ${fmtOnOff(s.scheduleImage)}
🎨 Вигляд графіка: ${fmtScheduleView(s.scheduleView)}
👥 Питання «чи є у вас світло», коли сусіди повідомляють про відключення: ${fmtOnOff(s.neighborQuestions)}
📤 Кнопки «Попередити сусідів» і «У чат будинку» під змінами графіка: ${fmtOnOff(s.changeButtons)}
🧹 Прибирати з чату застарілі зміни графіка: ${fmtOnOff(s.cleanupOldChanges)}

Натисніть кнопки, щоб змінити.`;
  }
  if (section === 'other') {
    return `⚙️ Інше

🌐 Мова: оберіть кнопкою нижче.
📍 Свої черги й адреси — у меню бота («Мої адреси»).

Натисніть кнопки, щоб змінити.`;
  }
  return `🔔 Налаштування

Оберіть розділ — усередині лише потрібні перемикачі:
🔔 Сповіщення
🎨 Графік
👥 Групи
⚙️ Інше`;
}

// --- §9.10 «👥 Групи»: окремі налаштування груп (chat_state) ------------------------

/** Заголовок розділу налаштувань груп. */
export const GROUPS_TITLE = '👥 Групи';
/** Екран списку груп. */
export const GROUPS_SCREEN = `👥 Групи

Тут — налаштування груп, де я працюю: чи закріплювати статус і показувати
його картинкою-графіком.

Оберіть групу 👇`;
/** Список порожній (бот ще не бачив жодної групи). */
export const GROUPS_EMPTY = `👥 Групи

Поки я не знаю жодної групи. Додайте бота в чат будинку або надішліть там
/status — і група з'явиться тут.`;
/** Назва групи без заголовка. */
export const GROUP_FALLBACK_TITLE = (chatId: string | number): string => `Група ${chatId}`;
/** Перемикач статусу групи. */
export const GROUP_SET_PINNED_STATUS = 'Статус у закріпленому повідомленні';
/** Перемикач картинки статусу групи. */
export const GROUP_SET_PINNED_IMAGE = 'Картинка в закріпленому статусі';
/** Час першого щоденного оповіщення групи. */
export const GROUP_SET_FIRST_TIME = 'Перше оповіщення';
/** Перемикач окремих повідомлень про зміни графіка в групі. */
export const GROUP_SET_NOTIFY_CHANGES = 'Оповіщати про зміни графіка';
export const OFF_WORD = 'вимкнено';

/** Перше щоденне оповіщення групи: заголовок + рядки груп. */
export function groupMorningText(
  dateHuman: string,
  updated: string | null,
  lines: string[],
): string {
  return `☀️ Графік на ${dateHuman}${updated ? ` · оновлено ${updated}` : ''}\n\n${lines.join('\n')}`;
}

/** Рядок графіка групи для групового оповіщення. */
export function groupRangesLine(group: string, ranges: TimeRange[]): string {
  return ranges.length > 0
    ? `🔴 Група ${group}: ${fmtRanges(ranges)}`
    : `🟢 Група ${group}: без відключень`;
}

/** Екран налаштувань однієї групи. */
export function groupSettingsText(
  title: string,
  chatId: number,
  gs: GroupSettings,
): string {
  return `👥 ${title}

ID чату: ${chatId}

📌 Статус у закріпленому повідомленні: ${fmtOnOff(gs.pinnedStatus)}
🖼 Картинка в закріпленому статусі: ${fmtOnOff(gs.pinnedImage)}
⏰ Перше оповіщення щодня: ${gs.firstNotifyTime ?? OFF_WORD}
📣 Оповіщати про зміни графіка окремими повідомленнями: ${fmtOnOff(gs.notifyChanges)}

Закріплений статус редагується без нових повідомлень. Перше оповіщення й
зміни графіка — окремі повідомлення (можна вимкнути). Натисніть кнопки, щоб змінити.`;
}

/** §9.10.1: екран «⏰ Нагадування». */
export function remindersText(s: Settings): string {
  return `⏰ Нагадування

⏰ Перед відключенням: ${fmtReminderOffsets(s.reminderOffsets)}
💡 Перед тим, як світло має повернутися: ${fmtReturnReminder(s)}

Натисніть кнопку, щоб увімкнути або вимкнути. Можна обрати кілька: наприклад,
за 30 хв, щоб устигнути повернутися додому, і за 10 хв.`;
}

/** Заголовки PNG-картинок графіка (картка/денна діаграма). */
export const IMG_TITLE_TODAY = 'Графік відключень на сьогодні';
export const IMG_TITLE_TOMORROW = 'Графік відключень на завтра';

/** §9.10.2: екран «🌙 Тихий режим» — показує поточний діапазон. */
export function quietText(s: Pick<Settings, 'quietFrom' | 'quietTo'>): string {
  return `🌙 Тихий режим

У ці години сповіщення приходитимуть без звуку. Оберіть, з якої і до якої
години діє тихий режим.

Зараз: ${fmtQuiet(s)}`;
}

/** §9.10.2: екран вибору години початку або завершення тихого режиму. */
export function quietPickText(
  kind: 'from' | 'to',
  s: Pick<Settings, 'quietFrom' | 'quietTo'>,
): string {
  const what =
    kind === 'from'
      ? 'Оберіть годину, з якої починається тихий режим:'
      : 'Оберіть годину, коли тихий режим завершується:';
  return `🌙 Тихий режим

${what}

Зараз: ${fmtQuiet(s)}`;
}

/**
 * §9.10.3: екран «🎨 Вигляд графіка». Приклади трьох виглядів — статичний
 * текст з ТЗ (форматування реального графіка — §7.2, не змінюємо зараз).
 */
export function viewText(view: Settings['scheduleView']): string {
  return `🎨 Вигляд графіка

Оберіть, як показувати графік у повідомленнях. Приклад одного дня в кожному
вигляді:

1. Лише години без світла (стандартний)
🔴 Черга 1.1: без світла 07:00 – 12:00, 16:00 – 21:00 (разом 10 год)

2. Години без світла і зі світлом
🔴 Черга 1.1: без світла 07:00 – 12:00, 16:00 – 21:00 (разом 10 год)
🟢 світло є: 00:00 – 07:00, 12:00 – 16:00, 21:00 – 24:00

3. Ланцюжок дня
Черга 1.1 · 10 год без світла
💡 до 07:00
🔴 07:00 – 12:00 · 💡 до 16:00
🔴 16:00 – 21:00 · 💡 до кінця дня

Зараз: ${fmtScheduleView(view)}. Змінити можна будь-коли тут або в
«🔔 Налаштування».`;
}
// --- §10.1 сповіщення про зміну графіка ─────────────────────────────────────
export type ChangeVariant = 'main' | 'removed' | 'added' | 'tomorrow' | 'cancelled';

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
  const sub = `<i>${t} · оновлено ${u}</i>`;
  const quote = (label: string, body: string): string[] =>
    body ? [`${label}`, `<blockquote>${body}</blockquote>`] : [];
  switch (opts.variant) {
    case 'removed': {
      const lines = [
        '✅ <b>Графік змінився — відключення скасували</b>',
        '',
        sub,
        '',
        ...quote('✅ <b>Скасували</b>', removed),
      ];
      if (now) lines.push('', ...quote('🔴 <b>Тепер без світла</b>', now));
      return lines.join('\n');
    }
    case 'added': {
      const lines = [
        '🔴 <b>Графік змінився — додали відключення</b>',
        '',
        sub,
        '',
        ...quote('🔴 <b>Додали</b>', added),
      ];
      if (now) lines.push('', ...quote('🔴 <b>Тепер без світла</b>', now));
      return lines.join('\n');
    }
    case 'tomorrow':
      return [
        "📆 <b>З'явився графік на завтра</b>",
        '',
        sub,
        '',
        ...quote('🔴 <b>без світла</b>', added),
      ].join('\n');
    case 'cancelled':
      return [
        '✅ <b>Відключення на сьогодні скасували</b>',
        '',
        sub,
        '',
        'За графіком Yasno сьогодні відключень більше немає.',
      ].join('\n');
    default: {
      const lines = [
        '🔔 <b>Графік змінився</b>',
        '',
        sub,
        '',
        ...quote('✅ <b>Скасували</b>', removed),
      ];
      if (added) lines.push('', ...quote('🔴 <b>Додали</b>', added));
      if (now) lines.push('', ...quote('🔴 <b>Тепер без світла</b>', now));
      return lines.join('\n');
    }
  }
}

// --- §10.2 нагадування перед відключенням ─────────────────────────────────────
export function reminderText(queueTitle: string, ranges: string, offset: number, tomorrow: boolean): string {
  if (offset === 0) {
    return `⏰ Відключення за графіком зараз\n${queueTitle}: ${ranges}${tomorrow ? ' завтра' : ''}`;
  }
  if (tomorrow) {
    return `⏰ Через ${offset} хв відключення\n${queueTitle}: ${ranges} завтра`;
  }
  return `⏰ Через ${offset} хв відключення\n${queueTitle}: ${ranges}`;
}

// --- §10.3 «Світло повернеться» ──────────────────────────────────────────────
export function returnText(queueTitle: string, offset: number, endHhmm: string, immediately: boolean): string {
  if (immediately) {
    return `💡 ${queueTitle}: світло має повернутися за графіком зараз\nВідключення за графіком до ${endHhmm}.`;
  }
  return `💡 ${queueTitle}: за ${offset} хв світло має повернутися\nВідключення за графіком до ${endHhmm}.`;
}

// --- §10.4 ранковий графік (08:00) ───────────────────────────────────────────
export function morningText(opts: {
  dateHuman: string;
  updatedLabel: string | null;
  queueLines: string[]; // '🔴 Черга …: без світла …'
}): string {
  const lines: string[] = ['☀️ Доброго ранку! Графік на сьогодні'];
  lines.push(opts.updatedLabel ? `${opts.dateHuman} · оновлено ${opts.updatedLabel}` : opts.dateHuman);
  lines.push('');
  if (opts.queueLines.length === 0) {
    lines.push('🟢 Відключень за графіком сьогодні немає.', 'Гарного дня!');
  } else {
    lines.push(...opts.queueLines, '', SWITCH_NOTE);
  }
  return lines.join('\n');
}

// --- §10.5 тижневий підсумок (неділя 20:00) ──────────────────────────────────
export function weeklyText(opts: {
  rangeHuman: string; // «7 грудня – 13 грудня»
  blocks: string[];   // множина блоків на чергу
}): string {
  return `📊 Підсумок тижня · ${opts.rangeHuman}\n\n${opts.blocks.join('\n')}`;
}

export function weeklyBlockText(opts: {
  queueTitle: string;
  thisWeekHours: string;
  lastWeekHours: string | null; // null = минулого тижня не було
  daysWithOutage: number;
  totalDays: number;
}): string {
  if (opts.thisWeekHours === '0') {
    return `🟢 ${opts.queueTitle}: відключень за графіком не було.`;
  }
  const lastWeek =
    opts.lastWeekHours === null ? '(минулого тижня не було)' : `(минулого тижня ${opts.lastWeekHours} год)`;
  return `${opts.queueTitle}: ${opts.thisWeekHours} год без світла ${lastWeek}\nДнів з відключеннями: ${opts.daysWithOutage} з ${opts.totalDays}.`;
}

// --- §10.6 день без відключень ────────────────────────────────────────────────
export const QUIET_DAY_TEXT = `📭 Сьогодні відключень за графіком не передбачено.
Якщо Yasno опублікує графік — одразу напишу.`;

// --- §10.8 попередження про ремонти/аварії ДТЕК ────────────────────────────────
export function repairPlannedText(opts: {
  label: string;
  address: string;
  dateHuman: string;
  fromHhmm: string;
  toHhmm: string;
}): string {
  return `🛠 Завтра планові роботи ДТЕК

${opts.label}: ${opts.address}
Завтра, ${opts.dateHuman}, з ${opts.fromHhmm} до ${opts.toHhmm} світла не буде через планові роботи.
Це додатково до графіка ГПВ.`;
}

export function repairUrgentText(opts: {
  kind: 'urgent' | 'emergency';
  label: string;
  address: string;
  toHhmm: string;
}): string {
  const kind = opts.kind === 'emergency' ? 'аварію' : 'термінові роботи';
  return `⚡ Аварія за вашою адресою

${opts.label}: ${opts.address}
ДТЕК повідомляє про ${kind} до ${opts.toHhmm}.`;
}

// --- Етап 14: централізація inline-рядків (кнопки, слова екранів) -------------
// Усі підписи кнопок і короткі слова раніше були зашиті в handlers/keyboards/
// engine. Тепер — лише тут; RU-дзеркало тримає той самий набір ключів.

/** Дія кнопки(reply-)меню §4.3; підписи → дії — у MENU_ACTIONS. */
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
export const MENU_BTN_ADDRESSES = '📍 Мої адреси';
export const MENU_BTN_MAP = '🗺 Мапа';
export const MENU_BTN_SETTINGS = '🔔 Налаштування';
export const MENU_BTN_SUPPORT = '💛 Підтримати';
export const WHY_TITLE = '🔦 Чому немає світла?';
export const MORE_TITLE = '☰ Ще';

/** §4.3: підпис → дія головного меню (UA). RU-каталог — та сама карта RU-підписів. */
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
export const REM_PICK_30 = '⏰ 30 хв';
export const REM_PICK_10 = '⏰ 10 хв';
export const REM_PICK_NONE = 'Не треба';

// --- §5.1: підтвердження підписки на черги -------------------------------------
export function queuesAddedLine(qs: QueueId[]): string {
  return `✅ Черги ${qs.join(', ')} додано.`;
}

/** Київський режим: підтвердження вибору групи для чату. */
export function kyivGroupsAddedLine(groups: string[]): string {
  return `✅ Групи ${groups.join(', ')} додано.`;
}

/** Підказка, коли у групі ввімкнули закріплений статус без обраної групи. */
export function GROUP_NEED_QUEUES(title: string): string {
  return `Щоб закріпити статус у групі «${title}», надішліть у ній /queues 20.1 (номер вашої групи).`;
}

// --- §9.11.4 / §4.4: кнопки екрана «поділитися» та списку адрес ----------------
export const POSTER_BTN = "🖨 Оголошення для під'їзду";
export const SEND_CHAT_BTN = '📨 Надіслати графік у чат';
export const NEIGHBORS_BTN = '📤 Сусідам';
export const HOME_CHAT_BTN = '🏠 У чат будинку';
export const CHANNEL_BTN = '📢 Канал з графіком усіх черг';
// Задача 2: київський режим — «групи» замість «черг» (рішення замовника).
export const KYIV_CHANNEL_BTN = '📢 Канал з графіком усіх груп';
export const SUPPORT_BTN = '💛 Підтримати проєкт';

// --- §9.2: слова екрана «перевірити зараз» --------------------------------------
export const POWER_ON = 'Світло є';
export const NEXT_OUTAGE = 'Наступне відключення';
export const NO_MORE_TODAY = 'За графіком сьогодні більше відключень немає';
export const NO_LIGHT_UNTIL = 'Немає світла до';
export const LIGHT_UNTIL_SUFFIX = (hhmm: string): string => `, далі світло до ${hhmm}`;
export const NO_OUTAGES_REST = ', далі за графіком без відключень до кінця дня';

// --- Загальні короткі слова ------------------------------------------------------
export const UPDATED_WORD = 'оновлено';
export const ADDRESSES_TITLE = '📍 Мої адреси';
export const WORD_QUEUE = 'черга';
export const YOUR_QUEUE = 'Ваша черга';
export const TODAY_BY_SCHEDULE = 'Сьогодні за графіком:';
export const ANSWER_DONE = 'Готово';
/** Коротке «відключень немає» (напр., у сповіщенні про зміну графіка). */
export const NO_OUTAGES_SHORT = 'відключень немає';

// --- §8.3: швидкі назви збереженої адреси ----------------------------------------
export const LBL_HOME = 'Дім';
export const LBL_PARENTS = 'Батьки';
export const LBL_WORK = 'Робота';
export const LBL_DACHA = 'Дача';
export const LBL_CUSTOM = 'Своя назва';

// --- §9.16: примітка «мало бути світло» у зверненні ------------------------------
export const APPEAL_NOTE = '(за графіком мало бути світло)';

// --- §6.8: помилка надсилання картки в чат будинку -------------------------------
export const SEND_FAILED_CHAT = 'Не вдалося надіслати — перевірте, що бот у цьому чаті.';

/** §6.8: фолбек-назва групи без заголовка («Чат» однаковою в UK та RU). */
export const CHAT_FALLBACK = (chatId: string | number): string => `Чат ${chatId}`;

// --- §9.5/§10.14: кнопки «немає світла / світло є» --------------------------------
export const NO_POWER_BTN = '❌ Немає світла';
export const POWER_ON_BTN = '✅ Світло є';

// --- §9.9/§9.7.1: типи робіт (ZOЕ-спадок; для Києва — ДТЕК) -----------------------
export const REPAIR_PLANNED = 'планові';
export const REPAIR_URGENT = 'термінові';
export const REPAIR_EMERGENCY = 'аварійні';

// --- Кнопки клавіатур (keyboards.ts) ----------------------------------------------
export const BTN_DELETE = '🗑 Видалити';
export const BTN_SAVE = '💾 Зберегти адресу';
export const BTN_NOT_MINE = '🚫 Це не моя адреса';
export const TRY_WHY_BTN = '🔦 Спробувати «Чому немає світла?»';
export const MORE_STAT = '📊 Статистика';
export const MORE_SHARE = '🤝 Поділитися';
export const MORE_HELP = '❓ Довідка';
export const MORE_FEEDBACK = "✉️ Зворотній зв'язок";
/** Кнопка «Розробник» у меню «Ще». */
export const MORE_DEVELOPER = '👨‍💻 Розробник — @Samedy_y';
/**
 * Довідка про розробника й проєкт (HTML-розмітка; екранування не потрібне —
 * у тексті немає спеціальних символів HTML).
 */
export const MORE_DEVELOPER_TEXT = `👨‍💻 <b>Розробник — @Samedy_y</b>

💬 Telegram: <a href="https://t.me/Samedy_y">@Samedy_y</a>
🌐 Сайт: <a href="https://samedy.xyz/">samedy.xyz</a>
💻 GitHub: <a href="https://github.com/ByteMe6">github.com/ByteMe6</a>

<b>Про проєкт</b>
«Світло» — Telegram-бот, що стежить за графіками відключень ГПВ: нагадує
перед відключенням, повідомляє, що саме змінилось у графіку, тримає закріплений
статус «є світло чи ні» та показує карту відключень.

Графік для Запоріжжя: <a href="https://t.me/CheckEnergyZPBot">@CheckEnergyZPBot</a>, сайт <a href="https://checkenergy.zp.ua">checkenergy.zp.ua</a>.

Питання й пропозиції — @Samedy_y 🤝`;
/** Донат зірками: сума в кнопці. */
export const DONATE_STARS = [25, 50, 100, 250];
export function DONATE_BTN(stars: number): string {
  return `⭐ ${stars}`;
}
export const DONATE_TITLE = 'Підтримка проєкту';
export function DONATE_THANKS(stars: number): string {
  return `Дякую за підтримку! ⭐ ${stars} зірки вже в розвитку бота.`;
}
export const DONATE_DESC = 'Дякуємо! Усі зірки підуть на розвиток бота й оплату сервера.';
export const LANG_BTN = '🌐 Мова / Язык';
export const BACK_BTN = '⬅️ Назад';
export const UNIT_MIN = 'хв';
export const QUIET_OFF_BTN = 'Вимкнути тихий режим';
export const QUIET_FROM_LABEL = 'З';
export const QUIET_TO_LABEL = 'До';

// --- §6.2: підписи кнопок сітки налаштувань ---------------------------------------
export const SET_QUEUES = '⚙️ Мої черги';
export const SET_REMINDERS = '⏰ Нагадування';
export const SET_QUIET = '🌙 Тихий режим';
export const SET_MORNING = 'Ранковий графік';
export const SET_QUIET_DAYS = 'Спокійні дні';
export const SET_RETURN = 'Світло повернеться';
export const SET_WEEKLY = 'Тижневий підсумок';
export const SET_PINNED = 'Статус у закріпі';
/** Перемикач картинки в закріпленому статусі (§9.15). */
export const SET_PINNED_IMAGE = 'Картинка в закріпленому статусі';
export const SET_SOUND = 'Звук';
export const SET_CLEANUP = 'Старі зміни';
export const SET_NEIGHBORS = 'Питання від сусідів';
export const SET_CHANGE_BTNS = 'Кнопки «Попередити сусідів»';
export const SET_VIEW = '🎨 Вигляд графіка';

// --- §6.4: кнопки «у момент», коли світло має повернутися ---------------------------
export const REM_AT_MOMENT = '💡✅ У момент, коли світло має повернутися';
export const REM_AT_MOMENT_OFF = '💡 У момент, коли світло має повернутися';

// --- Задача 5.1: /help із вкладками (стіну тексту розбито на розділи) ----------
// Ключі використовує src/bot/help-sections.ts; id розділів — HELP_SECTION_IDS.
// Тіла розділів — скорочені версії наявного helpText (без markdown-*).

/** Головний екран вкладок /help: короткий огляд можливостей + «Оберіть розділ». */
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

/** Тіла розділів довідки за id (400–700 знаків, без markdown-розмітки). */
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
